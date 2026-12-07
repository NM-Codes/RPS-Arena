import { DevButton, Screen } from '../../app/Screen'
import { useGame } from '../../hooks/useGame'
import { useCountdown } from '../../hooks/useNow'
import { MOVES } from '../../types/game'

export function GameScreen() {
  const { state, client } = useGame()
  const seconds = useCountdown(state.endsAt)
  return (
    <Screen title="GameScreen">
      <p className="text-muted">
        Round {state.round}/{state.totalRounds}, {seconds}s left, locked: {state.myMove ?? 'none'}
      </p>
      {MOVES.map((move) => (
        <DevButton key={move} onClick={() => client.submitMove(move)}>
          Lock {move}
        </DevButton>
      ))}
    </Screen>
  )
}
