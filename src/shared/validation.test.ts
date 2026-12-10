import { describe, expect, it } from 'vitest'
import { defaultRoomName, sameName, validateName, validateRoomName } from './validation'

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

describe('validateRoomName', () => {
  it('trims and collapses whitespace', () => {
    expect(validateRoomName('  Friday   night  ')).toEqual({ ok: true, name: 'Friday night' })
  })
  it('rejects empty names', () => {
    expect(validateRoomName('   ')).toEqual({ ok: false, error: 'Room name is required' })
  })
  it('enforces 30 characters', () => {
    expect(validateRoomName('x'.repeat(30))).toEqual({ ok: true, name: 'x'.repeat(30) })
    expect(validateRoomName('x'.repeat(31))).toMatchObject({ ok: false })
  })
  it('rejects control characters', () => {
    expect(validateRoomName('bad\u0000name')).toMatchObject({ ok: false })
    expect(validateRoomName('bad\u007fname')).toMatchObject({ ok: false })
  })
  it('rejects bidi and zero-width characters', () => {
    const cps = [0x200b, 0x200f, 0x202a, 0x202e, 0x2060, 0x2064, 0x2066, 0x2069, 0xfeff]
    for (const cp of cps) expect(validateRoomName(`bad${String.fromCodePoint(cp)}name`)).toMatchObject({ ok: false })
    expect(validateRoomName('Fönster ✓')).toMatchObject({ ok: true })
  })
})

describe('defaultRoomName', () => {
  it('builds the possessive name and caps the length', () => {
    expect(defaultRoomName('Ann')).toBe("Ann's room")
    expect(defaultRoomName('x'.repeat(20)).length).toBeLessThanOrEqual(30)
  })
})
