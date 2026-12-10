import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOT_STRATEGIES } from './bots'
import {
  BOT_MAX_DELAY_MS, BOT_MIN_DELAY_MS, EMPTY_ROOM_MS, FINISHED_ROOM_MS, LOBBY_COUNTDOWN_MS, LOBBY_GRACE_MS, REVEAL_MS, ROUND_MS,
} from './constants'
import { newRoom, nextDueAt, step, tick, type Action, type Ctx, type Room } from './engine'
import { drawModifiers, TOTAL_ROUNDS } from './modifiers'
import { scoreRound } from './scoring'
import { MOVES, type Move } from '../types/game'

// Tiny deterministic LCG so tests never depend on Math.random for engine choices.
function lcg(seed = 1): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const rng = lcg(42)
const ctx = (now: number, r: () => number = rng): Ctx => ({ now, rng: r })

function run(room: Room, action: Action, now: number): Room {
  const res = step(room, action, ctx(now))
  expect(res.error).toBeUndefined()
  return res.room
}

function err(room: Room, action: Action, now: number): string | undefined {
  const res = step(room, action, ctx(now))
  expect(res.room).toBe(room)
  return res.error
}

const START = 10_000

/** Lobby with `humans` humans (p1..pN, p1 host) and `bots` bots, started at START. */
function game(humans: number, bots = 0): Room {
  let room = newRoom('ABCD', ctx(0), 'Test room')
  for (let i = 1; i <= humans; i++) room = run(room, { type: 'join', playerId: `p${i}`, name: `P${i}` }, 100 + i)
  for (let i = 0; i < bots; i++) room = run(room, { type: 'addBot', by: 'p1' }, 200 + i)
  return run(room, { type: 'start', by: 'p1' }, START)
}

const submit = (room: Room, by: string, move: Move, now: number) => run(room, { type: 'submitMove', by, move }, now)

/** Ticks at every due time up to and including `until`, like a Durable Object alarm would. */
function runUntil(room: Room, until: number, onTick?: (r: Room) => void): Room {
  let r = room
  for (let due = nextDueAt(r); due !== null && due <= until; due = nextDueAt(r)) {
    r = tick(r, ctx(due))
    onTick?.(r)
  }
  return r
}

const seat = (room: Room, id: string) => room.seats.find((s) => s.id === id)!
const bots = (room: Room) => room.seats.filter((s) => s.isBot)

afterEach(() => vi.restoreAllMocks())

describe('engine start', () => {
  it('draws modifiers with rng, opens round 1 and resets totals', () => {
    let room = newRoom('ABCD', ctx(0), 'Test room')
    room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    room = run(room, { type: 'join', playerId: 'p2', name: 'Bob' }, 2)
    room = { ...room, seats: room.seats.map((s) => ({ ...s, total: 5 })) }
    const res = step(room, { type: 'start', by: 'p1' }, ctx(START, lcg(7)))
    expect(res.error).toBeUndefined()
    expect(res.room.modifiers).toEqual(drawModifiers(lcg(7)))
    expect(res.room.modifiers).toHaveLength(TOTAL_ROUNDS)
    expect(res.room).toMatchObject({
      phase: 'choosing', round: 1, moves: {}, botPlan: {}, endsAt: START + ROUND_MS,
      revealUntil: null, lastResult: null, history: [],
    })
    expect(res.room.seats.map((s) => s.total)).toEqual([0, 0])
  })

  it('schedules each bot lock at round start with a strategy from BOT_STRATEGIES', () => {
    const spies = BOT_STRATEGIES.map((entry) => vi.spyOn(entry, 'pick'))
    let room = newRoom('ABCD', ctx(0), 'Test room')
    room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    room = run(room, { type: 'addBot', by: 'p1' }, 2)
    room = run(room, { type: 'addBot', by: 'p1' }, 3)

    const low = step(room, { type: 'start', by: 'p1' }, ctx(START, () => 0)).room
    for (const bot of bots(low)) {
      expect(low.botPlan[bot.id].at).toBe(START + BOT_MIN_DELAY_MS)
      expect(MOVES).toContain(low.botPlan[bot.id].move)
    }
    expect(spies[0]).toHaveBeenCalledTimes(2)
    expect(spies[0]).toHaveBeenCalledWith([], low.modifiers[0])
    // A bot lock is not visible before it is due.
    expect(low.moves).toEqual({})

    const high = step(room, { type: 'start', by: 'p1' }, ctx(START, () => 0.999)).room
    expect(spies[BOT_STRATEGIES.length - 1]).toHaveBeenCalledTimes(2)
    for (const bot of bots(high)) {
      const at = high.botPlan[bot.id].at
      expect(at).toBeGreaterThan(START + BOT_MIN_DELAY_MS)
      expect(at).toBeLessThanOrEqual(START + BOT_MAX_DELAY_MS)
    }
  })

  it('bot lock times always fall in [BOT_MIN_DELAY_MS, BOT_MAX_DELAY_MS]', () => {
    const room = game(1, 8)
    for (const bot of bots(room)) {
      const delay = room.botPlan[bot.id].at - START
      expect(delay).toBeGreaterThanOrEqual(BOT_MIN_DELAY_MS)
      expect(delay).toBeLessThanOrEqual(BOT_MAX_DELAY_MS)
    }
  })
})

