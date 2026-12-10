import { motion, type TargetAndTransition, type Transition } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { afterWelcome } from '../../app/nav'
import { LogoMark } from '../../components/brand/LogoMark'
import { Button } from '../../components/ui/Button'
import { useNav } from '../../hooks/useNav'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { TUTORIAL_SEEN_KEY, readFlag } from '../../lib/storage'
import { EXIT_MS, INTRO_DELAYS, INTRO_MS, NAV_DELAY_MS, isActivationKey, isSkipKey } from './welcomeIntro'

const EASE_OUT = [0.16, 1, 0.3, 1] as const
/** Accelerating curve for the exit: the mark rushes toward the viewer. */
const EASE_IN = [0.4, 0, 1, 1] as const
const EXIT_S = EXIT_MS / 1000

const GLOW_BACKGROUND =
  'radial-gradient(closest-side, rgb(0 240 255 / 0.14), rgb(0 240 255 / 0.05) 55%, transparent 75%)'

/**
 * The entrance plays once per page load. Coming back with browser Back shows the settled screen at once,
 * so the user does not sit through it again.
 */
let introPlayed = false

type Anim = { initial: false | TargetAndTransition; animate: TargetAndTransition; transition: Transition }

/** Fade up during the intro, fade out on exit; static when not playing. */
function rise(play: boolean, exiting: boolean, delay: number): Anim {
  return {
    initial: play ? { opacity: 0, y: 14 } : false,
    animate: exiting ? { opacity: 0, y: -6 } : { opacity: 1, y: 0 },
    transition: exiting
      ? { duration: 0.18, ease: EASE_IN }
      : play
        ? { delay, duration: 0.5, ease: EASE_OUT }
        : { duration: 0 },
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a[href], input, select, textarea, [contenteditable], [role="button"]') !== null
  )
}

