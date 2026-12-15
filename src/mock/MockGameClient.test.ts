import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockGameClient } from './MockGameClient'

const START = 1_000_000

function setup(botCount = 3) {
  const client = new MockGameClient({ rng: () => 0.5, roundMs: 15000 })
  client.createRoom('Najah', '', botCount)
  return client
}

function startedClient(botCount = 3) {
  const client = setup(botCount)
  client.startGame()
  return client
}

describe('MockGameClient', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('createRoom with 3 bots lists 4 players and a 4-letter uppercase room code', () => {
    const client = setup(3)
    const state = client.getState()
    expect(state.players).toHaveLength(4)
    expect(state.roomCode).toMatch(/^[A-Z0-9]{4}$/)
    expect(state.phase).toBe('lobby')
    expect(state.players.some((p) => p.id === state.youId && !p.isBot)).toBe(true)
  })

  it('startGame draws 10 modifiers and opens round 1 in choosing with endsAt = now + 15000', () => {
    const client = startedClient()
    const state = client.getState()
    expect(state.phase).toBe('choosing')
    expect(state.round).toBe(1)
    expect(state.totalRounds).toBe(10)
    expect(state.modifier).not.toBeNull()
    expect(Math.abs(state.modifier!.value)).toBe(0.5)
    expect(state.endsAt).toBe(START + 15000)
  })

  it("during choosing, other players' moves are never exposed", () => {
    const client = startedClient()
    vi.advanceTimersByTime(6000) // bots lock in after 5.5 s with rng 0.5; human has not
    const state = client.getState()
    expect(state.phase).toBe('choosing')
    expect(state.players.filter((p) => p.isBot).every((p) => p.hasLocked)).toBe(true)
    expect(state.myMove).toBeNull()
    expect(state.lastResult).toBeNull()
    expect(state.history).toEqual([])
    const json = JSON.stringify(state)
    expect(json).not.toContain('"moves"')
    expect(Object.keys(state.players[1]).sort()).toEqual(['connected', 'hasLocked', 'id', 'isAgent', 'isBot', 'left', 'name', 'total'])
  })

  it('submitMove twice returns ok:false and leaves state unchanged', async () => {
    const client = startedClient()
    expect(await client.submitMove('rock')).toEqual({ ok: true })
    const before = client.getState()
    const result = await client.submitMove('paper')
    expect(result.ok).toBe(false)
    expect(client.getState()).toBe(before)
    expect(client.getState().myMove).toBe('rock')
  })

  it('submitMove after endsAt returns ok:false', async () => {
    const client = startedClient()
    vi.setSystemTime(START + 15000) // clock passes endsAt without timers firing
    const before = client.getState()
    const result = await client.submitMove('rock')
    expect(result.ok).toBe(false)
    expect(client.getState()).toBe(before)
  })

  it('timer expiry without lock-in reveals; human scored 0 and lastResult.moves[youId] is null', () => {
    const client = startedClient()
    vi.advanceTimersByTime(15000)
    const state = client.getState()
    expect(state.phase).toBe('reveal')
    const me = state.youId
    expect(state.lastResult!.moves[me]).toBeNull()
    expect(state.lastResult!.points[me]).toBe(0)
    expect(state.players.find((p) => p.id === me)!.total).toBe(0)
    expect(state.history).toHaveLength(1)
  })

  it('round ends early when all players locked in', () => {
    const client = startedClient()
    client.submitMove('rock')
    vi.advanceTimersByTime(5500) // last bot locks in
    const state = client.getState()
    expect(state.phase).toBe('reveal')
    expect(state.lastResult!.moves[state.youId]).toBe('rock')
  })

  it('remaining time derives from endsAt: advancing the clock 15 s in one jump reveals once', () => {
    const client = startedClient()
    const listener = vi.fn()
    client.subscribe(listener)
    vi.advanceTimersByTime(15000)
    const state = client.getState()
    expect(state.phase).toBe('reveal')
    expect(state.history).toHaveLength(1)
    vi.advanceTimersByTime(29000) // still inside the reveal pause: nothing else fires
    expect(client.getState()).toBe(state)
  })

  it('continueToNextRound advances to round 2; after round 10 phase is finished', () => {
    const client = startedClient()
    vi.advanceTimersByTime(15000)
    client.continueToNextRound()
    expect(client.getState().phase).toBe('choosing')
    expect(client.getState().round).toBe(2)
    expect(client.getState().lastResult).toBeNull()
    for (let i = 2; i <= 10; i++) {
      vi.advanceTimersByTime(15000)
      client.continueToNextRound()
    }
    const state = client.getState()
    expect(state.phase).toBe('finished')
    expect(state.history).toHaveLength(10)
    expect(state.winnerIds.length).toBeGreaterThan(0)
  })

  it('playAgain resets totals and history and returns to lobby', () => {
    const client = startedClient()
    client.submitMove('rock')
    vi.advanceTimersByTime(15000)
    client.playAgain()
    const state = client.getState()
    expect(state.phase).toBe('lobby')
    expect(state.history).toEqual([])
    expect(state.lastResult).toBeNull()
    expect(state.myMove).toBeNull()
    expect(state.round).toBe(0)
    expect(state.winnerIds).toEqual([])
    expect(state.players.every((p) => p.total === 0 && !p.hasLocked)).toBe(true)
    expect(state.players).toHaveLength(4)
  })

  it.each([
    ['empty name', ''],
    ['whitespace-only name', '   '],
    ['name over 20 chars', 'x'.repeat(21)],
  ])('createRoom and joinRoom reject %s', async (_label, name) => {
    const client = new MockGameClient({ rng: () => 0.5 })
    expect((await client.createRoom(name, '', 2)).ok).toBe(false)
    expect((await client.joinRoom('ABCD', name)).ok).toBe(false)
    expect(client.getState().players).toEqual([])
  })

  it.each(['', 'ABC', 'ABCDE', 'AB-D', 'AB D'])('joinRoom rejects code %j', async (code) => {
    const client = new MockGameClient({ rng: () => 0.5 })
    expect((await client.joinRoom(code, 'Najah')).ok).toBe(false)
  })

  it('joinRoom accepts a lowercase code and trims the name', async () => {
    const client = new MockGameClient({ rng: () => 0.5 })
    expect(await client.joinRoom('ab12', '  Najah ')).toEqual({ ok: true })
    const state = client.getState()
    expect(state.roomCode).toBe('AB12')
    expect(state.players.find((p) => p.id === state.youId)!.name).toBe('Najah')
    expect(state.players.length).toBeGreaterThanOrEqual(2)
  })

  it('startGame fails with fewer than 2 players', async () => {
    const client = new MockGameClient({ rng: () => 0.5 })
    client.createRoom('Najah', '', 0)
    const before = client.getState()
    expect((await client.startGame()).ok).toBe(false)
    expect(client.getState()).toBe(before)
    expect(client.getState().phase).toBe('lobby')
  })

  it('getState keeps its reference until something changes and notifies subscribers', async () => {
    const client = setup()
    const a = client.getState()
    expect(client.getState()).toBe(a)
    const listener = vi.fn()
    const unsubscribe = client.subscribe(listener)
    await client.startGame()
    expect(listener).toHaveBeenCalled()
    expect(client.getState()).not.toBe(a)
    unsubscribe()
    listener.mockClear()
    await client.submitMove('rock')
    expect(listener).not.toHaveBeenCalled()
  })

  describe('lobby management and leave', () => {
    it('addBot appends a bot with a unique id and name in the lobby', async () => {
      const client = setup(1)
      expect(await client.addBot()).toEqual({ ok: true })
      const { players } = client.getState()
      expect(players).toHaveLength(3)
      expect(new Set(players.map((p) => p.id)).size).toBe(3)
      expect(new Set(players.map((p) => p.name)).size).toBe(3)
      expect(players[2].isBot).toBe(true)
    })

    it('addBot fails when the room is full or the game has started', async () => {
      const full = setup(8)
      expect((await full.addBot()).ok).toBe(true)
      expect(full.getState().players).toHaveLength(10)
      expect((await full.addBot()).ok).toBe(false)
      expect(full.getState().players).toHaveLength(10)
      const started = startedClient()
      expect((await started.addBot()).ok).toBe(false)
    })

    it('removeBot removes a bot, rejects humans, unknown ids and started games', async () => {
      const client = setup(2)
      expect(await client.removeBot('bot-1')).toEqual({ ok: true })
      expect(client.getState().players.map((p) => p.id)).toEqual(['you', 'bot-2'])
      expect((await client.removeBot('you')).ok).toBe(false)
      expect((await client.removeBot('nope')).ok).toBe(false)
      await client.startGame()
      expect((await client.removeBot('bot-2')).ok).toBe(false)
    })

    it('leave returns to the empty state and cancels timers', async () => {
      const client = startedClient()
      const listener = vi.fn()
      client.subscribe(listener)
      client.leave()
      expect(listener).toHaveBeenCalled()
      const state = client.getState()
      expect(state.roomCode).toBe('')
      expect(state.players).toEqual([])
      expect(state.phase).toBe('lobby')
      listener.mockClear()
      vi.advanceTimersByTime(60000)
      expect(listener).not.toHaveBeenCalled()
    })
  })

  describe('reveal auto-advance', () => {
    const PAUSE = 30000

    function toReveal(client: MockGameClient) {
      client.submitMove('rock')
      vi.advanceTimersByTime(5500) // bots lock in at exactly 5500 ms with rng 0.5
      expect(client.getState().phase).toBe('reveal')
    }

    it('advances to the next round after the pause, not before', () => {
      const client = startedClient()
      toReveal(client)
      vi.advanceTimersByTime(PAUSE - 1)
      expect(client.getState().phase).toBe('reveal')
      vi.advanceTimersByTime(1)
      expect(client.getState().phase).toBe('choosing')
      expect(client.getState().round).toBe(2)
    })

    it('uses revealAutoAdvanceMs when given', () => {
      const client = new MockGameClient({ rng: () => 0.5, revealAutoAdvanceMs: 1000 })
      client.createRoom('Najah', '', 3)
      client.startGame()
      toReveal(client)
      vi.advanceTimersByTime(1000)
      expect(client.getState().round).toBe(2)
    })

    it('does not advance a second time after a manual continue', () => {
      const client = startedClient()
      toReveal(client)
      vi.advanceTimersByTime(1000)
      client.continueToNextRound()
      expect(client.getState().round).toBe(2)
      // Round 2 times out and reveals at +16 s; the stale timer would fire at +30 s.
      vi.advanceTimersByTime(PAUSE - 1000)
      expect(client.getState().round).toBe(2)
      expect(client.getState().phase).toBe('reveal')
    })

    it('is cancelled by playAgain', () => {
      const client = startedClient()
      toReveal(client)
      client.playAgain()
      vi.advanceTimersByTime(PAUSE * 2)
      expect(client.getState().phase).toBe('lobby')
      expect(vi.getTimerCount()).toBe(0)
    })

    it('is cancelled by createRoom', () => {
      const client = startedClient()
      toReveal(client)
      client.createRoom('Najah', '', 3)
      vi.advanceTimersByTime(PAUSE * 2)
      expect(client.getState().phase).toBe('lobby')
      expect(vi.getTimerCount()).toBe(0)
    })

    it('leads to finished after round 10 and leaves no timers', () => {
      const client = startedClient()
      for (let round = 1; round < 10; round++) {
        toReveal(client)
        client.continueToNextRound()
      }
      toReveal(client)
      expect(client.getState().round).toBe(10)
      vi.advanceTimersByTime(PAUSE)
      expect(client.getState().phase).toBe('finished')
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
