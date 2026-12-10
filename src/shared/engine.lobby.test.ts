import { describe, expect, it } from 'vitest'
import { BOT_NAMES, EMPTY_ROOM_MS, MAX_PLAYERS } from './constants'
import { newRoom, step, type Action, type Ctx, type Room } from './engine'

const ctx = (now = 1000): Ctx => ({ now, rng: () => 0.5 })

function run(room: Room, action: Action, now = 1000): Room {
  const res = step(room, action, ctx(now))
  expect(res.error).toBeUndefined()
  return res.room
}

function lobby(...names: string[]): Room {
  let room = newRoom('ABCD', ctx(0), 'Test room')
  names.forEach((name, i) => {
    room = run(room, { type: 'join', playerId: `p${i + 1}`, name }, 100 + i)
  })
  return room
}

// The engine starts the game when the 10th seat is taken, so a full lobby is built by hand.
function fullLobby(): Room {
  const room = lobby(...Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => `P${i}`))
  return { ...room, seats: [...room.seats, { ...room.seats[0], id: 'p10', name: 'P10' }] }
}

describe('engine lobby', () => {
  it('newRoom starts as an empty lobby with a cleanup deadline', () => {
    const room = newRoom('ABCD', ctx(5), 'Test room')
    expect(room).toMatchObject({
      code: 'ABCD', name: 'Test room', lobbyStartsAt: null, phase: 'lobby', hostId: null, seats: [], round: 0, modifiers: [],
      moves: {}, botPlan: {}, history: [], endsAt: null, revealUntil: null,
      lastResult: null, winnerIds: [], emptySince: 5, finishedAt: null, cleanupAt: 5 + EMPTY_ROOM_MS, closed: false,
    })
  })

  it('first join becomes host', () => {
    const room = lobby('Ann')
    expect(room.hostId).toBe('p1')
    expect(room.seats[0]).toMatchObject({ name: 'Ann', isBot: false, connected: true, left: false, total: 0, joinedAt: 100, disconnectedAt: null })
    expect(room.cleanupAt).toBeNull()
  })

  it('second join appends and host stays', () => {
    const room = lobby('Ann', 'Bob')
    expect(room.seats.map((s) => s.id)).toEqual(['p1', 'p2'])
    expect(room.hostId).toBe('p1')
  })

  it('does not mutate the input room', () => {
    const room = lobby('Ann')
    const snapshot = JSON.stringify(room)
    step(room, { type: 'join', playerId: 'p2', name: 'Bob' }, ctx())
    expect(JSON.stringify(room)).toBe(snapshot)
  })

  it('rejects a name that matches case-insensitively', () => {
    const room = lobby('Ann')
    const res = step(room, { type: 'join', playerId: 'p2', name: '  aNN ' }, ctx())
    expect(res.error).toBe('Name already taken')
    expect(res.room).toBe(room)
  })

  it('rejects an invalid name with the validation error', () => {
    const room = lobby('Ann')
    expect(step(room, { type: 'join', playerId: 'p2', name: '   ' }, ctx()).error).toBe('Name is required')
  })

  it('rejects a join with an existing player id', () => {
    const room = lobby('Ann')
    expect(step(room, { type: 'join', playerId: 'p1', name: 'Other' }, ctx()).error).toBe('Already in the room')
  })

  it('rejects join when the room is full', () => {
    const room = fullLobby()
    expect(step(room, { type: 'join', playerId: 'x', name: 'Extra' }, ctx()).error).toBe('Room is full')
  })

  it('rejects join outside the lobby', () => {
    const room = { ...lobby('Ann'), phase: 'choosing' as const }
    expect(step(room, { type: 'join', playerId: 'p2', name: 'Bob' }, ctx()).error).toBe('Game already started')
  })

  it('addBot is host only and takes the next unused bot name', () => {
    const room = lobby('Ann', 'Bob')
    expect(step(room, { type: 'addBot', by: 'p2' }, ctx()).error).toBe('Only the host can do that')
    const one = run(room, { type: 'addBot', by: 'p1' })
    const two = run(one, { type: 'addBot', by: 'p1' })
    const bots = two.seats.filter((s) => s.isBot)
    expect(bots.map((b) => b.name)).toEqual([BOT_NAMES[0], BOT_NAMES[1]])
    expect(new Set(bots.map((b) => b.id)).size).toBe(2)
    expect(bots[0]).toMatchObject({ connected: true, left: false, joinedAt: 1000 })
  })

  it('addBot skips names already used by a human', () => {
    const room = run(lobby(BOT_NAMES[0].toUpperCase()), { type: 'addBot', by: 'p1' })
    expect(room.seats[1].name).toBe(BOT_NAMES[1])
  })

  it('addBot fails at 10 seats and when names run out', () => {
    const full = fullLobby()
    expect(step(full, { type: 'addBot', by: 'p1' }, ctx()).error).toBe('Room is full')
    let room = lobby('Ann')
    for (let i = 0; i < BOT_NAMES.length; i++) room = run(room, { type: 'addBot', by: 'p1' })
    expect(step(room, { type: 'addBot', by: 'p1' }, ctx()).error).toBe('No more bot names available')
  })

  it('addBot fails outside the lobby', () => {
    const room = { ...lobby('Ann'), phase: 'choosing' as const }
    expect(step(room, { type: 'addBot', by: 'p1' }, ctx()).error).toBe('Game already started')
  })

  it('removeBot is host only and removes only bots', () => {
    const room = run(lobby('Ann', 'Bob'), { type: 'addBot', by: 'p1' })
    const botId = room.seats[2].id
    expect(step(room, { type: 'removeBot', by: 'p2', botId }, ctx()).error).toBe('Only the host can do that')
    expect(step(room, { type: 'removeBot', by: 'p1', botId: 'p2' }, ctx()).error).toBe('Bot not found')
    const after = run(room, { type: 'removeBot', by: 'p1', botId })
    expect(after.seats.map((s) => s.id)).toEqual(['p1', 'p2'])
  })

  it('start requires the host', () => {
    const room = lobby('Ann', 'Bob')
    expect(step(room, { type: 'start', by: 'p2' }, ctx()).error).toBe('Only the host can do that')
  })

  it('start errors with one human alone', () => {
    expect(step(lobby('Ann'), { type: 'start', by: 'p1' }, ctx()).error).toBe('At least 2 players are needed')
  })

  it('start errors outside the lobby', () => {
    const room = { ...lobby('Ann', 'Bob'), phase: 'choosing' as const }
    expect(step(room, { type: 'start', by: 'p1' }, ctx()).error).toBe('Game already started')
  })

  it('start passes validation with one human plus one bot', () => {
    const room = run(lobby('Ann'), { type: 'addBot', by: 'p1' })
    expect(step(room, { type: 'start', by: 'p1' }, ctx()).error).toBeUndefined()
  })

  it('lobby disconnect marks the seat disconnected', () => {
    const room = run(lobby('Ann', 'Bob'), { type: 'disconnect', playerId: 'p2' }, 5000)
    expect(room.seats[1]).toMatchObject({ connected: false, disconnectedAt: 5000 })
  })

  it('lobby leave removes the seat immediately', () => {
    const room = run(lobby('Ann', 'Bob'), { type: 'leave', playerId: 'p2' })
    expect(room.seats.map((s) => s.id)).toEqual(['p1'])
  })

  it('host leaving hands hostId to the earliest connected human', () => {
    let room = lobby('Ann', 'Bob', 'Cy')
    room = run(room, { type: 'disconnect', playerId: 'p2' })
    room = run(room, { type: 'leave', playerId: 'p1' })
    expect(room.hostId).toBe('p3')
  })

  it('host disconnecting in the lobby keeps the role (spec: held by the creator)', () => {
    let room = lobby('Ann', 'Bob')
    room = run(room, { type: 'disconnect', playerId: 'p1' })
    expect(room.hostId).toBe('p1')
    expect(step(room, { type: 'addBot', by: 'p2' }, ctx()).error).toBe('Only the host can do that')
    room = run(room, { type: 'disconnect', playerId: 'p2' }, 9000)
    expect(room.hostId).toBe('p1')
    expect(room.cleanupAt).toBe(9000 + EMPTY_ROOM_MS)
  })

  it('host leaving the lobby while nobody else is connected leaves hostId null until a human connects', () => {
    let room = lobby('Ann', 'Bob')
    room = run(room, { type: 'disconnect', playerId: 'p2' })
    room = run(room, { type: 'leave', playerId: 'p1' })
    expect(room.hostId).toBeNull()
    room = run(room, { type: 'reconnect', playerId: 'p2' })
    expect(room.hostId).toBe('p2')
  })

  it('bots are never host', () => {
    let room = run(lobby('Ann'), { type: 'addBot', by: 'p1' })
    room = run(room, { type: 'leave', playerId: 'p1' })
    expect(room.hostId).toBeNull()
  })

  it('reconnect restores the seat and the host keeps the role', () => {
    let room = run(lobby('Ann'), { type: 'disconnect', playerId: 'p1' }, 2000)
    expect(room.hostId).toBe('p1')
    room = run(room, { type: 'reconnect', playerId: 'p1' }, 3000)
    expect(room.seats[0]).toMatchObject({ connected: true, disconnectedAt: null })
    expect(room.hostId).toBe('p1')
    expect(room.cleanupAt).toBeNull()
  })

  it('a host who reloads (disconnect then reconnect) is still the host', () => {
    let room = lobby('Ann', 'Bob')
    room = run(room, { type: 'disconnect', playerId: 'p1' })
    room = run(room, { type: 'reconnect', playerId: 'p1' })
    expect(room.hostId).toBe('p1')
    expect(step(room, { type: 'addBot', by: 'p1' }, ctx()).error).toBeUndefined()
  })

  it('reconnect with an unknown id errors', () => {
    const room = lobby('Ann')
    const res = step(room, { type: 'reconnect', playerId: 'nope' }, ctx())
    expect(res.error).toBeDefined()
    expect(res.room).toBe(room)
  })
})