describe('engine submitMove', () => {
  it('locks once and rejects a second lock', () => {
    let room = game(3)
    room = submit(room, 'p1', 'rock', START + 1)
    expect(room.moves).toEqual({ p1: 'rock' })
    expect(room.phase).toBe('choosing')
    expect(err(room, { type: 'submitMove', by: 'p1', move: 'paper' }, START + 2)).toBe('Move already locked in')
  })

  it('rejects moves at or after endsAt', () => {
    const room = game(3)
    expect(err(room, { type: 'submitMove', by: 'p1', move: 'rock' }, START + ROUND_MS)).toBe('Time is up')
  })

  it('rejects moves outside choosing and from unknown, bot or left seats', () => {
    let lobby = newRoom('ABCD', ctx(0), 'Test room')
    lobby = run(lobby, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    expect(err(lobby, { type: 'submitMove', by: 'p1', move: 'rock' }, 2)).toBe('Not accepting moves right now')

    let room = game(3, 1)
    expect(err(room, { type: 'submitMove', by: 'nope', move: 'rock' }, START + 1)).toBe('Not accepting moves right now')
    expect(err(room, { type: 'submitMove', by: bots(room)[0].id, move: 'rock' }, START + 1)).toBe('Not accepting moves right now')
    room = run(room, { type: 'leave', playerId: 'p3' }, START + 1)
    expect(err(room, { type: 'submitMove', by: 'p3', move: 'rock' }, START + 2)).toBe('Not accepting moves right now')
  })

  it('does not mutate the input room', () => {
    const room = game(2, 1)
    const snapshot = JSON.stringify(room)
    step(room, { type: 'submitMove', by: 'p1', move: 'rock' }, ctx(START + 1))
    step(room, { type: 'leave', playerId: 'p2' }, ctx(START + 1))
    tick(room, ctx(START + ROUND_MS))
    expect(JSON.stringify(room)).toBe(snapshot)
  })
})

describe('engine reveal', () => {
  it('reveals early when every connected human has locked (no bots)', () => {
    let room = game(2)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'paper', START + 2)
    expect(room.phase).toBe('reveal')
    expect(room.endsAt).toBeNull()
    expect(room.revealUntil).toBe(START + 2 + REVEAL_MS)
  })

  it('waits for pending bots, then reveals when the last bot locks', () => {
    let room = game(2, 1)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'paper', START + 2)
    expect(room.phase).toBe('choosing')
    const botId = bots(room)[0].id
    const at = room.botPlan[botId].at
    expect(nextDueAt(room)).toBe(at)
    room = tick(room, ctx(at))
    expect(room.phase).toBe('reveal')
    expect(room.lastResult!.moves[botId]).not.toBeNull()
    expect(room.revealUntil).toBe(at + REVEAL_MS)
    expect(room.botPlan).toEqual({})
  })

  it('reveals at endsAt otherwise; a human who never locked scores 0 and is in no b or n', () => {
    let room = game(3)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'scissors', START + 2)
    expect(nextDueAt(room)).toBe(START + ROUND_MS)
    expect(tick(room, ctx(START + ROUND_MS - 1)).phase).toBe('choosing')
    room = tick(room, ctx(START + ROUND_MS))
    expect(room.phase).toBe('reveal')
    const result = room.lastResult!
    const modifier = room.modifiers[0]
    expect(result).toMatchObject({ round: 1, modifier, counts: { rock: 1, paper: 0, scissors: 1 } })
    expect(result.moves).toEqual({ p1: 'rock', p2: 'scissors', p3: null })
    expect(result.points).toEqual(scoreRound(result.moves, modifier))
    expect(result.points.p3).toBe(0)
    // p1 rock beats one scissors, alone on rock: b/n = 1/1 (p3 counts for nobody).
    expect(result.points.p1).toBe(1 + (modifier.move === 'rock' ? modifier.value : 0))
  })

  it('reveal updates totals, history, lastResult and revealUntil', () => {
    let room = game(2)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'scissors', START + 2)
    const points = room.lastResult!.points
    expect(room.history).toEqual([room.lastResult])
    expect(seat(room, 'p1').total).toBe(points.p1)
    expect(seat(room, 'p2').total).toBe(points.p2)
    expect(room.revealUntil).toBe(START + 2 + REVEAL_MS)
    expect(nextDueAt(room)).toBe(START + 2 + REVEAL_MS)
  })
})

