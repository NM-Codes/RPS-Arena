import { createContext } from 'react'
import type { GameClient } from '../lib/gameClient'

export const GameClientContext = createContext<GameClient | null>(null)
