import { describe, expect, it } from 'vitest'
import { newRoom, nextDueAt, step } from '../src/shared/engine'
import type { Room } from '../src/shared/engine'
import {
  acceptUpsert, checkCreateRate, CREATE_LIMIT, CREATE_MAX_KEYS, CREATE_WINDOW_MS, createLimitKey, createRateLimitedBody, DIRECTORY_MAX_ROWS, earliest, finalRoomName, ghostSeatIds, isRoomSummary, isSameOrigin, isWebSocketUpgrade, LEGACY_ROOM_NAME, MAX_CREATE_BODY_BYTES,
  MAX_FRAME_BYTES, missingRoomColumnStatements, normalizeStoredRoom, parseCreateBody, parseRoute, randomToken, readFrame, safeEqual, summaryKey, toAction,
} from './lib'

describe('parseRoute', () => {
  it('routes POST /api/create', () => {
    expect(parseRoute('POST', '/api/create')).toEqual({ kind: 'create' })
  })
  it('rejects other methods on /api/create', () => {
    expect(parseRoute('GET', '/api/create')).toEqual({ kind: 'methodNotAllowed' })
  })
  it('routes /ws/<code> and normalises the code', () => {
    expect(parseRoute('GET', '/ws/ab2c')).toEqual({ kind: 'ws', code: 'AB2C' })
  })
  it('rejects malformed codes and extra segments', () => {
    expect(parseRoute('GET', '/ws/ABCDE')).toEqual({ kind: 'notFound' })
    expect(parseRoute('GET', '/ws/AB-C')).toEqual({ kind: 'notFound' })
    expect(parseRoute('GET', '/ws/ABCD/x')).toEqual({ kind: 'notFound' })
    expect(parseRoute('GET', '/ws/')).toEqual({ kind: 'notFound' })
  })
  it('rejects non-GET on /ws', () => {
    expect(parseRoute('POST', '/ws/ABCD')).toEqual({ kind: 'methodNotAllowed' })
  })
  it('routes GET /api/rooms and GET /ws/rooms', () => {
    expect(parseRoute('POST', '/mcp')).toEqual({ kind: 'mcp' })
    expect(parseRoute('GET', '/mcp')).toEqual({ kind: 'mcp' })
    expect(parseRoute('POST', '/mcp/')).toEqual({ kind: 'notFound' })
    expect(parseRoute('GET', '/api/rooms')).toEqual({ kind: 'listRooms' })
    expect(parseRoute('GET', '/ws/rooms')).toEqual({ kind: 'roomsWs' })
  })
  it('rejects other methods on the room list routes', () => {
    expect(parseRoute('POST', '/api/rooms')).toEqual({ kind: 'methodNotAllowed' })
    expect(parseRoute('POST', '/ws/rooms')).toEqual({ kind: 'methodNotAllowed' })
  })
  it('does not handle other paths', () => {
    expect(parseRoute('GET', '/')).toEqual({ kind: 'notFound' })
    expect(parseRoute('GET', '/api/other')).toEqual({ kind: 'notFound' })
  })
})

describe('isSameOrigin', () => {
  const url = 'https://rps-arena.example.dev/ws/ABCD'
  it('accepts the exact own origin', () => {
    expect(isSameOrigin('https://rps-arena.example.dev', url)).toBe(true)
  })
  it('rejects a missing or opaque origin', () => {
    expect(isSameOrigin(null, url)).toBe(false)
    expect(isSameOrigin('null', url)).toBe(false)
  })
  it('rejects other origins, schemes and ports', () => {
    expect(isSameOrigin('https://evil.example', url)).toBe(false)
    expect(isSameOrigin('http://rps-arena.example.dev', url)).toBe(false)
    expect(isSameOrigin('https://rps-arena.example.dev:8443', url)).toBe(false)
    expect(isSameOrigin('https://rps-arena.example.dev.evil.example', url)).toBe(false)
  })
  it('matches localhost with its port', () => {
    expect(isSameOrigin('http://localhost:8787', 'http://localhost:8787/ws/ABCD')).toBe(true)
    expect(isSameOrigin('http://localhost:5173', 'http://localhost:8787/ws/ABCD')).toBe(false)
  })
})

describe('isWebSocketUpgrade', () => {
  it('accepts websocket case-insensitively', () => {
    expect(isWebSocketUpgrade('websocket')).toBe(true)
    expect(isWebSocketUpgrade('WebSocket')).toBe(true)
  })
  it('rejects anything else', () => {
    expect(isWebSocketUpgrade(null)).toBe(false)
    expect(isWebSocketUpgrade('h2c')).toBe(false)
  })
})

