import { describe, expect, it, vi } from 'vitest'
import { encodeSeat } from '../src/shared/agent'
import { NAME_MAX } from '../src/shared/constants'
import { GAME_STARTED, INVALID_CODE, INVALID_SESSION, NAME_TAKEN, ROOM_CLOSED, ROOM_FULL, ROOM_NOT_FOUND } from '../src/shared/errors'
import type { GameView, PlayerView } from '../src/types/game'
import { getState, joinGame, submitMove, waitForNextRound } from './agentTools'
import type { AgentDeps, AgentRoom, ToolResult } from './agentTools'

const ID = '123e4567-e89b-12d3-a456-426614174000'
const TOKEN = 'ab12'.repeat(16)
const SEAT = encodeSeat('ABCD', ID, TOKEN)

const player = (over: Partial<PlayerView>): PlayerView => ({
  id: 'x', name: 'X', isBot: false, isAgent: false, hasLocked: false, total: 0, connected: true, left: false, ...over,
})

function view(over: Partial<GameView> = {}): GameView {
  return {
    roomCode: 'ABCD', roomName: 'Test room', lobbyStartsAt: null, phase: 'choosing', round: 1, totalRounds: 10,
    modifier: null, endsAt: 20_000, revealUntil: null, revealPause: null, youId: ID, hostId: 'id-ann', myMove: null,
    players: [player({ id: 'id-ann', name: 'Ann' }), player({ id: ID, name: 'Claude', isAgent: true })],
    history: [], lastResult: null, winnerIds: [],
    ...over,
  }
}

const okResult = (v: GameView = view()) => ({ ok: true as const, view: v, serverNow: 10_000 })

function makeDeps(over: Partial<AgentRoom> = {}) {
  const room = {
    agentJoin: vi.fn(async () => ({ ...okResult(), playerId: ID, token: TOKEN })),
    agentView: vi.fn(async () => okResult()),
    agentMove: vi.fn(async () => okResult()),
    agentWait: vi.fn(async () => okResult()),
    ...over,
  }
  const deps = {
    createRoom: vi.fn(async () => 'ABCD' as string | null),
    room: vi.fn(() => room),
    allowCreate: vi.fn(async () => true),
    allowJoin: vi.fn(async () => true),
  }
  return { deps: deps satisfies AgentDeps, room }
}

const text = (r: ToolResult) => r.content[0].text
const parsed = (r: ToolResult) => JSON.parse(text(r))

describe('joinGame', () => {
  it('without a code creates a room named after the player and joins it', async () => {
    const { deps, room } = makeDeps()
    const r = await joinGame(deps, { name: 'Claude' })
    expect(r.isError).toBeUndefined()
    expect(deps.createRoom).toHaveBeenCalledWith("Claude's room")
    expect(deps.allowCreate).toHaveBeenCalled()
    expect(deps.allowJoin).not.toHaveBeenCalled()
    expect(deps.room).toHaveBeenCalledWith('ABCD')
    expect(room.agentJoin).toHaveBeenCalledWith('Claude')
    const body = parsed(r)
    expect(body.seat).toBe(SEAT)
    expect(body.code).toBe('ABCD')
    expect(typeof body.rules).toBe('string')
    expect(body.state.you.name).toBe('Claude')
  })
  it('with a code joins that room (normalised) and never creates', async () => {
    const { deps } = makeDeps()
    const r = await joinGame(deps, { name: 'Claude', code: 'abcd' })
    expect(r.isError).toBeUndefined()
    expect(deps.createRoom).not.toHaveBeenCalled()
    expect(deps.allowJoin).toHaveBeenCalled()
    expect(deps.room).toHaveBeenCalledWith('ABCD')
  })
  it('an invalid code returns INVALID_CODE', async () => {
    const { deps } = makeDeps()
    const r = await joinGame(deps, { name: 'Claude', code: 'xx' })
    expect(r.isError).toBe(true)
    expect(text(r)).toContain(INVALID_CODE)
    expect(deps.room).not.toHaveBeenCalled()
  })
  it('refuses with a rate-limit message when allowCreate or allowJoin says no', async () => {
    const a = makeDeps()
    a.deps.allowCreate.mockResolvedValue(false)
    const create = await joinGame(a.deps, { name: 'Claude' })
    expect(create.isError).toBe(true)
    expect(text(create)).toMatch(/too many/i)
    expect(a.deps.createRoom).not.toHaveBeenCalled()
    const b = makeDeps()
    b.deps.allowJoin.mockResolvedValue(false)
    const join = await joinGame(b.deps, { name: 'Claude', code: 'ABCD' })
    expect(join.isError).toBe(true)
    expect(text(join)).toMatch(/too many/i)
    expect(b.room.agentJoin).not.toHaveBeenCalled()
  })
  it('returns an error when no room code is free', async () => {
    const { deps } = makeDeps()
    deps.createRoom.mockResolvedValue(null)
    const r = await joinGame(deps, { name: 'Claude' })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/try again/i)
  })
  it('a name over NAME_MAX returns the validation error without touching the room', async () => {
    const { deps } = makeDeps()
    const r = await joinGame(deps, { name: 'x'.repeat(NAME_MAX + 1) })
    expect(r.isError).toBe(true)
    expect(text(r)).toContain(`Name must be at most ${NAME_MAX} characters`)
    expect(deps.createRoom).not.toHaveBeenCalled()
  })
  it.each([NAME_TAKEN, GAME_STARTED, ROOM_FULL])('engine error %s comes back as an isError result', async (error) => {
    const { deps } = makeDeps({ agentJoin: vi.fn(async () => ({ ok: false as const, error })) })
    const r = await joinGame(deps, { name: 'Claude', code: 'ABCD' })
    expect(r.isError).toBe(true)
    expect(text(r)).toContain(error)
  })
  it('an unknown code on a join returns Room not found with a hint to check the code', async () => {
    const { deps } = makeDeps({ agentJoin: vi.fn(async () => ({ ok: false as const, error: ROOM_NOT_FOUND })) })
    const r = await joinGame(deps, { name: 'Claude', code: 'ABCD' })
    expect(r.isError).toBe(true)
    expect(text(r)).toContain(ROOM_NOT_FOUND)
    expect(text(r)).toMatch(/check the room code/i)
    expect(text(r)).not.toMatch(/room is gone/i)
  })
  it('a closed room on a join says the room is closed', async () => {
    const { deps } = makeDeps({ agentJoin: vi.fn(async () => ({ ok: false as const, error: ROOM_CLOSED })) })
    const r = await joinGame(deps, { name: 'Claude', code: 'ABCD' })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/room is closed/i)
  })
  it('a throwing room stub returns an error result and does not throw', async () => {
    const { deps } = makeDeps({ agentJoin: vi.fn(async () => { throw new Error('evicted') }) })
    const r = await joinGame(deps, { name: 'Claude', code: 'ABCD' })
    expect(r.isError).toBe(true)
  })
  it('a throwing createRoom returns an error result and does not throw', async () => {
    const { deps } = makeDeps()
    deps.createRoom.mockRejectedValue(new Error('boom'))
    const r = await joinGame(deps, { name: 'Claude' })
    expect(r.isError).toBe(true)
  })
})

