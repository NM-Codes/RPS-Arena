// Pure helpers for the Worker entry and the Room Durable Object.
// No Cloudflare imports, so they run under plain Vitest.
import type { Action, Room, Seat } from '../src/shared/engine'
import type { ClientMessage } from '../src/shared/protocol'
import { normalizeCode } from '../src/shared/roomCode'
import { defaultRoomName, validateName, validateRoomName } from '../src/shared/validation'
import type { RoomSummary } from '../src/types/game'

/** Largest accepted WebSocket frame, in UTF-8 bytes. */
export const MAX_FRAME_BYTES = 1024

/** Largest accepted POST /api/create body, in bytes. */
export const MAX_CREATE_BODY_BYTES = 1024

/** The Directory drops an entry that has not been updated for this long (a Room that never said remove). */
export const DIRECTORY_TTL_MS = 120_000
/** A listed Room re-reports itself this often, well inside DIRECTORY_TTL_MS. */
export const DIRECTORY_REFRESH_MS = 60_000

/** Hard cap on Directory rows: a flood of creates cannot grow the list, a broadcast or a read without bound. */
export const DIRECTORY_MAX_ROWS = 100

/** Rate-limit key for POST /api/create: the client IP, or 'unknown' when the header is absent (local dev). */
export function createLimitKey(connectingIp: string | null): string {
  const ip = connectingIp?.trim()
  return ip ? ip : 'unknown'
}

/** Room creations allowed per IP in a sliding window (a normal visitor creates about one). */
export const CREATE_LIMIT = 30
export const CREATE_WINDOW_MS = 60_000
/** Upper bound on tracked IPs, so the in-memory map of the Directory cannot grow without limit. */
export const CREATE_MAX_KEYS = 5000

export type CreateCheck = { allowed: boolean; retryAfterSeconds: number }

/**
 * Sliding-window counter for POST /api/create. `hits` maps a key (the client IP) to the times of its
 * accepted creations in the last CREATE_WINDOW_MS. A refused attempt is not recorded, so waiting
 * always works. Mutates `hits`.
 */
export function checkCreateRate(hits: Map<string, number[]>, key: string, now: number): CreateCheck {
  const recent = (hits.get(key) ?? []).filter((t) => t > now - CREATE_WINDOW_MS)
  if (recent.length >= CREATE_LIMIT) {
    hits.set(key, recent)
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + CREATE_WINDOW_MS - now) / 1000)) }
  }
  recent.push(now)
  hits.delete(key) // re-insert so the Map keeps the most recently used keys last
  hits.set(key, recent)
  if (hits.size > CREATE_MAX_KEYS) {
    for (const [k, times] of hits) {
      if (times.every((t) => t <= now - CREATE_WINDOW_MS)) hits.delete(k)
    }
    for (const k of hits.keys()) {
      if (hits.size <= CREATE_MAX_KEYS) break
      hits.delete(k)
    }
  }
  return { allowed: true, retryAfterSeconds: 0 }
}

/** JSON body of the 429 answer for a rate-limited create. */
export function createRateLimitedBody(): { error: string } {
  return { error: 'Too many rooms created, try again in a minute' }
}

/** Room name given to rooms stored before room names existed. */
export const LEGACY_ROOM_NAME = 'Room'

export type Route =
  | { kind: 'create' }
  | { kind: 'listRooms' }
  | { kind: 'mcp' }
  | { kind: 'roomsWs' }
  | { kind: 'ws'; code: string }
  | { kind: 'methodNotAllowed' }
  | { kind: 'notFound' }

/** Maps a request to a Worker route. Room codes are normalised (case-insensitive). */
export function parseRoute(method: string, pathname: string): Route {
  if (pathname === '/api/create') {
    return method === 'POST' ? { kind: 'create' } : { kind: 'methodNotAllowed' }
  }
  if (pathname === '/mcp') return { kind: 'mcp' }
  if (pathname === '/api/rooms') {
    return method === 'GET' ? { kind: 'listRooms' } : { kind: 'methodNotAllowed' }
  }
  if (pathname === '/ws/rooms') {
    return method === 'GET' ? { kind: 'roomsWs' } : { kind: 'methodNotAllowed' }
  }
  const match = /^\/ws\/([^/]+)$/.exec(pathname)
  if (match) {
    if (method !== 'GET') return { kind: 'methodNotAllowed' }
    const code = normalizeCode(match[1])
    return code === null ? { kind: 'notFound' } : { kind: 'ws', code }
  }
  return { kind: 'notFound' }
}

