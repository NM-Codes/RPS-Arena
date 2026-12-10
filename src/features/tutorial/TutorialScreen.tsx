import { AnimatePresence, motion, type PanInfo, type Variants } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { afterTutorial } from '../../app/nav'
import { Button } from '../../components/ui/Button'
import { PageShell } from '../../components/ui/PageShell'
import { useNav } from '../../hooks/useNav'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { TUTORIAL_SEEN_KEY, writeFlag } from '../../lib/storage'
import { ProgressDots } from './ProgressDots'
import { BasicsStep, FriendsStep, ReadyStep, WinStep } from './steps'
import { STEP_COUNT, clampStep, nextStep, prevStep, swipeDirection } from './tutorialLogic'

const STEPS = [
  { title: 'The Basics', Component: BasicsStep },
  { title: 'How to Win', Component: WinStep },
  { title: 'Play with Friends', Component: FriendsStep },
  { title: 'Ready to Play?', Component: ReadyStep },
]

const EASE_OUT = [0.16, 1, 0.3, 1] as const

/**
 * First-time tutorial, also replayed from the menu and from Rules. Finishing or skipping only ever sets the
 * "seen" flag (idempotent), then goes to the menu.
 */
export function TutorialScreen() {
  const { go, back } = useNav()
  const reduced = usePrefersReducedMotion()
  const [state, setState] = useState({ step: 0, dir: 1, navigated: false })
  const { step, dir, navigated } = state

  const move = useCallback((to: (s: number) => number) => {
    setState((prev) => {
      const target = clampStep(to(prev.step))
      if (target === prev.step) return prev
      return { step: target, dir: target > prev.step ? 1 : -1, navigated: true }
    })
  }, [])

  function finish() {
    writeFlag(TUTORIAL_SEEN_KEY)
    go(afterTutorial(), { replace: true })
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const target = e.target
      if (target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable]')) return
      if (e.key === 'ArrowRight') move(nextStep)
      else if (e.key === 'ArrowLeft') move(prevStep)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [move])

  function onDragEnd(_: unknown, info: PanInfo) {
    const d = swipeDirection(info.offset.x, info.velocity.x)
    if (d === 1) move(nextStep)
    else if (d === -1) move(prevStep)
  }

  const variants: Variants = {
    enter: (d: number) => ({ opacity: 0, x: reduced ? 0 : d * 40 }),
    center: { opacity: 1, x: 0, transition: { duration: 0.22, ease: EASE_OUT } },
    exit: (d: number) => ({ opacity: 0, x: reduced ? 0 : d * -40, transition: { duration: 0.12, ease: 'easeIn' } }),
  }

  const { title, Component } = STEPS[step]
  const isLast = step === STEP_COUNT - 1

  return (
    <PageShell
      title="How to play"
      eyebrow="Tutorial"
      onBack={step > 0 ? () => move(prevStep) : back}
    >
      <div className="flex items-center justify-between gap-3">
        <ProgressDots current={step} total={STEP_COUNT} />
        <Button variant="ghost" onClick={finish}>
          Skip
        </Button>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {`Step ${step + 1} of ${STEP_COUNT}: ${title}`}
      </p>

      <div className="-mx-3 overflow-x-clip px-3">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            dragDirectionLock
            onDragEnd={onDragEnd}
          >
            <Component focusHeading={navigated} />
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between gap-3">
        {step > 0 ? (
          <Button variant="ghost" onClick={() => move(prevStep)}>
            Back
          </Button>
        ) : (
          <span aria-hidden="true" />
        )}
        {isLast ? (
          <Button size="lg" onClick={finish}>
            Let&apos;s play
          </Button>
        ) : (
          <Button onClick={() => move(nextStep)}>Next</Button>
        )}
      </div>
    </PageShell>
  )
}
