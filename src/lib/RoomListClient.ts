import type { RoomSummary } from '../types/game'
import { BACKOFF_BASE_MS, BACKOFF_MAX_MS, PING_INTERVAL_MS, type SocketLike } from './WebSocketGameClient'

export type RoomListClientOptions = {
  createSocket: (url: string) => SocketLike
  /** Page origin, e.g. `https://rps.example` (http -> ws, https -> wss). */
  origin: string
  fetchFn?: typeof fetch
  random?: () => number
}

/** While the socket is down the list is refreshed over HTTP this often. */
export const FALLBACK_POLL_MS = 5_000
/** After a ping the socket must show life (any frame) within this long, else it is treated as half-open. */
export const PONG_TIMEOUT_MS = 10_000
/** After the last subscriber leaves the socket stays this long (React StrictMode unmounts and remounts at once). */
export const IDLE_CLOSE_MS = 1_000

const OPEN = 1 // WebSocket.OPEN
const CLOSE_NORMAL = 1000
const NO_ROOMS: RoomSummary[] = []

function isRoomSummary(value: unknown): value is RoomSummary {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.code === 'string' &&
    typeof v.name === 'string' &&
    typeof v.players === 'number' &&
    typeof v.maxPlayers === 'number' &&
    // New fields are optional: an older server does not send them.
    (v.hostName === undefined || typeof v.hostName === 'string') &&
    (v.startsAt === undefined || v.startsAt === null || typeof v.startsAt === 'number')
  )
}

