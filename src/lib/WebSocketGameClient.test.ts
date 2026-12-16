import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameView } from '../types/game'
import { CONNECTION_ERROR } from './gameClient'
import {
  ALREADY_IN_ROOM,
  CONNECTION_LOST,
  JOIN_UNREACHABLE,
  PING_INTERVAL_MS,
  SYNC_INTERVAL_MS,
  REPLACED_NOTICE,
  REQUEST_TIMEOUT_MS,
  ROOM_GONE_NOTICE,
  SESSION_KEY,
  WebSocketGameClient,
  type SocketLike,
} from './WebSocketGameClient'

class FakeSocket implements SocketLike {
  readyState = 0
  sent: string[] = []
  closed: { code?: number } | null = null
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  readonly url: string

  constructor(url: string) {
    this.url = url
  }

  send(data: string): void {
    if (this.readyState !== 1) throw new Error('not open')
    this.sent.push(data)
  }

  close(code?: number): void {
    this.closed = { code }
    this.readyState = 3
  }

  open(): void {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }

  receive(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) } as MessageEvent)
  }

  serverClose(code = 1006): void {
    this.readyState = 3
    this.onclose?.({ code } as CloseEvent)
  }

  /** Parsed JSON frames (ignores the plain-text ping). */
  messages(): Record<string, unknown>[] {
    return this.sent.filter((s) => s !== 'ping').map((s) => JSON.parse(s) as Record<string, unknown>)
  }

  last(): Record<string, unknown> {
    const all = this.messages()
    return all[all.length - 1]
  }
}

class MemoryStorage {
  data = new Map<string, string>()
  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
  removeItem(key: string): void {
    this.data.delete(key)
  }
}

const SESSION = { code: 'ABCD', playerId: 'p1', token: 't1' }

function view(overrides: Partial<GameView> = {}): GameView {
  return {
    roomCode: 'ABCD',
    phase: 'lobby',
    round: 0,
    totalRounds: 5,
    modifier: null,
    endsAt: null,
    revealUntil: null,
    revealPause: null,
    roomName: 'Ann\'s room',
    lobbyStartsAt: null,
    players: [{ id: 'p1', name: 'Ann', isBot: false, isAgent: false, hasLocked: false, total: 0, connected: true, left: false }],
    youId: 'p1',
    hostId: 'p1',
    myMove: null,
    history: [],
    lastResult: null,
    winnerIds: [],
    ...overrides,
  }
}

function setup(
  options: {
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
    fetchFn?: typeof fetch
    now?: () => number
    random?: () => number
  } = {},
) {
  const sockets: FakeSocket[] = []
  const storage = options.storage ?? new MemoryStorage()
  const fetchFn =
    options.fetchFn ??
    (vi.fn(async () => new Response(JSON.stringify({ code: 'ABCD' }), { status: 200 })) as unknown as typeof fetch)
  const client = new WebSocketGameClient({
    createSocket: (url) => {
      const socket = new FakeSocket(url)
      sockets.push(socket)
      return socket
    },
    storage,
    origin: 'https://rps.example',
    fetchFn,
    now: options.now ?? (() => 1_000_000),
    random: options.random ?? (() => 1),
  })
  const latest = () => sockets[sockets.length - 1]
  return { client, sockets, storage, fetchFn, latest }
}

