import { describe, expect, it } from 'vitest'
import { ROOM_CODE_ALPHABET, generateCode, normalizeCode } from './roomCode'

describe('generateCode', () => {
  it.each([0, 0.999999])('yields 4 alphabet characters for rng %s', (value) => {
    const code = generateCode(() => value)
    expect(code).toHaveLength(4)
    for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch)
  })
})

describe('ROOM_CODE_ALPHABET', () => {
  it('has 32 characters and no I, O, 0 or 1', () => {
    expect(ROOM_CODE_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
    for (let i = 0; i < 1000; i++) {
      const code = generateCode(() => i / 1000)
      expect(code).not.toMatch(/[IO01]/)
    }
    // sweep every alphabet slot, not just one char per code
    for (let i = 0; i < 32; i++) {
      expect(generateCode(() => (i + 0.5) / 32)).not.toMatch(/[IO01]/)
    }
  })
})

describe('normalizeCode', () => {
  it('uppercases valid codes', () => {
    expect(normalizeCode('x3p2')).toBe('X3P2')
  })
  it.each(['ABC', 'ABCDE', 'AB-D', '', 'AB0D', 'ABOD', 'AB1D', 'ABID', 'ab1d'])('returns null for %j', (raw) => {
    expect(normalizeCode(raw)).toBeNull()
  })
})
