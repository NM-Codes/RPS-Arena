import { describe, expect, it } from 'vitest'
import { formatPoints, formatSigned } from './moves'

describe('formatSigned', () => {
  it('prefixes positive values with a plus sign', () => {
    expect(formatSigned(0.5)).toBe('+0.5')
  })

  it('uses a real minus sign for negative values', () => {
    expect(formatSigned(-0.5)).toBe('−0.5')
  })
})

describe('formatPoints', () => {
  it('shows two decimals', () => {
    expect(formatPoints(2 / 3)).toBe('0.67')
  })
})
