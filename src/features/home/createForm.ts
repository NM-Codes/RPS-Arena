import { MAX_PLAYERS, MIN_PLAYERS, ROUND_MS } from '../../shared/constants'
import { TOTAL_ROUNDS } from '../../shared/modifiers'
import { validateName, validateRoomName } from '../../shared/validation'
import { isNameError } from './entryForm'

export type CreateField = 'name' | 'roomName' | 'form'

/**
 * Where a Create error is shown. Room name messages all start with "Room name", name messages with "Name";
 * everything else (too many rooms, connection, no free code) is about the attempt, shown by the submit button.
 */
export function createErrorField(error: string): CreateField {
  if (error.startsWith('Room name')) return 'roomName'
  if (isNameError(error)) return 'name'
  return 'form'
}

/** Empty is fine (the server fills in the default); anything typed must pass the shared rule. */
export function roomNameError(raw: string): string {
  if (raw.trim() === '') return ''
  const result = validateRoomName(raw)
  return result.ok ? '' : result.error
}

/**
 * Checks before anything is sent, in field order: the name first, then the room name. Same wording as the
 * client and the server, so a message never changes depending on where it was caught.
 */
export function createFieldError(name: string, roomName: string): { field: 'name' | 'roomName'; error: string } | null {
  const valid = validateName(name)
  if ('error' in valid) return { field: 'name', error: valid.error }
  const roomProblem = roomNameError(roomName)
  if (roomProblem !== '') return { field: 'roomName', error: roomProblem }
  return null
}

/** Read-only game settings shown on Create. Derived from the engine constants so they cannot drift. */
export function createInfoChips(): string[] {
  return [
    `${TOTAL_ROUNDS} rounds`,
    `${MIN_PLAYERS}-${MAX_PLAYERS} players`,
    `${Math.round(ROUND_MS / 1000)} s per round`,
    'Bots allowed',
  ]
}

export function roomCountMessage(count: number): string {
  if (count === 0) return 'No open rooms'
  return count === 1 ? '1 open room' : `${count} open rooms`
}
