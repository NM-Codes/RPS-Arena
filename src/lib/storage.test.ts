import { describe, expect, it } from 'vitest'
import {
  PLAYER_NAME_KEY,
  TUTORIAL_SEEN_KEY,
  readFlag,
  readString,
  writeFlag,
  writeString,
  type StorageLike,
} from './storage'

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

const blocked: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
}

describe('storage keys', () => {
  it('match the shared contract', () => {
    expect(TUTORIAL_SEEN_KEY).toBe('rps-arena:tutorial-seen')
    expect(PLAYER_NAME_KEY).toBe('rps-arena:player-name')
  })
})

describe('readString / writeString', () => {
  it('round-trips a value', () => {
    const s = fakeStorage()
    writeString(PLAYER_NAME_KEY, 'Najah', s)
    expect(s.data.get(PLAYER_NAME_KEY)).toBe('Najah')
    expect(readString(PLAYER_NAME_KEY, s)).toBe('Najah')
  })
  it('returns an empty string for a missing key', () => {
    expect(readString(PLAYER_NAME_KEY, fakeStorage())).toBe('')
  })
  it('never throws when storage is blocked or missing', () => {
    expect(readString(PLAYER_NAME_KEY, blocked)).toBe('')
    expect(() => writeString(PLAYER_NAME_KEY, 'x', blocked)).not.toThrow()
    expect(readString(PLAYER_NAME_KEY, null)).toBe('')
    expect(() => writeString(PLAYER_NAME_KEY, 'x', null)).not.toThrow()
  })
  it('works without an explicit storage outside a browser', () => {
    expect(() => readString('rps-arena:test-missing')).not.toThrow()
  })
})

describe('readFlag / writeFlag', () => {
  it('is false until written, then true', () => {
    const s = fakeStorage()
    expect(readFlag(TUTORIAL_SEEN_KEY, s)).toBe(false)
    writeFlag(TUTORIAL_SEEN_KEY, s)
    expect(s.data.get(TUTORIAL_SEEN_KEY)).toBe('1')
    expect(readFlag(TUTORIAL_SEEN_KEY, s)).toBe(true)
  })
  it("only counts '1' as set", () => {
    const s = fakeStorage()
    s.data.set(TUTORIAL_SEEN_KEY, 'true')
    expect(readFlag(TUTORIAL_SEEN_KEY, s)).toBe(false)
  })
  it('is false and silent when storage is blocked', () => {
    expect(readFlag(TUTORIAL_SEEN_KEY, blocked)).toBe(false)
    expect(() => writeFlag(TUTORIAL_SEEN_KEY, blocked)).not.toThrow()
  })
})
