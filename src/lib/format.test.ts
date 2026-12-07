import { describe, expect, it } from 'vitest'
import { formatPoints, formatSigned } from './format'

describe('formatPoints', () => {
  it('shows integers with one decimal', () => {
    expect(formatPoints(3)).toBe('3.0')
    expect(formatPoints(0)).toBe('0.0')
  })

  it('keeps a single decimal for halves and tenths', () => {
    expect(formatPoints(2.5)).toBe('2.5')
    expect(formatPoints(0.6)).toBe('0.6')
  })

  it('rounds thirds to two decimals', () => {
    expect(formatPoints(2 / 3)).toBe('0.67')
    expect(formatPoints(1 / 3)).toBe('0.33')
  })

  it('uses a real minus sign for negative values', () => {
    expect(formatPoints(-0.5)).toBe('−0.5')
    expect(formatPoints(-2 / 3)).toBe('−0.67')
  })

  it('shows negative zero as 0.0', () => {
    expect(formatPoints(-0)).toBe('0.0')
    expect(formatPoints(-0.001)).toBe('0.0')
  })

  it('hides float noise', () => {
    expect(formatPoints(0.30000000000000004)).toBe('0.3')
    expect(formatPoints(0.1 + 0.2)).toBe('0.3')
  })
})

describe('formatSigned', () => {
  it('prefixes positive values with a plus sign', () => {
    expect(formatSigned(0.5)).toBe('+0.5')
    expect(formatSigned(1)).toBe('+1.0')
  })

  it('uses a real minus sign for negative values', () => {
    expect(formatSigned(-0.5)).toBe('−0.5')
  })

  it('shows zero and negative zero without a sign', () => {
    expect(formatSigned(0)).toBe('0.0')
    expect(formatSigned(-0)).toBe('0.0')
  })

  it('follows the same rounding rule', () => {
    expect(formatSigned(2 / 3)).toBe('+0.67')
    expect(formatSigned(0.30000000000000004)).toBe('+0.3')
  })
})
