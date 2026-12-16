import { describe, expect, it } from 'vitest'
import { BOT_NAMES, MAX_PLAYERS } from '../../shared/constants'
import { addedAgent, addedPlayer, canAddAgent, canAddBot, canStart, isHost, nextRemoveIndex } from './rules'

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
  it('picks the next Remove button after removal, the last one if the last was removed', () => {
    expect(nextRemoveIndex(2, 0)).toBe(0)
    expect(nextRemoveIndex(2, 1)).toBe(1)
    expect(nextRemoveIndex(2, 2)).toBe(1)
    expect(nextRemoveIndex(0, 0)).toBeNull()
  })
  it('finds the added player', () => {
    const players = [{ id: 'a' }, { id: 'b' }]
    expect(addedPlayer(new Set(['a']), players)).toEqual({ id: 'b' })
    expect(addedPlayer(new Set(['a', 'b']), players)).toBeUndefined()
  })
})

describe('AI agent seats', () => {
  it('needs a free seat, but no bot name', () => {
    expect(canAddAgent(humans(MAX_PLAYERS - 1))).toBe(true)
    expect(canAddAgent(humans(MAX_PLAYERS))).toBe(false)
    expect(canAddAgent([...humans(1), ...bots(BOT_NAMES.length)])).toBe(true)
  })
  it('finds an AI agent that joined since, and ignores humans and bots that did', () => {
    const before = new Set(['h1'])
    const p = (id: string, isAgent: boolean) => ({ id, isAgent })
    expect(addedAgent(before, [p('h1', false), p('b1', false)])).toBeUndefined()
    expect(addedAgent(before, [p('h1', false), p('a1', true)])).toEqual(p('a1', true))
    expect(addedAgent(new Set(['h1', 'a1']), [p('h1', false), p('a1', true)])).toBeUndefined()
  })
})
