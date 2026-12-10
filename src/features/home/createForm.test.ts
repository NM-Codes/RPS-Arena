import { describe, expect, it } from 'vitest'
import { ROOM_NAME_MAX } from '../../shared/constants'
import { createErrorField, roomCountMessage, roomNameError } from './createForm'

describe('roomNameError', () => {
  it('accepts empty and whitespace-only (the default is used)', () => {
    expect(roomNameError('')).toBe('')
    expect(roomNameError('   ')).toBe('')
  })
  it('accepts a normal name and the maximum length', () => {
    expect(roomNameError('Friday night')).toBe('')
    expect(roomNameError('x'.repeat(ROOM_NAME_MAX))).toBe('')
  })
  it('rejects too long and control characters', () => {
    expect(roomNameError('x'.repeat(ROOM_NAME_MAX + 1))).toMatch(/at most/)
    expect(roomNameError('bad\u0007name')).not.toBe('')
  })
})

describe('createErrorField', () => {
  it('sends room name errors to the room name field, everything else to the name', () => {
    expect(createErrorField('Room name must be at most 30 characters')).toBe('roomName')
    expect(createErrorField('Name is required')).toBe('name')
    expect(createErrorField('Connection problem, try again')).toBe('name')
  })
})

describe('roomCountMessage', () => {
  it('pluralises', () => {
    expect(roomCountMessage(0)).toBe('No open rooms')
    expect(roomCountMessage(1)).toBe('1 open room')
    expect(roomCountMessage(4)).toBe('4 open rooms')
  })
})
