import { describe, expect, it } from 'vitest'
import { MAX_PLAYERS } from './constants'
import { newRoom, step, type Ctx, type Room } from './engine'
import {
  GAME_STARTED, INVALID_CODE, MOCK_INVALID_CODE, NAME_TAKEN, ROOM_FULL, ROOM_NOT_FOUND, joinErrorField,
} from './errors'
import { validateName } from './validation'

const ctx: Ctx = { now: 1000, rng: () => 0.5 }

function withPlayers(n: number): Room {
  let room = newRoom('ABCD', ctx, 'Test room')
  for (let i = 0; i < n; i++) {
    const res = step(room, { type: 'join', playerId: `p${i}`, name: `Player${i}` }, ctx)
    room = res.room
  }
  return room
}

describe('joinErrorField', () => {
  it('sends room-level errors to the code field', () => {
    for (const e of [ROOM_NOT_FOUND, ROOM_FULL, GAME_STARTED, INVALID_CODE, MOCK_INVALID_CODE]) {
      expect(joinErrorField(e)).toBe('code')
    }
  })

  it('keeps name and connection errors on the name field', () => {
    for (const e of [NAME_TAKEN, 'Name is required', 'Connection problem, try again', 'Connection lost', 'whatever']) {
      expect(joinErrorField(e)).toBe('name')
    }
    expect(joinErrorField((validateName('x'.repeat(50)) as { error: string }).error)).toBe('name')
    expect(joinErrorField((validateName('  ') as { error: string }).error)).toBe('name')
  })

  it('classifies every error the engine returns for a join', () => {
    const full = withPlayers(MAX_PLAYERS)
    const started = step(withPlayers(2), { type: 'start', by: 'p0' }, ctx).room
    const join = (room: Room, name: string) => step(room, { type: 'join', playerId: 'new', name }, ctx).error
    expect(joinErrorField(join(full, 'Extra')!)).toBe('code')
    expect(joinErrorField(join(started, 'Extra')!)).toBe('code')
    expect(join(withPlayers(1), 'player0')).toBe(NAME_TAKEN)
    expect(joinErrorField(join(withPlayers(1), 'player0')!)).toBe('name')
  })
})
