import { LogoMark } from './LogoMark'

export type WordmarkProps = {
  /** Height in px of the mark; the lettering scales with it. 28 is the header size. */
  size?: number
  animated?: boolean
  className?: string
}

/** Mark plus "RPS" lettering for headers. Reads as "RPS Arena" to screen readers. */
export function Wordmark({ size = 28, animated = false, className = '' }: WordmarkProps) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <LogoMark size={size} animated={animated} />
      <span
        aria-hidden="true"
        className="leading-none font-black tracking-[0.14em] text-white"
        style={{ fontSize: Math.round(size * 0.68) }}
      >
        RPS
      </span>
      <span className="sr-only">RPS Arena</span>
    </span>
  )
}
