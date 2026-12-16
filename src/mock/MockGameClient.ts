/**
 * TEMPORARY FAKE SERVER.
 * In-memory implementation of GameClient that simulates room, bots, timers
 * and scoring in the browser. To be replaced by a WebSocket client that
 * talks to the real backend; the GameClient interface stays the same.
 */
import type { ClientResult, GameClient } from '../lib/gameClient'
import type { GameState, Modifier, Move, PlayerView, RoundResult } from '../types/game'
import { BOT_STRATEGIES } from '../shared/bots'
import { MAX_PLAYERS } from '../shared/constants'
import { GAME_STARTED, MOCK_INVALID_CODE, ROOM_FULL } from '../shared/errors'
import { TOTAL_ROUNDS, drawModifiers } from '../shared/modifiers'
import { getWinners, scoreRound } from '../shared/scoring'

type Options = { rng?: () => number; roundMs?: number; now?: () => number; revealAutoAdvanceMs?: number }

const YOU_ID = 'you'
const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const CODE_PATTERN = /^[A-Z0-9]{4}$/i
const BOT_NAMES = ['Botty', 'Robo', 'Clank', 'Pixel', 'Gizmo', 'Turbo', 'Nova', 'Zap']
const JOIN_BOT_COUNT = 2
const BOT_MIN_DELAY_MS = 1000
const BOT_MAX_DELAY_MS = 10000

const EMPTY_STATE: GameState = {
  roomCode: '',
  roomName: '',
  lobbyStartsAt: null,
  phase: 'lobby',
  round: 0,
  totalRounds: TOTAL_ROUNDS,
  modifier: null,
  endsAt: null,
  revealUntil: null,
  revealPause: null,
  players: [],
  youId: YOU_ID,
  hostId: YOU_ID,
  connection: 'connected',
  notice: '',
  myMove: null,
  history: [],
  lastResult: null,
  winnerIds: [],
}

const fail = (error: string): ClientResult => ({ ok: false, error })

function validateName(raw: string): { name: string } | { error: string } {
  const name = raw.trim()
  if (name.length === 0) return { error: 'Name is required' }
  if (name.length > 20) return { error: 'Name must be at most 20 characters' }
  return { name }
}

export class MockGameClient implements GameClient {
  private readonly rng: () => number
  private readonly roundMs: number
  private readonly now: () => number
  private readonly revealAutoAdvanceMs: number

  private state: GameState = EMPTY_STATE
  private listeners = new Set<() => void>()
  private modifiers: Modifier[] = []
  private botMoves = new Map<string, Move>()
  private timers: ReturnType<typeof setTimeout>[] = []
  private nextBotId = 1

  constructor(options: Options = {}) {
    this.rng = options.rng ?? Math.random
    this.roundMs = options.roundMs ?? 15000
    this.now = options.now ?? Date.now
    this.revealAutoAdvanceMs = options.revealAutoAdvanceMs ?? 30000
  }

  getState = (): GameState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async createRoom(name: string, _roomName: string, botCount = 3): Promise<ClientResult> {
    const parsed = validateName(name)
    if ('error' in parsed) return fail(parsed.error)
    const count = Math.max(0, Math.min(BOT_NAMES.length, Math.floor(botCount)))
    const code = Array.from(
      { length: 4 },
      () => CODE_CHARS[Math.floor(this.rng() * CODE_CHARS.length) % CODE_CHARS.length],
    ).join('')
    this.openRoom(code, parsed.name, count)
    return { ok: true }
  }

  async joinRoom(code: string, name: string): Promise<ClientResult> {
    const parsed = validateName(name)
    if ('error' in parsed) return fail(parsed.error)
    if (!CODE_PATTERN.test(code)) return fail(MOCK_INVALID_CODE)
    this.openRoom(code.toUpperCase(), parsed.name, JOIN_BOT_COUNT)
    return { ok: true }
  }

  async startGame(): Promise<ClientResult> {
    if (this.state.phase !== 'lobby') return fail(GAME_STARTED)
    if (this.state.players.length < 2) return fail('At least 2 players are needed')
    this.modifiers = drawModifiers(this.rng)
    this.openRound(1)
    return { ok: true }
  }

  async submitMove(move: Move): Promise<ClientResult> {
    const { phase, endsAt, myMove } = this.state
    if (phase !== 'choosing' || endsAt === null) return fail('Not accepting moves right now')
    if (this.now() >= endsAt) return fail('Time is up')
    if (myMove !== null) return fail('Move already locked in')
    this.botMoves.set(YOU_ID, move)
    this.setState({ myMove: move, players: this.withLocked(YOU_ID) })
    this.revealIfAllLocked()
    return { ok: true }
  }

  async addBot(): Promise<ClientResult> {
    if (this.state.phase !== 'lobby') return fail(GAME_STARTED)
    if (this.state.players.length >= MAX_PLAYERS) return fail(ROOM_FULL)
    const taken = new Set(this.state.players.map((p) => p.name))
    const name = BOT_NAMES.find((n) => !taken.has(n)) ?? `Bot ${this.nextBotId}`
    const bot: PlayerView = {
      id: `bot-${this.nextBotId++}`,
      name,
      isBot: true,
      isAgent: false,
      hasLocked: false,
      total: 0,
      connected: true,
      left: false,
    }
    this.setState({ players: [...this.state.players, bot] })
    return { ok: true }
  }

