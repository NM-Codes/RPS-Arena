import { Button } from '../../components/ui/Button'
import { PageShell } from '../../components/ui/PageShell'
import { useNav } from '../../hooks/useNav'

const steps = [
  { title: 'Pick in secret', body: 'Each round, everyone chooses Rock, Paper or Scissors before the timer runs out.' },
  { title: 'Reveal together', body: 'All moves are shown at once. Rock beats Scissors, Scissors beats Paper, Paper beats Rock.' },
  {
    title: 'Be the minority',
    body: 'You score b ÷ n: b is how many players your move beats, n is how many picked the same move as you (you included). A crowded move splits its points.',
  },
]

export function RulesScreen({ onBack }: { onBack: () => void }) {
  const { go } = useNav()

  return (
    <PageShell title="How to play" eyebrow="Rules" onBack={onBack} width="lg">
      <ol className="flex flex-col gap-4">
        {steps.map((s, i) => (
          <li key={s.title} className="glass flex gap-4 rounded-2xl p-4">
            <span aria-hidden="true" className="w-6 shrink-0 text-2xl font-bold text-neon">
              {i + 1}
            </span>
            <div>
              <h2 className="text-lg font-semibold text-white">{s.title}</h2>
              <p className="text-muted">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <section className="flex flex-col gap-3 glass rounded-2xl p-4">
        <h2 className="text-lg font-semibold text-white">Worked example</h2>
        <p className="text-muted">
          10 players: 5 Rock, 3 Scissors, 2 Paper. The round modifier is{' '}
          <span className="font-semibold text-pop-text">Paper +0.5</span>.
        </p>
        <p className="text-muted">
          Paper beats the 5 Rocks, so b = 5. Two players chose Paper, so n = 2.
        </p>
        <p className="font-mono text-lg">
          5 ÷ 2 = 2.5, + 0.5 = <span className="font-bold text-win">3.0</span>
        </p>
        <p className="text-muted">
          Each Rock player gets 3 ÷ 5 = 0.60, each Scissors player 2 ÷ 3 = 0.67. The small crowd
          wins.
        </p>
      </section>
      <p className="text-muted">Ten rounds. Highest total wins; ties share the win.</p>

      <div>
        <Button variant="ghost" onClick={() => go('tutorial')}>
          Replay the tutorial
        </Button>
      </div>
    </PageShell>
  )
}