describe('engine next and finish', () => {
  function revealRound(room: Room, now: number, m1: Move = 'rock', m2: Move = 'scissors'): Room {
    return submit(submit(room, 'p1', m1, now), 'p2', m2, now)
  }

  it('next from any seat opens the next round; a second next is a no-op', () => {
    let room = revealRound(game(2), START + 1)
    room = run(room, { type: 'next', by: 'p2' }, START + 100)
    expect(room).toMatchObject({
      phase: 'choosing', round: 2, moves: {}, endsAt: START + 100 + ROUND_MS, revealUntil: null, lastResult: null,
    })
    const again = step(room, { type: 'next', by: 'p1' }, ctx(START + 101))
    expect(again.error).toBeUndefined()
    expect(again.room).toBe(room)
  })

  it('next outside reveal is a silent no-op', () => {
    const room = game(2)
    const res = step(room, { type: 'next', by: 'p1' }, ctx(START + 1))
    expect(res).toEqual({ room })
    expect(res.room).toBe(room)
  })

  it('reveal auto-advances at revealUntil via tick', () => {
    let room = revealRound(game(2), START + 1)
    room = tick(room, ctx(START + 1 + REVEAL_MS))
    expect(room).toMatchObject({ phase: 'choosing', round: 2, endsAt: START + 1 + REVEAL_MS + ROUND_MS })
  })

  it('after round 10 enters finished with the winner', () => {
    let room = game(2)
    let now = START
    for (let r = 1; r <= TOTAL_ROUNDS; r++) {
      expect(room.round).toBe(r)
      room = revealRound(room, (now += 10))
      room = run(room, { type: 'next', by: 'p1' }, (now += 10))
    }
    expect(room).toMatchObject({
      phase: 'finished', endsAt: null, revealUntil: null, lastResult: null, winnerIds: ['p1'], finishedAt: now,
    })
    expect(room.history).toHaveLength(TOTAL_ROUNDS)
    expect(step(room, { type: 'next', by: 'p1' }, ctx(now + 1)).room).toBe(room)
  })

  it('ties share the win', () => {
    let room = game(2)
    let now = START
    for (let r = 1; r <= TOTAL_ROUNDS; r++) {
      room = revealRound(room, (now += 10), 'paper', 'paper')
      room = run(room, { type: 'next', by: 'p2' }, (now += 10))
    }
    expect(room.winnerIds).toEqual(['p1', 'p2'])
  })
})

