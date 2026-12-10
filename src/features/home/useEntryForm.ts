import { useEffect, useRef, useState } from 'react'
import { useGame } from '../../hooks/useGame'
import { settle, type ClientResult } from '../../lib/gameClient'
import { PLAYER_NAME_KEY, readString, writeString } from '../../lib/storage'
import { initialName, nameToRemember } from './entryForm'

/**
 * State shared by the Create and Join pages: the remembered name, the pending flag, the "connecting" status and the
 * notice dismissal. Each page keeps its own field errors.
 */
export function useEntryForm() {
  const { state, client } = useGame()
  const [name, setName] = useState(() => initialName(readString(PLAYER_NAME_KEY)))
  const [pending, setPending] = useState(false)
  const [dismissedNotice, setDismissedNotice] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Once the client has cleared its notice, forget the dismissal so the same text can show again later.
  if (state.notice === '' && dismissedNotice !== '') setDismissedNotice('')

  /** Hides the notice that is on screen now; called when the user submits again. */
  function dismissNotice() {
    setDismissedNotice(state.notice)
  }

  /**
   * Runs a create or join. On success the name is remembered (the room screen takes over and this page unmounts).
   * Returns null when the page is gone by the time the call settles, so callers never set state after unmount.
   */
  async function run(call: () => Promise<ClientResult>): Promise<ClientResult | null> {
    setPending(true)
    const result = await settle(call)
    if (result.ok) {
      const remembered = nameToRemember(name)
      if (remembered !== null) writeString(PLAYER_NAME_KEY, remembered)
    }
    if (!mounted.current) return null
    setPending(false)
    return result
  }

  const connecting = pending || (state.connection === 'connecting' && state.roomCode === '')

  return { state, client, name, setName, pending, connecting, dismissedNotice, dismissNotice, run }
}
