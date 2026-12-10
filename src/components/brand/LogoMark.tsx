import { motion, type Transition } from 'motion/react'
import { useId } from 'react'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { ARCS, CORE_TRIANGLE, GLYPHS, RING_RADIUS, SLOTS, polar, type MoveId } from './logoGeometry'

const NEON = '#00f0ff'
const ACCENT = '#ffe600'
const POP_TEXT = '#e8689a'
const WHITE = '#ffffff'

const EASE_OUT = [0.16, 1, 0.3, 1] as const

/** Start times (s) of the entrance. Everything has settled by about 1.55 s. */
const T = {
  frame: 0,
  glyphs: [0.12, 0.27, 0.42],
  arcs: [0.5, 0.66, 0.82],
  core: 1.02,
  glow: 1.05,
} as const

type Draw = {
  initial: false | Record<string, number>
  animate?: Record<string, number | number[]>
  transition?: Transition
}

const STATIC: Draw = { initial: false }

function draw(play: boolean, delay: number, duration = 0.5): Draw {
  if (!play) return STATIC
  return {
    initial: { pathLength: 0, opacity: 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: {
      pathLength: { delay, duration, ease: EASE_OUT },
      opacity: { delay, duration: 0.01 },
    },
  }
}

function fadeIn(play: boolean, delay: number, duration = 0.25): Draw {
  if (!play) return STATIC
  return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { delay, duration, ease: EASE_OUT } }
}

export type LogoMarkProps = {
  /** Rendered width and height in px. */
  size: number
  /** Plays the entrance (draw, settle, glow pulse) once on mount. Ignored with prefers-reduced-motion. */
  animated?: boolean
  /** Accessible name. Without it the mark is decorative (`aria-hidden`). */
  title?: string
  className?: string
}

/**
 * The RPS Arena emblem: Rock, Scissors and Paper on a neon ring, joined by clockwise arrows (each move beats the
 * next), with a yellow core triangle pointing at all three. Inline SVG, so it scales cleanly at any size.
 */
export function LogoMark({ size, animated = false, title, className }: LogoMarkProps) {
  const reduced = usePrefersReducedMotion()
  const play = animated && !reduced
  // useId can contain characters that need escaping in url(#...), so keep only safe ones.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const glowId = `rps-glow-${uid}`
  const titleId = `rps-title-${uid}`

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="-4 -4 108 108"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-labelledby={title ? titleId : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
      initial={play ? { rotate: -28, scale: 0.86, opacity: 0 } : false}
      animate={{ rotate: 0, scale: 1, opacity: 1 }}
      transition={
        play
          ? {
              rotate: { type: 'spring', stiffness: 90, damping: 14, mass: 0.9 },
              scale: { duration: 0.9, ease: EASE_OUT },
              opacity: { duration: 0.25 },
            }
          : undefined
      }
      style={{ overflow: 'visible' }}
    >
      {title && <title id={titleId}>{title}</title>}
      <defs>
        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>

      {/* Faint full ring: the arena the moves stand in. */}
      <motion.circle
        cx={50}
        cy={50}
        r={RING_RADIUS}
        stroke={NEON}
        strokeOpacity={0.16}
        strokeWidth={1.2}
        {...fadeIn(play, T.frame, 0.4)}
      />

      {/* Glow layer: a blurred copy of the arcs that pulses once and settles soft. */}
      <motion.g
        filter={`url(#${glowId})`}
        stroke={NEON}
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={play ? { opacity: 0 } : false}
        animate={play ? { opacity: [0, 0.95, 0.5] } : { opacity: 0.5 }}
        transition={play ? { delay: T.glow, duration: 0.5, times: [0, 0.45, 1], ease: 'easeOut' } : undefined}
      >
        {ARCS.map((arc) => (
          <path key={arc.d} d={`${arc.d}${arc.head}`} />
        ))}
      </motion.g>

      {/* The beats cycle: crisp neon arcs with arrowheads. */}
      <g stroke={NEON} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        {ARCS.map((arc, i) => (
          <g key={arc.d}>
            <motion.path d={arc.d} {...draw(play, T.arcs[i], 0.42)} />
            <motion.path d={arc.head} {...fadeIn(play, T.arcs[i] + 0.36, 0.18)} />
          </g>
        ))}
      </g>

      {SLOTS.map((slot, i) => (
        <Glyph key={slot.move} move={slot.move} angle={slot.angle} play={play} delay={T.glyphs[i]} />
      ))}

      {/* The one yellow focal point. */}
      <motion.path
        d={CORE_TRIANGLE}
        fill={ACCENT}
        stroke={ACCENT}
        strokeWidth={2.4}
        strokeLinejoin="round"
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        initial={play ? { scale: 0, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={play ? { delay: T.core, type: 'spring', stiffness: 320, damping: 15 } : undefined}
      />
    </motion.svg>
  )
}

function Glyph({ move, angle, play, delay }: { move: MoveId; angle: number; play: boolean; delay: number }) {
  const { x, y } = polar(angle, RING_RADIUS)
  const glyph = GLYPHS[move]
  return (
    <g transform={`translate(${x} ${y})`} strokeLinecap="round" strokeLinejoin="round">
      <g stroke={WHITE} strokeWidth={3}>
        {glyph.strokes.map((d) => (
          <motion.path key={d} d={d} {...draw(play, delay, 0.55)} />
        ))}
        {glyph.circles.map((c) => (
          <motion.circle key={`${c.cx}`} cx={c.cx} cy={c.cy} r={c.r} {...draw(play, delay, 0.55)} />
        ))}
      </g>
      {glyph.detail.map((d) => (
        <motion.path key={d} d={d} stroke={POP_TEXT} strokeWidth={2.2} {...draw(play, delay + 0.35, 0.3)} />
      ))}
      {glyph.dots.map((c) => (
        <motion.circle key={`${c.cx}`} cx={c.cx} cy={c.cy} r={c.r} fill={POP_TEXT} {...fadeIn(play, delay + 0.4, 0.2)} />
      ))}
    </g>
  )
}
