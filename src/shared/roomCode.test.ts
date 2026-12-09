import { describe, expect, it } from 'vitest'
import { ROOM_CODE_ALPHABET, generateCode, normalizeCode } from './roomCode'

describe('generateCode', () => {
  it.each([0, 0.999999])('yields 4 alphabet characters for rng %s', (value) => {
    const code = generateCode(() => value)
    expect(code).toHaveLength(4)
    for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch)
  })
})

describe('normalizeCode', () => {
  it('uppercases valid codes', () => {
    expect(normalizeCode('x3p2')).toBe('X3P2')
  })
  it.each(['ABC', 'ABCDE', 'AB-D', ''])('returns null for %j', (raw) => {
    expect(normalizeCode(raw)).toBeNull()
  })
})
