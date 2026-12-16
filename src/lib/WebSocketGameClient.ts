import type { ClientMessage, ServerMessage } from '../shared/protocol'
import { TOTAL_ROUNDS } from '../shared/modifiers'
import { normalizeCode } from '../shared/roomCode'
import { INVALID_CODE, ROOM_CLOSED } from '../shared/errors'
import { validateName, validateRoomName } from '../shared/validation'
import type { GameState, GameView, Move } from '../types/game'
import { CONNECTION_ERROR, type ClientResult, type GameClient } from './gameClient'

/** The part of the browser WebSocket this client uses (so tests can pass a fake). */
export type SocketLike = {
  readonly readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  onclose: ((event: CloseEvent) => void) | null
  onerror: ((event: Event) => void) | null
}

export type WebSocketGameClientOptions = {
  createSocket: (url: string) => SocketLike
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  /** Page origin, e.g. `https://rps.example` (http -> ws, https -> wss). */
  origin: string
  fetchFn?: typeof fetch
  now?: () => number
  random?: () => number
}

type Session = { code: string; playerId: string; token: string }
type Pending = { resolve: (result: ClientResult) => void; timer: ReturnType<typeof setTimeout> }
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type Request = DistributiveOmit<ClientMessage, 'reqId'>

export const SESSION_KEY = 'rps-arena:session'
export const CONNECTION_LOST = 'Connection lost'
/** Shown when the socket closed before the room answered a join: says what to do, unlike CONNECTION_LOST. */
export const JOIN_UNREACHABLE = 'Could not reach the room. Check your connection and try again.'
export const REPLACED_NOTICE = 'You joined from another tab or device'
export const ROOM_GONE_NOTICE = 'That room is no longer available'
export { INVALID_CODE }
const CREATE_FAILED = 'Could not create a room, try again'
export const ALREADY_IN_ROOM = 'Already in a room'

export const PING_INTERVAL_MS = 25_000
/**
 * While a round, a reveal or the lobby countdown is running the client nudges the room this often. Cloudflare alarms can
 * arrive tens of seconds late; any message makes the room apply overdue timers and broadcast them.
 */
export const SYNC_INTERVAL_MS = 4_000
export const REQUEST_TIMEOUT_MS = 10_000
export const BACKOFF_BASE_MS = 500
export const BACKOFF_MAX_MS = 8_000

const OPEN = 1 // WebSocket.OPEN
const CLOSE_NORMAL = 1000
/** Server: another socket resumed this seat. */
const CLOSE_REPLACED = 4000

const EMPTY_STATE: GameState = {
  roomCode: '',
  roomName: '',
  lobbyStartsAt: null,
  phase: 'lobby',
  round: 0,
  totalRounds: TOTAL_ROUNDS,
  modifier: null,
  endsAt: null,
  revealUntil: null,
  revealPause: null,
  players: [],
  youId: '',
  hostId: '',
  connection: 'connected',
  notice: '',
  myMove: null,
  history: [],
  lastResult: null,
  winnerIds: [],
}

const fail = (error: string): ClientResult => ({ ok: false, error })

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRevealPause(value: unknown): value is { byId: string; leftMs: number; resumesAt: number } {
  return (
    isRecord(value) &&
    typeof value.byId === 'string' &&
    typeof value.leftMs === 'number' &&
    typeof value.resumesAt === 'number'
  )
}

