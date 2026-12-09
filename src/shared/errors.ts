/** Error strings that cross the wire. The server, the mock and the UI mapping all use these constants. */
export const ROOM_NOT_FOUND = 'Room not found'
export const ROOM_FULL = 'Room is full'
export const GAME_STARTED = 'Game already started'
export const NAME_TAKEN = 'Name already taken'
export const INVALID_CODE = 'Enter a 4-character room code'
export const ROOM_CLOSED = 'Room closed'
export const INVALID_SESSION = 'Invalid session'
export const JOIN_FIRST = 'Join the room first'
export const HOST_ONLY = 'Only the host can do that'
/** MockGameClient's own wording for a malformed code (unit tests only). */
export const MOCK_INVALID_CODE = 'Room code must be 4 letters or digits'

/** Errors about the room, not the player's name: shown under the room code field. */
const ROOM_LEVEL_ERRORS: ReadonlySet<string> = new Set([
  ROOM_NOT_FOUND,
  ROOM_FULL,
  GAME_STARTED,
  INVALID_CODE,
  MOCK_INVALID_CODE,
])

/**
 * Which join form field an error belongs to. Exact matches only; name validation, name taken,
 * connection and anything unknown stay with the name field.
 */
export function joinErrorField(error: string): 'name' | 'code' {
  return ROOM_LEVEL_ERRORS.has(error) ? 'code' : 'name'
}
