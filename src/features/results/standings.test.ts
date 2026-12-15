import { describe, expect, it } from 'vitest'
import type { PlayerView } from '../../types/game'
import { ordinal, rankStandings, resultsAnnouncement, resultsHeadline } from './standings'

function p(id: string, total: number, name = id): PlayerView {
  return { id, name, isBot: false, isAgent: false, hasLocked: false, total, connected: true, left: false }
}

describe('rankStandings', () => {
  it('sorts by total descending and gives ties the same rank (1, 1, 3)', () => {
    const ranked = rankStandings([p('a', 5), p('b', 9), p('c', 9)])
    expect(ranked.map((r) => [r.player.id, r.rank])).toEqual([
      ['b', 1],
      ['c', 1],
      ['a', 3],
    ])
  })

  it('handles negative totals', () => {
    const ranked = rankStandings([p('a', -2), p('b', 1), p('c', -0.5)])
    expect(ranked.map((r) => [r.player.id, r.rank])).toEqual([
      ['b', 1],
      ['c', 2],
      ['a', 3],
    ])
  })

  it('treats float-noise totals as equal', () => {
    const ranked = rankStandings([p('a', 0.1 + 0.2), p('b', 0.3), p('c', 0.1)])
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3])
  })

  it('handles a single player', () => {
    expect(rankStandings([p('a', 4)]).map((r) => r.rank)).toEqual([1])
  })

  it('keeps input order for ties and does not mutate the input', () => {
    const input = [p('a', 1), p('b', 1)]
    expect(rankStandings(input).map((r) => r.player.id)).toEqual(['a', 'b'])
    expect(input.map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('ordinal', () => {
  it('formats ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd',
    ])
  })
})

describe('resultsHeadline', () => {
  const players = [p('me', 3, 'Najah'), p('x', 9, 'Robo'), p('y', 1)]
  it('says "You win" when you are the only winner', () => {
    expect(resultsHeadline(players, ['me'], 'me')).toBe('You win')
  })
  it('names a single other winner', () => {
    expect(resultsHeadline(players, ['x'], 'me')).toBe('Robo wins')
  })
  it('says shared win when several win, including you', () => {
    expect(resultsHeadline(players, ['me', 'x'], 'me')).toBe('You win (shared)')
  })
  it('says shared win when several win, not including you', () => {
    expect(resultsHeadline(players, ['x', 'y'], 'me')).toBe('Shared win')
  })
  it('falls back when there are no winners', () => {
    expect(resultsHeadline(players, [], 'me')).toBe('Game over')
  })
})

describe('resultsAnnouncement', () => {
  it('states your rank, field size and points', () => {
    const players = [p('a', 20), p('me', 12.5), p('c', 3), p('d', 1)]
    expect(resultsAnnouncement(players, 'me')).toBe('You finished 2nd of 4 with 12.5 points.')
  })
  it('uses a real minus sign for negative totals', () => {
    expect(resultsAnnouncement([p('me', -1.5)], 'me')).toBe('You finished 1st of 1 with −1.5 points.')
  })
  it('is empty when you are not in the list', () => {
    expect(resultsAnnouncement([p('a', 1)], 'me')).toBe('')
  })
})