describe('engine tick', () => {
  it('applies several due events in one call (bot lock and round end)', () => {
    const room = game(2, 1)
    const botId = bots(room)[0].id
    const after = tick(room, ctx(START + ROUND_MS))
    expect(after.phase).toBe('reveal')
    expect(after.history).toHaveLength(1)
    expect(after.lastResult!.moves).toMatchObject({ p1: null, p2: null })
    expect(after.lastResult!.moves[botId]).toBe(room.botPlan[botId].move)
  })

  it('a late tick reveals exactly once', () => {
    const room = game(2, 2)
    const late = START + 10 * 60_000
    const after = tick(room, ctx(late))
    expect(after).toMatchObject({ phase: 'reveal', round: 1, revealUntil: late + REVEAL_MS })
    expect(after.history).toHaveLength(1)
    const totals = after.seats.map((s) => s.total)
    expect(totals).toEqual(after.seats.map((s) => after.lastResult!.points[s.id]))
    const again = tick(after, ctx(late))
    expect(again).toEqual(after)
  })

  it('tick with nothing due returns the room unchanged', () => {
    const room = game(2)
    expect(tick(room, ctx(START + 1))).toBe(room)
  })

  it('nextDueAt is the earliest pending time', () => {
    const withBots = game(2, 2)
    const ats = Object.values(withBots.botPlan).map((p) => p.at)
    expect(nextDueAt(withBots)).toBe(Math.min(...ats))
    expect(nextDueAt(game(2))).toBe(START + ROUND_MS)
    let lobby = newRoom('ABCD', ctx(0), 'Test room')
    lobby = run(lobby, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    expect(nextDueAt(lobby)).toBeNull()
  })

  it('the room stays JSON-only', () => {
    let room = game(2, 2)
    room = runUntil(room, START + 3 * 60_000)
    expect(JSON.parse(JSON.stringify(room))).toEqual(room)
  })
})

describe('engine disconnect and leave mid-game', () => {
  it('a disconnected human does not block early reveal and scores 0', () => {
    let room = game(3)
    room = run(room, { type: 'disconnect', playerId: 'p3' }, START + 1)
    expect(seat(room, 'p3')).toMatchObject({ connected: false, disconnectedAt: START + 1 })
    room = submit(room, 'p1', 'rock', START + 2)
    room = submit(room, 'p2', 'paper', START + 3)
    expect(room.phase).toBe('reveal')
    expect(room.lastResult!.moves.p3).toBeNull()
    expect(room.lastResult!.points.p3).toBe(0)
  })

  it('a disconnect can itself trigger the early reveal', () => {
    let room = game(3)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'paper', START + 2)
    room = run(room, { type: 'disconnect', playerId: 'p3' }, START + 3)
    expect(room.phase).toBe('reveal')
    expect(room.revealUntil).toBe(START + 3 + REVEAL_MS)
  })

  it('a human who locked and then disconnected keeps the move', () => {
    let room = game(3)
    room = submit(room, 'p1', 'rock', START + 1)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, START + 2)
    expect(room.hostId).toBe('p1') // a mid-game disconnect keeps the host role
    room = submit(room, 'p2', 'scissors', START + 3)
    room = submit(room, 'p3', 'scissors', START + 4)
    expect(room.phase).toBe('reveal')
    expect(room.lastResult!.moves.p1).toBe('rock')
  })

  it('reconnect mid-game restores the seat', () => {
    let room = game(3)
    room = run(room, { type: 'disconnect', playerId: 'p2' }, START + 1)
    room = run(room, { type: 'reconnect', playerId: 'p2' }, START + 2)
    expect(seat(room, 'p2')).toMatchObject({ connected: true, disconnectedAt: null })
    room = submit(room, 'p2', 'rock', START + 3)
    expect(room.moves.p2).toBe('rock')
  })

  it('leave keeps the seat as left, scores 0 every remaining round and cannot reconnect', () => {
    let room = game(3)
    room = run(room, { type: 'leave', playerId: 'p1' }, START + 1)
    expect(seat(room, 'p1')).toMatchObject({ left: true, connected: false })
    expect(room.seats).toHaveLength(3)
    expect(room.hostId).toBe('p2')
    expect(err(room, { type: 'reconnect', playerId: 'p1' }, START + 2)).toBe('Player not in the room')
    let now = START + 2
    while (room.phase !== 'finished') {
      room = submit(room, 'p2', 'rock', (now += 10))
      room = submit(room, 'p3', 'scissors', now)
      room = run(room, { type: 'next', by: 'p2' }, (now += 10))
    }
    expect(room.history.every((r) => r.moves.p1 === null && r.points.p1 === 0)).toBe(true)
    expect(seat(room, 'p1').total).toBe(0)
    expect(room.winnerIds).toEqual(['p2'])
  })

  it('a leave can trigger the early reveal and a locked move still counts', () => {
    let room = game(3)
    room = submit(room, 'p1', 'rock', START + 1)
    room = run(room, { type: 'leave', playerId: 'p1' }, START + 2)
    room = submit(room, 'p2', 'scissors', START + 3)
    expect(room.phase).toBe('choosing')
    room = run(room, { type: 'leave', playerId: 'p3' }, START + 4)
    expect(room.phase).toBe('reveal')
    expect(room.lastResult!.moves).toEqual({ p1: 'rock', p2: 'scissors', p3: null })
  })

  it('a room with only bots connected still reveals by timer and finishes', () => {
    let room = game(1, 2)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, START + 1)
    expect(room.hostId).toBe('p1')
    room = runUntil(room, START + 20 * 60_000)
    expect(room.phase).toBe('finished')
    expect(room.hostId).toBeNull() // finished with the host disconnected and no human to take over
    expect(room.history).toHaveLength(TOTAL_ROUNDS)
    expect(room.history.every((r) => r.moves.p1 === null)).toBe(true)
    expect(room.winnerIds.length).toBeGreaterThan(0)
  })
})

