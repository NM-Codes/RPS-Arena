import { NAME_MAX } from '../../shared/constants'
import { validateName } from '../../shared/validation'

/**
 * Shared logic of the Create and Join pages ("entry" forms): the remembered player name and which client notice
 * is still worth showing.
 */

/** Prefill for the name field from storage. A hand-edited, overlong value is cut to the field's limit. */
export function initialName(stored: string): string {
  return stored.trim().slice(0, NAME_MAX)
}

/** The name to remember after a successful create or join, or null when it should not be stored. */
export function nameToRemember(name: string): string | null {
  const valid = validateName(name)
  return 'error' in valid ? null : valid.name
}

/** Errors about the player's name ("Name is required", "Name must be...", "Name already taken"). */
export function isNameError(error: string): boolean {
  return error.startsWith('Name')
}

/**
 * The client notice to show, or ''. The client also reports a failed create/join as a notice; the field error
 * already says it, so it is shown once. A notice left over from an earlier attempt ('Room not found' after a
 * failed resume) is hidden once the user submits again (`dismissed`); a different, newer notice still shows.
 * `listError` is prefixed with the room code (`ABCD: Room is full`), so it is matched by its ending.
 */
export function visibleNotice(
  notice: string,
  opts: { dismissed: string; fieldErrors: readonly string[]; listError?: string },
): string {
  if (notice === '') return ''
  if (notice === opts.dismissed || opts.fieldErrors.includes(notice)) return ''
  if (opts.listError && opts.listError.endsWith(notice)) return ''
  return notice
}

/** Id of the player name input on Create and Join. */
export const NAME_FIELD_ID = 'player-name'

/** Focuses a field by id so an error is never off-screen on small viewports. */
export function focusField(id: string): void {
  document.getElementById(id)?.focus()
}
