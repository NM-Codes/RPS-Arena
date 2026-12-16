import { describe, expect, it } from 'vitest'
import { AGENT_LEASE_MS, AGENT_RENEW_MS, EMPTY_ROOM_MS, LOBBY_COUNTDOWN_MS, LOBBY_GRACE_MS, MAX_PLAYERS } from './constants'
import { TOTAL_ROUNDS } from './modifiers'
import { newRoom, nextDueAt, roomSummary, step, tick, viewFor, type Action, type Ctx, type Room } from './engine'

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

  describe('presence lease', () => {
    const lobbyWithAgent = (): Room => {
      const room = run(empty(), { type: 'join', playerId: 'p1', name: 'Ann' }, 0)
      return run(room, { type: 'agentJoin', playerId: 'a1', name: 'Agent' }, 0)
    }
    const choosing = (): Room => run(lobbyWithAgent(), { type: 'start', by: 'p1' }, 0)

    it('agentSeen within AGENT_RENEW_MS returns the same room object (no write)', () => {
      const room = lobbyWithAgent()
      const res = step(room, { type: 'agentSeen', playerId: 'a1' }, ctx(AGENT_RENEW_MS - 1))
      expect(res.error).toBeUndefined()
      expect(res.room).toBe(room)
    })

    it('agentSeen after AGENT_RENEW_MS sets lastSeenAt', () => {
      const room = run(lobbyWithAgent(), { type: 'agentSeen', playerId: 'a1' }, AGENT_RENEW_MS)
      expect(room.seats.find((s) => s.id === 'a1')?.lastSeenAt).toBe(AGENT_RENEW_MS)
    })

    it('agentSeen on an unknown, left or human seat returns the error Player not in the room', () => {
      const room = choosing()
      const left = run(room, { type: 'leave', playerId: 'a1' }, 10)
      for (const [r, id] of [[room, 'nobody'], [left, 'a1'], [room, 'p1']] as const) {
        expect(step(r, { type: 'agentSeen', playerId: id }, ctx(20)).error).toBe('Player not in the room')
      }
    })

    it('tick disconnects an agent whose lastSeenAt + AGENT_LEASE_MS has passed (lobby)', () => {
      const room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' }, 0)
      expect(nextDueAt(room)).toBe(AGENT_LEASE_MS)
      expect(tick(room, ctx(AGENT_LEASE_MS - 1)).seats[0].connected).toBe(true)
      const lapsed = tick(room, ctx(AGENT_LEASE_MS))
      expect(lapsed.seats[0]).toMatchObject({ connected: false, disconnectedAt: AGENT_LEASE_MS })
    })

    it('tick disconnects a lapsed agent in choosing', () => {
      const room = choosing()
      expect(nextDueAt(room)).toBeLessThan(AGENT_LEASE_MS)
      const renewed = run(room, { type: 'agentSeen', playerId: 'a1' }, 14000)
      expect(renewed.phase).toBe('choosing')
      const lapsed = tick({ ...renewed, endsAt: 999999 }, ctx(14000 + AGENT_LEASE_MS))
      expect(lapsed.seats[1]).toMatchObject({ connected: false, disconnectedAt: 14000 + AGENT_LEASE_MS })
    })

    it('nextDueAt returns the lease lapse time in choosing and reveal', () => {
      const base = { ...choosing(), endsAt: 10 ** 9 }
      expect(nextDueAt(base)).toBe(AGENT_LEASE_MS)
      const reveal: Room = { ...base, phase: 'reveal', endsAt: null, revealUntil: 10 ** 9 }
      expect(nextDueAt(reveal)).toBe(AGENT_LEASE_MS)
      const lapsed = tick(reveal, ctx(AGENT_LEASE_MS))
      expect(lapsed.seats[1]).toMatchObject({ connected: false, disconnectedAt: AGENT_LEASE_MS })
    })

    it('a lapsed agent does not hold a choosing round open and scores 0 for it', () => {
      const room = { ...choosing(), endsAt: 10 ** 9 }
      const locked = run(room, { type: 'submitMove', by: 'p1', move: 'rock' }, 100)
      expect(locked.phase).toBe('choosing')
      const lapsed = tick(locked, ctx(AGENT_LEASE_MS))
      expect(lapsed.phase).toBe('reveal')
      expect(lapsed.seats.find((s) => s.id === 'a1')?.total).toBe(0)
    })

    it('agentSeen on a lapsed seat reconnects it; not possible once left', () => {
      const lone = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' }, 0)
      const lapsed = tick(lone, ctx(AGENT_LEASE_MS))
      const back = run(lapsed, { type: 'agentSeen', playerId: 'a1' }, AGENT_LEASE_MS + 5)
      expect(back.seats[0]).toMatchObject({ connected: true, disconnectedAt: null, lastSeenAt: AGENT_LEASE_MS + 5 })
      const started = choosing()
      const left = run(started, { type: 'leave', playerId: 'a1' }, 10)
      expect(step(left, { type: 'agentSeen', playerId: 'a1' }, ctx(AGENT_LEASE_MS)).error).toBe('Player not in the room')
    })

    it('a lapsed lobby agent is removed after LOBBY_GRACE_MS and the lone-agent room cleans up after EMPTY_ROOM_MS', () => {
      let room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent' }, 0)
      room = tick(room, ctx(AGENT_LEASE_MS))
      expect(room.seats).toHaveLength(1)
      expect(room.emptySince).toBe(AGENT_LEASE_MS)
      expect(nextDueAt(room)).toBe(AGENT_LEASE_MS + LOBBY_GRACE_MS)
      room = tick(room, ctx(AGENT_LEASE_MS + LOBBY_GRACE_MS))
      expect(room.seats).toHaveLength(0)
      expect(room.closed).toBe(false)
      room = tick(room, ctx(AGENT_LEASE_MS + EMPTY_ROOM_MS))
      expect(room.closed).toBe(true)
    })
  })

  describe('early end of reveal', () => {
    // Lobby filled at t=0, agents renewed just before the countdown ends, game starts at T0.
    const T0 = LOBBY_COUNTDOWN_MS
    const LONG_REVEAL_MS = 30000
    const started = (extra: 'human' | 'bot' | null = null, renewIds: string[] = ['a1', 'a2']): Room => {
      let room = run(empty(), { type: 'agentJoin', playerId: 'a1', name: 'Agent1' }, 0)
      room = run(room, { type: 'agentJoin', playerId: 'a2', name: 'Agent2' }, 0)
      if (extra === 'human') room = run(room, { type: 'join', playerId: 'p1', name: 'Ann' }, 0)
      if (extra === 'bot') {
        room = { ...room, seats: [...room.seats, { ...room.seats[0], id: 'bot-1', name: 'Botty', isBot: true, isAgent: false, lastSeenAt: null }] }
      }
      for (const id of renewIds) room = run(room, { type: 'agentSeen', playerId: id }, T0 - 1000)
      const game = tick(room, ctx(T0))
      expect(game.phase).toBe('choosing')
      return game
    }
    // Everyone who can lock locks at T0 + 100; returns the revealed room.
    const revealed = (extra: 'human' | 'bot' | null = null, renewIds?: string[]): Room => {
      let room = started(extra, renewIds)
      for (const s of room.seats.filter((x) => !x.isBot)) room = run(room, { type: 'submitMove', by: s.id, move: 'rock' }, T0 + 100)
      if (room.phase === 'choosing') room = tick(room, ctx(T0 + 14000)) // a bot never locks: wait for the timer
      expect(room.phase).toBe('reveal')
      // Pin a long reveal: these tests are about agent leases and readiness, and must not depend on how long the
      // production REVEAL_MS happens to be (the lease is 45 s, longer than the reveal).
      return { ...room, revealUntil: T0 + 100 + LONG_REVEAL_MS }
    }
    const T1 = T0 + 14500
    const renew = (room: Room, now: number): Room =>
      ['a1', 'a2'].reduce((r, id) => run(r, { type: 'agentSeen', playerId: id }, now), room)

    it('reveal ends at once when every present agent has called agentReady and no human is present', () => {
      let room = revealed()
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      expect(room.phase).toBe('reveal')
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T1)
      expect(room).toMatchObject({ phase: 'choosing', round: 2 })
    })

    it('agentReady during choosing counts only after that agent locked', () => {
      let room = started()
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T0 + 10)
      expect(room.ready).toEqual([])
      room = run(room, { type: 'submitMove', by: 'a1', move: 'rock' }, T0 + 20)
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T0 + 30)
      expect(room.ready).toEqual(['a1'])
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T0 + 40)
      expect(room.ready).toEqual(['a1'])
      room = run(room, { type: 'submitMove', by: 'a2', move: 'paper' }, T0 + 50)
      expect(room.phase).toBe('reveal')
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T0 + 60)
      expect(room).toMatchObject({ phase: 'choosing', round: 2 })
    })

    it('get_state-like agentSeen does not count', () => {
      let room = revealed()
      room = run(room, { type: 'agentSeen', playerId: 'a1' }, T0 + 20000)
      room = run(room, { type: 'agentSeen', playerId: 'a2' }, T0 + 20000)
      expect(room.phase).toBe('reveal')
      expect(room.ready).toEqual([])
    })

    it('a call made in choosing carries into the reveal and ends it as soon as the round closes', () => {
      let room = started()
      for (const id of ['a1', 'a2']) {
        room = run(room, { type: 'submitMove', by: id, move: 'rock' }, T0 + 10)
      }
      expect(room.phase).toBe('reveal')
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T0 + 20)
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T0 + 30)
      expect(room.round).toBe(2)
    })

    it('with a present human the reveal does not end early', () => {
      let room = revealed('human')
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T1)
      expect(room.phase).toBe('reveal')
      expect(tick(room, ctx(T1 + 1)).phase).toBe('reveal')
      expect(tick(room, ctx(T0 + 100 + LONG_REVEAL_MS)).phase).toBe('choosing')
    })

    it('a human that disconnects lets a fully ready agent set end the reveal', () => {
      let room = revealed('human')
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T1)
      room = run(room, { type: 'disconnect', playerId: 'p1' }, T1 + 10)
      expect(room).toMatchObject({ phase: 'choosing', round: 2 })
    })

    it('bots plus agents also skip ahead; bots need no readiness', () => {
      let room = revealed('bot')
      expect(room.seats.some((s) => s.isBot)).toBe(true)
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T1)
      expect(room).toMatchObject({ phase: 'choosing', round: 2 })
    })

    // Unrenewed agents were last seen at 0, so they lapse at AGENT_LEASE_MS (45000), inside the
    // reveal that started at T0 + 100 and is pinned to run until T0 + 100 + LONG_REVEAL_MS (60100).
    it('a lapsed agent does not block: if the only unready agent lapses, the reveal ends', () => {
      let room = revealed(null, ['a1'])
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      expect(room.phase).toBe('reveal')
      expect(AGENT_LEASE_MS).toBeLessThan(room.revealUntil ?? 0)
      expect(tick(room, ctx(AGENT_LEASE_MS - 1))).toMatchObject({ phase: 'reveal', round: 1 })
      expect(tick(room, ctx(AGENT_LEASE_MS))).toMatchObject({ phase: 'choosing', round: 2 })
    })

    it('a lapsed agent never counts as ready and no present agent means no early end', () => {
      let room = revealed(null, [])
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      room = tick(room, ctx(AGENT_LEASE_MS))
      // a1 (ready) and a2 both lapsed inside the reveal: nobody present, so the reveal waits for its timer
      expect(room.seats.every((s) => !s.connected)).toBe(true)
      expect(room).toMatchObject({ phase: 'reveal', round: 1 })
    })

    it('ready is cleared when the next round opens', () => {
      let room = revealed()
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T1)
      expect(room.round).toBe(2)
      expect(room.ready).toEqual([])
      const other = renew(revealed('human'), T1)
      const next = run(other, { type: 'next', by: 'p1' }, T1 + 1)
      expect(next.ready).toEqual([])
    })

    it("the last round's early end finishes the game", () => {
      let room = revealed()
      room = { ...room, round: TOTAL_ROUNDS }
      room = run(room, { type: 'agentReady', playerId: 'a1' }, T1)
      room = run(room, { type: 'agentReady', playerId: 'a2' }, T1)
      expect(room.phase).toBe('finished')
      expect(room.finishedAt).toBe(T1)
      expect(room.cleanupAt).not.toBeNull()
      expect(room.ready).toEqual([])
    })
  })

  it('playAgain drops agent seats, so no ghost agent starts the lobby countdown', () => {
    let room = run(empty(), { type: 'join', playerId: 'p1', name: 'Ann' }, 100)
    room = run(room, { type: 'agentJoin', playerId: 'a1', name: 'Agent' }, 200)
    room = run(room, { type: 'start', by: 'p1' }, 300)
    room = { ...room, phase: 'finished', finishedAt: 400, endsAt: null }
    room = run(room, { type: 'playAgain', by: 'p1' }, 1000)
    expect(room.phase).toBe('lobby')
    expect(room.seats.map((s) => s.id)).toEqual(['p1'])
    expect(room.lobbyStartsAt).toBeNull()
  })
})
