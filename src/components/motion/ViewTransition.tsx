import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'

const EASE_OUT = [0.16, 1, 0.3, 1] as const

export type ViewTransitionProps = {
  /** Changing the key swaps the view: the old one fades out, then the new one fades in. */
  viewKey: string
  children: ReactNode
}

/**
 * Fade plus a slight upward slide between views (about 250 ms in, 150 ms out). One view at a time ("wait"), so the
 * layout never holds two pages at once. With prefers-reduced-motion it is a plain crossfade. The first view does
 * not animate here (the welcome screen has its own entrance). Focus is handled by PageShell (its h1 on mount).
 */
export function ViewTransition({ viewKey, children }: ViewTransitionProps) {
  const reduced = usePrefersReducedMotion()
  const offset = reduced ? 0 : 12

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={viewKey}
        initial={{ opacity: 0, y: offset }}
        animate={{ opacity: 1, y: 0, transition: { duration: 0.25, ease: EASE_OUT } }}
        exit={{ opacity: 0, y: reduced ? 0 : -6, transition: { duration: 0.15, ease: 'easeIn' } }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
