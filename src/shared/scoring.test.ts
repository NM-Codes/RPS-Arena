import { describe, expect, it } from 'vitest'
import type { Move } from '../types/game'
import { beats, getWinners, scoreRound } from './scoring'

function movesOf(spec: Partial<Record<Move, number>>): Record<string, Move | null> {
  const moves: Record<string, Move | null> = {}
  for (const [move, count] of Object.entries(spec) as [Move, number][]) {
    for (let i = 0; i < count; i++) moves[`${move}-${i}`] = move
  }
  return moves
}

describe('beats', () => {
  it('rock beats scissors, scissors beats paper, paper beats rock', () => {
    expect(beats('rock', 'scissors')).toBe(true)
    expect(beats('scissors', 'paper')).toBe(true)
    expect(beats('paper', 'rock')).toBe(true)
    expect(beats('scissors', 'rock')).toBe(false)
    expect(beats('rock', 'rock')).toBe(false)
  })
})

describe('scoreRound', () => {
  it('spec example', () => {
    const points = scoreRound(movesOf({ rock: 5, scissors: 3, paper: 2 }), { move: 'paper', value: 0.5 })
    expect(points['rock-0']).toBeCloseTo(0.6)
    expect(points['scissors-0']).toBeCloseTo(2 / 3)
    expect(points['paper-0']).toBeCloseTo(3.0)
  })

  it('everyone same move gives 0', () => {
    const points = scoreRound(movesOf({ rock: 4 }), { move: 'paper', value: 0.5 })
    expect(Object.values(points)).toEqual([0, 0, 0, 0])
  })

  it('everyone same move gets only the modifier when it is that move', () => {
    const points = scoreRound(movesOf({ rock: 4 }), { move: 'rock', value: 0.5 })
    expect(Object.values(points)).toEqual([0.5, 0.5, 0.5, 0.5])
  })

  it('two moves present', () => {
    const points = scoreRound(movesOf({ rock: 3, scissors: 1 }), { move: 'paper', value: 0.5 })
    expect(points['rock-0']).toBeCloseTo(1 / 3)
    expect(points['scissors-0']).toBe(0)
  })

  it('null move scores 0 and is not counted in b or n', () => {
    const points = scoreRound({ a: 'rock', b: 'rock', c: null }, { move: 'paper', value: 0.5 })
    expect(points.a).toBe(0)
    expect(points.c).toBe(0)
    const withNull = scoreRound({ a: 'rock', b: null }, { move: 'rock', value: 0.5 })
    expect(withNull.a).toBe(0.5)
    expect(withNull.b).toBe(0)
  })

  it('null move gets no modifier', () => {
    const points = scoreRound({ a: 'rock', b: 'scissors', c: null }, { move: 'rock', value: 0.5 })
    expect(points.c).toBe(0)
  })

  it('negative modifier can make totals negative', () => {
    const points = scoreRound({ a: 'rock', b: 'rock', c: 'scissors' }, { move: 'scissors', value: -0.5 })
    expect(points.c).toBeCloseTo(-0.5)
  })
})

describe('getWinners', () => {
  it('returns all tied leaders', () => {
    expect(getWinners({ a: 2, b: 2, c: 1 }).sort()).toEqual(['a', 'b'])
  })

  it('with a single leader returns [id]', () => {
    expect(getWinners({ a: 1, b: 3, c: 2 })).toEqual(['b'])
  })
})

describe('getWinners float tolerance', () => {
  it('treats mathematically equal totals built from thirds as a tie', () => {
    const a = 1 / 3 + 2 / 3 + 1 / 3 + 2 / 3
    const b = 2 / 3 + 1 / 3 + 2 / 3 + 1 / 3 + 0.1 + 0.2 - 0.3
    const c = 0.1 + 0.2
    expect(c).not.toBe(0.3)
    expect(getWinners({ a, b })).toEqual(['a', 'b'])
    expect(getWinners({ x: c, y: 0.3 })).toEqual(['x', 'y'])
  })

  it('still separates genuinely different totals', () => {
    expect(getWinners({ a: 3, b: 3 - 1e-6 })).toEqual(['a'])
  })

  it('returns [] for no players', () => {
    expect(getWinners({})).toEqual([])
  })
})
