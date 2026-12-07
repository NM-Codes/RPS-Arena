import type { ReactNode } from 'react'

/** Shared dark arena page wrapper. */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 bg-bg px-4 py-8 text-text">
      <h1 className="text-3xl font-bold text-accent">{title}</h1>
      {children}
    </main>
  )
}

/** TEMPORARY dev button, removed when real screens land. */
export function DevButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 rounded-lg border border-dashed border-muted bg-surface px-4 py-2 text-left text-text hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      DEV: {children}
    </button>
  )
}
