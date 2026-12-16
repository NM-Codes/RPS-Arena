import { BOT_STRATEGIES } from './bots'
import { GAME_STARTED, HOST_ONLY, NAME_TAKEN, ROOM_FULL } from './errors'
import {
  AGENT_LEASE_MS, AGENT_RENEW_MS, BOT_MAX_DELAY_MS, BOT_MIN_DELAY_MS, BOT_NAMES, EMPTY_ROOM_MS, FINISHED_ROOM_MS, LOBBY_COUNTDOWN_MS, LOBBY_GRACE_MS,
  MAX_PLAYERS, MIN_PLAYERS, PAUSE_MAX_MS, RESUME_MIN_MS, REVEAL_MS, ROUND_MS,
} from './constants'
import { drawModifiers, TOTAL_ROUNDS } from './modifiers'
import { getWinners, scoreRound } from './scoring'
import { sameName, validateName } from './validation'
import type { GameView, Modifier, Move, Phase, RoomSummary, RoundResult } from '../types/game'

export type Seat = {
  id: string
  name: string
  isBot: boolean
  isAgent: boolean // an AI agent seat driven through /mcp; connected is kept by a lease
  connected: boolean
  left: boolean // left a started game: seat kept for the scoreboard, never resumable
  total: number
  joinedAt: number
  disconnectedAt: number | null
  /** Last agent call (epoch ms); null for humans and bots. */
  lastSeenAt: number | null
}

export type Room = {
  code: string
  name: string
  phase: Phase
  hostId: string | null
  round: number
  modifiers: Modifier[]
  seats: Seat[]
  moves: Record<string, Move> // locked moves this round, server-only
  botPlan: Record<string, { at: number; move: Move }> // bot locks not yet due
  endsAt: number | null
  revealUntil: number | null
  /** A running pause of the reveal (then `revealUntil` is null): who paused, time left, and when it resumes by itself. */
  pause: { by: string; leftMs: number; until: number } | null
  history: RoundResult[]
  lastResult: RoundResult | null
  winnerIds: string[]
  /** When the room last became free of present players (connected humans or live agents); null while one is present. */
  emptySince: number | null
  /** When the game entered 'finished'; null otherwise (cleared by playAgain). */
  finishedAt: number | null
  /** min(emptySince + EMPTY_ROOM_MS, finishedAt + FINISHED_ROOM_MS), or null. */
  cleanupAt: number | null
  /** When the lobby countdown ends (epoch ms); null while fewer than 2 seats. */
  lobbyStartsAt: number | null
  /** Agent ids that asked to end the reveal early; cleared with each round. */
  ready: string[]
  closed: boolean
}

export type Ctx = { now: number; rng: () => number }

export type Action =
  | { type: 'join'; playerId: string; name: string }
  | { type: 'agentJoin'; playerId: string; name: string }
  | { type: 'agentSeen'; playerId: string }
  | { type: 'agentReady'; playerId: string }
  | { type: 'reconnect'; playerId: string }
  | { type: 'disconnect'; playerId: string }
  | { type: 'leave'; playerId: string }
  | { type: 'addBot'; by: string }
  | { type: 'removeBot'; by: string; botId: string }
  | { type: 'start'; by: string }
  | { type: 'submitMove'; by: string; move: Move }
  | { type: 'next'; by: string }
  | { type: 'pause'; by: string }
  | { type: 'resume'; by: string }
  | { type: 'playAgain'; by: string }

type Result = { room: Room; error?: string }

export function newRoom(code: string, ctx: Ctx, name: string): Room {
  return {
    code,
    name,
    phase: 'lobby',
    hostId: null,
    round: 0,
    modifiers: [],
    seats: [],
    moves: {},
    botPlan: {},
    endsAt: null,
    revealUntil: null,
    pause: null,
    history: [],
    lastResult: null,
    winnerIds: [],
    emptySince: ctx.now, // a new room has no present player yet
    finishedAt: null,
    cleanupAt: ctx.now + EMPTY_ROOM_MS,
    lobbyStartsAt: null,
    ready: [],
    closed: false,
  }
}

