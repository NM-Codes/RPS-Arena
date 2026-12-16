import { describe, expect, it } from 'vitest'
import { REVEAL_MS } from './constants'
import { newRoom, step, tick, viewFor, type Action, type Ctx, type Room } from './engine'
import { TOTAL_ROUNDS } from './modifiers'
import type { Move } from '../types/game'

function lcg(seed = 7): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const ctx = (now: number): Ctx => ({ now, rng: lcg(99) })

function run(room: Room, action: Action, now: number): Room {
  const res = step(room, action, ctx(now))
  expect(res.error).toBeUndefined()
  return res.room
}

const START = 10_000

function lobby(humans = 2, bots = 0): Room {
  let room = newRoom('ABCD', ctx(0), 'Test room')
  for (let i = 1; i <= humans; i++) room = run(room, { type: 'join', playerId: `p${i}`, name: `P${i}` }, 100 + i)
  for (let i = 0; i < bots; i++) room = run(room, { type: 'addBot', by: 'p1' }, 200 + i)
  return room
}

const started = (humans = 2, bots = 0) => run(lobby(humans, bots), { type: 'start', by: 'p1' }, START)
const submit = (room: Room, by: string, move: Move, now: number) => run(room, { type: 'submitMove', by, move }, now)

describe('viewFor: choosing', () => {
  it('shows the viewer\'s own move and no moves key', () => {
    let room = started(3)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'paper', START + 2)
    const a = viewFor(room, 'p1')
    expect(JSON.stringify(a)).not.toContain('"moves"')
    expect(a.myMove).toBe('rock')
    expect(a.players.map((p) => p.hasLocked)).toEqual([true, true, false])
    expect(viewFor(room, 'p2').myMove).toBe('paper')
    expect(viewFor(room, 'p3').myMove).toBeNull()
    expect(a.lastResult).toBeNull()
    expect(a.modifier).toEqual(room.modifiers[0])
    expect(a.endsAt).toBe(room.endsAt)
  })

  it('is byte-identical for rooms that differ only in another player\'s locked move', () => {
    const base = submit(started(3), 'p1', 'rock', START + 1)
    const withPaper = submit(base, 'p2', 'paper', START + 2)
    const withScissors = submit(base, 'p2', 'scissors', START + 2)
    expect(withPaper.phase).toBe('choosing')
    expect(withPaper.moves.p2).not.toBe(withScissors.moves.p2)
    for (const viewer of ['p1', 'p3', 'nobody']) {
      expect(JSON.stringify(viewFor(withPaper, viewer))).toBe(JSON.stringify(viewFor(withScissors, viewer)))
    }
  })

  it('is byte-identical for rooms that differ only in pending bot plans (moves and times)', () => {
    const room = started(1, 2)
    expect(Object.keys(room.botPlan)).toEqual(['bot-1', 'bot-2'])
    const other = (m: Move): Move => (m === 'rock' ? 'paper' : 'rock')
    const variant: Room = {
      ...room,
      botPlan: Object.fromEntries(
        Object.entries(room.botPlan).map(([id, plan]) => [id, { at: plan.at + 1234, move: other(plan.move) }]),
      ),
    }
    const view = JSON.stringify(viewFor(room, 'p1'))
    expect(view).not.toContain('botPlan')
    expect(view).toBe(JSON.stringify(viewFor(variant, 'p1')))
    expect(viewFor(room, 'p1').players.find((p) => p.id === 'bot-1')?.hasLocked).toBe(false)
  })

  it('shows only hasLocked for a bot that has locked, never its move', () => {
    const room = started(2, 1)
    const plan = room.botPlan['bot-1']
    expect(plan).toBeDefined()
    const otherMove: Move = plan.move === 'rock' ? 'paper' : 'rock'
    const variant: Room = { ...room, botPlan: { ...room.botPlan, 'bot-1': { ...plan, move: otherMove } } }
    const a = tick(room, ctx(plan.at))
    const b = tick(variant, ctx(plan.at))
    expect(a.phase).toBe('choosing')
    expect(a.moves['bot-1']).toBe(plan.move)
    expect(b.moves['bot-1']).toBe(otherMove)
    for (const viewer of ['p1', 'p2']) {
      const v = viewFor(a, viewer)
      expect(v.players.find((p) => p.id === 'bot-1')?.hasLocked).toBe(true)
      expect(v.myMove).toBeNull()
      expect(JSON.stringify(v)).toBe(JSON.stringify(viewFor(b, viewer)))
    }
    expect(viewFor(a, 'bot-1').myMove).toBe(plan.move) // only the bot's own seat id would see it
  })

  it('does not mutate the room', () => {
    const room = started(2)
    const snapshot = JSON.stringify(room)
    viewFor(room, 'p1')
    expect(JSON.stringify(room)).toBe(snapshot)
  })
})

