import { useState, type ReactNode } from 'react'
import { WebSocketGameClient } from '../lib/WebSocketGameClient'
import { GameClientContext } from './gameContext'

/** The only place in the UI that constructs a client. MockGameClient stays as a test double. */
export function GameProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new WebSocketGameClient({
        createSocket: (url) => new WebSocket(url),
        storage: window.localStorage,
        origin: window.location.origin,
      }),
  )
  return <GameClientContext.Provider value={client}>{children}</GameClientContext.Provider>
}
