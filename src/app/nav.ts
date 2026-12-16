import { normalizeCode } from '../shared/roomCode'

/** Views outside a room. Inside a room the phase screens (lobby, choosing, reveal, finished) take over. */
export type View = 'welcome' | 'tutorial' | 'menu' | 'create' | 'join' | 'rules'

export const VIEWS: readonly View[] = ['welcome', 'tutorial', 'menu', 'create', 'join', 'rules']

export function isView(value: unknown): value is View {
  return typeof value === 'string' && (VIEWS as readonly string[]).includes(value)
}

/**
 * First view of a fresh page load. An invite link (`?room=CODE`) opens Join; a stored room session means the
 * client resumes into the room, so the view underneath is the menu (shown again after leaving). Otherwise the
 * welcome screen, but only until the tutorial has been finished or skipped once (`tutorialSeen`): that flag marks
 * the end of the first-time flow, so someone who left in the middle of it sees the welcome again, and a returning
 * visitor goes straight to the menu.
 */
export function initialView(opts: { tutorialSeen: boolean; hasSession: boolean; roomParam: string | null }): View {
  if (opts.roomParam !== null) return 'join'
  if (opts.hasSession || opts.tutorialSeen) return 'menu'
  return 'welcome'
}

/** The tutorial is shown automatically only the first time. */
export function afterWelcome(tutorialSeen: boolean): View {
  return tutorialSeen ? 'menu' : 'tutorial'
}

export function afterTutorial(): View {
  return 'menu'
}

/** The normalised `room` query parameter (`?room=abcd` -> 'ABCD'), or null when missing or not a valid code. */
export function parseRoomParam(search: string): string | null {
  const raw = new URLSearchParams(search).get('room')
  return raw === null ? null : normalizeCode(raw.trim())
}

/** What the app keeps in `history.state` for each entry. `index` is 0 for the first entry of the app. */
export type NavEntry = { view: View; index: number }

const VIEW_FIELD = 'rpsView'
const INDEX_FIELD = 'rpsIndex'

/** Reads our entry out of `history.state`; null for entries the app did not create. */
export function readNavEntry(state: unknown): NavEntry | null {
  if (typeof state !== 'object' || state === null) return null
  const record = state as Record<string, unknown>
  const view = record[VIEW_FIELD]
  const index = record[INDEX_FIELD]
  if (!isView(view)) return null
  return { view, index: typeof index === 'number' && Number.isInteger(index) && index >= 0 ? index : 0 }
}

/** Merges our entry into an existing `history.state`, keeping keys that other code may have stored. */
export function toHistoryState(entry: NavEntry, previous: unknown = null): Record<string, unknown> {
  const base = typeof previous === 'object' && previous !== null ? (previous as Record<string, unknown>) : {}
  return { ...base, [VIEW_FIELD]: entry.view, [INDEX_FIELD]: entry.index }
}

/** The URL for a new entry: the current one without the consumed `room` parameter. */
export function urlWithoutRoomParam(href: string): string {
  const url = new URL(href)
  url.searchParams.delete('room')
  return `${url.pathname}${url.search}${url.hash}`
}
