import { describe, expect, it } from 'vitest'
import {
  VIEWS,
  afterTutorial,
  afterWelcome,
  initialView,
  isView,
  parseRoomParam,
  readNavEntry,
  toHistoryState,
  urlWithoutRoomParam,
} from './nav'

describe('initialView', () => {
  it('shows welcome on a first visit, before the tutorial was finished or skipped', () => {
    expect(initialView({ tutorialSeen: false, hasSession: false, roomParam: null })).toBe('welcome')
  })
  it('goes straight to the menu for a returning visitor', () => {
    expect(initialView({ tutorialSeen: true, hasSession: false, roomParam: null })).toBe('menu')
  })
  it('goes to the menu when a room session will resume', () => {
    expect(initialView({ tutorialSeen: false, hasSession: true, roomParam: null })).toBe('menu')
  })
  it('opens join for an invite link, also with a session', () => {
    expect(initialView({ tutorialSeen: false, hasSession: false, roomParam: 'ABCD' })).toBe('join')
    expect(initialView({ tutorialSeen: true, hasSession: true, roomParam: 'ABCD' })).toBe('join')
  })
})

describe('afterWelcome / afterTutorial', () => {
  it('shows the tutorial only the first time', () => {
    expect(afterWelcome(false)).toBe('tutorial')
    expect(afterWelcome(true)).toBe('menu')
  })
  it('ends the tutorial in the menu', () => {
    expect(afterTutorial()).toBe('menu')
  })
})

describe('isView', () => {
  it('accepts every view and nothing else', () => {
    for (const v of VIEWS) expect(isView(v)).toBe(true)
    expect(isView('lobby')).toBe(false)
    expect(isView(undefined)).toBe(false)
    expect(isView(3)).toBe(false)
  })
})

describe('parseRoomParam', () => {
  it('normalises a valid code', () => {
    expect(parseRoomParam('?room=abcd')).toBe('ABCD')
    expect(parseRoomParam('?x=1&room=WXYZ')).toBe('WXYZ')
    expect(parseRoomParam('?room=%20abcd%20')).toBe('ABCD')
  })
  it('returns null when missing or invalid', () => {
    expect(parseRoomParam('')).toBeNull()
    expect(parseRoomParam('?room=')).toBeNull()
    expect(parseRoomParam('?room=ABC')).toBeNull()
    expect(parseRoomParam('?room=ABCDE')).toBeNull()
    expect(parseRoomParam('?room=AB0I')).toBeNull() // 0 and I are not in the alphabet
    expect(parseRoomParam('?room=<scr')).toBeNull()
  })
})

describe('history entries', () => {
  it('round-trips through history.state and keeps foreign keys', () => {
    const state = toHistoryState({ view: 'create', index: 2 }, { other: true })
    expect(state.other).toBe(true)
    expect(readNavEntry(state)).toEqual({ view: 'create', index: 2 })
  })
  it('ignores entries the app did not create', () => {
    expect(readNavEntry(null)).toBeNull()
    expect(readNavEntry('menu')).toBeNull()
    expect(readNavEntry({ rpsView: 'lobby', rpsIndex: 1 })).toBeNull()
  })
  it('treats a broken index as the first entry', () => {
    expect(readNavEntry({ rpsView: 'menu', rpsIndex: -1 })).toEqual({ view: 'menu', index: 0 })
    expect(readNavEntry({ rpsView: 'menu' })).toEqual({ view: 'menu', index: 0 })
  })
})

describe('urlWithoutRoomParam', () => {
  it('drops only the room parameter', () => {
    expect(urlWithoutRoomParam('https://rps.example/?room=ABCD')).toBe('/')
    expect(urlWithoutRoomParam('https://rps.example/?a=1&room=ABCD#x')).toBe('/?a=1#x')
    expect(urlWithoutRoomParam('https://rps.example/')).toBe('/')
  })
})
