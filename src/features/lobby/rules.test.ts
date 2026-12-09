import { describe, expect, it } from 'vitest'
import { BOT_NAMES, MAX_PLAYERS } from '../../shared/constants'
import { canAddBot, canStart, isHost } from './rules'

const humans = (n: number) => Array.from({ length: n }, () => ({ isBot: false }))
const bots = (n: number) => Array.from({ length: n }, () => ({ isBot: true }))

describe('lobby rules', () => {
  it('starts at 2 or more players, bots included', () => {
    expect(canStart(humans(1))).toBe(false)
    expect(canStart([...humans(1), ...bots(1)])).toBe(true)
  })
  it('allows adding a bot below the cap', () => {
    expect(canAddBot(humans(1))).toBe(true)
    expect(canAddBot(humans(MAX_PLAYERS))).toBe(false)
  })
  it('stops adding bots when names run out', () => {
    expect(canAddBot([...humans(1), ...bots(BOT_NAMES.length)])).toBe(false)
  })
  it('detects the host', () => {
    expect(isHost({ hostId: 'a', youId: 'a' })).toBe(true)
    expect(isHost({ hostId: 'a', youId: 'b' })).toBe(false)
    expect(isHost({ hostId: '', youId: '' })).toBe(false)
  })
})