describe('viewFor: reveal and finished', () => {
  it('lists everyone in lastResult.moves after reveal', () => {
    let room = started(2)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'scissors', START + 2)
    const v = viewFor(room, 'p1')
    expect(v.phase).toBe('reveal')
    expect(v.lastResult?.moves).toEqual({ p1: 'rock', p2: 'scissors' })
    expect(v.history).toHaveLength(1)
    expect(v.modifier).toEqual(room.modifiers[0])
    expect(v.endsAt).toBeNull()
    expect(v.revealUntil).toBe(START + 2 + REVEAL_MS)
  })

  it('has revealUntil only during the reveal', () => {
    const room = started(2)
    expect(viewFor(room, 'p1').revealUntil).toBeNull() // choosing
    const revealed = submit(submit(room, 'p1', 'rock', START + 1), 'p2', 'scissors', START + 2)
    expect(viewFor(revealed, 'p1').revealUntil).not.toBeNull()
    expect(viewFor(tick(revealed, ctx(START + 2 + REVEAL_MS)), 'p1').revealUntil).toBeNull() // next round
  })

  it('has no modifier, no lastResult and the winners once finished', () => {
    let room = started(2)
    let now = START
    for (let r = 1; r <= TOTAL_ROUNDS; r++) {
      room = submit(room, 'p1', 'rock', now + 1)
      room = submit(room, 'p2', 'rock', now + 2)
      now += REVEAL_MS + 10
      room = tick(room, ctx(now))
    }
    const v = viewFor(room, 'p1')
    expect(v.phase).toBe('finished')
    expect(v.modifier).toBeNull()
    expect(v.lastResult).toBeNull()
    expect(v.history).toHaveLength(TOTAL_ROUNDS)
    expect(v.winnerIds.length).toBeGreaterThan(0)
    expect(v.myMove).toBeNull()
  })
})

describe('viewFor: lobby and seats', () => {
  it('builds a lobby view with null modifier and host id', () => {
    const v = viewFor(lobby(2, 1), 'p2')
    expect(v).toMatchObject({
      roomCode: 'ABCD', roomName: 'Test room', lobbyStartsAt: 30102, phase: 'lobby', round: 0, totalRounds: TOTAL_ROUNDS, modifier: null,
      endsAt: null, youId: 'p2', hostId: 'p1', myMove: null, history: [], lastResult: null, winnerIds: [],
    })
    expect(v.players.map((p) => p.id)).toEqual(['p1', 'p2', 'bot-1'])
  })

  it('uses an empty hostId when there is no host', () => {
    expect(viewFor(newRoom('ABCD', ctx(0), 'Test room'), 'x').hostId).toBe('')
  })

  it('reports disconnected and left seats', () => {
    let room = started(3)
    room = run(room, { type: 'disconnect', playerId: 'p2' }, START + 1)
    room = run(room, { type: 'leave', playerId: 'p3' }, START + 2)
    const v = viewFor(room, 'p1')
    expect(v.players.map((p) => [p.id, p.connected, p.left])).toEqual([
      ['p1', true, false], ['p2', false, false], ['p3', false, true],
    ])
  })

  it('returns a valid view with null myMove for an unknown id', () => {
    const room = submit(started(2), 'p1', 'rock', START + 1)
    const v = viewFor(room, 'nobody')
    expect(v.youId).toBe('nobody')
    expect(v.myMove).toBeNull()
    expect(v.players).toHaveLength(2)
    expect(JSON.stringify(v)).not.toContain('"moves"')
  })

  it('does not treat prototype keys as locked moves', () => {
    const room = started(2)
    expect(viewFor(room, 'toString').myMove).toBeNull()
    expect(viewFor(room, '__proto__').myMove).toBeNull()
  })
})

describe('JSON round-trip of Room', () => {
  const rt = (r: Room): Room => JSON.parse(JSON.stringify(r)) as Room

  function same(room: Room, action: Action, now: number) {
    const copy = rt(room)
    expect(step(copy, action, ctx(now))).toEqual(step(room, action, ctx(now)))
    expect(tick(copy, ctx(now))).toEqual(tick(room, ctx(now)))
    for (const id of ['p1', 'p2', 'bot-1', 'nobody']) expect(viewFor(copy, id)).toEqual(viewFor(room, id))
    expect(viewFor(room, 'p1')).toEqual(JSON.parse(JSON.stringify(viewFor(room, 'p1'))))
  }

  it('mid-round', () => {
    const room = submit(started(2, 1), 'p1', 'paper', START + 1)
    same(room, { type: 'submitMove', by: 'p2', move: 'rock' }, START + 2)
    const later = START + 20_000
    same(room, { type: 'disconnect', playerId: 'p2' }, later)
  })

  it('after a reveal', () => {
    let room = started(2)
    room = submit(room, 'p1', 'rock', START + 1)
    room = submit(room, 'p2', 'paper', START + 2)
    same(room, { type: 'next', by: 'p1' }, START + 3)
    same(room, { type: 'next', by: 'p1' }, START + 3 + REVEAL_MS)
  })

  it('in the lobby', () => {
    same(lobby(2, 1), { type: 'start', by: 'p1' }, START)
  })
})
