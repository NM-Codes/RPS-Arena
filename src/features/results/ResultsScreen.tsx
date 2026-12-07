import { DevButton, Screen } from '../../app/Screen'
import { useGame } from '../../hooks/useGame'

export function ResultsScreen() {
  const { state, client } = useGame()
  return (
    <Screen title="ResultsScreen">
      <p className="text-muted">Winners: {state.winnerIds.join(', ')}</p>
      <DevButton onClick={() => client.playAgain()}>Play again</DevButton>
    </Screen>
  )
}
