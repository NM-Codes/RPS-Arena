import { describe, expect, expectTypeOf, it } from 'vitest'
import type { RoomSummary } from '../types/game'
import { parseClientMessage } from './protocol'
import type { DirectoryMessage } from './protocol'

const valid = [
  { type: 'join', name: 'Najah' },
  { type: 'resume', playerId: 'p1', token: 't' },
  { type: 'start' },
  { type: 'addBot' },
  { type: 'removeBot', playerId: 'b1' },
  { type: 'submitMove', move: 'rock' },
  { type: 'next' },
  { type: 'pauseReveal' },
  { type: 'resumeReveal' },
  { type: 'playAgain' },
  { type: 'leave' },
  { type: 'sync' },
]

describe('parseClientMessage', () => {
  it.each(valid)('accepts $type', (msg) => {
    const full = { reqId: 1, ...msg }
    expect(parseClientMessage(full)).toEqual(full)
    expect(parseClientMessage(JSON.stringify(full))).toEqual(full)
  })

  it.each([null, undefined, 42, true, [], 'not json', '"str"', '[]', 'null', {}])(
    'rejects non-message %j',
    (raw) => {
      expect(parseClientMessage(raw)).toBeNull()
    },
  )

  it('rejects missing or non-integer reqId', () => {
    expect(parseClientMessage({ type: 'start' })).toBeNull()
    expect(parseClientMessage({ reqId: 1.5, type: 'start' })).toBeNull()
    expect(parseClientMessage({ reqId: '1', type: 'start' })).toBeNull()
    expect(parseClientMessage({ reqId: NaN, type: 'start' })).toBeNull()
  })

  it('rejects unknown type', () => {
    expect(parseClientMessage({ reqId: 1, type: 'nope' })).toBeNull()
  })

  it('rejects bad field values', () => {
    expect(parseClientMessage({ reqId: 1, type: 'submitMove', move: 'lizard' })).toBeNull()
    expect(parseClientMessage({ reqId: 1, type: 'join', name: 5 })).toBeNull()
    expect(parseClientMessage({ reqId: 1, type: 'resume', playerId: 'p' })).toBeNull()
    expect(parseClientMessage({ reqId: 1, type: 'removeBot' })).toBeNull()
  })

  it('rejects raw strings over 1 KB', () => {
    const big = JSON.stringify({ reqId: 1, type: 'join', name: 'x'.repeat(1100) })
    expect(parseClientMessage(big)).toBeNull()
  })

  it('does not throw on odd values', () => {
    expect(() => parseClientMessage(Symbol('x'))).not.toThrow()
    expect(() => parseClientMessage(Object.create(null))).not.toThrow()
    expect(() => parseClientMessage(new ArrayBuffer(4))).not.toThrow()
  })
})

describe('DirectoryMessage', () => {
  it('is the rooms frame of /ws/rooms', () => {
    const msg: DirectoryMessage = { type: 'rooms', rooms: [{ code: 'ABCD', name: 'Fun', players: 2, maxPlayers: 10, hostName: 'Ann', startsAt: null }] }
    expectTypeOf(msg.rooms).toEqualTypeOf<RoomSummary[]>()
    expect(JSON.parse(JSON.stringify(msg))).toEqual(msg)
  })
})