// ---------- small helpers ----------

function fail(room: Room, error: string): Result {
  return { room, error }
}

function findSeat(room: Room, id: string): Seat | undefined {
  return room.seats.find((s) => s.id === id)
}

// A present player: connected, not left, not a bot. An agent counts while its lease keeps it connected.
function isPresent(seat: Seat): boolean {
  return !seat.isBot && seat.connected && !seat.left
}

// Host eligibility: a present player that is not an agent.
function isHuman(seat: Seat): boolean {
  return isPresent(seat) && !seat.isAgent
}

function hasLocked(room: Room, id: string): boolean {
  return Object.hasOwn(room.moves, id)
}

function updateSeat(room: Room, id: string, patch: Partial<Seat>): Room {
  return { ...room, seats: room.seats.map((s) => (s.id === id ? { ...s, ...patch } : s)) }
}

function pickIndex(rng: () => number, length: number): number {
  return Math.min(length - 1, Math.floor(rng() * length))
}

// emptySince is stamped once when the last present player goes and kept until one is back,
// so actions in a bot-only room never slide the cleanup deadline.
function recomputeCleanup(room: Room, now: number): Room {
  const emptySince = room.seats.some(isPresent) ? null : (room.emptySince ?? now)
  const deadlines: number[] = []
  if (emptySince !== null) deadlines.push(emptySince + EMPTY_ROOM_MS)
  if (room.finishedAt !== null) deadlines.push(room.finishedAt + FINISHED_ROOM_MS)
  return { ...room, emptySince, cleanupAt: deadlines.length > 0 ? Math.min(...deadlines) : null }
}

// The creator keeps the host role while their seat is in the room (spec: "Host role"). It passes
// to the earliest-joined connected human only when the host is gone: the seat was removed (lobby
// Leave or the 60 s lobby grace), the host left a started game, or the host is disconnected in
// 'finished'. A host who disconnects in 'lobby', 'choosing' or 'reveal' intentionally keeps the role
// and has it back on reconnect; only a finished-phase disconnect hands it over. hostId is null when
// a handover is due and no human is connected; the next connected human (join or reconnect) fills it.
function recomputeHost(room: Room): Room {
  const current = findSeat(room, room.hostId ?? '')
  if (current && !current.left && (current.connected || room.phase !== 'finished')) return room
  const next = room.seats
    .filter(isHuman)
    .reduce<Seat | null>((best, s) => (best === null || s.joinedAt < best.joinedAt ? s : best), null)
  return { ...room, hostId: next ? next.id : null }
}

function settle(room: Room, now: number): Room {
  return recomputeCleanup(recomputeHost(room), now)
}

function nextBotId(room: Room): string {
  let n = 1
  while (room.seats.some((s) => s.id === `bot-${n}`)) n++
  return `bot-${n}`
}

// ---------- rounds ----------

// Opens round N. Every bot decides its move now, but it only enters `moves` when tick reaches `at`.
function openRound(room: Room, round: number, ctx: Ctx): Room {
  const modifier = room.modifiers[round - 1]
  const botPlan: Room['botPlan'] = {}
  for (const seat of room.seats) {
    if (!seat.isBot) continue
    const strategy = BOT_STRATEGIES[pickIndex(ctx.rng, BOT_STRATEGIES.length)]
    const at = ctx.now + BOT_MIN_DELAY_MS + ctx.rng() * (BOT_MAX_DELAY_MS - BOT_MIN_DELAY_MS)
    botPlan[seat.id] = { at, move: strategy.pick(room.history, modifier) }
  }
  return {
    ...room, phase: 'choosing', round, moves: {}, botPlan,
    endsAt: ctx.now + ROUND_MS, revealUntil: null, lastResult: null, ready: [],
  }
}

