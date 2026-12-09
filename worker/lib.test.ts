import { describe, expect, it } from 'vitest'
import { newRoom, nextDueAt, step } from '../src/shared/engine'
import {
  ghostSeatIds, isSameOrigin, isWebSocketUpgrade, MAX_FRAME_BYTES, parseRoute, randomToken, readFrame, safeEqual, toAction,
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
    let room = newRoom('ABCD', ctx)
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
