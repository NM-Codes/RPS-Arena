/**
 * Small, failure-tolerant wrapper around localStorage. Storage can be missing (SSR, tests), blocked
 * (privacy settings, sandboxed iframes) or full; none of that may break the app, so nothing here throws.
 */

export const TUTORIAL_SEEN_KEY = 'rps-arena:tutorial-seen'
export const PLAYER_NAME_KEY = 'rps-arena:player-name'

/** The part of `Storage` these helpers use, so tests can pass a fake. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function browserStorage(): StorageLike | null {
  try {
    // Reading the property itself throws in some blocked-storage modes.
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** The stored string, or '' when missing or unreadable. */
export function readString(key: string, storage: StorageLike | null = browserStorage()): string {
  if (storage === null) return ''
  try {
    return storage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

/** Stores `value`; silently does nothing when storage is unavailable or full. */
export function writeString(key: string, value: string, storage: StorageLike | null = browserStorage()): void {
  if (storage === null) return
  try {
    storage.setItem(key, value)
  } catch {
    // Blocked or full: the app works without it, only the remembered value is lost.
  }
}

/** True only when the flag was set with `writeFlag` (stored as '1'). */
export function readFlag(key: string, storage: StorageLike | null = browserStorage()): boolean {
  return readString(key, storage) === '1'
}

export function writeFlag(key: string, storage: StorageLike | null = browserStorage()): void {
  writeString(key, '1', storage)
}