describe('engine host role in a started game', () => {
  it('a host disconnect during choosing and reveal keeps the role; reconnect resumes it', () => {
    let room = game(3)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, START + 1)
    expect(room.hostId).toBe('p1')
    room = submit(room, 'p2', 'rock', START + 2)
    room = submit(room, 'p3', 'paper', START + 3)
    expect(room.phase).toBe('reveal')
    expect(room.hostId).toBe('p1')
    room = run(room, { type: 'reconnect', playerId: 'p1' }, START + 4)
    expect(room.hostId).toBe('p1')
  })

  it('the game finishing while the host is disconnected hands over to the longest-seated connected human', () => {
    let room = game(3)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, START + 1)
    room = runUntil(room, START + 20 * 60_000)
    expect(room.phase).toBe('finished')
    expect(room.hostId).toBe('p2')
    room = run(room, { type: 'reconnect', playerId: 'p1' }, START + 20 * 60_000 + 1)
    expect(room.hostId).toBe('p2')
    expect(err(room, { type: 'playAgain', by: 'p1' }, START + 20 * 60_000 + 2)).toBe('Only the host can do that')
    expect(run(room, { type: 'playAgain', by: 'p2' }, START + 20 * 60_000 + 2).phase).toBe('lobby')
  })

  it('a host disconnect in finished hands over to the longest-seated connected human', () => {
    let room = runUntil(game(3), START + 20 * 60_000)
    expect(room.phase).toBe('finished')
    expect(room.hostId).toBe('p1')
    room = run(room, { type: 'disconnect', playerId: 'p2' }, START + 20 * 60_000 + 1)
    expect(room.hostId).toBe('p1') // a non-host disconnect changes nothing
    room = run(room, { type: 'disconnect', playerId: 'p1' }, START + 20 * 60_000 + 2)
    expect(room.hostId).toBe('p3')
  })
})

