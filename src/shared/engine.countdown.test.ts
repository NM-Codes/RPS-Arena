import { describe, expect, it } from 'vitest'
import { LOBBY_COUNTDOWN_MS, LOBBY_GRACE_MS, MAX_PLAYERS } from './constants'
import { newRoom, nextDueAt, roomSummary, step, tick, viewFor, type Action, type Ctx, type Room } from './engine'

const ctx = (now: number): Ctx => ({ now, rng: () => 0.5 })

function run(room: Room, action: Action, now: number): Room {
  const res = step(room, action, ctx(now))
  expect(res.error).toBeUndefined()
  return res.room
}

const join = (room: Room, n: number, now: number) =>
  run(room, { type: 'join', playerId: `p${n}`, name: `P${n}` }, now)

const empty = () => newRoom('ABCD', ctx(0), 'Friday')

describe('lobby countdown', () => {
  it('does not run with one seat and starts at two', () => {
    let room = join(empty(), 1, 100)
    expect(room.lobbyStartsAt).toBeNull()
    room = join(room, 2, 200)
    expect(room.lobbyStartsAt).toBe(200 + LOBBY_COUNTDOWN_MS)
  })

  it('counts a bot as a seat', () => {
    let room = join(empty(), 1, 100)
    room = run(room, { type: 'addBot', by: 'p1' }, 300)
    expect(room.lobbyStartsAt).toBe(300 + LOBBY_COUNTDOWN_MS)
  })

  it('is not restarted by later joins', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = join(room, 3, 5000)
    expect(room.lobbyStartsAt).toBe(200 + LOBBY_COUNTDOWN_MS)
  })

  it('is cancelled below two seats and restarts at two', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'leave', playerId: 'p2' }, 1000)
    expect(room.lobbyStartsAt).toBeNull()
    expect(nextDueAt(room)).not.toBe(200 + LOBBY_COUNTDOWN_MS)
    room = join(room, 3, 2000)
    expect(room.lobbyStartsAt).toBe(2000 + LOBBY_COUNTDOWN_MS)
  })

  it('removing a bot below two seats cancels it', () => {
    let room = join(empty(), 1, 100)
    room = run(room, { type: 'addBot', by: 'p1' }, 200)
    room = run(room, { type: 'removeBot', by: 'p1', botId: 'bot-1' }, 300)
    expect(room.lobbyStartsAt).toBeNull()
  })

  it('nextDueAt includes the countdown', () => {
    const room = join(join(empty(), 1, 100), 2, 200)
    expect(nextDueAt(room)).toBe(200 + LOBBY_COUNTDOWN_MS)
  })

  it('tick does nothing before expiry and starts the game at expiry with humans and bots', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'addBot', by: 'p1' }, 250)
    const due = 200 + LOBBY_COUNTDOWN_MS
    const before = tick(room, ctx(due - 1))
    expect(before.phase).toBe('lobby')
    const started = tick(room, ctx(due))
    expect(started.phase).toBe('choosing')
    expect(started.round).toBe(1)
    expect(started.lobbyStartsAt).toBeNull()
    expect(started.modifiers.length).toBeGreaterThan(0)
    expect(started.seats.map((s) => s.id)).toEqual(['p1', 'p2', 'bot-1'])
    expect(Object.keys(started.botPlan)).toEqual(['bot-1'])
    expect(started.endsAt).toBe(due + 15000)
  })

  it('the 10th seat starts the game at once', () => {
    let room = empty()
    for (let n = 1; n < MAX_PLAYERS; n++) room = join(room, n, 100 + n)
    expect(room.phase).toBe('lobby')
    room = join(room, MAX_PLAYERS, 500)
    expect(room.phase).toBe('choosing')
    expect(room.lobbyStartsAt).toBeNull()
    expect(room.seats).toHaveLength(MAX_PLAYERS)
  })

  it('a bot taking the 10th seat starts the game too', () => {
    let room = join(join(empty(), 1, 100), 2, 150)
    for (let i = 0; i < MAX_PLAYERS - 2; i++) room = run(room, { type: 'addBot', by: 'p1' }, 200 + i)
    expect(room.phase).toBe('choosing')
  })

  it('the host can still start early and clears the countdown', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'start', by: 'p1' }, 300)
    expect(room.phase).toBe('choosing')
    expect(room.lobbyStartsAt).toBeNull()
  })

  it('playAgain with two or more seats starts a fresh countdown', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'start', by: 'p1' }, 300)
    room = { ...room, phase: 'finished', finishedAt: 400, endsAt: null }
    room = run(room, { type: 'playAgain', by: 'p1' }, 1000)
    expect(room.phase).toBe('lobby')
    expect(room.lobbyStartsAt).toBe(1000 + LOBBY_COUNTDOWN_MS)
  })

  it('the lobby grace removal below two seats cancels the countdown', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'disconnect', playerId: 'p2' }, 300)
    // The 30 s countdown normally ends before the 60 s grace; stretch it (as a stored room could) to reach the removal.
    room = { ...room, lobbyStartsAt: 300 + LOBBY_GRACE_MS + 10_000 }
    const after = tick(room, ctx(300 + LOBBY_GRACE_MS))
    expect(after.seats.map((s) => s.id)).toEqual(['p1'])
    expect(after.phase).toBe('lobby')
    expect(after.lobbyStartsAt).toBeNull()
  })

  it('a disconnected seat still counts, so the game starts at expiry while a human is connected', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'disconnect', playerId: 'p2' }, 300)
    expect(room.lobbyStartsAt).toBe(200 + LOBBY_COUNTDOWN_MS)
    expect(tick(room, ctx(200 + LOBBY_COUNTDOWN_MS)).phase).toBe('choosing')
  })

  it('never starts without a connected human: host leaving host+2 bots cancels', () => {
    let room = join(empty(), 1, 100)
    room = run(room, { type: 'addBot', by: 'p1' }, 200)
    room = run(room, { type: 'addBot', by: 'p1' }, 210)
    expect(room.lobbyStartsAt).not.toBeNull()
    room = run(room, { type: 'leave', playerId: 'p1' }, 300)
    expect(room.lobbyStartsAt).toBeNull()
    expect(tick(room, ctx(300 + LOBBY_COUNTDOWN_MS + 1)).phase).toBe('lobby')
  })

  it('host disconnect with one bot cancels; grace removal works; reconnect restarts the countdown', () => {
    let room = join(empty(), 1, 100)
    room = run(room, { type: 'addBot', by: 'p1' }, 200)
    expect(room.lobbyStartsAt).toBe(200 + LOBBY_COUNTDOWN_MS)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, 300)
    expect(room.lobbyStartsAt).toBeNull()
    expect(tick(room, ctx(200 + LOBBY_COUNTDOWN_MS + 1)).phase).toBe('lobby')
    expect(nextDueAt(room)).toBe(300 + LOBBY_GRACE_MS)
    const removed = tick(room, ctx(300 + LOBBY_GRACE_MS))
    expect(removed.seats.map((s) => s.id)).toEqual(['bot-1'])
    const back = run(room, { type: 'reconnect', playerId: 'p1' }, 5000)
    expect(back.lobbyStartsAt).toBe(5000 + LOBBY_COUNTDOWN_MS)
  })

  it('expiry with no connected human cancels instead of starting', () => {
    let room = join(empty(), 1, 100)
    room = run(room, { type: 'addBot', by: 'p1' }, 200)
    const stale = { ...room, lobbyStartsAt: 1000, seats: room.seats.map((s) => (s.isBot ? s : { ...s, connected: false, disconnectedAt: 900 })) }
    const after = tick(stale, ctx(1000))
    expect(after.phase).toBe('lobby')
    expect(after.lobbyStartsAt).toBeNull()
  })

  it('a ten-seat game ends with playAgain back to the lobby without auto-start', () => {
    let room = empty()
    for (let n = 1; n < MAX_PLAYERS; n++) room = join(room, n, 100 + n)
    room = join(room, MAX_PLAYERS, 500)
    expect(room.phase).toBe('choosing')
    room = { ...room, phase: 'finished', finishedAt: 600, endsAt: null }
    room = run(room, { type: 'playAgain', by: 'p1' }, 1000)
    expect(room.phase).toBe('lobby')
    expect(room.seats).toHaveLength(MAX_PLAYERS)
    expect(room.lobbyStartsAt).toBe(1000 + LOBBY_COUNTDOWN_MS)
    expect(tick(room, ctx(1001)).phase).toBe('lobby')
  })

  it('tick gives a stored lobby without lobbyStartsAt its countdown', () => {
    const room = { ...join(join(empty(), 1, 100), 2, 200), lobbyStartsAt: null }
    const after = tick(room, ctx(5000))
    expect(after.lobbyStartsAt).toBe(5000 + LOBBY_COUNTDOWN_MS)
    expect(nextDueAt(after)).toBe(5000 + LOBBY_COUNTDOWN_MS)
  })
})

