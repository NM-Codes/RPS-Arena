import type { ComponentProps } from 'react'

type Variant = 'primary' | 'ghost'
type Size = 'md' | 'lg'

const base =
  'inline-flex min-w-11 items-center justify-center font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50'

const sizes: Record<Size, string> = {
  md: 'min-h-11 rounded-lg px-5 py-2 text-base',
  lg: 'min-h-14 rounded-xl px-7 py-3 text-lg',
}

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-bg shadow-[0_0_24px_-6px_var(--color-accent)] hover:brightness-110',
  ghost: 'glass text-text hover:border-neon hover:bg-neon/10',
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} />
}
