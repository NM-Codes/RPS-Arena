import { useId } from 'react'

type Variant = 'join' | 'create' | 'ai'

type Props = {
  variant: Variant
  title: string
  description: string
  /** Small live hint under the description (e.g. "3 open rooms"); '' shows nothing. */
  hint?: string
  onSelect: () => void
  /** A slimmer card without the tall minimum height (the AI card under the two main ones). */
  compact?: boolean
  /** Extra classes on the button, e.g. to span both columns of the grid. */
  className?: string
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
  // The AI path wears the same rosewood as the "AI" tag in the lobby, so the two are recognised as one thing.
  ai: {
    card: 'border-pop/40 hover:border-pop hover:shadow-[0_0_40px_-8px_var(--color-pop)] focus-visible:shadow-[0_0_40px_-8px_var(--color-pop)]',
    label: 'text-pop-text',
    labelText: 'Bring your own AI',
    icon: 'text-white border-pop bg-rosewood',
  },
}

/** A large navigation card. The whole card is one real button (keyboard, focus ring, at least 44 px). */
export function MenuCard({ variant, title, description, hint = '', onSelect, compact = false, className = '' }: Props) {
  const titleId = useId()
  const descId = useId()
  const s = styles[variant]

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={`group glass relative flex w-full ${compact ? 'flex-row items-center gap-4 p-4 sm:p-5' : 'min-h-40 flex-col items-start gap-3 p-5 sm:min-h-48 sm:gap-4 sm:p-6 md:p-7'} rounded-2xl border-2 text-left transition-[transform,box-shadow,border-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon motion-safe:hover:-translate-y-1 motion-safe:active:translate-y-0 motion-safe:active:scale-[0.98] ${s.card} ${className}`}
    >
      <span className={`flex items-start justify-between gap-4 ${compact ? '' : 'w-full'}`}>
        <span
          aria-hidden="true"
          className={`inline-flex size-12 shrink-0 sm:size-14 items-center justify-center rounded-2xl border ${s.icon}`}
        >
          {variant === 'join' ? <JoinIcon /> : variant === 'create' ? <CreateIcon /> : <AiIcon />}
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

      <span className={`flex flex-col ${compact ? 'gap-1' : 'gap-2'}`}>
        <span className={`text-sm font-semibold tracking-[0.2em] uppercase ${s.label}`}>{s.labelText}</span>
        <span id={titleId} className={`font-bold text-white ${compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'}`}>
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
      {variant === 'ai' && (
        <span aria-hidden="true" className="ml-auto shrink-0 text-pop-text">
          <Arrow />
        </span>
      )}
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

/** A small robot head: the AI path. */
function AiIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="9" width="18" height="13" rx="3.5" />
      <path d="M14 9V5" />
      <circle cx="14" cy="4" r="1.2" fill="currentColor" />
      <circle cx="10.5" cy="15" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="15" r="1.3" fill="currentColor" stroke="none" />
      <path d="M11 19h6" />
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