describe('readFrame', () => {
  it('returns small text frames', () => {
    expect(readFrame('{"type":"next","reqId":1}')).toBe('{"type":"next","reqId":1}')
  })
  it('accepts exactly MAX_FRAME_BYTES bytes', () => {
    const text = 'a'.repeat(MAX_FRAME_BYTES)
    expect(readFrame(text)).toBe(text)
  })
  it('rejects frames over the byte limit', () => {
    expect(readFrame('a'.repeat(MAX_FRAME_BYTES + 1))).toBeNull()
  })
  it('counts UTF-8 bytes, not string length', () => {
    // 400 x "€" is 400 characters but 1200 bytes.
    expect(readFrame('€'.repeat(400))).toBeNull()
    // 341 x "€" is 1023 bytes.
    expect(readFrame('€'.repeat(341))).toBe('€'.repeat(341))
  })
  it('rejects binary frames', () => {
    expect(readFrame(new ArrayBuffer(4))).toBeNull()
  })
})

describe('toAction', () => {
  const me = 'player-1'
  it('uses the authenticated player id, never one from the message', () => {
    expect(toAction({ reqId: 1, type: 'start' }, me)).toEqual({ type: 'start', by: me })
    expect(toAction({ reqId: 1, type: 'addBot' }, me)).toEqual({ type: 'addBot', by: me })
    expect(toAction({ reqId: 1, type: 'submitMove', move: 'rock' }, me)).toEqual({ type: 'submitMove', by: me, move: 'rock' })
    expect(toAction({ reqId: 1, type: 'next' }, me)).toEqual({ type: 'next', by: me })
    expect(toAction({ reqId: 1, type: 'pauseReveal' }, me)).toEqual({ type: 'pause', by: me })
    expect(toAction({ reqId: 1, type: 'resumeReveal' }, me)).toEqual({ type: 'resume', by: me })
    expect(toAction({ reqId: 1, type: 'playAgain' }, me)).toEqual({ type: 'playAgain', by: me })
    expect(toAction({ reqId: 1, type: 'leave' }, me)).toEqual({ type: 'leave', playerId: me })
  })
  it('maps removeBot playerId to the bot id', () => {
    expect(toAction({ reqId: 1, type: 'removeBot', playerId: 'bot-2' }, me)).toEqual({ type: 'removeBot', by: me, botId: 'bot-2' })
  })
})

describe('randomToken and safeEqual', () => {
  it('makes 64 hex characters that differ each time', () => {
    const a = randomToken()
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(randomToken()).not.toBe(a)
  })
  it('compares strings exactly', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'ab')).toBe(false)
    expect(safeEqual('', '')).toBe(true)
  })
})

describe('ghostSeatIds', () => {
  const ctx = { now: 1000, rng: () => 0.5 }
  function lobbyWith(...names: string[]) {
    let room = newRoom('ABCD', ctx, 'Test room')
    names.forEach((name, i) => {
      room = step(room, { type: 'join', playerId: `p${i + 1}`, name }, ctx).room
    })
    return step(room, { type: 'addBot', by: 'p1' }, ctx).room
  }

  it('is empty when every connected human has a socket (normal hibernation wake)', () => {
    expect(ghostSeatIds(lobbyWith('Ann', 'Ben'), new Set(['p1', 'p2']))).toEqual([])
  })
  it('lists connected humans without a socket, never bots', () => {
    expect(ghostSeatIds(lobbyWith('Ann', 'Ben'), new Set(['p2']))).toEqual(['p1'])
    expect(ghostSeatIds(lobbyWith('Ann', 'Ben'), new Set())).toEqual(['p1', 'p2'])
  })
  it('ignores agent seats (they have no socket by design)', () => {
    let room = lobbyWith('Ann', 'Ben')
    room = step(room, { type: 'agentJoin', playerId: 'a1', name: 'Claude' }, ctx).room
    expect(room.seats.find((s) => s.id === 'a1')?.connected).toBe(true)
    expect(ghostSeatIds(room, new Set(['p1', 'p2']))).toEqual([])
    expect(ghostSeatIds(room, new Set())).toEqual(['p1', 'p2'])
  })
  it('skips seats already disconnected', () => {
    const room = step(lobbyWith('Ann', 'Ben'), { type: 'disconnect', playerId: 'p2' }, ctx).room
    expect(ghostSeatIds(room, new Set(['p1']))).toEqual([])
  })
  it('disconnecting the ghosts after a restart schedules grace and cleanup again', () => {
    let room = lobbyWith('Ann', 'Ben')
    expect(room.cleanupAt).toBeNull()
    for (const playerId of ghostSeatIds(room, new Set())) room = step(room, { type: 'disconnect', playerId }, ctx).room
    expect(room.hostId).toBe('p1') // a lobby disconnect keeps the host role; the grace decides
    expect(room.cleanupAt).not.toBeNull()
    expect(nextDueAt(room)).not.toBeNull()
  })
})