/** Joins room ABCD as p1 and leaves the client connected with a lobby state. */
async function joined() {
  const ctx = setup()
  const result = ctx.client.joinRoom('abcd', 'Ann')
  const socket = ctx.latest()
  socket.open()
  const { reqId } = socket.last()
  socket.receive({ type: 'joined', playerId: 'p1', token: 't1' })
  socket.receive({ type: 'ack', reqId })
  socket.receive({ type: 'state', state: view(), serverNow: 1_000_000 })
  expect(await result).toEqual({ ok: true })
  return { ...ctx, socket }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('WebSocketGameClient: create and join', () => {
  it('createRoom posts to /api/create, connects to the room and sends join', async () => {
    const { client, fetchFn, latest, storage } = setup()
    const result = client.createRoom('  Ann ', '')
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchFn).toHaveBeenCalledWith('https://rps.example/api/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomName: '', hostName: 'Ann' }),
    })
    const socket = latest()
    expect(socket.url).toBe('wss://rps.example/ws/ABCD')
    expect(socket.sent).toEqual([])
    socket.open()
    expect(socket.messages()).toEqual([{ type: 'join', name: 'Ann', reqId: expect.any(Number) }])
    socket.receive({ type: 'joined', playerId: 'p1', token: 't1' })
    socket.receive({ type: 'ack', reqId: socket.last().reqId })
    expect(await result).toEqual({ ok: true })
    expect(JSON.parse(storage.getItem(SESSION_KEY)!)).toEqual(SESSION)
  })

  it('joinRoom normalizes the code and uses ws:// for an http origin', async () => {
    const sockets: FakeSocket[] = []
    const client = new WebSocketGameClient({
      createSocket: (url) => {
        const s = new FakeSocket(url)
        sockets.push(s)
        return s
      },
      storage: new MemoryStorage(),
      origin: 'http://localhost:5173',
    })
    void client.joinRoom(' wxyz ', 'Bo')
    expect(sockets[0].url).toBe('ws://localhost:5173/ws/WXYZ')
    sockets[0].open()
    expect(sockets[0].messages()).toEqual([{ type: 'join', name: 'Bo', reqId: expect.any(Number) }])
  })

  it('validates name and code without connecting', async () => {
    const { client, sockets } = setup()
    expect(await client.joinRoom('ABCD', '   ')).toEqual({ ok: false, error: 'Name is required' })
    expect(await client.joinRoom('AB', 'Ann')).toEqual({ ok: false, error: expect.any(String) })
    expect(await client.createRoom('', '')).toEqual({ ok: false, error: 'Name is required' })
    expect(sockets).toHaveLength(0)
  })

  it('a rejected join ack resolves {ok:false} and stores no session; a retry reuses the socket', async () => {
    const { client, latest, sockets, storage } = setup()
    const first = client.joinRoom('ABCD', 'Ann')
    const socket = latest()
    socket.open()
    socket.receive({ type: 'ack', reqId: socket.last().reqId, error: 'Name is taken' })
    expect(await first).toEqual({ ok: false, error: 'Name is taken' })
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(client.getState().roomCode).toBe('')

    const second = client.joinRoom('ABCD', 'Ann2')
    expect(sockets).toHaveLength(1)
    expect(socket.last()).toMatchObject({ type: 'join', name: 'Ann2' })
    socket.receive({ type: 'joined', playerId: 'p1', token: 't1' })
    socket.receive({ type: 'ack', reqId: socket.last().reqId })
    expect(await second).toEqual({ ok: true })
  })

  it('a fatal error before joined (room not found) resolves with it and sets the notice', async () => {
    const { client, latest, storage } = setup()
    const result = client.joinRoom('ZZZZ', 'Ann')
    const socket = latest()
    socket.open()
    socket.receive({ type: 'error', message: 'Room not found' })
    socket.serverClose(1008)
    expect(await result).toEqual({ ok: false, error: 'Room not found' })
    expect(client.getState()).toMatchObject({ roomCode: '', notice: 'Room not found' })
    expect(storage.getItem(SESSION_KEY)).toBeNull()
  })

  it('says the room could not be reached if the socket closes before the join ack, and logs the close code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client, latest } = setup()
    const result = client.joinRoom('ABCD', 'Ann')
    latest().serverClose(1006)
    expect(await result).toEqual({ ok: false, error: JOIN_UNREACHABLE })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('close code 1006'))
    warn.mockRestore()
  })

  it('createRoom returns an error when /api/create fails, is not ok, or is malformed', async () => {
    const rejecting = vi.fn(async () => {
      throw new TypeError('network')
    }) as unknown as typeof fetch
    expect(await setup({ fetchFn: rejecting }).client.createRoom('Ann', '')).toEqual({ ok: false, error: CONNECTION_ERROR })

    const busy = vi.fn(
      async () => new Response(JSON.stringify({ error: 'No free room code, try again' }), { status: 503 }),
    ) as unknown as typeof fetch
    expect(await setup({ fetchFn: busy }).client.createRoom('Ann', '')).toEqual({
      ok: false,
      error: 'No free room code, try again',
    })

    const html = vi.fn(async () => new Response('<html>', { status: 500 })) as unknown as typeof fetch
    const r1 = await setup({ fetchFn: html }).client.createRoom('Ann', '')
    expect(r1.ok).toBe(false)

    const bad = vi.fn(async () => new Response(JSON.stringify({ code: 42 }), { status: 200 })) as unknown as typeof fetch
    const ctx = setup({ fetchFn: bad })
    expect((await ctx.client.createRoom('Ann', '')).ok).toBe(false)
    expect(ctx.sockets).toHaveLength(0)
  })
})

