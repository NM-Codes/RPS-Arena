import { describe, expect, it } from 'vitest'
import { MAX_PLAYERS, MIN_PLAYERS, ROOM_NAME_MAX, ROUND_MS } from '../../shared/constants'
import { TOTAL_ROUNDS } from '../../shared/modifiers'
import { createErrorField, createFieldError, createInfoChips, roomCountMessage, roomNameError } from './createForm'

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
  it('sends room name errors to the room name field and name errors to the name', () => {
    expect(createErrorField('Room name must be at most 30 characters')).toBe('roomName')
    expect(createErrorField('Name is required')).toBe('name')
    expect(createErrorField('Name already taken')).toBe('name')
  })
  it('shows errors about the attempt itself by the submit button', () => {
    expect(createErrorField('Connection problem, try again')).toBe('form')
    expect(createErrorField('Too many rooms created, try again in a minute')).toBe('form')
  })
})

describe('createFieldError', () => {
  it('checks the name first, then the room name', () => {
    expect(createFieldError('', 'x'.repeat(ROOM_NAME_MAX + 1))).toEqual({ field: 'name', error: 'Name is required' })
    expect(createFieldError('Najah', 'x'.repeat(ROOM_NAME_MAX + 1))?.field).toBe('roomName')
  })
  it('passes a valid name with an empty room name', () => {
    expect(createFieldError('  Najah ', '')).toBeNull()
  })
})

describe('createInfoChips', () => {
  it('derives the settings from the engine constants', () => {
    expect(createInfoChips()).toEqual([
      `${TOTAL_ROUNDS} rounds`,
      `${MIN_PLAYERS}-${MAX_PLAYERS} players`,
      `${ROUND_MS / 1000} s per round`,
      'Bots allowed',
    ])
  })
})

describe('roomCountMessage', () => {
  it('pluralises', () => {
    expect(roomCountMessage(0)).toBe('No open rooms')
    expect(roomCountMessage(1)).toBe('1 open room')
    expect(roomCountMessage(4)).toBe('4 open rooms')
  })
})