describe('seat tools', () => {
  const calls = [
    ['getState', (d: AgentDeps, seat: string) => getState(d, { seat })],
    ['submitMove', (d: AgentDeps, seat: string) => submitMove(d, { seat, move: 'rock' })],
    ['waitForNextRound', (d: AgentDeps, seat: string) => waitForNextRound(d, { seat })],
  ] as const

  describe.each(calls)('%s', (_name, call) => {
    it('a malformed seat returns INVALID_SESSION without calling the room', async () => {
      const { deps } = makeDeps()
      const r = await call(deps, 'not-a-seat')
      expect(r.isError).toBe(true)
      expect(text(r)).toContain(INVALID_SESSION)
      expect(deps.room).not.toHaveBeenCalled()
    })
    it('a throwing room stub returns an error telling the agent to call again, and does not throw', async () => {
      const boom = vi.fn(async () => { throw new Error('evicted') })
      const { deps } = makeDeps({ agentView: boom, agentMove: boom, agentWait: boom })
      const r = await call(deps, SEAT)
      expect(r.isError).toBe(true)
      expect(text(r)).toMatch(/call this tool again/i)
      expect(text(r)).toMatch(/seat/i)
    })
    it.each([ROOM_NOT_FOUND, ROOM_CLOSED])('%s is terminal: the room is gone', async (error) => {
      const fail = vi.fn(async () => ({ ok: false as const, error }))
      const { deps } = makeDeps({ agentView: fail, agentMove: fail, agentWait: fail })
      const r = await call(deps, SEAT)
      expect(r.isError).toBe(true)
      expect(text(r)).toMatch(/room is gone/i)
    })
    it.each([INVALID_SESSION, 'Time is up', 'Already locked'])('engine error %s comes back verbatim', async (error) => {
      const fail = vi.fn(async () => ({ ok: false as const, error }))
      const { deps } = makeDeps({ agentView: fail, agentMove: fail, agentWait: fail })
      const r = await call(deps, SEAT)
      expect(r.isError).toBe(true)
      expect(text(r)).toContain(error)
    })
  })

  it('getState passes the parsed seat to the room and returns AgentState JSON', async () => {
    const { deps, room } = makeDeps()
    const r = await getState(deps, { seat: SEAT })
    expect(r.isError).toBeUndefined()
    expect(room.agentView).toHaveBeenCalledWith(ID, TOKEN)
    const body = parsed(r)
    expect(body.roomCode).toBe('ABCD')
    expect(body.players.map((p: { kind: string }) => p.kind)).toEqual(['human', 'agent'])
    expect(body.timedOut).toBeUndefined()
  })

  it('submitMove rejects a move outside rock|paper|scissors before the room is called', async () => {
    const { deps } = makeDeps()
    for (const move of ['lizard', '', 'ROCK', 'rock ']) {
      const r = await submitMove(deps, { seat: SEAT, move })
      expect(r.isError).toBe(true)
      expect(text(r)).toMatch(/rock, paper or scissors/)
    }
    expect(deps.room).not.toHaveBeenCalled()
  })
  it('submitMove sends a valid move to the room', async () => {
    const { deps, room } = makeDeps()
    const r = await submitMove(deps, { seat: SEAT, move: 'paper' })
    expect(r.isError).toBeUndefined()
    expect(room.agentMove).toHaveBeenCalledWith(ID, TOKEN, 'paper')
  })

  it('waitForNextRound sets timedOut exactly when the view is not actionable', async () => {
    const cases: [Partial<GameView>, boolean][] = [
      [{ phase: 'choosing', myMove: null }, false],
      [{ phase: 'finished', myMove: null }, false],
      [{ phase: 'choosing', myMove: 'rock' }, true],
      [{ phase: 'reveal', myMove: 'rock' }, true],
      [{ phase: 'lobby', myMove: null }, true],
    ]
    for (const [over, timedOut] of cases) {
      const { deps } = makeDeps({ agentWait: vi.fn(async () => okResult(view(over))) })
      const r = await waitForNextRound(deps, { seat: SEAT })
      expect(r.isError).toBeUndefined()
      expect(parsed(r).timedOut === true).toBe(timedOut)
    }
  })
})
