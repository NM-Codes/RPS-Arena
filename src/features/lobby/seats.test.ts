import { describe, expect, it } from 'vitest'
import type { PlayerView } from '../../types/game'
import { aiMarker, buildAgentPrompt, buildInviteUrl, mcpAddCommand, mcpUrl, buildSeatSlots, buildShareText, idleStatus, presenceText, seatSummary } from './seats'

const p = (id: string): PlayerView => ({ id, name: id, isBot: false, isAgent: false, hasLocked: false, total: 0, connected: true, left: false })

describe('buildSeatSlots', () => {
  it('fills seats first and pads with open ones up to max', () => {
    const slots = buildSeatSlots([p('a'), p('b'), p('c')], 10)
    expect(slots).toHaveLength(10)
    expect(slots.filter((s) => s.kind === 'filled')).toHaveLength(3)
    expect(slots[3]).toEqual({ kind: 'open', key: 'open-0' })
    expect(new Set(slots.map((s) => s.key)).size).toBe(10)
  })
  it('has no open seats when full and never exceeds max', () => {
    const slots = buildSeatSlots(Array.from({ length: 12 }, (_, i) => p(`p${i}`)), 10)
    expect(slots).toHaveLength(10)
    expect(slots.every((s) => s.kind === 'filled')).toBe(true)
  })
  it('is all open with no players', () => {
    expect(buildSeatSlots([], 4).every((s) => s.kind === 'open')).toBe(true)
  })
})

describe('text helpers', () => {
  it('summarises seats', () => expect(seatSummary(3, 10)).toBe('3 of 10 seats filled · 7 open'))
  it('builds the invite url', () => {
    expect(buildInviteUrl('https://rps.example', 'ABCD')).toBe('https://rps.example/?room=ABCD')
  })
  it('builds share text with and without a room name', () => {
    expect(buildShareText('Friday', 'ABCD')).toContain('"Friday"')
    expect(buildShareText('  ', 'ABCD')).toBe('Join my Rock Paper Scissors room. Code: ABCD')
  })
  it('picks the idle status', () => {
    expect(idleStatus(1, true)).toBe('Waiting for players')
    expect(idleStatus(2, true)).toBe('Ready when you are')
    expect(idleStatus(2, false)).toBe('Waiting for the host to start')
  })
  it('maps presence to text', () => {
    expect(presenceText({ connected: true, left: false })).toBeNull()
    expect(presenceText({ connected: false, left: false })).toBe('Disconnected')
    expect(presenceText({ connected: false, left: true })).toBe('Left')
  })
})

describe('aiMarker', () => {
  it('has no marker for humans', () => {
    expect(aiMarker(p('a'))).toBeNull()
  })
  it('names bots and AI agents differently', () => {
    expect(aiMarker({ isBot: true, isAgent: false })).toEqual({ kind: 'bot', label: 'Bot', srText: '' })
    expect(aiMarker({ isBot: false, isAgent: true })).toEqual({ kind: 'agent', label: 'AI', srText: ' agent' })
  })
})

describe('mcpUrl', () => {
  it('uses the page origin in production', () => {
    expect(mcpUrl('https://rps-arena.enem-dev.workers.dev')).toBe('https://rps-arena.enem-dev.workers.dev/mcp')
  })
  it('points a localhost page at the Worker port, since Vite does not serve /mcp', () => {
    expect(mcpUrl('http://localhost:5173')).toBe('http://localhost:8787/mcp')
    expect(mcpUrl('http://127.0.0.1:5173')).toBe('http://127.0.0.1:8787/mcp')
  })
})

describe('agent connect texts', () => {
  const origin = 'https://rps-arena.enem-dev.workers.dev'
  it('builds the Claude Code command', () => {
    expect(mcpAddCommand(origin)).toBe('claude mcp add --transport http rps-arena https://rps-arena.enem-dev.workers.dev/mcp')
  })
  it('puts the room code and the server URL in the prompt, and says what to do without the tools', () => {
    const prompt = buildAgentPrompt(origin, 'K7QX')
    expect(prompt).toContain('room K7QX')
    expect(prompt).toContain('join_game with code "K7QX"')
    expect(prompt).toContain('https://rps-arena.enem-dev.workers.dev/mcp')
    expect(prompt).toContain('tell me instead of guessing')
  })
})
