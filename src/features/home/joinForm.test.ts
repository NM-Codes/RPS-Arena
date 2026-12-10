import { describe, expect, it } from 'vitest'
import { GAME_STARTED, INVALID_CODE, NAME_TAKEN, ROOM_FULL, ROOM_NOT_FOUND } from '../../shared/errors'
import { CONNECTION_ERROR } from '../../lib/gameClient'
import {
  displayRoomName,
  joinErrorPlacement,
  listJoinNameError,
  roomStatus,
  seatBar,
  seatLabel,
} from './joinForm'

describe('joinErrorPlacement', () => {
  it('puts room-level errors under the code field from the form', () => {
    for (const e of [ROOM_NOT_FOUND, ROOM_FULL, GAME_STARTED, INVALID_CODE]) {
      expect(joinErrorPlacement(e, 'form')).toBe('code')
    }
  })
  it('puts room-level errors next to the list from a list row', () => {
    expect(joinErrorPlacement(ROOM_FULL, 'list')).toBe('list')
    expect(joinErrorPlacement(GAME_STARTED, 'list')).toBe('list')
  })
  it('puts name errors under the name from either source', () => {
    expect(joinErrorPlacement(NAME_TAKEN, 'list')).toBe('name')
    expect(joinErrorPlacement('Name is required', 'form')).toBe('name')
  })
  it('shows connection problems where the attempt was made', () => {
    expect(joinErrorPlacement(CONNECTION_ERROR, 'form')).toBe('form')
    expect(joinErrorPlacement(CONNECTION_ERROR, 'list')).toBe('list')
  })
})

describe('listJoinNameError', () => {
  it('asks for a name before joining from the list', () => {
    expect(listJoinNameError('  ')).toBe('Name is required')
    expect(listJoinNameError('Najah')).toBe('')
  })
})

describe('displayRoomName', () => {
  it('falls back for blank names', () => {
    expect(displayRoomName('  ')).toBe('Unnamed room')
    expect(displayRoomName(' Friday ')).toBe('Friday')
  })
})

describe('roomStatus', () => {
  const base = { players: 2, maxPlayers: 10 }
  it('waits while no countdown runs', () => {
    expect(roomStatus({ ...base, startsAt: null }, 0)).toEqual({ kind: 'waiting', label: 'Waiting for players' })
  })
  it('counts down in whole seconds, rounded up', () => {
    expect(roomStatus({ ...base, startsAt: 10_000 }, 0).label).toBe('Starting in 10 s')
    expect(roomStatus({ ...base, startsAt: 10_000 }, 1)).toEqual({ kind: 'starting', label: 'Starting in 10 s' })
    expect(roomStatus({ ...base, startsAt: 10_000 }, 9_001).label).toBe('Starting in 1 s')
  })
  it('says starting now once the time has passed', () => {
    expect(roomStatus({ ...base, startsAt: 10_000 }, 12_000).label).toBe('Starting now')
  })
  it('reports a full room first', () => {
    expect(roomStatus({ players: 10, maxPlayers: 10, startsAt: 10_000 }, 0)).toEqual({ kind: 'full', label: 'Full' })
  })
})

describe('seatBar', () => {
  it('splits seats into taken and free', () => {
    expect(seatBar(3, 10)).toEqual({ taken: 3, free: 7 })
    expect(seatBar(10, 10)).toEqual({ taken: 10, free: 0 })
  })
  it('clamps odd data', () => {
    expect(seatBar(12, 10)).toEqual({ taken: 10, free: 0 })
    expect(seatBar(-1, 10)).toEqual({ taken: 0, free: 10 })
    expect(seatBar(0, 0)).toEqual({ taken: 0, free: 1 })
  })
  it('has a spoken label', () => {
    expect(seatLabel(3, 10)).toBe('3 of 10 seats taken')
  })
})