/**
 * True only when the browser-sent Origin equals the origin of the URL the request reached.
 * A missing Origin (or the opaque "null") is rejected: the spec accepts only our own origin.
 */
export function isSameOrigin(origin: string | null, requestUrl: string): boolean {
  if (origin === null || origin === 'null') return false
  try {
    return origin === new URL(requestUrl).origin
  } catch {
    return false
  }
}

/** True for an HTTP request that asks for a WebSocket upgrade. */
export function isWebSocketUpgrade(upgradeHeader: string | null): boolean {
  return upgradeHeader !== null && upgradeHeader.toLowerCase() === 'websocket'
}

const encoder = new TextEncoder()

/** Returns the frame as text, or null for binary frames and frames over MAX_FRAME_BYTES bytes. */
export function readFrame(message: string | ArrayBuffer): string | null {
  if (typeof message !== 'string') return null
  // Cheap upper bound first: a UTF-8 character is at most 3 bytes per UTF-16 code unit.
  if (message.length * 3 <= MAX_FRAME_BYTES) return message
  if (message.length > MAX_FRAME_BYTES) return null
  return encoder.encode(message).byteLength <= MAX_FRAME_BYTES ? message : null
}

type GameMessage = Exclude<ClientMessage, { type: 'join' } | { type: 'resume' } | { type: 'sync' }>

/** Translates an in-game client message from an authenticated player into an engine action. */
export function toAction(msg: GameMessage, playerId: string): Action {
  switch (msg.type) {
    case 'start':
      return { type: 'start', by: playerId }
    case 'addBot':
      return { type: 'addBot', by: playerId }
    case 'removeBot':
      return { type: 'removeBot', by: playerId, botId: msg.playerId }
    case 'submitMove':
      return { type: 'submitMove', by: playerId, move: msg.move }
    case 'next':
      return { type: 'next', by: playerId }
    case 'pauseReveal':
      return { type: 'pause', by: playerId }
    case 'resumeReveal':
      return { type: 'resume', by: playerId }
    case 'playAgain':
      return { type: 'playAgain', by: playerId }
    case 'leave':
      return { type: 'leave', playerId }
  }
}

/** 256-bit random secret as hex. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Compares two strings without an early exit on the first differing character. */
export function safeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a)
  const y = encoder.encode(b)
  let diff = x.length ^ y.length
  const length = Math.max(x.length, y.length)
  for (let i = 0; i < length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

/** Human seats the engine thinks are connected but no live socket is attached to (agent seats have none by design). */
export function ghostSeatIds(room: Room, attachedIds: ReadonlySet<string>): string[] {
  return room.seats
    .filter((s) => !s.isBot && !s.isAgent && !s.left && s.connected && !attachedIds.has(s.id))
    .map((s) => s.id)
}

/**
 * Validates the POST /api/create body `{ roomName?, hostName }` (raw text, at most
 * MAX_CREATE_BODY_BYTES). An empty or missing roomName becomes the host's default room name.
 */
export function parseCreateBody(text: string): { ok: true; roomName: string } | { ok: false; error: string } {
  if (encoder.encode(text).byteLength > MAX_CREATE_BODY_BYTES) return { ok: false, error: 'Request body too large' }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, error: 'Invalid JSON body' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, error: 'Invalid body' }
  const body = value as Record<string, unknown>
  if (typeof body.hostName !== 'string') return { ok: false, error: 'hostName is required' }
  const host = validateName(body.hostName)
  if ('error' in host) return { ok: false, error: host.error }
  const rawRoomName = body.roomName ?? ''
  if (typeof rawRoomName !== 'string') return { ok: false, error: 'roomName must be a string' }
  return finalRoomName(rawRoomName, host.name)
}

