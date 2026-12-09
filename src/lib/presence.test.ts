import { describe, expect, it } from 'vitest'
import { presenceLabel } from './presence'

describe('presenceLabel', () => {
  it('is null for a connected player', () => {
    expect(presenceLabel({ connected: true, left: false })).toBeNull()
  })
  it('is away when disconnected', () => {
    expect(presenceLabel({ connected: false, left: false })).toBe('away')
  })
  it('is left when the player left, even if also disconnected', () => {
    expect(presenceLabel({ connected: false, left: true })).toBe('left')
    expect(presenceLabel({ connected: true, left: true })).toBe('left')
  })
})
