import { describe, expect, it } from 'vitest'
import { PAUSE_MAX_MS, RESUME_MIN_MS, REVEAL_MS } from './constants'
import { newRoom, nextDueAt, step, tick, viewFor, type Action, type Ctx, type Room } from './engine'

const ctx = (now: number): Ctx => ({ now, rng: () => 0.5 })

function run(room: Room, action: Action, now: number): Room {
  const res = step(room, action, ctx(now))
  expect(res.error).toBeUndefined()
  return res.room
}

const START = 10_000

/** Two humans, both locked at START + 1, so the reveal began at T = START + 1 and ends at T + REVEAL_MS. */
function revealed(): { room: Room; t: number } {
  let room = newRoom('ABCD', ctx(0), 'Test room')
  room = run(room, { type: 'join', playerId: 'p1', name: 'P1' }, 100)
  room = run(room, { type: 'join', playerId: 'p2', name: 'P2' }, 101)
  room = run(room, { type: 'start', by: 'p1' }, START)
  room = run(room, { type: 'submitMove', by: 'p1', move: 'rock' }, START + 1)
  room = run(room, { type: 'submitMove', by: 'p2', move: 'paper' }, START + 1)
  expect(room.phase).toBe('reveal')
  return { room, t: START + 1 }
}

describe('engine reveal pause', () => {
  it('freezes the countdown and remembers what was left', () => {
    const { room, t } = revealed()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + 4000)
    expect(paused.revealUntil).toBeNull()
    expect(paused.pause).toEqual({ by: 'p1', leftMs: REVEAL_MS - 4000, until: t + 4000 + PAUSE_MAX_MS })
    // Nothing advances while paused, however late the tick is (before the cap).
    expect(tick(paused, ctx(t + REVEAL_MS + 10_000)).phase).toBe('reveal')
  })

  it('resumes with the remaining time', () => {
    const { room, t } = revealed()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + 4000)
    const resumed = run(paused, { type: 'resume', by: 'p2' }, t + 30_000) // anyone can resume
    expect(resumed.pause).toBeNull()
    expect(resumed.revealUntil).toBe(t + 30_000 + (REVEAL_MS - 4000))
  })

  it('gives at least RESUME_MIN_MS after a resume, so the 3-2-1 can play', () => {
    const { room, t } = revealed()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + REVEAL_MS - 200)
    const resumed = run(paused, { type: 'resume', by: 'p1' }, t + 5000)
    expect(resumed.revealUntil).toBe(t + 5000 + RESUME_MIN_MS)
  })

  it('resumes by itself after PAUSE_MAX_MS, and the room is due then', () => {
    const { room, t } = revealed()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + 4000)
    expect(nextDueAt(paused)).toBe(t + 4000 + PAUSE_MAX_MS)
    const after = tick(paused, ctx(t + 4000 + PAUSE_MAX_MS))
    expect(after).toMatchObject({ phase: 'reveal', pause: null, revealUntil: t + 4000 + PAUSE_MAX_MS + (REVEAL_MS - 4000) })
    // ...and then the reveal ends normally.
    expect(tick(after, ctx(after.revealUntil!)).phase).toBe('choosing')
  })

  it('ignores Next while paused (it only skips a running countdown)', () => {
    const { room, t } = revealed()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + 1000)
    const res = step(paused, { type: 'next', by: 'p2' }, ctx(t + 2000))
    expect(res.error).toBeUndefined()
    expect(res.room).toBe(paused)
  })

  it('is a silent no-op when pausing twice, resuming without a pause, or outside a reveal', () => {
    const { room, t } = revealed()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + 1000)
    expect(step(paused, { type: 'pause', by: 'p2' }, ctx(t + 2000)).room).toBe(paused)
    expect(step(room, { type: 'resume', by: 'p1' }, ctx(t + 2000)).room).toBe(room)
    const choosing = newRoom('WXYZ', ctx(0), 'x')
    expect(step(choosing, { type: 'pause', by: 'p1' }, ctx(5)).room).toBe(choosing)
  })

  it('only lets present humans pause: bots, agents, strangers and players who left cannot', () => {
    const { room, t } = revealed()
    expect(step(room, { type: 'pause', by: 'nobody' }, ctx(t + 1)).error).toBe('Player not in the room')
    const agentRoom = { ...room, seats: room.seats.map((s) => (s.id === 'p2' ? { ...s, isAgent: true } : s)) }
    expect(step(agentRoom, { type: 'pause', by: 'p2' }, ctx(t + 1)).error).toBe('Player not in the room')
    const botRoom = { ...room, seats: room.seats.map((s) => (s.id === 'p2' ? { ...s, isBot: true } : s)) }
    expect(step(botRoom, { type: 'pause', by: 'p2' }, ctx(t + 1)).error).toBe('Player not in the room')
    const leftRoom = { ...room, seats: room.seats.map((s) => (s.id === 'p2' ? { ...s, left: true } : s)) }
    expect(step(leftRoom, { type: 'pause', by: 'p2' }, ctx(t + 1)).error).toBe('Player not in the room')
  })

  it('shows the pause in the view only during the reveal, and clears it when the next round opens', () => {
    const { room, t } = revealed()
    expect(viewFor(room, 'p1').revealPause).toBeNull()
    const paused = run(room, { type: 'pause', by: 'p1' }, t + 4000)
    expect(viewFor(paused, 'p2')).toMatchObject({
      revealUntil: null,
      revealPause: { byId: 'p1', leftMs: REVEAL_MS - 4000, resumesAt: t + 4000 + PAUSE_MAX_MS },
    })
    const resumed = run(paused, { type: 'resume', by: 'p1' }, t + 5000)
    const next = tick(resumed, ctx(resumed.revealUntil!))
    expect(next.phase).toBe('choosing')
    expect(next.pause).toBeNull()
    expect(viewFor(next, 'p1').revealPause).toBeNull()
  })
})