describe('WebSocketGameClient: requests and acks', () => {
  it('matches acks by reqId even when they arrive out of order', async () => {
    const { client, socket } = await joined()
    const start = client.startGame()
    const bot = client.addBot()
    const [startMsg, botMsg] = socket.messages().slice(-2)
    expect(startMsg).toMatchObject({ type: 'start' })
    expect(botMsg).toMatchObject({ type: 'addBot' })
    expect(botMsg.reqId).not.toBe(startMsg.reqId)
    socket.receive({ type: 'ack', reqId: botMsg.reqId, error: 'Room is full' })
    socket.receive({ type: 'ack', reqId: startMsg.reqId })
    expect(await start).toEqual({ ok: true })
    expect(await bot).toEqual({ ok: false, error: 'Room is full' })
  })

  it('sends removeBot, submitMove, next and playAgain', async () => {
    const { client, socket } = await joined()
    void client.removeBot('b1')
    void client.submitMove('rock')
    client.continueToNextRound()
    client.playAgain()
    expect(socket.messages().slice(-4)).toEqual([
      { type: 'removeBot', playerId: 'b1', reqId: expect.any(Number) },
      { type: 'submitMove', move: 'rock', reqId: expect.any(Number) },
      { type: 'next', reqId: expect.any(Number) },
      { type: 'playAgain', reqId: expect.any(Number) },
    ])
  })

  it('times out a request with no ack', async () => {
    const { client } = await joined()
    const start = client.startGame()
    vi.advanceTimersByTime(REQUEST_TIMEOUT_MS)
    expect(await start).toEqual({ ok: false, error: CONNECTION_ERROR })
  })

  it('fails game requests immediately while not connected', async () => {
    const { client, socket } = await joined()
    socket.serverClose(1006)
    expect(await client.startGame()).toEqual({ ok: false, error: CONNECTION_ERROR })
  })

  it('a pending request resolves "Connection lost" when the socket closes', async () => {
    const { client, socket } = await joined()
    const start = client.startGame()
    socket.serverClose(1006)
    expect(await start).toEqual({ ok: false, error: CONNECTION_LOST })
  })

  it('sends a plain ping every 25 s while open and ignores the plain-text pong and junk', async () => {
    const { client, socket } = await joined()
    const before = client.getState()
    vi.advanceTimersByTime(PING_INTERVAL_MS)
    expect(socket.sent.filter((s) => s === 'ping')).toHaveLength(1)
    socket.receive('pong')
    socket.receive('{not json')
    socket.receive({ type: 'state', state: 'nope', serverNow: 1 })
    socket.receive({ type: 'mystery' })
    socket.onmessage?.({ data: new ArrayBuffer(4) } as MessageEvent)
    expect(client.getState()).toBe(before)
    vi.advanceTimersByTime(PING_INTERVAL_MS)
    expect(socket.sent.filter((s) => s === 'ping')).toHaveLength(2)
  })

  it('nudges the room with a sync every few seconds only while a round or reveal is running', async () => {
    const { socket } = await joined()
    const syncs = () => socket.messages().filter((m) => m.type === 'sync')
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 3)
    expect(syncs()).toHaveLength(0) // lobby: nothing to time
    socket.receive({ type: 'state', state: view({ round: 1, phase: 'choosing', endsAt: 1_015_000 }), serverNow: 1_000_000 })
    vi.advanceTimersByTime(SYNC_INTERVAL_MS)
    expect(syncs()).toHaveLength(1)
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 2)
    expect(syncs()).toHaveLength(3)
    socket.receive({ type: 'state', state: view({ round: 1, phase: 'reveal' }), serverNow: 1_000_000 })
    vi.advanceTimersByTime(SYNC_INTERVAL_MS)
    expect(syncs()).toHaveLength(4)
    socket.receive({ type: 'state', state: view({ round: 10, phase: 'finished' }), serverNow: 1_000_000 })
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 3)
    expect(syncs()).toHaveLength(4)
  })

  it('syncs while the lobby countdown runs (also once it reached 0) and stops when it is cleared', async () => {
    const { socket } = await joined()
    const syncs = () => socket.messages().filter((m) => m.type === 'sync')
    socket.receive({ type: 'state', state: view({ lobbyStartsAt: 1_030_000 }), serverNow: 1_000_000 })
    vi.advanceTimersByTime(SYNC_INTERVAL_MS)
    expect(syncs()).toHaveLength(1)
    // Past the start time but the phase has not changed yet: keep nudging.
    socket.receive({ type: 'state', state: view({ lobbyStartsAt: 990_000 }), serverNow: 1_000_000 })
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 2)
    expect(syncs()).toHaveLength(3)
    socket.receive({ type: 'state', state: view({ lobbyStartsAt: null }), serverNow: 1_000_000 })
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 3)
    expect(syncs()).toHaveLength(3)
  })

  it('stops syncing once the socket is gone', async () => {
    const { socket, client } = await joined()
    socket.receive({ type: 'state', state: view({ round: 1, phase: 'choosing', endsAt: 1_015_000 }), serverNow: 1_000_000 })
    client.leave()
    const before = socket.messages().filter((m) => m.type === 'sync').length
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 5)
    expect(socket.messages().filter((m) => m.type === 'sync').length).toBe(before)
  })
})

