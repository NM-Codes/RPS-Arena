import { describe, expect, it } from 'vitest'
import type { RoundResult } from '../../types/game'
import { announcement, calculationLine, headline, nextRoundLabel, pauseAnnouncement, pausedByLabel, revealAnnouncement, revealCountdownLabel } from './summary'

function result(partial: Partial<RoundResult> & Pick<RoundResult, 'moves' | 'points'>): RoundResult {
  const counts = { rock: 0, paper: 0, scissors: 0 }
  for (const m of Object.values(partial.moves)) if (m) counts[m]++
  return { round: 3, modifier: { move: 'paper', value: 0.5 }, counts, ...partial }
}

// 5 Rock, 3 Scissors, 2 Paper; Paper has +0.5. Paper: 5/2 + 0.5 = 3.0
const spec = result({
  moves: { you: 'paper', p2: 'paper', r1: 'rock', r2: 'rock', r3: 'rock', r4: 'rock', r5: 'rock', s1: 'scissors', s2: 'scissors', s3: 'scissors' },
  points: { you: 3, p2: 3, r1: 0.6, r2: 0.6, r3: 0.6, r4: 0.6, r5: 0.6, s1: 0, s2: 0, s3: 0 },
})

describe('calculationLine', () => {
  it('shows the spec example for a Paper player with the modifier', () => {
    expect(calculationLine(spec, 'you')).toBe('Paper beats 5 Rock · 5 ÷ 2 = 2.5 · +0.5 modifier = 3.0 points')
  })

  it('omits the modifier when it did not apply to your move', () => {
    expect(calculationLine(spec, 'r1')).toBe('Rock beats 3 Scissors · 3 ÷ 5 = 0.6 points')
  })

  it('uses a real minus sign for a negative modifier', () => {
    const r = result({
      modifier: { move: 'rock', value: -0.5 },
      moves: { you: 'rock', b: 'scissors', c: 'paper' },
      points: { you: 0.5, b: 0, c: 1 },
    })
    expect(calculationLine(r, 'you')).toBe('Rock beats 1 Scissors · 1 ÷ 1 = 1.0 · −0.5 modifier = 0.5 points')
  })

  it('handles a move that beat nobody', () => {
    const r = result({ moves: { you: 'rock', b: 'rock', c: 'paper' }, points: { you: 0, b: 0, c: 2 } })
    expect(calculationLine(r, 'you')).toBe('Rock beat nobody · 0 ÷ 2 = 0.0 points')
  })

  it('explains a skipped round', () => {
    const r = result({ moves: { you: null, b: 'rock', c: 'paper' }, points: { you: 0, b: 0, c: 1 } })
    expect(calculationLine(r, 'you')).toBe("You didn't play this round: 0 points")
  })
})

describe('headline', () => {
  it('calls out the minority when the smallest group scored the most', () => {
    expect(headline(spec)).toBe('The minority won this round')
  })

  it('is neutral when the majority scored the most', () => {
    const r = result({
      modifier: { move: 'scissors', value: 0 },
      moves: { a: 'rock', b: 'rock', c: 'rock', d: 'scissors' },
      points: { a: 1 / 3, b: 1 / 3, c: 1 / 3, d: 0 },
    })
    expect(headline(r)).toBe('Round 3 results')
  })

  it('is neutral for a two-move round with equal groups', () => {
    const r = result({ moves: { a: 'rock', b: 'scissors' }, points: { a: 1.0, b: 0 } })
    expect(headline(r)).toBe('Round 3 results')
  })

  it('handles two moves where the smaller group wins', () => {
    const r = result({
      modifier: { move: 'scissors', value: 0 },
      moves: { a: 'rock', b: 'scissors', c: 'scissors' },
      points: { a: 2, b: 0, c: 0 },
    })
    expect(headline(r)).toBe('The minority won this round')
  })

  it('handles an all-same-move round', () => {
    const r = result({ moves: { a: 'rock', b: 'rock' }, points: { a: 0, b: 0 } })
    expect(headline(r)).toBe('Everyone played Rock — nobody beat anyone')
  })
})

describe('announcement', () => {
  it('summarises your points', () => {
    expect(announcement(spec, 'you')).toBe('Round 3 revealed. You scored 3.0 points.')
  })

  it('mentions a skipped round', () => {
    const r = result({ moves: { you: null, b: 'rock' }, points: { you: 0, b: 0 } })
    expect(announcement(r, 'you')).toBe("Round 3 revealed. You didn't play, so you scored 0 points.")
  })
})

describe('nextRoundLabel', () => {
  it('says Next round before the last round', () => {
    expect(nextRoundLabel(9, 10)).toBe('Next round')
  })

  it('says See results on the last round', () => {
    expect(nextRoundLabel(10, 10)).toBe('See results')
  })
})

describe('revealCountdownLabel', () => {
  it('counts down to the next round, and to the results after the last', () => {
    expect(revealCountdownLabel(8, 4, 10)).toBe('Next round in 8 s')
    expect(revealCountdownLabel(5, 10, 10)).toBe('Results in 5 s')
  })
})

describe('revealAnnouncement', () => {
  it('speaks once, at 3 s, never every second', () => {
    expect(revealAnnouncement(3, 4, 10)).toBe('Next round in 3 s.')
    for (const s of [12, 10, 5, 4, 2, 1, 0]) expect(revealAnnouncement(s, 4, 10)).toBe('')
  })
})

describe('pause texts', () => {
  it('names who paused, or says "You paused"', () => {
    expect(pausedByLabel('Ann', false)).toBe('Paused by Ann')
    expect(pausedByLabel('Ann', true)).toBe('You paused')
  })
  it('announces the pause once and the resume once, and is silent otherwise', () => {
    expect(pauseAnnouncement(true, true, 'Ann', false)).toContain('Paused by Ann')
    expect(pauseAnnouncement(false, true, 'Ann', false)).toBe('Resumed.')
    expect(pauseAnnouncement(false, false, 'Ann', false)).toBe('')
  })
})
