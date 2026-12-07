import { useState, type ReactNode } from 'react'
import { MockGameClient } from '../mock/MockGameClient'
import { GameClientContext } from './gameContext'

/** The only place in the UI that constructs a client (swap for a WebSocket client later). */
export function GameProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new MockGameClient())
  return <GameClientContext.Provider value={client}>{children}</GameClientContext.Provider>
}
