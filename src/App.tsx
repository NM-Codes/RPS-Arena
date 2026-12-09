import { useState } from 'react'
import { ConnectionBanner } from './app/ConnectionBanner'
import { GameProvider } from './app/GameProvider'
import { GameScreen } from './features/game/GameScreen'
import { HomeScreen } from './features/home/HomeScreen'
import { LobbyScreen } from './features/lobby/LobbyScreen'
import { RevealScreen } from './features/reveal/RevealScreen'
import { ResultsScreen } from './features/results/ResultsScreen'
import { RulesScreen } from './features/rules/RulesScreen'
import { useGame } from './hooks/useGame'

type Route = 'home' | 'rules'

function Screens() {
  const { state } = useGame()
  const [route, setRoute] = useState<Route>('home')

  // MockGameClient represents "no room yet" as roomCode === '' (phase is 'lobby').
  if (state.roomCode === '') {
    return route === 'rules' ? (
      <RulesScreen onBack={() => setRoute('home')} />
    ) : (
      <HomeScreen onRules={() => setRoute('rules')} />
    )
  }

  switch (state.phase) {
    case 'lobby':
      return <LobbyScreen />
    case 'choosing':
      return <GameScreen />
    case 'reveal':
      return <RevealScreen />
    case 'finished':
      return <ResultsScreen />
  }
}

export default function App() {
  return (
    <GameProvider>
      <ConnectionBanner />
      <Screens />
    </GameProvider>
  )
}
