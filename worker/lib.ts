// Pure helpers for the Worker entry and the Room Durable Object.
// No Cloudflare imports, so they run under plain Vitest.
import type { Action, Room } from '../src/shared/engine'
import type { ClientMessage } from '../src/shared/protocol'
import { normalizeCode } from '../src/shared/roomCode'

/** Largest accepted WebSocket frame, in UTF-8 bytes. */
export const MAX_FRAME_BYTES = 1024

export type Route =
  | { kind: 'create' }
  | { kind: 'ws'; code: string }
  | { kind: 'methodNotAllowed' }
  | { kind: 'notFound' }

/** Maps a request to a Worker route. Room codes are normalised (case-insensitive). */
export function parseRoute(method: string, pathname: string): Route {
  if (pathname === '/api/create') {
    return method === 'POST' ? { kind: 'create' } : { kind: 'methodNotAllowed' }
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

/** Human seats the engine thinks are connected but no live socket is attached to. */
export function ghostSeatIds(room: Room, attachedIds: ReadonlySet<string>): string[] {
  return room.seats
    .filter((s) => !s.isBot && !s.left && s.connected && !attachedIds.has(s.id))
    .map((s) => s.id)
}
