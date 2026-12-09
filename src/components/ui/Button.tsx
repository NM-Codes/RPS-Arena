import type { ComponentProps } from 'react'

type Variant = 'primary' | 'ghost'

const base =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-5 py-2 text-base font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50'

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-bg shadow-[0_0_24px_-6px_var(--color-accent)] hover:brightness-110',
  ghost: 'glass text-text hover:border-neon hover:bg-neon/10',
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: Variant }) {
  return <button type={type} className={`${base} ${variants[variant]} ${className}`} {...props} />
}