function reveal(room: Room, now: number): Room {
  const modifier = room.modifiers[room.round - 1]
  const moves: Record<string, Move | null> = {}
  const counts: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 }
  for (const seat of room.seats) {
    const move = hasLocked(room, seat.id) ? room.moves[seat.id] : null
    moves[seat.id] = move
    if (move !== null) counts[move]++
  }
  const points = scoreRound(moves, modifier)
  const result: RoundResult = { round: room.round, modifier, counts, moves, points }
  return {
    ...room,
    phase: 'reveal',
    endsAt: null,
    revealUntil: now + REVEAL_MS,
    pause: null,
    botPlan: {},
    seats: room.seats.map((s) => ({ ...s, total: s.total + (points[s.id] ?? 0) })),
    history: [...room.history, result],
    lastResult: result,
  }
}

// A seat can still lock if it is a bot that has not locked yet (its lock may be pending),
// or a present player (human or live agent) without a move. Disconnected or left players never hold a round up.
function canStillLock(room: Room, seat: Seat): boolean {
  if (hasLocked(room, seat.id)) return false
  return seat.isBot || isPresent(seat)
}

function maybeRevealEarly(room: Room, now: number): Room {
  if (room.phase !== 'choosing') return room
  if (room.seats.some((s) => canStillLock(room, s))) return room
  return reveal(room, now)
}

function finish(room: Room, now: number): Room {
  const totals = Object.fromEntries(room.seats.map((s) => [s.id, s.total]))
  return {
    ...room, phase: 'finished', moves: {}, botPlan: {}, endsAt: null, revealUntil: null,
    lastResult: null, ready: [], winnerIds: getWinners(totals), finishedAt: now,
  }
}

// From 'reveal': open the next round, or finish after the last one.
function advance(room: Room, ctx: Ctx): Room {
  const base: Room = { ...room, pause: null }
  return room.round >= TOTAL_ROUNDS ? finish(base, ctx.now) : openRound(base, room.round + 1, ctx)
}

// Ends a pause: the countdown continues with what was left (at least RESUME_MIN_MS, so the 3-2-1 can play).
function resumeReveal(room: Room, now: number): Room {
  if (room.pause === null) return room
  return { ...room, pause: null, revealUntil: now + Math.max(room.pause.leftMs, RESUME_MIN_MS) }
}

// Shared by the host's start and the lobby countdown.
function startGame(room: Room, ctx: Ctx): Room {
  const fresh: Room = {
    ...room,
    modifiers: drawModifiers(ctx.rng),
    seats: room.seats.map((s) => ({ ...s, total: 0 })),
    history: [], winnerIds: [], finishedAt: null, lobbyStartsAt: null,
  }
  return openRound(fresh, 1, ctx)
}

function seatCount(room: Room): number {
  return room.seats.filter((s) => !s.left).length
}

// Countdown rule: runs while >= 2 seats are in the lobby and at least one is a present player
// (a game never starts with nobody watching). It is never restarted by later joins, and cancelled
// when the conditions stop holding. Outside the lobby there is no countdown.
export function lobbyCountdown(room: Room, ctx: Ctx): Room {
  if (room.closed) return room
  const allowed = room.phase === 'lobby' && seatCount(room) >= MIN_PLAYERS && room.seats.some(isPresent)
  if (!allowed) return room.lobbyStartsAt === null ? room : { ...room, lobbyStartsAt: null }
  return room.lobbyStartsAt === null ? { ...room, lobbyStartsAt: ctx.now + LOBBY_COUNTDOWN_MS } : room
}