describe('engine playAgain', () => {
  function finished(): Room {
    let room = game(3, 1)
    room = run(room, { type: 'leave', playerId: 'p3' }, START + 1)
    return runUntil(room, START + 20 * 60_000)
  }

  it('is host only and only in finished', () => {
    const room = finished()
    expect(err(room, { type: 'playAgain', by: 'p2' }, START + 20 * 60_000)).toBe('Only the host can do that')
    const playing = game(2)
    expect(err(playing, { type: 'playAgain', by: 'p1' }, START + 1)).toBe('Game is not finished')
  })

  it('returns to the lobby with scores cleared and left seats removed', () => {
    let room = finished()
    expect(room.phase).toBe('finished')
    room = run(room, { type: 'disconnect', playerId: 'p2' }, START + 21 * 60_000)
    room = run(room, { type: 'playAgain', by: 'p1' }, START + 21 * 60_000 + 1)
    expect(room).toMatchObject({
      phase: 'lobby', round: 0, modifiers: [], moves: {}, botPlan: {}, endsAt: null, revealUntil: null,
      history: [], lastResult: null, winnerIds: [], finishedAt: null, hostId: 'p1',
    })
    expect(room.seats.map((s) => s.id)).toEqual(['p1', 'p2', bots(room)[0].id])
    expect(room.seats.every((s) => s.total === 0)).toBe(true)
    // The disconnected human keeps the seat, and the lobby grace runs from the moment of playAgain.
    const again = START + 21 * 60_000 + 1
    expect(seat(room, 'p2').disconnectedAt).toBe(again)
    // 3 seats with a connected human start a fresh countdown, which ends before the 60 s grace.
    expect(room.lobbyStartsAt).toBe(again + LOBBY_COUNTDOWN_MS)
    expect(nextDueAt(room)).toBe(again + LOBBY_COUNTDOWN_MS)
    // Once the last connected human is gone the countdown is cancelled and the grace removal applies.
    room = run(room, { type: 'disconnect', playerId: 'p1' }, again + 10)
    expect(room.lobbyStartsAt).toBeNull()
    expect(nextDueAt(room)).toBe(again + LOBBY_GRACE_MS)
    room = tick(room, ctx(again + LOBBY_GRACE_MS))
    expect(room.seats.map((s) => s.id)).toEqual(['p1', bots(room)[0].id])
  })

  it('gives a player who was away for a long time a fresh lobby grace instead of removing them at once', () => {
    let room = finished()
    room = run(room, { type: 'disconnect', playerId: 'p2' }, START + 1_000_000)
    const again = START + 1_000_000 + 10 * 60_000 // away for 10 minutes by now
    room = run(room, { type: 'playAgain', by: 'p1' }, again)
    expect(seat(room, 'p2').disconnectedAt).toBe(again)
    expect(tick(room, ctx(again + 1)).seats.map((s) => s.id)).toContain('p2') // not removed by the next tick
    room = run(room, { type: 'reconnect', playerId: 'p2' }, again + 5_000)
    expect(seat(room, 'p2')).toMatchObject({ connected: true, disconnectedAt: null })
  })
})

describe('engine lobby grace', () => {
  it('a lobby seat disconnected for 60 s is removed by tick, with host handover', () => {
    let room = newRoom('ABCD', ctx(0), 'Test room')
    room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    room = run(room, { type: 'join', playerId: 'p2', name: 'Bob' }, 2)
    // With nobody connected there is no countdown, so only the grace deadlines are due.
    room = run(room, { type: 'disconnect', playerId: 'p1' }, 5000)
    room = run(room, { type: 'disconnect', playerId: 'p2' }, 5001)
    expect(room.hostId).toBe('p1')
    expect(room.lobbyStartsAt).toBeNull()
    expect(nextDueAt(room)).toBe(5000 + LOBBY_GRACE_MS)
    expect(tick(room, ctx(5000 + LOBBY_GRACE_MS - 1)).hostId).toBe('p1')
    room = tick(room, ctx(5000 + LOBBY_GRACE_MS))
    expect(room.seats.map((s) => s.id)).toEqual(['p2'])
    expect(room.hostId).toBeNull() // no connected human to hand over to yet
    room = run(room, { type: 'reconnect', playerId: 'p2' }, 5000 + LOBBY_GRACE_MS + 1)
    expect(room.hostId).toBe('p2')
    expect(nextDueAt(room)).toBeNull()
  })

  it('a reconnect within the grace keeps the seat', () => {
    let room = newRoom('ABCD', ctx(0), 'Test room')
    room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, 5000)
    room = run(room, { type: 'reconnect', playerId: 'p1' }, 6000)
    expect(tick(room, ctx(5000 + LOBBY_GRACE_MS)).seats).toHaveLength(1)
  })
})

