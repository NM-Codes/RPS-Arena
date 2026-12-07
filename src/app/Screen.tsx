import type { ReactNode } from 'react'

/** Shared dark arena page wrapper. */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 bg-bg px-4 py-8 text-text">
      <h1 className="text-3xl font-bold text-accent">{title}</h1>
      {children}
    </main>
  )
}
