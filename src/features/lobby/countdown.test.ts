import { describe, expect, it } from 'vitest'
import { countdownFraction, countdownLabel, secondsUntil, shouldAnnounce } from './countdown'

describe('secondsUntil', () => {
  it('rounds up so 0 only shows at the start', () => {
    expect(secondsUntil(30_000, 0)).toBe(30)
    expect(secondsUntil(30_000, 100)).toBe(30)
    expect(secondsUntil(30_000, 29_001)).toBe(1)
    expect(secondsUntil(30_000, 30_000)).toBe(0)
  })
  it('is never negative', () => {
    expect(secondsUntil(1_000, 5_000)).toBe(0)
  })
})

describe('countdownLabel', () => {
  it('reads as a sentence', () => {
    expect(countdownLabel(23)).toBe('Game starts in 23 s')
    expect(countdownLabel(0)).toBe('Game is starting')
  })
})

describe('shouldAnnounce', () => {
  it('speaks every 10 s and the last 5, not every second', () => {
    const spoken = Array.from({ length: 31 }, (_, i) => 30 - i).filter(shouldAnnounce)
    expect(spoken).toEqual([30, 20, 10, 5, 4, 3, 2, 1, 0])
  })
})

describe('countdownFraction', () => {
  it('clamps to 0..1', () => {
    expect(countdownFraction(15, 30_000)).toBe(0.5)
    expect(countdownFraction(99, 30_000)).toBe(1)
    expect(countdownFraction(-1, 30_000)).toBe(0)
  })
})
