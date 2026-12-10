import { describe, expect, it } from 'vitest'
import { BEATS, STEP_COUNT, beatenBy, clampStep, miniScore, nextStep, prevStep, swipeDirection } from './tutorialLogic'

describe('step index', () => {
  it('clamps to the valid range', () => {
    expect(clampStep(-3)).toBe(0)
    expect(clampStep(99)).toBe(STEP_COUNT - 1)
    expect(clampStep(Number.NaN)).toBe(0)
    expect(clampStep(2.7)).toBe(2)
  })
  it('does not move past either end', () => {
    expect(prevStep(0)).toBe(0)
    expect(nextStep(STEP_COUNT - 1)).toBe(STEP_COUNT - 1)
    expect(nextStep(0)).toBe(1)
    expect(prevStep(2)).toBe(1)
  })
})

describe('beats', () => {
  it('forms the rock-paper-scissors cycle', () => {
    expect(BEATS.rock).toBe('scissors')
    expect(BEATS.scissors).toBe('paper')
    expect(BEATS.paper).toBe('rock')
  })
  it('beatenBy is the inverse', () => {
    expect(beatenBy('rock')).toBe('paper')
    expect(beatenBy('paper')).toBe('scissors')
    expect(beatenBy('scissors')).toBe('rock')
  })
})

describe('swipeDirection', () => {
  it('swipe left is next, right is previous', () => {
    expect(swipeDirection(-100, 0)).toBe(1)
    expect(swipeDirection(100, 0)).toBe(-1)
  })
  it('ignores small slow drags', () => {
    expect(swipeDirection(-20, 100)).toBe(0)
    expect(swipeDirection(0, 900)).toBe(0)
  })
  it('accepts short fast flicks', () => {
    expect(swipeDirection(-20, -800)).toBe(1)
  })
})

describe('miniScore', () => {
  it('matches the b ÷ n example', () => {
    expect(miniScore(5, 2)).toBe(2.5)
    expect(miniScore(5, 0)).toBe(0)
  })
})
