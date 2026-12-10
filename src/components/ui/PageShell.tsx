import { useEffect, useRef, type ReactNode } from 'react'
import { Wordmark } from '../brand/Wordmark'

type Width = 'md' | 'lg' | 'xl'

const widths: Record<Width, string> = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
}

export type PageShellProps = {
  title: string
  /** Small pink label above the title. */
  eyebrow?: string
  /** Shows a Back button in the header row. */
  onBack?: () => void
  /** Page width: md (forms, default), lg (rules), xl (card grids). */
  width?: Width
  children?: ReactNode
}

/**
 * Shared page frame for the views outside a room: a glass header row (Back + wordmark), the eyebrow and `h1`,
 * then the content with the standard rhythm. Focus moves to the `h1` on mount, so after every view change keyboard
 * and screen reader users start at the new page's heading.
 */
export function PageShell({ title, eyebrow, onBack, width = 'md', children }: PageShellProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <main
      className={`mx-auto flex min-h-dvh w-full ${widths[width]} flex-col gap-8 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-10 text-text`}
    >
      <header className="flex flex-col gap-6">
        <div
          className={`glass flex min-h-14 items-center gap-3 rounded-2xl py-1.5 pr-4 ${onBack ? 'justify-between pl-1.5' : 'justify-start pl-4'}`}
        >
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl px-3 font-semibold text-text transition-colors duration-150 hover:bg-neon/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" width="20" height="20" fill="none">
                <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Back
            </button>
          ) : null}
          <Wordmark size={28} />
        </div>

        <div className="flex flex-col gap-2">
          {eyebrow && <p className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">{eyebrow}</p>}
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-3xl leading-tight font-bold text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon sm:text-4xl"
          >
            {title}
          </h1>
        </div>
      </header>

      {children}
    </main>
  )
}