/** Parses a server frame. Anything else (the plain-text `pong`, binary, junk) gives null. */
function parseServerMessage(data: unknown): ServerMessage | null {
  if (typeof data !== 'string') return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'joined':
      return typeof value.playerId === 'string' && typeof value.token === 'string'
        ? { type: 'joined', playerId: value.playerId, token: value.token }
        : null
    case 'state': {
      const s = value.state
      if (!isRecord(s) || typeof value.serverNow !== 'number') return null
      if (typeof s.roomCode !== 'string' || !Array.isArray(s.players) || typeof s.phase !== 'string') return null
      if (s.endsAt !== null && typeof s.endsAt !== 'number') return null
      if (s.lobbyStartsAt != null && typeof s.lobbyStartsAt !== 'number') return null
      if (s.revealUntil != null && typeof s.revealUntil !== 'number') return null
      if (s.revealPause != null && !isRevealPause(s.revealPause)) return null
      return { type: 'state', state: s as GameView, serverNow: value.serverNow }
    }
    case 'ack':
      if (typeof value.reqId !== 'number') return null
      if (value.error !== undefined && typeof value.error !== 'string') return null
      return value.error === undefined
        ? { type: 'ack', reqId: value.reqId }
        : { type: 'ack', reqId: value.reqId, error: value.error }
    case 'error':
      return typeof value.message === 'string' ? { type: 'error', message: value.message } : null
    default:
      return null
  }
}

function parseSession(raw: string | null): Session | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) return null
    const { code, playerId, token } = value
    if (typeof code !== 'string' || typeof playerId !== 'string' || typeof token !== 'string') return null
    const normalized = normalizeCode(code)
    if (normalized === null || playerId === '' || token === '') return null
    return { code: normalized, playerId, token }
  } catch {
    return null
  }
}

/**
 * GameClient that talks to the multiplayer Worker over one WebSocket per room.
 *
 * - The seat (`{code, playerId, token}`) is kept in storage, so a reload or a dropped connection
 *   resumes it with `resume`.
 * - Every request carries a `reqId`; its promise resolves with the matching `ack`, or with an error
 *   when the socket closes, the server sends a fatal `error`, or no answer comes in time.
 * - Only the current socket's events count: handlers of a replaced socket are ignored.
 */
export class WebSocketGameClient implements GameClient {
  private readonly createSocket: (url: string) => SocketLike
  private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  private readonly origin: string
  private readonly fetchFn: typeof fetch
  private readonly now: () => number
  private readonly random: () => number

  private state: GameState = EMPTY_STATE
  private readonly listeners = new Set<() => void>()

  private socket: SocketLike | null = null
  /** Code of the room the current socket is for. */
  private socketCode = ''
  /** Close code of the last socket that closed on its own; only used for diagnostics. */
  private lastCloseCode: number | null = null
  /** True once join or resume succeeded on the current socket; game requests wait for it. */
  private ready = false
  private session: Session | null = null
  private resumeReqId: number | null = null
  private nextReqId = 1
  private readonly pending = new Map<number, Pending>()
  /** Messages waiting for the current socket to open (a join). */
  private outbox: ClientMessage[] = []

  private pingTimer: ReturnType<typeof setInterval> | null = null
  private syncTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private disposed = false

