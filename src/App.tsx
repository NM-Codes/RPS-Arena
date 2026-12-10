import { useState } from 'react'
import { ConnectionBanner } from './app/ConnectionBanner'
import { GameProvider } from './app/GameProvider'
import { NavProvider } from './app/NavProvider'
import type { View } from './app/nav'
import { Wordmark } from './components/brand/Wordmark'
import { ViewTransition } from './components/motion/ViewTransition'
import { CreateScreen } from './features/create/CreateScreen'
import { GameScreen } from './features/game/GameScreen'
import { JoinScreen } from './features/join/JoinScreen'
import { LobbyScreen } from './features/lobby/LobbyScreen'
import { MenuScreen } from './features/menu/MenuScreen'
import { RevealScreen } from './features/reveal/RevealScreen'
import { ResultsScreen } from './features/results/ResultsScreen'
import { RulesScreen } from './features/rules/RulesScreen'
import { TutorialScreen } from './features/tutorial/TutorialScreen'
import { WelcomeScreen } from './features/welcome/WelcomeScreen'
import { useGame } from './hooks/useGame'
import { useNav } from './hooks/useNav'
import { SESSION_KEY } from './lib/WebSocketGameClient'
import { readString } from './lib/storage'

function OutsideRoom() {
  const { view, back } = useNav()
  return <ViewTransition viewKey={view}>{renderView(view, back)}</ViewTransition>
}

function renderView(view: View, back: () => void) {
  switch (view) {
    case 'welcome':
      return <WelcomeScreen />
    case 'tutorial':
      return <TutorialScreen />
    case 'menu':
      return <MenuScreen />
    case 'create':
      return <CreateScreen />
    case 'join':
      return <JoinScreen />
    case 'rules':
      return <RulesScreen onBack={back} />
  }
}

function ResumeShell() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center justify-center gap-4 px-4 text-text">
      <Wordmark size={36} />
      <p role="status" className="text-muted">
        Rejoining your room…
      </p>
    </main>
  )
}

function Screens() {
  const { state } = useGame()
  // A stored seat means the client is resuming into its room: show a neutral shell instead of flashing the menu.
  const [resuming, setResuming] = useState(() => readString(SESSION_KEY) !== '')
  if (resuming && (state.connection !== 'connecting' || state.roomCode !== '')) setResuming(false)
  if (resuming) return <ResumeShell />

  // MockGameClient represents "no room yet" as roomCode === '' (phase is 'lobby').
  if (state.roomCode === '') return <OutsideRoom />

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
      <NavProvider>
        <ConnectionBanner />
        <Screens />
      </NavProvider>
    </GameProvider>
  )
}