export function WelcomeScreen() {
  const { go } = useNav()
  const reduced = usePrefersReducedMotion()
  const [skipped, setSkipped] = useState(() => introPlayed)
  const [introDone, setIntroDone] = useState(false)
  const [exiting, setExiting] = useState(false)
  const exitingRef = useRef(false)
  const navTimer = useRef<number | undefined>(undefined)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const play = !reduced && !skipped
  const settled = !play || introDone
  const motionOk = !reduced

  useEffect(() => {
    introPlayed = true
    return () => window.clearTimeout(navTimer.current)
  }, [])

  useEffect(() => {
    if (!play) return
    const id = window.setTimeout(() => setIntroDone(true), INTRO_MS)
    return () => window.clearTimeout(id)
  }, [play])

  // Focus the button as soon as it is visible and interactive.
  useEffect(() => {
    if (settled) buttonRef.current?.focus({ preventScroll: true })
  }, [settled])

  const enter = useCallback(() => {
    if (exitingRef.current) return
    exitingRef.current = true
    const next = afterWelcome(readFlag(TUTORIAL_SEEN_KEY))
    if (!motionOk) {
      // No movement: the App's view transition is a plain crossfade.
      go(next)
      return
    }
    setExiting(true)
    // Halfway through the exit: the App's 150 ms view exit fades the wrapper while our animation finishes.
    navTimer.current = window.setTimeout(() => go(next), NAV_DELAY_MS)
  }, [go, motionOk])

  // Intro: any key or tap skips to the settled state. Settled: Enter/Space anywhere enters the game.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (exitingRef.current) return
      if (!settled) {
        if (!isSkipKey(e)) return
        // Keep Space/Enter from scrolling or reaching the button that is about to get focus.
        if (e.key === ' ' || e.key === 'Enter') e.preventDefault()
        setSkipped(true)
        return
      }
      // On the button itself the browser's own activation handles it.
      if (isActivationKey(e) && !isInteractiveTarget(e.target)) {
        e.preventDefault()
        enter()
      }
    }
    function onPointerDown() {
      if (!settled) setSkipped(true)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [settled, enter])

  const glowAnimate: TargetAndTransition = exiting
    ? { opacity: 0, scale: 2.6 }
    : settled && motionOk
      ? { opacity: [1, 0.55, 1], scale: 1 }
      : { opacity: 1, scale: 1 }
  const glowTransition: Transition = exiting
    ? { duration: EXIT_S, ease: EASE_OUT }
    : settled && motionOk
      ? { opacity: { duration: 4.5, repeat: Infinity, ease: 'easeInOut' } }
      : play
        ? { duration: 1.2, ease: EASE_OUT }
        : { duration: 0 }

  return (
    <main className="relative flex min-h-dvh w-full flex-col items-center overflow-hidden pt-[max(2rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] text-center text-text">
      {/* Skipping remounts this subtree with `play` off, so every part jumps to its settled state at once. */}
      <div key={play ? 'intro' : 'settled'} className="flex w-full flex-1 flex-col items-center">
        <div className="flex w-full flex-1 flex-col items-center justify-center gap-8 sm:gap-10">
          <motion.div
            className="relative aspect-square w-[min(60vw,280px,38dvh)] md:w-[min(40vw,360px,44dvh)]"
            initial={false}
            animate={exiting ? { scale: 1.5, opacity: 0 } : { scale: 1, opacity: 1 }}
            transition={exiting ? { duration: EXIT_S, ease: EASE_IN } : { duration: 0 }}
          >
            {/* Depth: a faint cyan light behind the mark (breathes when idle) and two thin ring pulses. */}
            <motion.span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-[22%] rounded-full"
              style={{ background: GLOW_BACKGROUND }}
              initial={play ? { opacity: 0, scale: 1 } : false}
              animate={glowAnimate}
              transition={glowTransition}
            />
            {play &&
              INTRO_DELAYS.rings.map((delay) => (
                <motion.span
                  key={delay}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-neon/40"
                  initial={{ scale: 0.55, opacity: 0 }}
                  animate={{ scale: 1.35, opacity: [0, 0.6, 0] }}
                  transition={{
                    scale: { delay, duration: 1.2, ease: EASE_OUT },
                    opacity: { delay, duration: 1.2, times: [0, 0.3, 1], ease: 'easeOut' },
                  }}
                />
              ))}
            <LogoMark size={360} animated={play} className="relative h-full w-full" />
          </motion.div>

          <div className="flex flex-col items-center gap-3">
            <motion.h1 className="flex flex-col items-center gap-1" {...rise(play, exiting, INTRO_DELAYS.heading)}>
              <span className="max-w-[16ch] text-center text-4xl leading-tight font-black tracking-wide text-balance text-white sm:max-w-none sm:text-6xl">
                Rock, Paper, Scissors
              </span>{' '}
              <span className="pl-[0.5em] text-sm font-semibold tracking-[0.5em] text-pop-text uppercase sm:text-base">
                Arena
              </span>
            </motion.h1>
            <motion.p className="text-lg text-text sm:text-xl" {...rise(play, exiting, INTRO_DELAYS.tagline)}>
              Three moves. No safe bets.
            </motion.p>
          </div>

          <motion.div
            className="group relative w-full max-w-80"
            inert={!settled}
            whileHover={motionOk && settled && !exiting ? { y: -2 } : undefined}
            whileTap={motionOk && !exiting ? { scale: 0.98 } : undefined}
            {...rise(play, exiting, INTRO_DELAYS.button)}
          >
            {/* Hover/focus affordance: the button's own yellow glow widens. */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2 rounded-2xl bg-accent/20 opacity-0 blur-lg transition-opacity duration-300 group-focus-within:opacity-100 group-hover:opacity-100"
            />
            <Button ref={buttonRef} size="lg" onClick={enter} className="relative w-full tracking-[0.16em] uppercase">
              Enter game
            </Button>
          </motion.div>
        </div>

        <motion.p className="pt-6 text-sm text-muted" {...rise(play, exiting, INTRO_DELAYS.footer)}>
          10 rounds · 2-10 players
        </motion.p>
      </div>
    </main>
  )
}
