import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useGame } from '../hooks/useGame'
import { NavContext, type NavValue } from '../hooks/useNav'
import { SESSION_KEY } from '../lib/WebSocketGameClient'
import { TUTORIAL_SEEN_KEY, readFlag, readString } from '../lib/storage'
import {
  initialView,
  parseRoomParam,
  readNavEntry,
  toHistoryState,
  urlWithoutRoomParam,
  type View,
} from './nav'

function startState(): { view: View; roomParam: string | null } {
  const roomParam = parseRoomParam(window.location.search)
  const view = initialView({
    tutorialSeen: readFlag(TUTORIAL_SEEN_KEY),
    hasSession: readString(SESSION_KEY) !== '',
    roomParam,
  })
  return { view, roomParam }
}

/**
 * Small view state for everything outside a room, synced to the History API (no router): `go` pushes an entry,
 * browser Back / the mobile back gesture fire popstate, and popstate sets the view. Each entry stores its view and
 * an index, so `back` knows whether there is an app entry to return to.
 */
export function NavProvider({ children }: { children: ReactNode }) {
  const { state } = useGame()
  const [start] = useState(startState)
  const [view, setView] = useState<View>(start.view)
  const [roomParam, setRoomParam] = useState<string | null>(start.roomParam)
  const [prevRoom, setPrevRoom] = useState(state.roomCode)
  const viewRef = useRef<View>(start.view)
  const indexRef = useRef(0)
  // The view of every entry we pushed, by index; lets us collapse a duplicate instead of stacking it.
  const trailRef = useRef<View[]>([start.view])

  // Leaving or losing a room: show the menu in the same render, so the old create/join page never flashes.
  // Entering a room consumes the invite code, so a later visit to Join does not reuse it.
  let shownView = view
  if (prevRoom !== state.roomCode) {
    setPrevRoom(state.roomCode)
    if (state.roomCode !== '') setRoomParam(null)
    if (prevRoom !== '' && state.roomCode === '') {
      setView('menu')
      shownView = 'menu'
    }
  }

  useEffect(() => {
    // A reload keeps the stack position, so `back` still walks the earlier entries of this tab.
    const index = readNavEntry(window.history.state)?.index ?? 0
    indexRef.current = index
    trailRef.current[index] = start.view
    // The first entry keeps its URL (with ?room=), so a refresh of the invite page still opens Join.
    window.history.replaceState(toHistoryState({ view: start.view, index }, window.history.state), '')

    function onPopState(event: PopStateEvent) {
      const entry = readNavEntry(event.state)
      if (entry === null) return
      indexRef.current = entry.index
      trailRef.current[entry.index] = entry.view
      viewRef.current = entry.view
      setView(entry.view)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [start.view])

  const go = useCallback((next: View, opts?: { replace?: boolean }) => {
    const url = urlWithoutRoomParam(window.location.href)
    setRoomParam(null)
    if (opts?.replace) {
      // The entry below already shows `next`: step back onto it instead of leaving two identical entries.
      if (indexRef.current > 0 && trailRef.current[indexRef.current - 1] === next) {
        viewRef.current = next
        setView(next)
        window.history.back()
        return
      }
      window.history.replaceState(toHistoryState({ view: next, index: indexRef.current }, window.history.state), '', url)
      trailRef.current[indexRef.current] = next
    } else {
      // A double click must not stack two identical entries.
      if (next === viewRef.current) return
      indexRef.current += 1
      window.history.pushState(toHistoryState({ view: next, index: indexRef.current }), '', url)
      trailRef.current.length = indexRef.current
      trailRef.current[indexRef.current] = next
    }
    viewRef.current = next
    setView(next)
  }, [])

  // The render-phase switch to the menu above has no history work; do it once the commit is done.
  useEffect(() => {
    if (viewRef.current !== 'menu' && view === 'menu') go('menu', { replace: true })
  }, [view, go])

  const back = useCallback(() => {
    if (indexRef.current > 0) window.history.back()
    else go('menu', { replace: true })
  }, [go])

  const value = useMemo<NavValue>(() => ({ view: shownView, go, back, roomParam }), [shownView, go, back, roomParam])

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>
}
