import { DevButton, Screen } from '../../app/Screen'
import { useGame } from '../../hooks/useGame'

export function HomeScreen({ onRules }: { onRules: () => void }) {
  const { client } = useGame()
  return (
    <Screen title="HomeScreen">
      <DevButton onClick={() => client.createRoom('You')}>Create room</DevButton>
      <DevButton onClick={onRules}>Open rules</DevButton>
    </Screen>
  )
}
