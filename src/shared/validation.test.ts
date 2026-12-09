import { describe, expect, it } from 'vitest'
import { sameName, validateName } from './validation'

describe('validateName', () => {
  it('trims and accepts a valid name', () => {
    expect(validateName('  Najah ')).toEqual({ name: 'Najah' })
  })
  it('rejects empty names', () => {
    expect(validateName('   ')).toEqual({ error: 'Name is required' })
  })
  it('rejects names over 20 characters', () => {
    expect(validateName('x'.repeat(21))).toEqual({ error: 'Name must be at most 20 characters' })
    expect(validateName('x'.repeat(20))).toEqual({ name: 'x'.repeat(20) })
  })
})

describe('sameName', () => {
  it('compares trimmed and case-insensitive', () => {
    expect(sameName('Najah ', 'najah')).toBe(true)
    expect(sameName('Najah', 'Nora')).toBe(false)
  })
})
