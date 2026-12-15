import { describe, expect, it } from 'vitest'
import { MAX_PLAYERS } from './constants'
import { newRoom, roomSummary, step, tick, viewFor, type Action, type Ctx, type Room } from './engine'

const ctx = (now = 1000): Ctx => ({ now, rng: () => 0.5 })

function run(room: Room, action: Action, now = 1000): Room {
  const res = step(room, action, ctx(now))
  expect(res.error).toBeUndefined()
  return res.room
}

const empty = (): Room => newRoom('ABCD', ctx(0), 'Test room')

describe('engine agent seats', () => {
  it('agentJoin adds a seat with isAgent true, isBot false, connected true, lastSeenAt = now', () => {
    const room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Claude' }, 500)
    expect(room.seats[0]).toMatchObject({
      id: 'a1', name: 'Claude', isAgent: true, isBot: false, connected: true, left: false, lastSeenAt: 500,
    })
  })

  it('human seats get isAgent false and lastSeenAt null', () => {
    const room = run(empty(), { type: 'join', playerId: 'p1', name: 'Ann' })
    expect(room.seats[0]).toMatchObject({ isAgent: false, lastSeenAt: null })
    expect(room.ready).toEqual([])
  })

  it('agentJoin rejects a name equal case-insensitively to a human or agent seat with NAME_TAKEN', () => {
    let room = run(empty(), { type: 'join', playerId: 'p1', name: 'Ann' })
    room = run(room, { type: 'agentJoin', playerId: 'a1', name: 'Bot9' })
    expect(step(room, { type: 'agentJoin', playerId: 'a2', name: ' aNN ' }, ctx()).error).toBe('Name already taken')
    expect(step(room, { type: 'agentJoin', playerId: 'a2', name: 'BOT9' }, ctx()).error).toBe('Name already taken')
  })

  it('agentJoin fails with GAME_STARTED after the game began and ROOM_FULL at 10 seats', () => {
    let room = run(empty(), { type: 'join', playerId: 'p1', name: 'Ann' })
    room = run(room, { type: 'addBot', by: 'p1' })
    const started = run(room, { type: 'start', by: 'p1' })
    expect(step(started, { type: 'agentJoin', playerId: 'a1', name: 'Zed' }, ctx()).error).toBe('Game already started')
    const full: Room = {
      ...room,
      seats: Array.from({ length: MAX_PLAYERS }, (_, i) => ({ ...room.seats[0], id: `s${i}`, name: `S${i}` })),
    }
    expect(step(full, { type: 'agentJoin', playerId: 'a1', name: 'Zed' }, ctx()).error).toBe('Room is full')
  })

  it('an agent never becomes host: first human stays host, and when the host seat is removed the next human is chosen, never an agent', () => {
    let room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' }, 100)
    expect(room.hostId).toBeNull()
    room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 200)
    room = run(room, { type: 'join', playerId: 'p2', name: 'Bob' }, 300)
    expect(room.hostId).toBe('p1')
    room = run(room, { type: 'leave', playerId: 'p1' }, 400)
    expect(room.hostId).toBe('p2')
    room = run(room, { type: 'leave', playerId: 'p2' }, 500)
    expect(room.hostId).toBeNull()
  })

  it('agent-only room has hostId null', () => {
    const room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' })
    expect(room.hostId).toBeNull()
  })

  it('one agent plus one bot starts the lobby countdown; one agent alone does not', () => {
    const alone = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' })
    expect(alone.lobbyStartsAt).toBeNull()
    const second = run(alone, { type: 'agentJoin', playerId: 'a2', name: 'Other' })
    expect(second.lobbyStartsAt).not.toBeNull()
    const withBot: Room = {
      ...alone,
      seats: [...alone.seats, { ...alone.seats[0], id: 'bot-1', name: 'Botty', isBot: true, isAgent: false, lastSeenAt: null }],
    }
    expect(tick(withBot, ctx(2000)).lobbyStartsAt).not.toBeNull()
  })

  it('a room of 10 agents starts at once', () => {
    let room = empty()
    for (let i = 0; i < MAX_PLAYERS; i++) room = run(room, { type: 'agentJoin', playerId: `a${i}`, name: `A${i}` })
    expect(room.phase).toBe('choosing')
    expect(room.round).toBe(1)
  })

  it('roomSummary lists an agent-only lobby', () => {
    const room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' })
    expect(roomSummary(room)).toMatchObject({ code: 'ABCD', players: 1, hostName: 'Agent' })
  })

  it('viewFor exposes isAgent', () => {
    let room = run(empty(), { type: 'join', playerId: 'p1', name: 'Ann' })
    room = run(room, { type: 'agentJoin', playerId: 'a1', name: 'Agent' })
    expect(viewFor(room, 'p1').players.map((p) => p.isAgent)).toEqual([false, true])
  })
})
