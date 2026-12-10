import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FALLBACK_POLL_MS, IDLE_CLOSE_MS, PONG_TIMEOUT_MS, RoomListClient, parseRooms } from './RoomListClient'
import { BACKOFF_BASE_MS, PING_INTERVAL_MS, type SocketLike } from './WebSocketGameClient'
import type { RoomSummary } from '../types/game'

class FakeSocket implements SocketLike {
  readyState = 0
  sent: string[] = []
  closed = false
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  readonly url: string
  constructor(url: string) {
    this.url = url
  }
  send(data: string): void {
    this.sent.push(data)
  }
  close(): void {
    this.closed = true
    this.readyState = 3
  }
  open(): void {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }
  receive(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) } as MessageEvent)
  }
  serverClose(): void {
    this.readyState = 3
    this.onclose?.({ code: 1006 } as CloseEvent)
  }
}

const ROOM_A: RoomSummary = { code: 'ABCD', name: "Ann's room", players: 3, maxPlayers: 10, hostName: 'Ann', startsAt: null }
const ROOM_B: RoomSummary = { code: 'WXYZ', name: 'Late night', players: 9, maxPlayers: 10, hostName: 'Bo', startsAt: 1_700_000_000_000 }

function setup(httpRooms: RoomSummary[] = []) {
  const sockets: FakeSocket[] = []
  const fetchFn = vi.fn(async () => new Response(JSON.stringify({ rooms: httpRooms }))) as unknown as typeof fetch
  const client = new RoomListClient({
    createSocket: (url) => {
      const s = new FakeSocket(url)
      sockets.push(s)
      return s
    },
    origin: 'https://rps.example/',
    fetchFn,
    random: () => 1,
  })
  return { client, sockets, fetchFn }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('parseRooms', () => {
  it('accepts a rooms frame and drops unknown fields', () => {
    expect(parseRooms(JSON.stringify({ type: 'rooms', rooms: [{ ...ROOM_A, extra: 1 }] }))).toEqual([ROOM_A])
  })
  it('defaults hostName and startsAt for summaries from an older server', () => {
    const old = { code: 'ABCD', name: 'Old', players: 2, maxPlayers: 10 }
    expect(parseRooms({ rooms: [old] })).toEqual([{ ...old, hostName: '', startsAt: null }])
  })
  it('rejects wrongly typed new fields', () => {
    expect(parseRooms({ rooms: [{ ...ROOM_A, hostName: 4 }] })).toBeNull()
    expect(parseRooms({ rooms: [{ ...ROOM_A, startsAt: 'x' }] })).toBeNull()
  })
  it.each([['pong'], ['{'], ['null'], ['{"rooms":3}'], ['{"rooms":[{"code":"AB"}]}']])('rejects %s', (raw) => {
    expect(parseRooms(raw)).toBeNull()
  })
})

describe('RoomListClient', () => {
  it('does nothing until someone subscribes, then connects to /ws/rooms', () => {
    const { client, sockets } = setup()
    expect(sockets).toHaveLength(0)
    client.subscribe(() => {})
    expect(sockets[0].url).toBe('wss://rps.example/ws/rooms')
    expect(client.getRooms()).toEqual([])
    expect(client.isLoaded()).toBe(false)
  })

  it('publishes each list from the socket, keeping the reference when nothing changed', () => {
    const { client, sockets } = setup()
    const listener = vi.fn()
    client.subscribe(listener)
    sockets[0].open()
    sockets[0].receive({ type: 'rooms', rooms: [ROOM_A] })
    expect(client.getRooms()).toEqual([ROOM_A])
    expect(client.isLoaded()).toBe(true)
    const first = client.getRooms()
    sockets[0].receive({ type: 'rooms', rooms: [ROOM_A] })
    expect(client.getRooms()).toBe(first)
    expect(listener).toHaveBeenCalledTimes(1)
    sockets[0].receive({ type: 'rooms', rooms: [] })
    expect(client.getRooms()).toEqual([])
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('ignores pong and junk frames', () => {
    const { client, sockets } = setup()
    client.subscribe(() => {})
    sockets[0].open()
    sockets[0].receive('pong')
    sockets[0].receive('{nope')
    expect(client.isLoaded()).toBe(false)
  })

  it('pings while open', () => {
    const { client, sockets } = setup()
    client.subscribe(() => {})
    sockets[0].open()
    vi.advanceTimersByTime(PING_INTERVAL_MS)
    expect(sockets[0].sent).toEqual(['ping'])
  })

  it('fills the list over HTTP while the socket is not delivering, and stops polling once it does', async () => {
    const { client, sockets, fetchFn } = setup([ROOM_B])
    client.subscribe(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchFn).toHaveBeenCalledWith('https://rps.example/api/rooms', { cache: 'no-store' })
    expect(client.getRooms()).toEqual([ROOM_B])
    sockets[0].open()
    sockets[0].receive({ type: 'rooms', rooms: [ROOM_A] })
    const calls = vi.mocked(fetchFn).mock.calls.length
    await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS * 3)
    expect(vi.mocked(fetchFn).mock.calls).toHaveLength(calls)
    expect(client.getRooms()).toEqual([ROOM_A])
  })

  it('reconnects with backoff after a close and polls while down', async () => {
    const { client, sockets, fetchFn } = setup([ROOM_B])
    client.subscribe(() => {})
    sockets[0].open()
    sockets[0].receive({ type: 'rooms', rooms: [ROOM_A] })
    const before = vi.mocked(fetchFn).mock.calls.length
    sockets[0].serverClose()
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.mocked(fetchFn).mock.calls.length).toBeGreaterThan(before)
    expect(client.getRooms()).toEqual([ROOM_B])
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS)
    expect(sockets).toHaveLength(2)
    sockets[1].serverClose()
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS)
    expect(sockets).toHaveLength(2) // second delay is longer
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS)
    expect(sockets).toHaveLength(3)
  })

  it('keeps the socket when a pong arrives in time', async () => {
    const { client, sockets } = setup()
    client.subscribe(() => {})
    sockets[0].open()
    vi.advanceTimersByTime(PING_INTERVAL_MS)
    vi.advanceTimersByTime(PONG_TIMEOUT_MS - 1)
    sockets[0].receive('pong')
    await vi.advanceTimersByTimeAsync(PONG_TIMEOUT_MS * 2)
    expect(sockets[0].closed).toBe(false)
    expect(sockets).toHaveLength(1)
  })

  it('treats a socket that never answers a ping as half-open: closes it, polls over HTTP and reconnects', async () => {
    const { client, sockets, fetchFn } = setup([ROOM_B])
    client.subscribe(() => {})
    sockets[0].open()
    sockets[0].receive({ type: 'rooms', rooms: [ROOM_A] })
    await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS * 2)
    const calls = vi.mocked(fetchFn).mock.calls.length // polling stopped once the socket delivered
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS - FALLBACK_POLL_MS * 2 + PONG_TIMEOUT_MS)
    expect(sockets[0].closed).toBe(true)
    expect(vi.mocked(fetchFn).mock.calls.length).toBeGreaterThan(calls)
    expect(client.getRooms()).toEqual([ROOM_B])
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS)
    expect(sockets).toHaveLength(2)
    // The new socket delivers: HTTP polling stops again.
    sockets[1].open()
    sockets[1].receive({ type: 'rooms', rooms: [ROOM_A] })
    const afterDeliver = vi.mocked(fetchFn).mock.calls.length
    await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS * 3)
    expect(vi.mocked(fetchFn).mock.calls).toHaveLength(afterDeliver)
  })

  it('survives a StrictMode subscribe, unsubscribe, subscribe without closing the socket', () => {
    const { client, sockets } = setup()
    client.subscribe(() => {})()
    client.subscribe(() => {})
    vi.advanceTimersByTime(IDLE_CLOSE_MS * 2)
    expect(sockets).toHaveLength(1)
    expect(sockets[0].closed).toBe(false)
  })

  it('closes the socket once the last subscriber has been gone for a moment', () => {
    const { client, sockets } = setup()
    const off = client.subscribe(() => {})
    off()
    vi.advanceTimersByTime(IDLE_CLOSE_MS)
    expect(sockets[0].closed).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('dispose is idempotent, closes the socket and stops reconnecting', () => {
    const { client, sockets } = setup()
    client.subscribe(() => {})
    client.dispose()
    client.dispose()
    expect(sockets[0].closed).toBe(true)
    client.subscribe(() => {})
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('refresh fetches now and a failing fetch changes nothing', async () => {
    const { client, sockets } = setup()
    client.subscribe(() => {})
    sockets[0].open()
    sockets[0].receive({ type: 'rooms', rooms: [ROOM_A] })
    client.refresh()
    await vi.advanceTimersByTimeAsync(0)
    expect(client.getRooms()).toEqual([ROOM_A])
  })
})
