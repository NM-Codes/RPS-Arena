import { validateRoomName } from '../../shared/validation'

/** Which Create field an error belongs to. Room name messages all start with "Room name". */
export function createErrorField(error: string): 'name' | 'roomName' {
  return error.startsWith('Room name') ? 'roomName' : 'name'
}

/** Empty is fine (the server fills in the default); anything typed must pass the shared rule. */
export function roomNameError(raw: string): string {
  if (raw.trim() === '') return ''
  const result = validateRoomName(raw)
  return result.ok ? '' : result.error
}

export function roomCountMessage(count: number): string {
  if (count === 0) return 'No open rooms'
  return count === 1 ? '1 open room' : `${count} open rooms`
}
