import { useId } from 'react'

type Variant = 'join' | 'create'

type Props = {
  variant: Variant
  title: string
  description: string
  /** Small live hint under the description (e.g. "3 open rooms"); '' shows nothing. */
  hint?: string
  onSelect: () => void
}

/**
 * Identity per card, by colour role: Join is the neon (state/hover) card; Create has the pink pop border and label
 * and holds the screen's one yellow element, its "Create" call-to-action pill. Lift, glow and icon motion are
 * motion-safe only; press feedback (scale) is suppressed for reduced motion as well.
 */
const styles: Record<Variant, { card: string; label: string; labelText: string; icon: string }> = {
  join: {
    card: 'border-neon/60 hover:border-neon hover:shadow-[0_0_40px_-8px_var(--color-neon)] focus-visible:shadow-[0_0_40px_-8px_var(--color-neon)]',
    label: 'text-neon',
    labelText: 'Find a game',
    icon: 'text-neon border-neon/50 bg-neon/10',
  },
  create: {
    card: 'border-pop/70 hover:border-pop hover:shadow-[0_0_40px_-8px_var(--color-pop)] focus-visible:shadow-[0_0_40px_-8px_var(--color-pop)]',
    label: 'text-pop-text',
    labelText: 'Host a game',
    icon: 'text-pop-text border-pop/60 bg-pop/15',
  },
}

/** A large navigation card. The whole card is one real button (keyboard, focus ring, at least 44 px). */
export function MenuCard({ variant, title, description, hint = '', onSelect }: Props) {
  const titleId = useId()
  const descId = useId()
  const s = styles[variant]

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={`group glass relative flex min-h-40 w-full flex-col items-start gap-3 rounded-2xl border-2 p-5 sm:min-h-48 sm:gap-4 sm:p-6 text-left transition-[transform,box-shadow,border-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon motion-safe:hover:-translate-y-1 motion-safe:active:translate-y-0 motion-safe:active:scale-[0.98] md:p-7 ${s.card}`}
    >
      <span className="flex w-full items-start justify-between gap-4">
        <span
          aria-hidden="true"
          className={`inline-flex size-12 shrink-0 sm:size-14 items-center justify-center rounded-2xl border ${s.icon}`}
        >
          {variant === 'join' ? <JoinIcon /> : <CreateIcon />}
        </span>
        {variant === 'create' && (
          <span
            aria-hidden="true"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-bold text-bg shadow-[0_0_24px_-6px_var(--color-accent)]"
          >
            Create
            <Arrow />
          </span>
        )}
        {variant === 'join' && (
          <span aria-hidden="true" className="text-neon">
            <Arrow />
          </span>
        )}
      </span>

      <span className="flex flex-col gap-2">
        <span className={`text-sm font-semibold tracking-[0.2em] uppercase ${s.label}`}>{s.labelText}</span>
        <span id={titleId} className="text-2xl font-bold text-white sm:text-3xl">
          {title}
        </span>
        <span id={descId} className="text-base text-muted">
          {description}
          {hint && (
            <>
              {' '}
              <span className="mt-2 flex items-center gap-2 font-medium text-text">
                <span aria-hidden="true" className="size-2 rounded-full bg-neon shadow-[0_0_8px_var(--color-neon)]" />
                {hint}
              </span>
            </>
          )}
        </span>
      </span>
    </button>
  )
}

/** Arrow into a doorway; the arrow slides in on hover. */
function JoinIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 5h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" />
      <g className="transition-transform duration-200 motion-safe:group-hover:translate-x-1">
        <path d="M4 14h12" />
        <path d="m12 9.5 4.5 4.5-4.5 4.5" />
      </g>
    </svg>
  )
}

/** A plus that turns a quarter on hover. */
function CreateIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <g
        className="transition-transform duration-300 motion-safe:group-hover:rotate-90"
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      >
        <path d="M14 6v16M6 14h16" />
      </g>
    </svg>
  )
}

function Arrow() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="transition-transform duration-200 motion-safe:group-hover:translate-x-0.5"
    >
      <path d="M4 10h11M11 5.5 15.5 10 11 14.5" />
    </svg>
  )
}