  constructor(options: WebSocketGameClientOptions) {
    this.createSocket = options.createSocket
    this.storage = options.storage
    this.origin = options.origin.replace(/\/+$/, '')
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init))
    this.now = options.now ?? Date.now
    this.random = options.random ?? Math.random

    const session = this.readSession()
    if (session !== null) {
      this.session = session
      this.state = { ...EMPTY_STATE, connection: 'connecting' }
      this.openSocket(session.code)
    }
  }

  getState = (): GameState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  // ---------- GameClient ----------

  async createRoom(name: string, roomName: string): Promise<ClientResult> {
    const valid = validateName(name)
    if ('error' in valid) return fail(valid.error)
    // The Worker validates the room name too (and fills in the default); checking here only saves a round trip.
    const trimmedRoomName = roomName.trim()
    if (trimmedRoomName !== '') {
      const validRoom = validateRoomName(trimmedRoomName)
      if (!validRoom.ok) return fail(validRoom.error)
    }

    // Something else may happen while the fetch is in flight (a join, a resume, leave, dispose).
    const sessionBefore = this.session
    let code: string | null
    try {
      const response = await this.fetchFn(`${this.origin}/api/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomName: trimmedRoomName, hostName: valid.name }),
      })
      const body: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        return fail(isRecord(body) && typeof body.error === 'string' ? body.error : CREATE_FAILED)
      }
      code = isRecord(body) && typeof body.code === 'string' ? normalizeCode(body.code) : null
    } catch {
      return fail(CONNECTION_ERROR)
    }
    if (code === null) return fail(CREATE_FAILED)
    if (this.disposed) return fail(CONNECTION_ERROR)
    if (this.session !== sessionBefore) return fail(ALREADY_IN_ROOM)
    return this.join(code, valid.name)
  }

  async joinRoom(code: string, name: string): Promise<ClientResult> {
    const valid = validateName(name)
    if ('error' in valid) return fail(valid.error)
    const normalized = normalizeCode(code.trim())
    if (normalized === null) return fail(INVALID_CODE)
    if (this.disposed) return fail(CONNECTION_ERROR)
    return this.join(normalized, valid.name)
  }

  startGame(): Promise<ClientResult> {
    return this.request({ type: 'start' })
  }

  addBot(): Promise<ClientResult> {
    return this.request({ type: 'addBot' })
  }

  removeBot(playerId: string): Promise<ClientResult> {
    return this.request({ type: 'removeBot', playerId })
  }

  submitMove(move: Move): Promise<ClientResult> {
    return this.request({ type: 'submitMove', move })
  }

  continueToNextRound(): void {
    void this.request({ type: 'next' })
  }

  pauseReveal(): void {
    void this.request({ type: 'pauseReveal' })
  }

  resumeReveal(): void {
    void this.request({ type: 'resumeReveal' })
  }

  playAgain(): void {
    void this.request({ type: 'playAgain' })
  }

  /**
   * Stops this instance for good: closes the socket and cancels timers, but keeps the stored seat
   * (the next instance resumes it). Idempotent. Used when Vite HMR replaces the module.
   */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.session = null
    this.teardown(CONNECTION_LOST)
  }

  leave(): void {
    const socket = this.socket
    if (socket !== null && this.ready && socket.readyState === OPEN) {
      // Fire and forget: queued frames are sent before the close frame, and the server forgets
      // the seat when it handles `leave`.
      this.trySend(socket, { reqId: this.nextReqId++, type: 'leave' })
    }
    this.removeSession()
    this.teardown(CONNECTION_LOST)
    this.setState(EMPTY_STATE)
  }

  // ---------- connection ----------

  /** Opens (or reuses) the socket for `code` and sends `join`. */
  private join(code: string, name: string): Promise<ClientResult> {
    // Reuse a socket that is open for this room but not joined (e.g. a rejected name).
    const reusable =
      this.socket !== null && this.socketCode === code && !this.ready && this.session === null
    if (!reusable) {
      // Switching rooms: drop the old room's view too, so a failed join does not leave the UI on a
      // dead room with no socket.
      this.teardown(CONNECTION_LOST)
      this.session = null
      this.setState(EMPTY_STATE)
      this.openSocket(code)
    }
    return this.sendRequest({ type: 'join', name }, true).then((result) => {
      if (result.ok || result.error !== CONNECTION_LOST) return result
      // The socket closed before the room answered. The server always answers with its own error
      // text when it refuses a join, so this points at the network or browser, not at the room.
      console.warn(`[rps-arena] join failed: socket closed before the room answered (close code ${this.lastCloseCode ?? 'unknown'})`)
      return fail(JOIN_UNREACHABLE)
    })
  }

  private openSocket(code: string): void {
    if (this.disposed) return
    let socket: SocketLike
    try {
      socket = this.createSocket(`${this.wsOrigin()}/ws/${code}`)
    } catch {
      this.socket = null
      if (this.session !== null) this.scheduleReconnect()
      return
    }
    this.socket = socket
    this.socketCode = code
    this.ready = false

    socket.onopen = () => {
      if (socket !== this.socket) return
      this.startPing(socket)
      // A join waiting for the socket goes out first (see sendRequest); a resume is sent here.
      for (const message of this.outbox.splice(0)) this.trySend(socket, message)
      if (this.session !== null && !this.ready) this.sendResume(socket, this.session)
    }
    socket.onmessage = (event) => {
      if (socket !== this.socket) return
      const message = parseServerMessage(event.data)
      if (message !== null) this.handleMessage(message)
    }
    socket.onerror = () => {
      // A close event always follows; handled there.
    }
    socket.onclose = (event) => {
      if (socket !== this.socket) return
      this.handleClose(event.code)
    }
  }

  private sendResume(socket: SocketLike, session: Session): void {
    const reqId = this.nextReqId++
    this.resumeReqId = reqId
    this.trySend(socket, { reqId, type: 'resume', playerId: session.playerId, token: session.token })
  }

  private handleMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'joined': {
        const session = { code: this.socketCode, playerId: message.playerId, token: message.token }
        this.session = session
        this.ready = true
        this.writeSession(session)
        return
      }
      case 'ack': {
        if (message.reqId === this.resumeReqId) {
          this.resumeReqId = null
          if (message.error === undefined) this.ready = true
          else this.endSession(ROOM_GONE_NOTICE, true)
          return
        }
        this.settle(message.reqId, message.error === undefined ? { ok: true } : fail(message.error))
        return
      }
      case 'state': {
        if (this.session === null) return
        this.reconnectAttempt = 0
        const offset = message.serverNow - this.now()
        const view = message.state
        const next: GameState = {
          ...view,
          endsAt: view.endsAt === null ? null : view.endsAt - offset,
          revealUntil: view.revealUntil == null ? null : view.revealUntil - offset,
          revealPause: view.revealPause == null ? null : { ...view.revealPause, resumesAt: view.revealPause.resumesAt - offset },
          // Same server-to-local clock shift as endsAt, so the lobby countdown matches the server.
          lobbyStartsAt: view.lobbyStartsAt == null ? null : view.lobbyStartsAt - offset,
          connection: 'connected',
          notice: '',
        }
        this.setState(next)
        return
      }
      case 'error': {
        // Fatal: the server closes this socket right after. Answer every waiting request with it.
        const resuming = this.resumeReqId !== null
        for (const reqId of [...this.pending.keys()]) this.settle(reqId, fail(message.message))
        if (resuming) {
          this.endSession(ROOM_GONE_NOTICE, true)
        } else if (this.session !== null && this.ready) {
          this.endSession(message.message === ROOM_CLOSED ? ROOM_GONE_NOTICE : message.message, true)
        } else {
          // Before joined (e.g. "Room not found"): nothing stored yet.
          this.endSession(message.message, false)
        }
        return
      }
    }
  }

  private handleClose(code: number): void {
    this.lastCloseCode = code
    this.socket = null
    this.ready = false
    this.resumeReqId = null
    this.outbox = []
    this.stopPing()
    this.failAllPending(CONNECTION_LOST)

    if (this.session === null) return
    if (code === CLOSE_REPLACED) {
      // Another tab or device resumed this seat and now owns the stored session: keep it in
      // storage (that tab needs it on reload) but stop using it here, and do not reconnect.
      this.session = null
      this.setState({ ...EMPTY_STATE, notice: REPLACED_NOTICE })
      return
    }
    this.setState(
      this.state.connection === 'reconnecting' ? this.state : { ...this.state, connection: 'reconnecting' },
    )
    this.scheduleReconnect()
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.reconnectAttempt)
    // Jitter between half and the full delay, so many clients do not retry in step.
    const delay = Math.round(base * (0.5 + 0.5 * this.random()))
    this.reconnectAttempt++
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.session === null || this.socket !== null) return
      this.openSocket(this.session.code)
    }, delay)
  }

  /** Clears the room (and optionally the stored seat), returns to the empty state with a notice. */
  private endSession(notice: string, clearStorage: boolean): void {
    if (clearStorage) this.removeSession()
    this.session = null
    this.teardown(CONNECTION_LOST)
    this.setState({ ...EMPTY_STATE, notice })
  }

  /** Detaches and closes the current socket, stops timers and fails waiting requests. */
  private teardown(reason: string): void {
    const socket = this.socket
    this.socket = null
    this.socketCode = ''
    this.ready = false
    this.resumeReqId = null
    this.outbox = []
    this.stopPing()
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.reconnectAttempt = 0
    this.failAllPending(reason)
    if (socket !== null) {
      try {
        socket.close(CLOSE_NORMAL, 'Client closed')
      } catch {
        // Already closed.
      }
    }
  }

  // ---------- requests ----------

  /** A game request: only once joined/resumed on an open socket (else the server would fail it). */
  private request(body: Request): Promise<ClientResult> {
    const socket = this.socket
    if (socket === null || !this.ready || socket.readyState !== OPEN) return Promise.resolve(fail(CONNECTION_ERROR))
    return this.sendRequest(body, false)
  }

  private sendRequest(body: Request, queueUntilOpen: boolean): Promise<ClientResult> {
    const reqId = this.nextReqId++
    const message = { ...body, reqId } as ClientMessage
    const result = new Promise<ClientResult>((resolve) => {
      const timer = setTimeout(() => this.settle(reqId, fail(CONNECTION_ERROR)), REQUEST_TIMEOUT_MS)
      this.pending.set(reqId, { resolve, timer })
    })
    const socket = this.socket
    if (socket === null) {
      this.settle(reqId, fail(CONNECTION_LOST))
    } else if (socket.readyState === OPEN) {
      if (!this.trySend(socket, message)) this.settle(reqId, fail(CONNECTION_LOST))
    } else if (queueUntilOpen) {
      this.outbox.push(message)
    } else {
      this.settle(reqId, fail(CONNECTION_ERROR))
    }
    return result
  }

  private settle(reqId: number, result: ClientResult): void {
    const entry = this.pending.get(reqId)
    if (entry === undefined) return
    this.pending.delete(reqId)
    clearTimeout(entry.timer)
    // A join still waiting for the socket to open must not go out after its promise gave up.
    this.outbox = this.outbox.filter((message) => message.reqId !== reqId)
    entry.resolve(result)
  }

  private failAllPending(error: string): void {
    for (const reqId of [...this.pending.keys()]) this.settle(reqId, fail(error))
  }

  private trySend(socket: SocketLike, message: ClientMessage | 'ping'): boolean {
    try {
      socket.send(typeof message === 'string' ? message : JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }

  private startPing(socket: SocketLike): void {
    this.stopPing()
    this.pingTimer = setInterval(() => {
      if (socket === this.socket && socket.readyState === OPEN) this.trySend(socket, 'ping')
    }, PING_INTERVAL_MS)
    this.syncTimer = setInterval(() => {
      const { phase, lobbyStartsAt } = this.state
      // Rounds, reveals and the lobby auto-start countdown all rely on a server alarm that can be late.
      const timed = phase === 'choosing' || phase === 'reveal' || (phase === 'lobby' && lobbyStartsAt !== null)
      if (timed && socket === this.socket && this.ready && socket.readyState === OPEN) void this.request({ type: 'sync' })
    }, SYNC_INTERVAL_MS)
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
    if (this.syncTimer !== null) {
      clearInterval(this.syncTimer)
      this.syncTimer = null
    }
  }

  // ---------- state and storage ----------

  private setState(next: GameState): void {
    if (next === this.state || JSON.stringify(next) === JSON.stringify(this.state)) return
    this.state = next
    for (const listener of [...this.listeners]) listener()
  }

  private wsOrigin(): string {
    return this.origin.replace(/^http/, 'ws')
  }

  private readSession(): Session | null {
    let raw: string | null
    try {
      raw = this.storage.getItem(SESSION_KEY)
    } catch {
      return null
    }
    const session = parseSession(raw)
    if (session === null && raw !== null) this.removeSession()
    return session
  }

  private writeSession(session: Session): void {
    try {
      this.storage.setItem(SESSION_KEY, JSON.stringify(session))
    } catch {
      // Storage full or blocked: the game still works, only reload-resume is lost.
    }
  }

  private removeSession(): void {
    try {
      this.storage.removeItem(SESSION_KEY)
    } catch {
      // Ignore: nothing else to do.
    }
  }
}