describe('WebSocketGameClient: state', () => {
  it('shifts lobbyStartsAt by the server clock offset too', async () => {
    const { client, sockets } = setup()
    const created = client.createRoom('Ann', '')
    await vi.advanceTimersByTimeAsync(0)
    const socket = sockets[0]
    socket.open()
    socket.receive({ type: 'joined', playerId: 'p1', token: 't1' })
    socket.receive({ type: 'ack', reqId: socket.last().reqId })
    await created
    socket.receive({ type: 'state', state: view({ lobbyStartsAt: 1_030_000 }), serverNow: 1_005_000 })
    expect(client.getState().lobbyStartsAt).toBe(1_025_000)
    socket.receive({ type: 'state', state: view({ lobbyStartsAt: null }), serverNow: 1_006_000 })
    expect(client.getState().lobbyStartsAt).toBeNull()
  })

  it('createRoom sends the trimmed room name and rejects an invalid one before any request', async () => {
    const { client, fetchFn } = setup()
    void client.createRoom(' Ann ', '  Fun   room ')
    await vi.advanceTimersByTimeAsync(0)
    expect(JSON.parse((vi.mocked(fetchFn).mock.calls[0][1] as RequestInit).body as string)).toEqual({
      roomName: 'Fun   room',
      hostName: 'Ann',
    })
    const bad = setup()
    expect((await bad.client.createRoom('Ann', 'x'.repeat(31))).ok).toBe(false)
    expect(bad.fetchFn).not.toHaveBeenCalled()
  })

  it('shifts endsAt by the server clock offset and marks connected', async () => {
    const { client, socket } = await joined()
    // Server clock is 5 s ahead of ours (local now = 1_000_000).
    socket.receive({ type: 'state', state: view({ phase: 'choosing', endsAt: 1_020_000 }), serverNow: 1_005_000 })
    expect(client.getState()).toMatchObject({ phase: 'choosing', endsAt: 1_015_000, connection: 'connected', notice: '' })
  })

  it('keeps the getState() reference between unrelated events and notifies only on change', async () => {
    const { client, socket } = await joined()
    const listener = vi.fn()
    client.subscribe(listener)
    const before = client.getState()
    socket.receive({ type: 'state', state: view(), serverNow: 1_000_000 })
    socket.receive({ type: 'ack', reqId: 999 })
    vi.advanceTimersByTime(PING_INTERVAL_MS)
    expect(client.getState()).toBe(before)
    expect(listener).not.toHaveBeenCalled()

    socket.receive({ type: 'state', state: view({ round: 1, phase: 'choosing' }), serverNow: 1_000_000 })
    expect(client.getState()).not.toBe(before)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('WebSocketGameClient: sessions and reconnect', () => {
  it('on construction with a stored session connects and sends resume first', () => {
    const storage = new MemoryStorage()
    storage.setItem(SESSION_KEY, JSON.stringify(SESSION))
    const { client, latest } = setup({ storage })
    expect(client.getState().connection).toBe('connecting')
    const socket = latest()
    expect(socket.url).toBe('wss://rps.example/ws/ABCD')
    socket.open()
    expect(socket.messages()[0]).toEqual({ type: 'resume', playerId: 'p1', token: 't1', reqId: expect.any(Number) })
    socket.receive({ type: 'ack', reqId: socket.last().reqId })
    socket.receive({ type: 'state', state: view(), serverNow: 1_000_000 })
    expect(client.getState()).toMatchObject({ roomCode: 'ABCD', connection: 'connected' })
  })

  it('survives storage that throws or holds corrupt JSON', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(setup({ storage: throwing }).client.getState().roomCode).toBe('')

    const corrupt = new MemoryStorage()
    corrupt.setItem(SESSION_KEY, '{oops')
    const ctx = setup({ storage: corrupt })
    expect(ctx.client.getState()).toMatchObject({ roomCode: '', connection: 'connected' })
    expect(ctx.sockets).toHaveLength(0)
    expect(corrupt.getItem(SESSION_KEY)).toBeNull()
  })

  it('a failed resume clears the session and sets a notice', () => {
    const storage = new MemoryStorage()
    storage.setItem(SESSION_KEY, JSON.stringify(SESSION))
    const { client, latest, sockets } = setup({ storage })
    const socket = latest()
    socket.open()
    socket.receive({ type: 'error', message: 'Invalid session' })
    socket.serverClose(1008)
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(client.getState()).toMatchObject({ roomCode: '', notice: ROOM_GONE_NOTICE, connection: 'connected' })
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('reconnects after an unexpected close with doubling, capped, jittered backoff and resumes', async () => {
    const { client, socket, sockets } = await joined()
    socket.serverClose(1006)
    expect(client.getState()).toMatchObject({ roomCode: 'ABCD', connection: 'reconnecting' })

    // random() = 1 gives the full delay: 500, 1000, 2000, 4000, 8000, 8000.
    const delays = [500, 1000, 2000, 4000, 8000, 8000]
    for (const delay of delays) {
      const count = sockets.length
      vi.advanceTimersByTime(delay - 1)
      expect(sockets).toHaveLength(count)
      vi.advanceTimersByTime(1)
      expect(sockets).toHaveLength(count + 1)
      sockets[sockets.length - 1].serverClose(1006)
    }

    vi.advanceTimersByTime(8000)
    const next = sockets[sockets.length - 1]
    next.open()
    expect(next.messages()[0]).toEqual({ type: 'resume', playerId: 'p1', token: 't1', reqId: expect.any(Number) })
    next.receive({ type: 'ack', reqId: next.last().reqId })
    next.receive({ type: 'state', state: view(), serverNow: 1_000_000 })
    expect(client.getState().connection).toBe('connected')

    // A successful state resets the backoff to 0.5 s.
    next.serverClose(1006)
    const count = sockets.length
    vi.advanceTimersByTime(500)
    expect(sockets).toHaveLength(count + 1)
  })

  it('jitters the delay with random()', async () => {
    const ctx = setup({ random: () => 0 })
    const result = ctx.client.joinRoom('ABCD', 'Ann')
    const socket = ctx.latest()
    socket.open()
    socket.receive({ type: 'joined', playerId: 'p1', token: 't1' })
    socket.receive({ type: 'ack', reqId: socket.last().reqId })
    await result
    socket.serverClose(1006)
    vi.advanceTimersByTime(249)
    expect(ctx.sockets).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(ctx.sockets).toHaveLength(2)
  })

  it('does not reconnect when replaced by another tab (close 4000) and keeps the stored session', async () => {
    const { client, socket, sockets, storage } = await joined()
    socket.serverClose(4000)
    expect(client.getState()).toMatchObject({ roomCode: '', notice: REPLACED_NOTICE })
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
    expect(JSON.parse(storage.getItem(SESSION_KEY)!)).toEqual(SESSION)
  })

  it('leave() sends leave, clears the session and returns to the empty state', async () => {
    const { client, socket, sockets, storage } = await joined()
    client.leave()
    expect(socket.last()).toMatchObject({ type: 'leave' })
    expect(socket.closed).not.toBeNull()
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(client.getState()).toMatchObject({ roomCode: '', notice: '', players: [] })
    socket.serverClose(1000)
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('"Room closed" after joining clears the session with a notice', async () => {
    const { client, socket, storage } = await joined()
    socket.receive({ type: 'error', message: 'Room closed' })
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(client.getState()).toMatchObject({ roomCode: '', notice: ROOM_GONE_NOTICE })
  })
})

describe('WebSocketGameClient: switching rooms and teardown', () => {
  it('joining another room resets to the empty state and ignores the old socket afterwards', async () => {
    const { client, socket, sockets } = await joined()
    const result = client.joinRoom('WXYZ', 'Ann')
    expect(socket.closed).not.toBeNull()
    expect(client.getState()).toMatchObject({ roomCode: '', players: [], connection: 'connected' })
    // Late frames and the close of the torn-down socket change nothing.
    socket.receive({ type: 'state', state: view({ round: 3 }), serverNow: 1_000_000 })
    socket.receive({ type: 'error', message: 'Room closed' })
    socket.serverClose(1006)
    vi.advanceTimersByTime(60_000)
    expect(client.getState()).toMatchObject({ roomCode: '', notice: '' })
    expect(sockets).toHaveLength(2)
    // The new room's join failed on timeout (never opened); UI is not stuck on the old room.
    expect(await result).toEqual({ ok: false, error: CONNECTION_ERROR })
  })

  it('createRoom while a socket is connecting ignores that socket afterwards', async () => {
    const { client, sockets } = setup()
    void client.joinRoom('ZZZZ', 'Ann')
    const old = sockets[0]
    const created = client.createRoom('Ann', '')
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(2)
    old.open()
    old.receive({ type: 'joined', playerId: 'x', token: 'y' })
    old.receive({ type: 'state', state: view({ roomCode: 'ZZZZ' }), serverNow: 1_000_000 })
    expect(old.sent).toEqual([])
    expect(client.getState().roomCode).toBe('')
    const fresh = sockets[1]
    fresh.open()
    fresh.receive({ type: 'joined', playerId: 'p1', token: 't1' })
    fresh.receive({ type: 'ack', reqId: fresh.last().reqId })
    expect(await created).toEqual({ ok: true })
  })

  it('createRoom gives up if a session became active while /api/create was in flight', async () => {
    let release: (r: Response) => void = () => {}
    const slow = vi.fn(() => new Promise<Response>((r) => (release = r))) as unknown as typeof fetch
    const { client, sockets } = setup({ fetchFn: slow })
    const created = client.createRoom('Ann', '')
    const join = client.joinRoom('ABCD', 'Ann')
    const socket = sockets[0]
    socket.open()
    socket.receive({ type: 'joined', playerId: 'p1', token: 't1' })
    socket.receive({ type: 'ack', reqId: socket.last().reqId })
    expect(await join).toEqual({ ok: true })
    release(new Response(JSON.stringify({ code: 'WXYZ' }), { status: 200 }))
    expect(await created).toEqual({ ok: false, error: ALREADY_IN_ROOM })
    expect(sockets).toHaveLength(1)
    expect(socket.closed).toBeNull()
  })

  it('a join that timed out before the socket opened is never sent', async () => {
    const { client, latest } = setup()
    const result = client.joinRoom('ABCD', 'Ann')
    vi.advanceTimersByTime(REQUEST_TIMEOUT_MS)
    expect(await result).toEqual({ ok: false, error: CONNECTION_ERROR })
    latest().open()
    expect(latest().messages()).toEqual([])
  })

  it('leave() during a pending reconnect opens no new socket', async () => {
    const { client, socket, sockets, storage } = await joined()
    socket.serverClose(1006)
    expect(client.getState().connection).toBe('reconnecting')
    client.leave()
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(client.getState()).toMatchObject({ roomCode: '', connection: 'connected' })
  })

  it('dispose() closes the socket, keeps the stored seat, is idempotent and stops reconnects', async () => {
    const { client, socket, sockets, storage } = await joined()
    client.dispose()
    client.dispose()
    expect(socket.closed).not.toBeNull()
    socket.serverClose(1006)
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
    expect(JSON.parse(storage.getItem(SESSION_KEY)!)).toEqual(SESSION)
    expect(await client.joinRoom('ABCD', 'Ann')).toEqual({ ok: false, error: CONNECTION_ERROR })
  })
})