/**
 * The room name a create request ends up with. A typed name must pass validateRoomName (else an
 * error); a blank one becomes the generated default, which passes the same rule, falling back to
 * LEGACY_ROOM_NAME ('Room') if the generated text itself is not acceptable.
 */
export function finalRoomName(rawRoomName: string, hostName: string): { ok: true; roomName: string } | { ok: false; error: string } {
  const typed = rawRoomName.trim() !== ''
  const checked = validateRoomName(typed ? rawRoomName : defaultRoomName(hostName))
  if (checked.ok) return { ok: true, roomName: checked.name }
  return typed ? { ok: false, error: checked.error } : { ok: true, roomName: LEGACY_ROOM_NAME }
}

/** Whether the Directory stores a report: known rows always update, a new code only while below the cap. */
export function acceptUpsert(exists: boolean, rowCount: number): boolean {
  return exists || rowCount < DIRECTORY_MAX_ROWS
}

/**
 * Fills fields added after a room was stored, so rooms saved by an older deploy keep loading:
 * a missing name becomes LEGACY_ROOM_NAME, a missing lobbyStartsAt becomes null, a missing
 * ready list becomes [], a missing pause becomes null, and seats without isAgent/lastSeenAt become human seats (false / null).
 */
export function normalizeStoredRoom(stored: Room | null | undefined): Room | null {
  if (stored === null || stored === undefined) return null
  const raw = stored as Partial<Room>
  return {
    ...stored,
    name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : LEGACY_ROOM_NAME,
    lobbyStartsAt: typeof raw.lobbyStartsAt === 'number' ? raw.lobbyStartsAt : null,
    ready: Array.isArray(raw.ready) ? raw.ready : [],
    pause: raw.pause ?? null,
    seats: stored.seats.map((seat) => {
      const s = seat as Partial<Seat> & Omit<Seat, 'isAgent' | 'lastSeenAt'>
      return { ...seat, isAgent: typeof s.isAgent === 'boolean' ? s.isAgent : false, lastSeenAt: typeof s.lastSeenAt === 'number' ? s.lastSeenAt : null }
    }),
  }
}

/** Stable key of a summary, to tell whether the Directory needs a new report. */
export function summaryKey(summary: RoomSummary | null): string {
  return summary === null ? 'null' : JSON.stringify([summary.code, summary.name, summary.players, summary.maxPlayers, summary.hostName, summary.startsAt])
}

/** The earlier of two optional epoch-ms times. */
export function earliest(a: number | null, b: number | null): number | null {
  if (a === null) return b
  if (b === null) return a
  return Math.min(a, b)
}

/** Checks a summary received over RPC before it is stored (defence in depth; callers are our Rooms). */
export function isRoomSummary(value: unknown): value is RoomSummary {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.code === 'string' && normalizeCode(v.code) === v.code &&
    typeof v.name === 'string' && v.name.length > 0 && v.name.length <= 100 &&
    Number.isInteger(v.players) && Number.isInteger(v.maxPlayers) &&
    (v.players as number) >= 0 && (v.maxPlayers as number) > 0 &&
    // New fields are optional so a Room from an older deploy can still report.
    (v.hostName === undefined || (typeof v.hostName === 'string' && v.hostName.length <= 100)) &&
    (v.startsAt === undefined || v.startsAt === null || (typeof v.startsAt === 'number' && Number.isFinite(v.startsAt)))
  )
}

/** Columns added to the Directory `rooms` table after it first shipped, with their ALTER statements. */
const ADDED_ROOM_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['host_name', "ALTER TABLE rooms ADD COLUMN host_name TEXT NOT NULL DEFAULT ''"],
  ['starts_at', 'ALTER TABLE rooms ADD COLUMN starts_at INTEGER'],
]

/** Given the column names of the existing `rooms` table, the ALTER statements still needed (none when current). */
export function missingRoomColumnStatements(existingColumns: readonly string[]): string[] {
  return ADDED_ROOM_COLUMNS.filter(([name]) => !existingColumns.includes(name)).map(([, sql]) => sql)
}