  async removeBot(playerId: string): Promise<ClientResult> {
    if (this.state.phase !== 'lobby') return fail(GAME_STARTED)
    const target = this.state.players.find((p) => p.id === playerId)
    if (!target?.isBot) return fail('Only bots can be removed')
    this.setState({ players: this.state.players.filter((p) => p.id !== playerId) })
    return { ok: true }
  }

  leave(): void {
    this.clearTimers()
    this.botMoves.clear()
    this.modifiers = []
    this.nextBotId = 1
    this.state = EMPTY_STATE
    this.emit()
  }

  // The mock has no shared countdown to hold, so pausing is a no-op here.
  pauseReveal(): void {}

  resumeReveal(): void {}

  continueToNextRound(): void {
    if (this.state.phase !== 'reveal') return
    this.clearTimers()
    if (this.state.round >= TOTAL_ROUNDS) {
      const totals = Object.fromEntries(this.state.players.map((p) => [p.id, p.total]))
      this.setState({
        phase: 'finished',
        modifier: null,
        endsAt: null,
        lastResult: null,
        winnerIds: getWinners(totals),
      })
      return
    }
    this.openRound(this.state.round + 1)
  }

  playAgain(): void {
    if (this.state.players.length === 0) return
    this.clearTimers()
    this.botMoves.clear()
    this.modifiers = []
    this.setState({
      phase: 'lobby',
      round: 0,
      modifier: null,
      endsAt: null,
      myMove: null,
      history: [],
      lastResult: null,
      winnerIds: [],
      players: this.state.players.map((p) => ({ ...p, hasLocked: false, total: 0 })),
    })
  }

  // --- internals ---

  private openRoom(code: string, name: string, botCount: number): void {
    this.clearTimers()
    this.botMoves.clear()
    this.nextBotId = botCount + 1
    const players: PlayerView[] = [
      { id: YOU_ID, name, isBot: false, isAgent: false, hasLocked: false, total: 0, connected: true, left: false },
      ...Array.from({ length: botCount }, (_, i) => ({
        id: `bot-${i + 1}`,
        name: BOT_NAMES[i],
        isBot: true,
        isAgent: false,
        hasLocked: false,
        total: 0,
        connected: true,
        left: false,
      })),
    ]
    this.state = { ...EMPTY_STATE, roomCode: code, players }
    this.emit()
  }

  private openRound(round: number): void {
    this.clearTimers()
    this.botMoves.clear()
    const modifier = this.modifiers[round - 1]
    const endsAt = this.now() + this.roundMs
    this.setState({
      phase: 'choosing',
      round,
      modifier,
      endsAt,
      myMove: null,
      lastResult: null,
      players: this.state.players.map((p) => ({ ...p, hasLocked: false })),
    })
    this.timers.push(setTimeout(() => this.reveal(), this.roundMs))
    for (const bot of this.state.players.filter((p) => p.isBot)) {
      const delay = BOT_MIN_DELAY_MS + this.rng() * (BOT_MAX_DELAY_MS - BOT_MIN_DELAY_MS)
      this.timers.push(setTimeout(() => this.lockBot(bot.id), delay))
    }
  }

  private lockBot(id: string): void {
    if (this.state.phase !== 'choosing') return
    const strategy = BOT_STRATEGIES[Math.floor(this.rng() * BOT_STRATEGIES.length) % BOT_STRATEGIES.length]
    this.botMoves.set(id, strategy.pick(this.state.history, this.state.modifier!))
    this.setState({ players: this.withLocked(id) })
    this.revealIfAllLocked()
  }

  private revealIfAllLocked(): void {
    if (this.state.players.every((p) => p.hasLocked)) this.reveal()
  }

  private reveal(): void {
    if (this.state.phase !== 'choosing') return
    this.clearTimers()
    const modifier = this.state.modifier!
    const moves: Record<string, Move | null> = {}
    for (const p of this.state.players) moves[p.id] = this.botMoves.get(p.id) ?? null
    const counts = { rock: 0, paper: 0, scissors: 0 }
    for (const move of Object.values(moves)) if (move) counts[move]++
    const points = scoreRound(moves, modifier)
    const result: RoundResult = { round: this.state.round, modifier, counts, moves, points }
    this.setState({
      phase: 'reveal',
      endsAt: null,
      lastResult: result,
      history: [...this.state.history, result],
      players: this.state.players.map((p) => ({ ...p, total: p.total + (points[p.id] ?? 0) })),
    })
    // Fallback: the reveal normally waits for the player, but must not hang forever.
    this.timers.push(setTimeout(() => this.continueToNextRound(), this.revealAutoAdvanceMs))
  }

  private withLocked(id: string): PlayerView[] {
    return this.state.players.map((p) => (p.id === id ? { ...p, hasLocked: true } : p))
  }

  private setState(patch: Partial<GameState>): void {
    this.state = { ...this.state, ...patch }
    this.emit()
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener()
  }

  private clearTimers(): void {
    this.timers.forEach(clearTimeout)
    this.timers = []
  }
}