describe('roomSummary', () => {
  it('summarises an open lobby', () => {
    const room = join(join(empty(), 1, 100), 2, 200)
    const summary = roomSummary(room)
    expect(summary).toMatchObject({ code: 'ABCD', name: 'Friday', players: 2, maxPlayers: MAX_PLAYERS })
    expect(summary?.startsAt).toBe(room.lobbyStartsAt)
  })

  it('names the host seat and carries the countdown end (null while waiting)', () => {
    const one = join(empty(), 1, 100)
    expect(roomSummary(one)).toMatchObject({ hostName: one.seats.find((s) => s.id === one.hostId)?.name, startsAt: null })
    const two = join(one, 2, 200)
    expect(typeof roomSummary(two)?.startsAt).toBe('number')
  })

  it('falls back to the first seat that has not left when the host seat is missing, and to empty', () => {
    const open = join(join(empty(), 1, 100), 2, 200)
    const left = { ...open, hostId: null, seats: open.seats.map((s, i) => (i === 0 ? { ...s, left: true } : s)) }
    expect(roomSummary(left)?.hostName).toBe(open.seats[1].name)
    const stale = { ...open, hostId: 'nobody' }
    expect(roomSummary(stale)?.hostName).toBe(open.seats[0].name)
    const onlyBots = { ...open, hostId: null, seats: open.seats.map((s) => ({ ...s, left: true })) }
    // all seats left: the room is not listed at all
    expect(roomSummary(onlyBots)).toBeNull()
  })

  it('returns null for a started, closed or full room', () => {
    const open = join(join(empty(), 1, 100), 2, 200)
    expect(roomSummary(run(open, { type: 'start', by: 'p1' }, 300))).toBeNull()
    expect(roomSummary({ ...open, closed: true })).toBeNull()
    const full = { ...open, seats: Array.from({ length: MAX_PLAYERS }, (_, i) => ({ ...open.seats[0], id: `s${i}` })) }
    expect(roomSummary(full)).toBeNull()
  })

  it('does not count left seats', () => {
    const open = join(join(empty(), 1, 100), 2, 200)
    const seats = [
      ...Array.from({ length: MAX_PLAYERS }, (_, i) => ({ ...open.seats[0], id: `s${i}`, left: i >= 8 })),
    ]
    expect(roomSummary({ ...open, seats })?.players).toBe(8)
  })

  it('is null for 0 players, only disconnected humans, or only bots', () => {
    expect(roomSummary(empty())).toBeNull()
    const open = join(join(empty(), 1, 100), 2, 200)
    const away = { ...open, seats: open.seats.map((x) => ({ ...x, connected: false, disconnectedAt: 300 })) }
    expect(roomSummary(away)).toBeNull()
    const bots = { ...open, seats: open.seats.map((x) => ({ ...x, isBot: true })) }
    expect(roomSummary(bots)).toBeNull()
  })

  it('is null when the only human has left', () => {
    const open = join(join(empty(), 1, 100), 2, 200)
    const gone = { ...open, seats: open.seats.map((x) => ({ ...x, left: true })) }
    expect(roomSummary(gone)).toBeNull()
  })
})

describe('viewFor countdown fields', () => {
  it('exposes the room name and lobbyStartsAt', () => {
    const room = join(join(empty(), 1, 100), 2, 200)
    const view = viewFor(room, 'p1')
    expect(view.roomName).toBe('Friday')
    expect(view.lobbyStartsAt).toBe(200 + LOBBY_COUNTDOWN_MS)
  })

  it('still never leaks moves while choosing', () => {
    let room = join(join(empty(), 1, 100), 2, 200)
    room = run(room, { type: 'start', by: 'p1' }, 300)
    room = run(room, { type: 'submitMove', by: 'p1', move: 'rock' }, 400)
    const json = JSON.stringify(viewFor(room, 'p2'))
    expect(json).not.toContain('"moves"')
    expect(json).not.toContain('botPlan')
    expect(viewFor(room, 'p2').myMove).toBeNull()
    expect(viewFor(room, 'p2').lobbyStartsAt).toBeNull()
  })
})
