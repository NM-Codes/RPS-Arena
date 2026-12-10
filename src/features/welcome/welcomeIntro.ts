/**
 * Timeline and key handling of the welcome entrance, kept pure so it can be unit-tested.
 *
 * Timeline (seconds from mount, motion allowed):
 *   0.00  background glow fades in (1.2 s), thin ring pulses at 0.10 and 0.40 (1.2 s each)
 *   0.00  LogoMark draws itself (its own timeline, settled at about 1.55 s)
 *   0.95  "RPS Arena" heading fades up, 1.10 tagline, 1.30 the ENTER GAME button, 1.40 footer line
 *   1.60  settled: button interactive and focused, the glow starts breathing
 * Exit: 300 ms; navigation is requested halfway (150 ms) so the App's 150 ms view exit runs alongside it.
 */

export const INTRO_MS = 1600
export const EXIT_MS = 300
export const NAV_DELAY_MS = 150

/** Start times (s) of the parts the welcome screen animates itself. */
export const INTRO_DELAYS = {
  rings: [0.1, 0.4],
  heading: 0.95,
  tagline: 1.1,
  button: 1.3,
  footer: 1.4,
} as const

export type KeyLike = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'repeat'>

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn', 'OS'])

function hasCommandModifier(e: KeyLike): boolean {
  return e.metaKey || e.ctrlKey || e.altKey
}

/** Any ordinary key skips the intro; bare modifiers and browser shortcuts (Cmd+R, Ctrl+L, ...) do not. */
export function isSkipKey(e: KeyLike): boolean {
  return !hasCommandModifier(e) && !MODIFIER_KEYS.has(e.key)
}

/** Enter or Space, pressed once (not auto-repeat), without shortcut modifiers. */
export function isActivationKey(e: KeyLike): boolean {
  return !e.repeat && !hasCommandModifier(e) && (e.key === 'Enter' || e.key === ' ')
}
