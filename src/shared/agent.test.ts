import { describe, expect, it } from 'vitest'
import { encodeSeat, isActionable, parseSeat, RULES_TEXT, toAgentState } from './agent'
import type { GameView, PlayerView } from '../types/game'

const ID = '123e4567-e89b-12d3-a456-426614174000'
const TOKEN = 'ab12'.repeat(16)

describe('seat handle', () => {
  it('parseSeat(encodeSeat(...)) round-trips', () => {
    const handle = encodeSeat('AB2C', ID, TOKEN)
    expect(parseSeat(handle)).toEqual({ code: 'AB2C', playerId: ID, token: TOKEN })
  })
  it('parseSeat returns null for anything that is not a well-formed handle', () => {
    const good = encodeSeat('AB2C', ID, TOKEN)
    expect(parseSeat('')).toBeNull()
    expect(parseSeat('x'.repeat(5000))).toBeNull()
    expect(parseSeat(42)).toBeNull()
    expect(parseSeat(null)).toBeNull()
    expect(parseSeat(undefined)).toBeNull()
    expect(parseSeat({})).toBeNull()
    expect(parseSeat(`${good}.extra`)).toBeNull()
    expect(parseSeat(`AB2C.${ID}`)).toBeNull()
    expect(parseSeat(encodeSeat('ab2c', ID, TOKEN))).toBeNull()
    expect(parseSeat(encodeSeat('AB2C', ID.slice(1), TOKEN))).toBeNull()
    expect(parseSeat(encodeSeat('AB2C', ID, 'z'.repeat(64)))).toBeNull()
    expect(parseSeat(`${good}\n`)).toBeNull()
  })
})

const player = (over: Partial<PlayerView>): PlayerView => ({
  id: 'x', name: 'X', isBot: false, isAgent: false, hasLocked: false, total: 0, connected: true, left: false, ...over,
})

function view(over: Partial<GameView> = {}): GameView {
  return {
    roomCode: 'ABCD', roomName: 'Test room', lobbyStartsAt: null, phase: 'choosing', round: 2, totalRounds: 10,
    modifier: { move: 'rock', value: 0.5 }, endsAt: 21_000, revealUntil: null, revealPause: null, youId: 'id-agent', hostId: 'id-ann', myMove: null,
    players: [
      player({ id: 'id-ann', name: 'Ann', total: 1.5, hasLocked: true }),
      player({ id: 'id-bot', name: 'Botty', isBot: true, total: 2 }),
      player({ id: 'id-agent', name: 'Claude', isAgent: true, total: 0.5 }),
    ],
    history: [{
      round: 1, modifier: { move: 'paper', value: -0.5 }, counts: { rock: 1, paper: 1, scissors: 1 },
      moves: { 'id-ann': 'rock', 'id-bot': 'paper', 'id-agent': null }, points: { 'id-ann': 1.5, 'id-bot': 0.5, 'id-agent': 0 },
    }],
    lastResult: null, winnerIds: [],
    ...over,
  }
}

describe('toAgentState', () => {
  it('hides ids, shows names, never includes another player\'s unrevealed move, computes secondsLeft from serverNow and endsAt', () => {
    const state = toAgentState(view(), 10_500)
    expect(state.secondsLeft).toBe(11)
    expect(state.you).toEqual({ name: 'Claude', total: 0.5, lockedMove: null })
    expect(state.players.map((p) => [p.name, p.kind, p.hasLocked])).toEqual([
      ['Ann', 'human', true], ['Botty', 'bot', false], ['Claude', 'agent', false],
    ])
    expect(state.modifier).toEqual({ move: 'rock', value: 0.5 })
    expect(state.history[0].moves).toEqual({ Ann: 'rock', Botty: 'paper', Claude: null })
    expect(state.history[0].points).toEqual({ Ann: 1.5, Botty: 0.5, Claude: 0 })
    const json = JSON.stringify(state)
    for (const id of ['id-ann', 'id-bot', 'id-agent']) expect(json).not.toContain(id)
    // The current round's moves are not in the view, so none can leak.
    expect(json).not.toContain('myMove')
    expect(state.history).toHaveLength(1)
  })
  it('shows only the agent\'s own locked move, secondsLeft null without a timer, never negative', () => {
    expect(toAgentState(view({ myMove: 'scissors' }), 1000).you.lockedMove).toBe('scissors')
    expect(toAgentState(view({ endsAt: null, phase: 'lobby', modifier: null }), 1000).secondsLeft).toBeNull()
    expect(toAgentState(view({ endsAt: 1000 }), 5000).secondsLeft).toBe(0)
  })
  it('lists winners by name once finished', () => {
    const state = toAgentState(view({ phase: 'finished', winnerIds: ['id-bot', 'id-agent'] }), 1000)
    expect(state.winners).toEqual(['Botty', 'Claude'])
  })
})

describe('isActionable', () => {
  it('is true for choosing/unlocked and finished', () => {
    expect(isActionable(view())).toBe(true)
    expect(isActionable(view({ phase: 'finished' }))).toBe(true)
  })
  it('is false for lobby, reveal and choosing/locked', () => {
    expect(isActionable(view({ phase: 'lobby' }))).toBe(false)
    expect(isActionable(view({ phase: 'reveal' }))).toBe(false)
    expect(isActionable(view({ myMove: 'rock' }))).toBe(false)
  })
})

describe('RULES_TEXT', () => {
  it('names the moves, the tools and the seat handle', () => {
    for (const word of ['rock', 'paper', 'scissors', 'join_game', 'get_state', 'submit_move', 'wait_for_next_round', 'seat handle']) {
      expect(RULES_TEXT).toContain(word)
    }
    expect(RULES_TEXT.split('\n').length).toBeLessThanOrEqual(14)
  })
})
