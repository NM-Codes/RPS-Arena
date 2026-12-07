import { DevButton, Screen } from '../../app/Screen'

export function RulesScreen({ onBack }: { onBack: () => void }) {
  return (
    <Screen title="RulesScreen">
      <DevButton onClick={onBack}>Back to home</DevButton>
    </Screen>
  )
}
