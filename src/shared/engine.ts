import { BOT_NAMES, EMPTY_ROOM_MS, MAX_PLAYERS, MIN_PLAYERS } from './constants'
import { sameName, validateName } from './validation'
import type { Modifier, Move, Phase, RoundResult } from '../types/game'

export type Seat = {
  id: string
  name: string
  isBot: boolean
  connected: boolean
  left: boolean
  total: number
  joinedAt: number
  disconnectedAt: number | null
}

export type Room = {
  code: string
  phase: Phase
  hostId: string | null
  round: number
  modifiers: Modifier[]
  seats: Seat[]
  moves: Record<string, Move> // locked moves this round, server-only
  botPlan: Record<string, { at: number; move: Move }> // bot locks not yet due
  endsAt: number | null
  revealUntil: number | null
  history: RoundResult[]
  lastResult: RoundResult | null
  winnerIds: string[]
  cleanupAt: number | null
  closed: boolean
}

export type Ctx = { now: number; rng: () => number }

export type Action =
  | { type: 'join'; playerId: string; name: string }
  | { type: 'reconnect'; playerId: string }
  | { type: 'disconnect'; playerId: string }
  | { type: 'leave'; playerId: string }
  | { type: 'addBot'; by: string }
  | { type: 'removeBot'; by: string; botId: string }
  | { type: 'start'; by: string }
  | { type: 'submitMove'; by: string; move: Move }
  | { type: 'next'; by: string }
  | { type: 'playAgain'; by: string }

type Result = { room: Room; error?: string }

export function newRoom(code: string, ctx: Ctx): Room {
  return {
    code,
    phase: 'lobby',
    hostId: null,
    round: 0,
    modifiers: [],
    seats: [],
    moves: {},
    botPlan: {},
    endsAt: null,
    revealUntil: null,
    history: [],
    lastResult: null,
    winnerIds: [],
    cleanupAt: ctx.now + EMPTY_ROOM_MS,
    closed: false,
  }
}

function fail(room: Room, error: string): Result {
  return { room, error }
}

function isConnectedHuman(seat: Seat): boolean {
  return !seat.isBot && seat.connected && !seat.left
}

function recomputeCleanup(room: Room, now: number): Room {
  const anyHuman = room.seats.some(isConnectedHuman)
  return { ...room, cleanupAt: anyHuman ? null : now + EMPTY_ROOM_MS }
}

// Keep a current connected host; otherwise the earliest-joined connected human, or null.
function recomputeHost(room: Room): Room {
  const current = room.seats.find((s) => s.id === room.hostId)
  if (current && isConnectedHuman(current)) return room
  const next = room.seats
    .filter(isConnectedHuman)
    .reduce<Seat | null>((best, s) => (best === null || s.joinedAt < best.joinedAt ? s : best), null)
  return { ...room, hostId: next ? next.id : null }
}

function settle(room: Room, now: number): Result {
  return { room: recomputeCleanup(recomputeHost(room), now) }
}

function nextBotId(room: Room): string {
  let n = 1
  while (room.seats.some((s) => s.id === `bot-${n}`)) n++
  return `bot-${n}`
}

export function step(room: Room, action: Action, ctx: Ctx): Result {
  switch (action.type) {
    case 'join': {
      if (room.phase !== 'lobby') return fail(room, 'Game already started')
      if (room.seats.length >= MAX_PLAYERS) return fail(room, 'Room is full')
      if (room.seats.some((s) => s.id === action.playerId)) return fail(room, 'Already in the room')
      const v = validateName(action.name)
      if ('error' in v) return fail(room, v.error)
      if (room.seats.some((s) => sameName(s.name, v.name))) return fail(room, 'Name already taken')
      const seat: Seat = {
        id: action.playerId, name: v.name, isBot: false, connected: true, left: false,
        total: 0, joinedAt: ctx.now, disconnectedAt: null,
      }
      return settle({ ...room, seats: [...room.seats, seat] }, ctx.now)
    }
    case 'reconnect': {
      if (!room.seats.some((s) => s.id === action.playerId)) return fail(room, 'Player not in the room')
      const seats = room.seats.map((s) =>
        s.id === action.playerId ? { ...s, connected: true, disconnectedAt: null } : s,
      )
      return settle({ ...room, seats }, ctx.now)
    }
    case 'disconnect': {
      if (room.phase !== 'lobby') return { room } // Task 4 handles non-lobby
      const seats = room.seats.map((s) =>
        s.id === action.playerId ? { ...s, connected: false, disconnectedAt: ctx.now } : s,
      )
      return settle({ ...room, seats }, ctx.now)
    }
    case 'leave': {
      if (room.phase !== 'lobby') return { room } // Task 4 handles non-lobby
      return settle({ ...room, seats: room.seats.filter((s) => s.id !== action.playerId) }, ctx.now)
    }
    case 'addBot': {
      if (action.by !== room.hostId) return fail(room, 'Only the host can do that')
      if (room.phase !== 'lobby') return fail(room, 'Game already started')
      if (room.seats.length >= MAX_PLAYERS) return fail(room, 'Room is full')
      const name = BOT_NAMES.find((n) => !room.seats.some((s) => sameName(s.name, n)))
      if (name === undefined) return fail(room, 'No more bot names available')
      const bot: Seat = {
        id: nextBotId(room), name, isBot: true, connected: true, left: false,
        total: 0, joinedAt: ctx.now, disconnectedAt: null,
      }
      return settle({ ...room, seats: [...room.seats, bot] }, ctx.now)
    }
    case 'removeBot': {
      if (action.by !== room.hostId) return fail(room, 'Only the host can do that')
      if (room.phase !== 'lobby') return fail(room, 'Game already started')
      if (!room.seats.some((s) => s.id === action.botId && s.isBot)) return fail(room, 'Bot not found')
      return settle({ ...room, seats: room.seats.filter((s) => s.id !== action.botId) }, ctx.now)
    }
    case 'start': {
      if (action.by !== room.hostId) return fail(room, 'Only the host can do that')
      if (room.phase !== 'lobby') return fail(room, 'Game already started')
      if (room.seats.length < MIN_PLAYERS) return fail(room, 'At least 2 players are needed')
      // Task 4: open round 1
      return { room }
    }
    default:
      return { room } // Task 4: submitMove, next, playAgain
  }
}
