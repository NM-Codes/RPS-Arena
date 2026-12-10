import { describe, expect, it } from 'vitest'
import { NAME_MAX } from '../../shared/constants'
import { initialName, isNameError, nameToRemember, visibleNotice } from './entryForm'

describe('initialName', () => {
  it('prefills the stored name, trimmed and cut to the field limit', () => {
    expect(initialName('')).toBe('')
    expect(initialName('  Najah ')).toBe('Najah')
    expect(initialName('x'.repeat(NAME_MAX + 5))).toHaveLength(NAME_MAX)
  })
})

describe('nameToRemember', () => {
  it('stores the trimmed valid name', () => {
    expect(nameToRemember('  Najah  ')).toBe('Najah')
  })
  it('stores nothing for an empty or too long name', () => {
    expect(nameToRemember('   ')).toBeNull()
    expect(nameToRemember('x'.repeat(NAME_MAX + 1))).toBeNull()
  })
})

describe('isNameError', () => {
  it('recognises name messages only', () => {
    expect(isNameError('Name is required')).toBe(true)
    expect(isNameError('Name already taken')).toBe(true)
    expect(isNameError('Room name is required')).toBe(false)
    expect(isNameError('Connection problem, try again')).toBe(false)
  })
})

describe('visibleNotice', () => {
  const none = { dismissed: '', fieldErrors: [] as string[] }
  it('shows a fresh notice', () => {
    expect(visibleNotice('Room closed', none)).toBe('Room closed')
    expect(visibleNotice('', none)).toBe('')
  })
  it('hides a notice the user dismissed by submitting again', () => {
    expect(visibleNotice('Room not found', { ...none, dismissed: 'Room not found' })).toBe('')
    expect(visibleNotice('Room closed', { ...none, dismissed: 'Room not found' })).toBe('Room closed')
  })
  it('hides a notice that a field error already shows', () => {
    expect(visibleNotice('Room is full', { ...none, fieldErrors: ['', 'Room is full'] })).toBe('')
  })
  it('hides a notice that the list error already shows', () => {
    expect(visibleNotice('Room is full', { ...none, listError: 'ABCD: Room is full' })).toBe('')
    expect(visibleNotice('Room closed', { ...none, listError: 'ABCD: Room is full' })).toBe('Room closed')
  })
})
