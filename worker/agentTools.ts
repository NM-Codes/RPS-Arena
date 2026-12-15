// Pure tool logic for the MCP agent interface. Talks to the game only through AgentDeps, so Vitest can use a fake.
import { isActionable, encodeSeat, parseSeat, RULES_TEXT, toAgentState } from '../src/shared/agent'
import type { AgentResult } from '../src/shared/agent'
import { INVALID_CODE, INVALID_SESSION, ROOM_CLOSED, ROOM_NOT_FOUND } from '../src/shared/errors'
import { normalizeCode } from '../src/shared/roomCode'
import { defaultRoomName, validateName } from '../src/shared/validation'
import type { Move } from '../src/types/game'

export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: true }

/** The Room Durable Object's agent RPC methods, as the tools use them. */
export type AgentRoom = {
  agentJoin(name: string): Promise<AgentResult & { playerId?: string; token?: string }>
  agentView(playerId: string, token: string): Promise<AgentResult>
  agentMove(playerId: string, token: string, move: Move): Promise<AgentResult>
  agentWait(playerId: string, token: string): Promise<AgentResult>
}

export type AgentDeps = {
  /** Creates a room and returns its code, or null when no free code was found. */
  createRoom(name: string): Promise<string | null>
  room(code: string): AgentRoom
  /** Per-IP limiters; both fail open (a limiter outage never blocks an agent). */
  allowCreate(): Promise<boolean>
  allowJoin(): Promise<boolean>
}

const MOVE_VALUES: readonly string[] = ['rock', 'paper', 'scissors']
const RATE_LIMITED = 'Too many requests from your address, wait a minute and try again'
const NO_FREE_CODE = 'No free room code, try again'
const ROOM_GONE = 'The room is gone (closed or never existed). Call join_game to start a new game.'
const CALL_AGAIN = 'The server could not complete the call just now (the room may have restarted). Call this tool again with the same seat handle.'
const JOIN_AGAIN = 'The server could not complete the call just now (the room may have restarted). Call join_game again.'

const ok = (body: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(body) }] })
const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })

/** Terminal errors say the room is gone; every other engine error is passed on verbatim. */
function errorText(error: string): string {
  return error === ROOM_NOT_FOUND || error === ROOM_CLOSED ? ROOM_GONE : error
}

/** A join has no seat yet: an unknown code is a typo to fix, not a room that was lost. */
function joinErrorText(error: string): string {
  if (error === ROOM_NOT_FOUND) return `${ROOM_NOT_FOUND}. Check the room code, or call join_game without a code to create a new room.`
  if (error === ROOM_CLOSED) return 'The room is closed. Call join_game without a code to create a new room.'
  return error
}

export async function joinGame(deps: AgentDeps, args: { name: string; code?: string }): Promise<ToolResult> {
  const checked = validateName(args.name)
  if ('error' in checked) return fail(checked.error)
  try {
    let code: string
    if (args.code === undefined) {
      // Never join a stranger's room by default: no code always means a new room of our own.
      if (!(await deps.allowCreate())) return fail(RATE_LIMITED)
      const created = await deps.createRoom(defaultRoomName(checked.name))
      if (created === null) return fail(NO_FREE_CODE)
      code = created
    } else {
      const normalized = normalizeCode(args.code)
      if (normalized === null) return fail(INVALID_CODE)
      if (!(await deps.allowJoin())) return fail(RATE_LIMITED)
      code = normalized
    }
    const result = await deps.room(code).agentJoin(checked.name)
    if (!result.ok) return fail(joinErrorText(result.error))
    if (result.playerId === undefined || result.token === undefined) return fail(JOIN_AGAIN)
    return ok({
      seat: encodeSeat(code, result.playerId, result.token),
      code,
      rules: RULES_TEXT,
      state: toAgentState(result.view, result.serverNow),
    })
  } catch (error) {
    console.warn('join_game failed', error)
    return fail(JOIN_AGAIN)
  }
}

/** Shared shape of the three seat tools: parse the seat, call the room, never throw. */
async function withSeat(
  seat: string,
  call: (room: AgentRoom, playerId: string, token: string) => Promise<AgentResult>,
  deps: AgentDeps,
  finish: (state: ReturnType<typeof toAgentState>, result: Extract<AgentResult, { ok: true }>) => unknown = (state) => state,
): Promise<ToolResult> {
  const parsed = parseSeat(seat)
  if (parsed === null) return fail(INVALID_SESSION)
  try {
    const result = await call(deps.room(parsed.code), parsed.playerId, parsed.token)
    if (!result.ok) return fail(errorText(result.error))
    return ok(finish(toAgentState(result.view, result.serverNow), result))
  } catch (error) {
    console.warn('agent tool failed', error)
    return fail(CALL_AGAIN)
  }
}

export function getState(deps: AgentDeps, args: { seat: string }): Promise<ToolResult> {
  return withSeat(args.seat, (room, id, token) => room.agentView(id, token), deps)
}

export async function submitMove(deps: AgentDeps, args: { seat: string; move: string }): Promise<ToolResult> {
  if (!MOVE_VALUES.includes(args.move)) return fail('Move must be exactly rock, paper or scissors')
  const move = args.move as Move
  return withSeat(args.seat, (room, id, token) => room.agentMove(id, token, move), deps)
}

export function waitForNextRound(deps: AgentDeps, args: { seat: string }): Promise<ToolResult> {
  return withSeat(args.seat, (room, id, token) => room.agentWait(id, token), deps, (state, result) =>
    isActionable(result.view) ? state : { ...state, timedOut: true },
  )
}