// Early end of the reveal: with no present human, once every present agent is ready (and at least one
// is present), the reveal ends at once. `ready` ids of agents that are no longer present are ignored.
// advance leaves 'reveal' and clears `ready`, so applying this again is a no-op.
// step runs it before lobbyCountdown only for readability: the two phases never overlap.
export function earlyReveal(room: Room, ctx: Ctx): Room {
  if (room.closed || room.phase !== 'reveal') return room
  if (room.seats.some(isHuman)) return room
  const agents = room.seats.filter((s) => s.isAgent && isPresent(s))
  if (agents.length === 0 || !agents.every((s) => room.ready.includes(s.id))) return room
  return settle(advance(room, ctx), ctx.now)
}

// ---------- step ----------

export function step(room: Room, action: Action, ctx: Ctx): Result {
  const res = stepAction(room, action, ctx)
  if (res.error !== undefined) return res
  const next = earlyReveal(res.room, ctx)
  // Only taking the last seat (join or addBot) starts a full room at once.
  if ((action.type === 'join' || action.type === 'agentJoin' || action.type === 'addBot') && !next.closed && next.phase === 'lobby'
    && seatCount(next) >= MAX_PLAYERS) {
    return { room: settle(startGame(next, ctx), ctx.now) }
  }
  return { room: lobbyCountdown(next, ctx) }
}

// Shared by join and agentJoin: the same lobby, capacity and name rules for every kind of player.
function checkJoin(room: Room, playerId: string, name: string): { name: string } | { error: string } {
  if (room.phase !== 'lobby') return { error: GAME_STARTED }
  if (room.seats.length >= MAX_PLAYERS) return { error: ROOM_FULL }
  if (room.seats.some((s) => s.id === playerId)) return { error: 'Already in the room' }
  const v = validateName(name)
  if ('error' in v) return { error: v.error }
  if (room.seats.some((s) => sameName(s.name, v.name))) return { error: NAME_TAKEN }
  return { name: v.name }
}