describe('parseCreateBody', () => {
  const body = (value: unknown) => JSON.stringify(value)
  it('accepts a host and a room name, normalising the room name', () => {
    expect(parseCreateBody(body({ hostName: 'Ann', roomName: '  Friday   fun ' }))).toEqual({ ok: true, roomName: 'Friday fun' })
  })
  it('uses the default room name when roomName is missing, empty or blank', () => {
    expect(parseCreateBody(body({ hostName: ' Ann ' }))).toEqual({ ok: true, roomName: "Ann's room" })
    expect(parseCreateBody(body({ hostName: 'Ann', roomName: '' }))).toEqual({ ok: true, roomName: "Ann's room" })
    expect(parseCreateBody(body({ hostName: 'Ann', roomName: '   ' }))).toEqual({ ok: true, roomName: "Ann's room" })
  })
  it('rejects a missing or invalid host name', () => {
    expect(parseCreateBody(body({ roomName: 'X' })).ok).toBe(false)
    expect(parseCreateBody(body({ hostName: '' })).ok).toBe(false)
    expect(parseCreateBody(body({ hostName: 'x'.repeat(21) })).ok).toBe(false)
    expect(parseCreateBody(body({ hostName: 42 })).ok).toBe(false)
  })
  it('rejects an invalid room name', () => {
    expect(parseCreateBody(body({ hostName: 'Ann', roomName: 'x'.repeat(31) })).ok).toBe(false)
    expect(parseCreateBody(body({ hostName: 'Ann', roomName: 'a\u0007b' })).ok).toBe(false)
    expect(parseCreateBody(body({ hostName: 'Ann', roomName: 5 })).ok).toBe(false)
  })
  it('falls back to "Room" when the host name would make an invalid default room name', () => {
    expect(parseCreateBody('{"hostName":"A\\u0007\u202eb"}')).toEqual({ ok: true, roomName: 'Room' })
  })
  it('still validates a typed room name when the host name is odd', () => {
    expect(parseCreateBody('{"hostName":"A\\u0007\u202eb","roomName":"Fine"}')).toEqual({ ok: true, roomName: 'Fine' })
    expect(parseCreateBody('{"hostName":"Ann","roomName":"a\\u0007b"}').ok).toBe(false)
  })
  it('rejects non-object JSON, bad JSON and oversized bodies', () => {
    expect(parseCreateBody('').ok).toBe(false)
    expect(parseCreateBody('{').ok).toBe(false)
    expect(parseCreateBody('[]').ok).toBe(false)
    expect(parseCreateBody('null').ok).toBe(false)
    expect(parseCreateBody(body({ hostName: 'Ann', pad: 'x'.repeat(MAX_CREATE_BODY_BYTES) })).ok).toBe(false)
  })
})

describe('finalRoomName', () => {
  it('validates a typed name and normalises it', () => {
    expect(finalRoomName(' A  b ', 'Ann')).toEqual({ ok: true, roomName: 'A b' })
    expect(finalRoomName('a\u0007b', 'Ann').ok).toBe(false)
  })
  it('uses the default for a blank name', () => {
    expect(finalRoomName('  ', 'Ann')).toEqual({ ok: true, roomName: "Ann's room" })
  })
  it("falls back to 'Room' when only the generated default is invalid", () => {
    expect(finalRoomName('', 'A\u0007b')).toEqual({ ok: true, roomName: LEGACY_ROOM_NAME })
  })
})

describe('acceptUpsert', () => {
  it('accepts a new code only below the cap, and known codes always', () => {
    expect(acceptUpsert(false, 0)).toBe(true)
    expect(acceptUpsert(false, DIRECTORY_MAX_ROWS - 1)).toBe(true)
    expect(acceptUpsert(false, DIRECTORY_MAX_ROWS)).toBe(false)
    expect(acceptUpsert(true, DIRECTORY_MAX_ROWS)).toBe(true)
  })
})

