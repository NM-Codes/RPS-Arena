import type { Modifier } from '../../types/game'
import { formatSigned } from '../../lib/format'
import { MOVE_META } from './moves'

/** The round's modifier, shown prominently before anyone chooses. */
export function ModifierBanner({ modifier }: { modifier: Modifier }) {
  const { label, icon } = MOVE_META[modifier.move]
  const value = formatSigned(modifier.value)
  return (
    <section
      aria-labelledby="modifier-heading"
      className="flex items-center gap-4 glass rounded-2xl border-2 border-pop px-4 py-3 shadow-[0_0_28px_-8px_var(--color-pop)]"
    >
      <span aria-hidden="true" className="text-4xl">
        {icon}
      </span>
      <div className="min-w-0">
        <h2
          id="modifier-heading"
          className="text-xs font-semibold tracking-[0.2em] text-pop-text uppercase"
        >
          Round modifier
        </h2>
        <p className="text-2xl font-bold break-words">
          {label} <span className="text-pop-text">{value}</span> this round
        </p>
        <p className="text-sm text-muted">
          Everyone who picks {label} gets {value} on top of their b ÷ n score.
        </p>
      </div>
    </section>
  )
}