function stepAction(room: Room, action: Action, ctx: Ctx): Result {
  const now = ctx.now
  switch (action.type) {
    case 'join':
    case 'agentJoin': {
      const isAgent = action.type === 'agentJoin'
      const v = checkJoin(room, action.playerId, action.name)
      if ('error' in v) return fail(room, v.error)
      const seat: Seat = {
        id: action.playerId, name: v.name, isBot: false, isAgent, connected: true, left: false,
        total: 0, joinedAt: now, disconnectedAt: null, lastSeenAt: isAgent ? now : null,
      }
      return { room: settle({ ...room, seats: [...room.seats, seat] }, now) }
    }
    case 'agentSeen': {
      // Renews the lease. Within AGENT_RENEW_MS the same room is returned so nothing is written.
      const seat = findSeat(room, action.playerId)
      if (!seat || !seat.isAgent || seat.left) return fail(room, 'Player not in the room')
      if (seat.connected && seat.lastSeenAt !== null && now - seat.lastSeenAt < AGENT_RENEW_MS) return { room }
      const renewed = updateSeat(room, seat.id, { lastSeenAt: now, connected: true, disconnectedAt: null })
      return { room: seat.connected ? renewed : settle(renewed, now) }
    }
    case 'agentReady': {
      // Ready means "has called wait_for_next_round after locking". Silent no-op outside that window.
      const seat = findSeat(room, action.playerId)
      if (!seat || !seat.isAgent || !isPresent(seat)) return fail(room, 'Player not in the room')
      const inWindow = room.phase === 'reveal' || (room.phase === 'choosing' && hasLocked(room, seat.id))
      if (!inWindow || room.ready.includes(seat.id)) return { room }
      return { room: { ...room, ready: [...room.ready, seat.id] } }
    }
    case 'reconnect': {
      // A seat that left a started game is gone for good.
      const seat = findSeat(room, action.playerId)
      if (!seat || seat.left) return fail(room, 'Player not in the room')
      return { room: settle(updateSeat(room, seat.id, { connected: true, disconnectedAt: null }), now) }
    }
    case 'disconnect': {
      const seat = findSeat(room, action.playerId)
      if (!seat || seat.isBot || seat.left) return { room }
      const marked = updateSeat(room, seat.id, { connected: false, disconnectedAt: now })
      return { room: settle(maybeRevealEarly(recomputeHost(marked), now), now) }
    }
    case 'leave': {
      const seat = findSeat(room, action.playerId)
      if (!seat || seat.isBot || seat.left) return { room }
      if (room.phase === 'lobby') {
        return { room: settle({ ...room, seats: room.seats.filter((s) => s.id !== seat.id) }, now) }
      }
      const marked = updateSeat(room, seat.id, { left: true, connected: false })
      return { room: settle(maybeRevealEarly(recomputeHost(marked), now), now) }
    }
    case 'addBot': {
      if (action.by !== room.hostId) return fail(room, HOST_ONLY)
      if (room.phase !== 'lobby') return fail(room, GAME_STARTED)
      if (room.seats.length >= MAX_PLAYERS) return fail(room, ROOM_FULL)
      const name = BOT_NAMES.find((n) => !room.seats.some((s) => sameName(s.name, n)))
      if (name === undefined) return fail(room, 'No more bot names available')
      const bot: Seat = {
        id: nextBotId(room), name, isBot: true, isAgent: false, connected: true, left: false,
        total: 0, joinedAt: now, disconnectedAt: null, lastSeenAt: null,
      }
      return { room: settle({ ...room, seats: [...room.seats, bot] }, now) }
    }
    case 'removeBot': {
      if (action.by !== room.hostId) return fail(room, HOST_ONLY)
      if (room.phase !== 'lobby') return fail(room, GAME_STARTED)
      if (!room.seats.some((s) => s.id === action.botId && s.isBot)) return fail(room, 'Bot not found')
      return { room: settle({ ...room, seats: room.seats.filter((s) => s.id !== action.botId) }, now) }
    }
    case 'start': {
      if (action.by !== room.hostId) return fail(room, HOST_ONLY)
      if (room.phase !== 'lobby') return fail(room, GAME_STARTED)
      if (room.seats.length < MIN_PLAYERS) return fail(room, 'At least 2 players are needed')
      return { room: settle(startGame(room, ctx), now) }
    }
    case 'submitMove': {
      if (room.phase !== 'choosing') return fail(room, 'Not accepting moves right now')
      if (room.endsAt !== null && now >= room.endsAt) return fail(room, 'Time is up')
      const seat = findSeat(room, action.by)
      if (!seat || seat.isBot || seat.left) return fail(room, 'Not accepting moves right now')
      if (hasLocked(room, seat.id)) return fail(room, 'Move already locked in')
      const locked: Room = { ...room, moves: { ...room.moves, [seat.id]: action.move } }
      return { room: settle(maybeRevealEarly(locked, now), now) }
    }
    case 'next': {
      // Silent no-op outside 'reveal', so two simultaneous Next presses advance only one round.
      if (room.phase !== 'reveal') return { room }
      const seat = findSeat(room, action.by)
      if (!seat || seat.left) return fail(room, 'Player not in the room')
      // While paused Next does nothing: the pause is a hold, and skipping it would defeat it.
      if (room.pause !== null) return { room }
      return { room: settle(advance(room, ctx), now) }
    }
    case 'pause':
    case 'resume': {
      // Any present human can pause or resume the reveal for the whole room; agents and bots cannot.
      // Silent no-ops when there is nothing to do, so two simultaneous presses are harmless.
      if (room.phase !== 'reveal') return { room }
      const seat = findSeat(room, action.by)
      if (!seat || seat.left || seat.isBot || seat.isAgent) return fail(room, 'Player not in the room')
      if (action.type === 'resume') return { room: resumeReveal(room, now) }
      if (room.pause !== null || room.revealUntil === null) return { room }
      const pause = { by: seat.id, leftMs: Math.max(0, room.revealUntil - now), until: now + PAUSE_MAX_MS }
      return { room: { ...room, revealUntil: null, pause } }
    }
    case 'playAgain': {
      if (action.by !== room.hostId) return fail(room, HOST_ONLY)
      if (room.phase !== 'finished') return fail(room, 'Game is not finished')
      // Left seats and agent seats go: an agent is not carried into the next game (its token is then
      // invalid) and rejoins by code if it wants another. Disconnected humans keep their seat and get a fresh lobby grace from now, so a
      // player who was away for a long time mid-game can still come back to the lobby.
      const lobby: Room = {
        ...room,
        phase: 'lobby', round: 0, modifiers: [], moves: {}, botPlan: {},
        endsAt: null, revealUntil: null, pause: null, history: [], lastResult: null, winnerIds: [], finishedAt: null, lobbyStartsAt: null,
        seats: room.seats
          .filter((s) => !s.left && !s.isAgent)
          .map((s) => ({ ...s, total: 0, disconnectedAt: s.disconnectedAt === null ? null : now })),
      }
      return { room: settle(lobby, now) }
    }
  }
}

