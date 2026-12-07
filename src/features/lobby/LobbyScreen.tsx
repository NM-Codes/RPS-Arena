import { DevButton, Screen } from '../../app/Screen'
import { useGame } from '../../hooks/useGame'

export function LobbyScreen() {
  const { state, client } = useGame()
  return (
    <Screen title="LobbyScreen">
      <p className="text-muted">Room {state.roomCode}, {state.players.length} players</p>
      <DevButton onClick={() => client.startGame()}>Start game</DevButton>
    </Screen>
  )
}