describe('normalizeStoredRoom', () => {
  const ctx = { now: 1000, rng: () => 0.5 }
  it('passes null/undefined through as null', () => {
    expect(normalizeStoredRoom(undefined)).toBeNull()
    expect(normalizeStoredRoom(null)).toBeNull()
  })
  it('fills a missing pause with null', () => {
    const { pause: _pause, ...legacy } = newRoom('ABCD', ctx, 'Old')
    expect(normalizeStoredRoom(legacy as Room)?.pause).toBeNull()
  })
  it('fills name and lobbyStartsAt for a room stored before they existed', () => {
    const { name: _name, lobbyStartsAt: _at, ...legacy } = newRoom('ABCD', ctx, 'Ignored')
    const room = normalizeStoredRoom(legacy as Room)
    expect(room?.name).toBe(LEGACY_ROOM_NAME)
    expect(room?.lobbyStartsAt).toBeNull()
    expect(room?.code).toBe('ABCD')
  })
  it('adds defaults to an old room and keeps a new one unchanged', () => {
    let current = newRoom('ABCD', ctx, 'Fun')
    current = step(current, { type: 'join', playerId: 'p1', name: 'Ann' }, ctx).room
    current = step(current, { type: 'agentJoin', playerId: 'a1', name: 'Claude' }, ctx).room
    current = { ...current, ready: ['a1'] }
    expect(normalizeStoredRoom(current)).toEqual(current)
    const { ready: _ready, ...noReady } = current
    const oldSeats = current.seats.map(({ isAgent: _a, lastSeenAt: _l, ...seat }) => seat)
    const old = normalizeStoredRoom({ ...noReady, seats: oldSeats } as unknown as Room)
    expect(old?.ready).toEqual([])
    expect(old?.seats.map((s) => [s.isAgent, s.lastSeenAt])).toEqual([[false, null], [false, null]])
  })
  it('keeps the stored values of a current room', () => {
    const room = { ...newRoom('ABCD', ctx, 'Fun'), lobbyStartsAt: 5000 }
    expect(normalizeStoredRoom(room)).toEqual(room)
  })
})

describe('directory helpers', () => {
  const summary = { code: 'ABCD', name: 'Fun', players: 2, maxPlayers: 10, hostName: 'Ann', startsAt: null as number | null }
  it('summaryKey changes with every visible field and is stable otherwise', () => {
    expect(summaryKey(summary)).toBe(summaryKey({ ...summary }))
    expect(summaryKey(summary)).not.toBe(summaryKey({ ...summary, players: 3 }))
    expect(summaryKey(summary)).not.toBe(summaryKey({ ...summary, name: 'Other' }))
    expect(summaryKey(null)).not.toBe(summaryKey(summary))
    expect(summaryKey(summary)).not.toBe(summaryKey({ ...summary, hostName: 'Bo' }))
  })
  it('summaryKey changes when a countdown starts or is cancelled, but not while it runs', () => {
    const counting = { ...summary, startsAt: 20_000 }
    expect(summaryKey(counting)).not.toBe(summaryKey(summary))
    expect(summaryKey(counting)).toBe(summaryKey({ ...counting }))
  })
  it('isRoomSummary accepts the new fields and summaries without them', () => {
    expect(isRoomSummary(summary)).toBe(true)
    expect(isRoomSummary({ ...summary, startsAt: 123 })).toBe(true)
    const { hostName: _h, startsAt: _s, ...old } = summary
    expect(isRoomSummary(old)).toBe(true)
    expect(isRoomSummary({ ...summary, hostName: 5 })).toBe(false)
    expect(isRoomSummary({ ...summary, hostName: 'x'.repeat(101) })).toBe(false)
    expect(isRoomSummary({ ...summary, startsAt: 'soon' })).toBe(false)
    expect(isRoomSummary({ ...summary, startsAt: Number.NaN })).toBe(false)
  })
  it('missingRoomColumnStatements adds only the columns an old table lacks', () => {
    const old = ['code', 'name', 'players', 'max_players', 'created_at', 'updated_at']
    expect(missingRoomColumnStatements(old)).toEqual([
      "ALTER TABLE rooms ADD COLUMN host_name TEXT NOT NULL DEFAULT ''",
      'ALTER TABLE rooms ADD COLUMN starts_at INTEGER',
    ])
    expect(missingRoomColumnStatements([...old, 'host_name'])).toEqual(['ALTER TABLE rooms ADD COLUMN starts_at INTEGER'])
    expect(missingRoomColumnStatements([...old, 'host_name', 'starts_at'])).toEqual([])
  })
  it('earliest picks the smaller time and ignores null', () => {
    expect(earliest(null, null)).toBeNull()
    expect(earliest(5, null)).toBe(5)
    expect(earliest(null, 7)).toBe(7)
    expect(earliest(9, 7)).toBe(7)
  })
  it('isRoomSummary accepts a well-formed summary only', () => {
    expect(isRoomSummary(summary)).toBe(true)
    expect(isRoomSummary(null)).toBe(false)
    expect(isRoomSummary({ ...summary, code: 'abcd' })).toBe(false)
    expect(isRoomSummary({ ...summary, name: '' })).toBe(false)
    expect(isRoomSummary({ ...summary, players: 1.5 })).toBe(false)
    expect(isRoomSummary({ ...summary, maxPlayers: '10' })).toBe(false)
  })
})