// ---------- time ----------

// Applies the first due event, or returns null when nothing is due at ctx.now.
function tickOnce(room: Room, ctx: Ctx): Room | null {
  const now = ctx.now
  if (room.closed) return null

  // (a) bot locks
  const dueBots = Object.entries(room.botPlan).filter(([, plan]) => plan.at <= now)
  if (room.phase === 'choosing' && dueBots.length > 0) {
    const moves = { ...room.moves }
    const botPlan = { ...room.botPlan }
    for (const [id, plan] of dueBots) {
      moves[id] = plan.move
      delete botPlan[id]
    }
    return maybeRevealEarly({ ...room, moves, botPlan }, now)
  }
  // (b) round end
  if (room.phase === 'choosing' && room.endsAt !== null && room.endsAt <= now) return reveal(room, now)
  // (c0) a pause that ran out resumes by itself
  if (room.phase === 'reveal' && room.pause !== null && room.pause.until <= now) return resumeReveal(room, now)
  // (c) reveal auto-advance
  if (room.phase === 'reveal' && room.revealUntil !== null && room.revealUntil <= now) return advance(room, ctx)
  // (c2) agent lease expiry, in every phase
  const lapsed = room.seats.find(isLeaseLapsed(now))
  if (lapsed) {
    const marked = updateSeat(room, lapsed.id, { connected: false, disconnectedAt: now })
    return maybeRevealEarly(recomputeHost(marked), now)
  }
  // (d) lobby grace
  if (room.phase === 'lobby') {
    const expired = (s: Seat) => {
      const end = lobbyGraceEnd(s)
      return end !== null && end <= now
    }
    if (room.seats.some(expired)) return recomputeHost({ ...room, seats: room.seats.filter((s) => !expired(s)) })
  }
  // (d2) lobby countdown
  if (room.phase === 'lobby' && room.lobbyStartsAt !== null && room.lobbyStartsAt <= now) {
    const canStart = seatCount(room) >= MIN_PLAYERS && room.seats.some(isPresent)
    return canStart ? startGame(room, ctx) : { ...room, lobbyStartsAt: null }
  }
  // (e) cleanup
  if (room.cleanupAt !== null && room.cleanupAt <= now) return { ...room, closed: true }
  return null
}

// A connected agent whose lease has run out (lastSeenAt + AGENT_LEASE_MS <= now).
function isLeaseLapsed(now: number): (seat: Seat) => boolean {
  return (s) => s.isAgent && s.connected && !s.left && s.lastSeenAt !== null && s.lastSeenAt + AGENT_LEASE_MS <= now
}

// End of the lobby grace for a disconnected human or a lapsed agent; null for bots and connected seats.
function lobbyGraceEnd(seat: Seat): number | null {
  return seat.isBot || seat.disconnectedAt === null ? null : seat.disconnectedAt + LOBBY_GRACE_MS
}

