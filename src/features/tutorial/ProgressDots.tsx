type ProgressDotsProps = { current: number; total: number }

/** Step indicator. The dots are decoration; the label ("Step 2 of 4") carries the meaning. */
export function ProgressDots({ current, total }: ProgressDotsProps) {
  const label = `Step ${current + 1} of ${total}`
  return (
    <div className="flex items-center gap-3">
      <div role="img" aria-label={label} className="flex items-center gap-2">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`h-2.5 rounded-full transition-all duration-200 motion-reduce:transition-none ${
              i === current
                ? 'w-7 bg-neon shadow-[0_0_12px_-2px_var(--color-neon)]'
                : i < current
                  ? 'w-2.5 bg-neon/60'
                  : 'w-2.5 bg-white/25'
            }`}
          />
        ))}
      </div>
      <span aria-hidden="true" className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">
        {label}
      </span>
    </div>
  )
}
