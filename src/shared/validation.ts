import { NAME_MAX, ROOM_NAME_MAX } from './constants'

export function validateName(raw: string): { name: string } | { error: string } {
  const name = raw.trim()
  if (name.length === 0) return { error: 'Name is required' }
  if (name.length > NAME_MAX) return { error: `Name must be at most ${NAME_MAX} characters` }
  return { name }
}

export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function hasControlChars(text: string): boolean {
  return Array.from(text).some((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code < 0x20 || (code >= 0x7f && code <= 0x9f)
  })
}

// Zero-width, bidi-control and BOM characters can spoof or hide room names.
function hasInvisibleChars(text: string): boolean {
  return /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/u.test(text)
}

export function validateRoomName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  if (hasControlChars(raw.replace(/\s/g, ' ')) || hasInvisibleChars(raw)) {
    return { ok: false, error: 'Room name contains invalid characters' }
  }
  const name = raw.trim().replace(/\s+/g, ' ')
  if (name.length === 0) return { ok: false, error: 'Room name is required' }
  if (name.length > ROOM_NAME_MAX) return { ok: false, error: `Room name must be at most ${ROOM_NAME_MAX} characters` }
  return { ok: true, name }
}

export function defaultRoomName(playerName: string): string {
  return `${playerName}'s room`.slice(0, ROOM_NAME_MAX).trim()
}
