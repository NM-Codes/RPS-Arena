import { useContext, useSyncExternalStore } from 'react'
import { GameClientContext } from '../app/gameContext'
import type { GameClient } from '../lib/gameClient'
import type { GameState } from '../types/game'

export function useGame(): { state: GameState; client: GameClient } {
  const client = useContext(GameClientContext)
  if (!client) throw new Error('useGame must be used inside <GameProvider>')
  const state = useSyncExternalStore(client.subscribe, client.getState)
  return { state, client }
}