/** Applies every time event due at ctx.now, repeatedly, until none is. Returns the input if nothing was due. */
export function tick(room: Room, ctx: Ctx): Room {
  let current = lobbyCountdown(earlyReveal(room, ctx), ctx)
  for (let next = tickOnce(current, ctx); next !== null; next = tickOnce(current, ctx)) {
    current = lobbyCountdown(earlyReveal(settle(next, ctx.now), ctx), ctx)
  }
  return current
}

/** Earliest pending time event, or null when nothing is scheduled (or the room is closed). */
export function nextDueAt(room: Room): number | null {
  if (room.closed) return null
  const times: number[] = []
  if (room.phase === 'choosing') {
    for (const plan of Object.values(room.botPlan)) times.push(plan.at)
    if (room.endsAt !== null) times.push(room.endsAt)
  }
  if (room.phase === 'reveal' && room.revealUntil !== null) times.push(room.revealUntil)
  if (room.phase === 'reveal' && room.pause !== null) times.push(room.pause.until)
  if (room.phase === 'lobby') {
    for (const seat of room.seats) {
      const end = lobbyGraceEnd(seat)
      if (end !== null) times.push(end)
    }
    if (room.lobbyStartsAt !== null) times.push(room.lobbyStartsAt)
  }
  for (const seat of room.seats) {
    if (seat.isAgent && seat.connected && !seat.left && seat.lastSeenAt !== null) times.push(seat.lastSeenAt + AGENT_LEASE_MS)
  }
  if (room.cleanupAt !== null) times.push(room.cleanupAt)
  return times.length > 0 ? Math.min(...times) : null
}

// ---------- view ----------

/**
 * The state one player may see. Never exposes `moves` or `botPlan`: during 'choosing' only the
 * viewer's own locked move (myMove) and who has locked. Round moves become public via history/lastResult
 * once revealed. Pure: does not mutate the room; the result is plain JSON.
 */
export function viewFor(room: Room, playerId: string): GameView {
  const inRound = room.phase === 'choosing' || room.phase === 'reveal'
  return {
    roomCode: room.code,
    roomName: room.name,
    lobbyStartsAt: room.lobbyStartsAt,
    phase: room.phase,
    round: room.round,
    totalRounds: TOTAL_ROUNDS,
    modifier: inRound ? (room.modifiers[room.round - 1] ?? null) : null,
    endsAt: room.endsAt,
    revealUntil: room.phase === 'reveal' ? room.revealUntil : null,
    revealPause:
      room.phase === 'reveal' && room.pause !== null
        ? { byId: room.pause.by, leftMs: room.pause.leftMs, resumesAt: room.pause.until }
        : null,
    players: room.seats.map((s) => ({
      id: s.id, name: s.name, isBot: s.isBot, isAgent: s.isAgent, hasLocked: hasLocked(room, s.id),
      total: s.total, connected: s.connected, left: s.left,
    })),
    youId: playerId,
    hostId: room.hostId ?? '',
    myMove: hasLocked(room, playerId) ? room.moves[playerId] : null,
    history: room.history,
    lastResult: room.lastResult,
    winnerIds: room.winnerIds,
  }
}

/** Listing entry for the open-room directory; null when the room cannot be joined. */
export function roomSummary(room: Room): RoomSummary | null {
  if (room.closed || room.phase !== 'lobby') return null
  const players = seatCount(room)
  if (players >= MAX_PLAYERS || !room.seats.some(isPresent)) return null
  const host = findSeat(room, room.hostId ?? '') ?? room.seats.find((s) => !s.left)
  return {
    code: room.code, name: room.name, players, maxPlayers: MAX_PLAYERS,
    hostName: host && !host.left ? host.name : room.seats.find((s) => !s.left)?.name ?? '',
    startsAt: room.lobbyStartsAt,
  }
}
