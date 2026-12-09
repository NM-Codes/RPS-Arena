import type { ReactNode } from 'react'
import { getClient } from './client'
import { GameClientContext } from './gameContext'

/**
 * The only place in the UI that provides a client. MockGameClient stays as a test double.
 * getClient() is read on every render (not kept in state), so after an HMR update of the client
 * module the provider picks up the new instance instead of holding on to the disposed one.
 */
export function GameProvider({ children }: { children: ReactNode }) {
  return <GameClientContext.Provider value={getClient()}>{children}</GameClientContext.Provider>
}
