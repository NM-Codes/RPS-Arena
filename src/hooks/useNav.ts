import { createContext, useContext } from 'react'
import type { View } from '../app/nav'

export type NavValue = {
  view: View
  /** Shows `v`. Pushes a history entry (so browser Back returns), or replaces the current one. */
  go: (v: View, opts?: { replace?: boolean }) => void
  /** Browser-style back; on the app's first entry it goes to the menu instead of leaving the site. */
  back: () => void
  /** Normalised `?room=CODE` from the page load (invite link), or null. Stays set for the whole visit. */
  roomParam: string | null
}

export const NavContext = createContext<NavValue | null>(null)

export function useNav(): NavValue {
  const value = useContext(NavContext)
  if (!value) throw new Error('useNav must be used inside <NavProvider>')
  return value
}