describe('create rate limit helpers', () => {
  it('uses the client IP as key and falls back to unknown', () => {
    expect(createLimitKey('203.0.113.7')).toBe('203.0.113.7')
    expect(createLimitKey(' 2001:db8::1 ')).toBe('2001:db8::1')
    expect(createLimitKey(null)).toBe('unknown')
    expect(createLimitKey('  ')).toBe('unknown')
  })

  it('builds the 429 body', () => {
    expect(createRateLimitedBody()).toEqual({ error: 'Too many rooms created, try again in a minute' })
  })
})

describe('checkCreateRate (sliding window per key)', () => {
  const T0 = 1_000_000

  it('allows CREATE_LIMIT creations, then refuses with a retry delay', () => {
    const hits = new Map<string, number[]>()
    for (let i = 0; i < CREATE_LIMIT; i++) {
      expect(checkCreateRate(hits, 'ip', T0 + i).allowed).toBe(true)
    }
    const refused = checkCreateRate(hits, 'ip', T0 + 1000)
    expect(refused.allowed).toBe(false)
    // The oldest hit (T0) leaves the window at T0 + 60 s, which is 59 s away.
    expect(refused.retryAfterSeconds).toBe(59)
  })

  it('does not record a refused attempt, so waiting works', () => {
    const hits = new Map<string, number[]>()
    for (let i = 0; i < CREATE_LIMIT; i++) checkCreateRate(hits, 'ip', T0)
    for (let i = 0; i < 100; i++) expect(checkCreateRate(hits, 'ip', T0 + 5000).allowed).toBe(false)
    expect(checkCreateRate(hits, 'ip', T0 + CREATE_WINDOW_MS + 1).allowed).toBe(true)
  })

  it('slides: old hits stop counting one by one', () => {
    const hits = new Map<string, number[]>()
    for (let i = 0; i < CREATE_LIMIT; i++) checkCreateRate(hits, 'ip', T0 + i * 1000)
    expect(checkCreateRate(hits, 'ip', T0 + 30_000).allowed).toBe(false)
    // After the first hit expired exactly one slot is free.
    expect(checkCreateRate(hits, 'ip', T0 + CREATE_WINDOW_MS + 1).allowed).toBe(true)
    expect(checkCreateRate(hits, 'ip', T0 + CREATE_WINDOW_MS + 2).allowed).toBe(false)
  })

  it('keeps separate budgets per key', () => {
    const hits = new Map<string, number[]>()
    for (let i = 0; i < CREATE_LIMIT; i++) checkCreateRate(hits, 'a', T0)
    expect(checkCreateRate(hits, 'a', T0).allowed).toBe(false)
    expect(checkCreateRate(hits, 'b', T0).allowed).toBe(true)
  })

  it('bounds the number of tracked keys', () => {
    const hits = new Map<string, number[]>()
    for (let i = 0; i < CREATE_MAX_KEYS + 50; i++) checkCreateRate(hits, `ip${i}`, T0)
    expect(hits.size).toBeLessThanOrEqual(CREATE_MAX_KEYS)
    // Expired keys are dropped first when the bound is reached.
    checkCreateRate(hits, 'late', T0 + CREATE_WINDOW_MS + 10)
    expect(hits.has('late')).toBe(true)
  })
})
