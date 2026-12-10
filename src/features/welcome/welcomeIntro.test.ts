import { describe, expect, it } from 'vitest'
import { EXIT_MS, INTRO_DELAYS, INTRO_MS, NAV_DELAY_MS, isActivationKey, isSkipKey, type KeyLike } from './welcomeIntro'

function key(k: string, extra: Partial<KeyLike> = {}): KeyLike {
  return { key: k, metaKey: false, ctrlKey: false, altKey: false, repeat: false, ...extra }
}

describe('isSkipKey', () => {
  it('skips on ordinary keys', () => {
    for (const k of ['a', 'Enter', ' ', 'Escape', 'Tab', 'ArrowDown']) expect(isSkipKey(key(k))).toBe(true)
  })

  it('ignores bare modifiers', () => {
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) expect(isSkipKey(key(k))).toBe(false)
  })

  it('ignores browser shortcuts', () => {
    expect(isSkipKey(key('r', { metaKey: true }))).toBe(false)
    expect(isSkipKey(key('l', { ctrlKey: true }))).toBe(false)
    expect(isSkipKey(key('ArrowLeft', { altKey: true }))).toBe(false)
  })
})

describe('isActivationKey', () => {
  it('accepts Enter and Space', () => {
    expect(isActivationKey(key('Enter'))).toBe(true)
    expect(isActivationKey(key(' '))).toBe(true)
  })

  it('rejects other keys, auto-repeat and shortcuts', () => {
    expect(isActivationKey(key('a'))).toBe(false)
    expect(isActivationKey(key('Enter', { repeat: true }))).toBe(false)
    expect(isActivationKey(key('Enter', { metaKey: true }))).toBe(false)
  })
})

describe('timeline', () => {
  it('stays within the 1.6 s entrance budget and a 250-350 ms exit', () => {
    expect(INTRO_MS).toBeLessThanOrEqual(1600)
    expect(INTRO_DELAYS.button * 1000).toBeLessThan(INTRO_MS)
    expect(EXIT_MS).toBeGreaterThanOrEqual(250)
    expect(EXIT_MS).toBeLessThanOrEqual(350)
    expect(NAV_DELAY_MS).toBeLessThan(EXIT_MS)
  })
})