/** Reads `{ rooms: [...] }` (HTTP and socket frames share the shape). Anything else gives null. */
export function parseRooms(data: unknown): RoomSummary[] | null {
  let value: unknown = data
  if (typeof data === 'string') {
    try {
      value = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || value === null) return null
  const rooms = (value as Record<string, unknown>).rooms
  if (!Array.isArray(rooms) || !rooms.every(isRoomSummary)) return null
  return (rooms as RoomSummary[]).map(({ code, name, players, maxPlayers, hostName, startsAt }) => ({
    code, name, players, maxPlayers, hostName: hostName ?? '', startsAt: startsAt ?? null,
  }))
}

/**
 * Live list of joinable rooms.
 *
 * Connects to `/ws/rooms` while at least one subscriber exists, reconnects with backoff, and polls
 * `GET /api/rooms` while the socket is down. The list is advisory: the room itself decides on a join.
 */
export class RoomListClient {
  private readonly createSocket: (url: string) => SocketLike
  private readonly origin: string
  private readonly fetchFn: typeof fetch
  private readonly random: () => number

  private rooms: RoomSummary[] = NO_ROOMS
  private loaded = false
  private readonly listeners = new Set<() => void>()

  private socket: SocketLike | null = null
  private socketLive = false
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private pongTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private running = false
  private disposed = false

  constructor(options: RoomListClientOptions) {
    this.createSocket = options.createSocket
    this.origin = options.origin.replace(/\/+$/, '')
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init))
    this.random = options.random ?? Math.random
  }

  getRooms = (): RoomSummary[] => this.rooms

  /** False until the first list (socket or HTTP) has arrived. */
  isLoaded = (): boolean => this.loaded

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    this.start()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0 && this.running && this.idleTimer === null) {
        this.idleTimer = setTimeout(() => {
          this.idleTimer = null
          if (this.listeners.size === 0) this.stop()
        }, IDLE_CLOSE_MS)
      }
    }
  }

  /** Asks for the list over HTTP right now (e.g. after a join failed because the room was full). */
  refresh(): void {
    void this.fetchRooms()
  }

  /** Stops for good: closes the socket and cancels timers. Idempotent. Used by HMR and tests. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.idleTimer !== null) clearTimeout(this.idleTimer)
    this.idleTimer = null
    this.listeners.clear()
    this.stop()
  }

  // ---------- connection ----------

  private start(): void {
    if (this.running || this.disposed) return
    this.running = true
    this.reconnectAttempt = 0
    this.startPolling()
    this.openSocket()
  }

  private stop(): void {
    this.running = false
    this.stopPolling()
    this.stopPing()
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    const socket = this.socket
    this.socket = null
    this.socketLive = false
    if (socket !== null) {
      try {
        socket.close(CLOSE_NORMAL, 'Client closed')
      } catch {
        // Already closed.
      }
    }
  }

  private openSocket(): void {
    if (!this.running || this.socket !== null) return
    let socket: SocketLike
    try {
      socket = this.createSocket(`${this.origin.replace(/^http/, 'ws')}/ws/rooms`)
    } catch {
      this.scheduleReconnect()
      return
    }
    this.socket = socket
    socket.onopen = () => {
      if (socket !== this.socket) return
      this.stopPing()
      this.pingTimer = setInterval(() => {
        if (socket !== this.socket || socket.readyState !== OPEN) return
        try {
          socket.send('ping')
        } catch {
          // The close event follows.
        }
        if (this.pongTimer === null) {
          this.pongTimer = setTimeout(() => {
            this.pongTimer = null
            if (socket === this.socket) this.handleSocketDown(socket, true)
          }, PONG_TIMEOUT_MS)
        }
      }, PING_INTERVAL_MS)
    }
    socket.onmessage = (event) => {
      if (socket !== this.socket) return
      this.clearPongTimer() // any frame, the plain-text pong included, proves the link is alive
      const rooms = parseRooms(event.data)
      if (rooms === null) return // plain-text pong, junk
      this.reconnectAttempt = 0
      this.socketLive = true
      this.stopPolling()
      this.setRooms(rooms)
    }
    socket.onerror = () => {
      // A close event follows.
    }
    socket.onclose = () => {
      if (socket !== this.socket) return
      this.handleSocketDown(socket, false)
    }
  }

  /** The socket closed, or went silent (half-open): fall back to HTTP polling and reconnect with backoff. */
  private handleSocketDown(socket: SocketLike, closeIt: boolean): void {
    this.socket = null
    this.socketLive = false
    this.stopPing()
    if (closeIt) {
      try {
        socket.close(CLOSE_NORMAL, 'No pong')
      } catch {
        // Already closed.
      }
    }
    if (!this.running) return
    this.startPolling()
    this.scheduleReconnect()
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || !this.running) return
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.reconnectAttempt)
    const delay = Math.round(base * (0.5 + 0.5 * this.random()))
    this.reconnectAttempt++
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.openSocket()
    }, delay)
  }

  private stopPing(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer)
    this.pingTimer = null
    this.clearPongTimer()
  }

  private clearPongTimer(): void {
    if (this.pongTimer !== null) clearTimeout(this.pongTimer)
    this.pongTimer = null
  }

  // ---------- HTTP fallback ----------

  private startPolling(): void {
    if (this.pollTimer !== null) return
    void this.fetchRooms()
    this.pollTimer = setInterval(() => void this.fetchRooms(), FALLBACK_POLL_MS)
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) clearInterval(this.pollTimer)
    this.pollTimer = null
  }

  private async fetchRooms(): Promise<void> {
    if (this.disposed) return
    try {
      const response = await this.fetchFn(`${this.origin}/api/rooms`, { cache: 'no-store' })
      if (!response.ok) return
      const rooms = parseRooms(await response.json().catch(() => null))
      // The socket is fresher than an HTTP answer that was already in flight.
      if (rooms !== null && !this.socketLive && !this.disposed) this.setRooms(rooms)
    } catch {
      // Offline: the next poll or reconnect tries again.
    }
  }

  private setRooms(next: RoomSummary[]): void {
    const changed = !this.loaded || JSON.stringify(next) !== JSON.stringify(this.rooms)
    if (!changed) return
    this.loaded = true
    this.rooms = next.length === 0 ? NO_ROOMS : next
    for (const listener of [...this.listeners]) listener()
  }
}