describe('engine cleanup', () => {
  it('newRoom counts as empty from creation', () => {
    const room = newRoom('ABCD', ctx(5), 'Test room')
    expect(room).toMatchObject({ emptySince: 5, finishedAt: null, cleanupAt: 5 + EMPTY_ROOM_MS })
  })

  it('cleanupAt is 30 min after the last connected human leaves the lobby; tick at it closes', () => {
    let room = newRoom('ABCD', ctx(0), 'Test room')
    room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 1)
    room = run(room, { type: 'addBot', by: 'p1' }, 2)
    expect(room).toMatchObject({ emptySince: null, cleanupAt: null })
    room = run(room, { type: 'leave', playerId: 'p1' }, 3000)
    expect(room).toMatchObject({ emptySince: 3000, cleanupAt: 3000 + EMPTY_ROOM_MS })
    expect(nextDueAt(room)).toBe(3000 + EMPTY_ROOM_MS)
    expect(tick(room, ctx(3000 + EMPTY_ROOM_MS - 1)).closed).toBe(false)
    room = tick(room, ctx(3000 + EMPTY_ROOM_MS))
    expect(room.closed).toBe(true)
    expect(nextDueAt(room)).toBeNull()
  })

  it('bot-only room mid-game: bot locks and ticks never move cleanupAt, and it closes on time', () => {
    let room = game(1, 2)
    const gone = START + 1
    room = run(room, { type: 'disconnect', playerId: 'p1' }, gone)
    const deadline = gone + EMPTY_ROOM_MS
    expect(room).toMatchObject({ emptySince: gone, cleanupAt: deadline })
    let ticks = 0
    room = runUntil(room, deadline - 1, (r) => {
      ticks++
      expect(r.cleanupAt).toBe(deadline)
      expect(r.emptySince).toBe(gone)
    })
    expect(ticks).toBeGreaterThan(TOTAL_ROUNDS * 2)
    expect(room.phase).toBe('finished')
    expect(room.closed).toBe(false)
    expect(nextDueAt(room)).toBe(deadline)
    room = tick(room, ctx(deadline))
    expect(room.closed).toBe(true)
  })

  it('a finished room with a connected human closes 1 h after finishedAt', () => {
    let room = runUntil(game(1, 1), START + 20 * 60_000)
    expect(room.phase).toBe('finished')
    const finishedAt = room.finishedAt!
    expect(room).toMatchObject({ emptySince: null, cleanupAt: finishedAt + FINISHED_ROOM_MS })
    expect(tick(room, ctx(finishedAt + FINISHED_ROOM_MS - 1)).closed).toBe(false)
    room = tick(room, ctx(finishedAt + FINISHED_ROOM_MS))
    expect(room.closed).toBe(true)
  })

  it('reconnect clears emptySince and cleanupAt', () => {
    let room = game(2)
    room = run(room, { type: 'disconnect', playerId: 'p1' }, START + 1)
    room = run(room, { type: 'disconnect', playerId: 'p2' }, START + 2)
    expect(room).toMatchObject({ emptySince: START + 2, cleanupAt: START + 2 + EMPTY_ROOM_MS })
    room = run(room, { type: 'reconnect', playerId: 'p1' }, START + 3)
    expect(room).toMatchObject({ emptySince: null, cleanupAt: null })
  })

  it('playAgain clears finishedAt and the finished deadline', () => {
    let room = runUntil(game(1, 1), START + 20 * 60_000)
    expect(room.finishedAt).not.toBeNull()
    room = run(room, { type: 'playAgain', by: 'p1' }, START + 21 * 60_000)
    expect(room).toMatchObject({ finishedAt: null, cleanupAt: null, emptySince: null })
  })
})
