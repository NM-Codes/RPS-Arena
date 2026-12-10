import { joinErrorField } from '../../shared/errors'
import { validateName } from '../../shared/validation'
import { isNameError } from './entryForm'

/** Where a Join error is shown: under the name, under the code field, by the open rooms list, or by the code form. */
export type JoinPlacement = 'name' | 'code' | 'list' | 'form'

/**
 * Room-level errors (not found, full, already started, bad code) belong to the code field when the code form was
 * used, and next to the list when a listed room was joined (the list then refreshes). Name errors go under the name.
 * Anything else (connection) is shown where the attempt was made.
 */
export function joinErrorPlacement(error: string, source: 'form' | 'list'): JoinPlacement {
  if (joinErrorField(error) === 'code') return source === 'list' ? 'list' : 'code'
  if (isNameError(error)) return 'name'
  return source === 'list' ? 'list' : 'form'
}

/** Joining from the list uses the name typed above; without a valid one the name is asked for first. */
export function listJoinNameError(name: string): string {
  const valid = validateName(name)
  return 'error' in valid ? valid.error : ''
}

export function displayRoomName(name: string): string {
  return name.trim() || 'Unnamed room'
}

export type RoomStatus = { kind: 'full' | 'starting' | 'waiting'; label: string }

/**
 * Status chip text. `startsAt` comes from the room list in server epoch ms; the list client does not shift it to
 * the local clock, so `now` is the local clock and a skewed device clock shows a slightly off number.
 */
export function roomStatus(room: { players: number; maxPlayers: number; startsAt: number | null }, now: number): RoomStatus {
  if (room.players >= room.maxPlayers) return { kind: 'full', label: 'Full' }
  if (room.startsAt === null) return { kind: 'waiting', label: 'Waiting for players' }
  const seconds = Math.max(0, Math.ceil((room.startsAt - now) / 1000))
  return { kind: 'starting', label: seconds > 0 ? `Starting in ${seconds} s` : 'Starting now' }
}

/** Seats for the small seat bar: taken and free, clamped so odd data never draws a negative or huge bar. */
export function seatBar(players: number, maxPlayers: number): { taken: number; free: number } {
  const total = Math.max(1, Math.floor(maxPlayers))
  const taken = Math.min(total, Math.max(0, Math.floor(players)))
  return { taken, free: total - taken }
}

/** Spoken text for the seat bar ("3 of 10 seats taken"). */
export function seatLabel(players: number, maxPlayers: number): string {
  const { taken, free } = seatBar(players, maxPlayers)
  return `${taken} of ${taken + free} seats taken`
}

/** DOM id of a room card, so the invite link can scroll to it. */
export function roomCardId(code: string): string {
  return `room-card-${code}`
}
