import { DevButton, Screen } from '../../app/Screen'
import { useGame } from '../../hooks/useGame'

export function RevealScreen() {
  const { state, client } = useGame()
  return (
    <Screen title="RevealScreen">
      <p className="text-muted">Round {state.round} revealed</p>
      <DevButton onClick={() => client.continueToNextRound()}>Continue</DevButton>
    </Screen>
  )
}
