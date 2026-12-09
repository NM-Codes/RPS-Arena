import { NAME_MAX } from './constants'

export function validateName(raw: string): { name: string } | { error: string } {
  const name = raw.trim()
  if (name.length === 0) return { error: 'Name is required' }
  if (name.length > NAME_MAX) return { error: `Name must be at most ${NAME_MAX} characters` }
  return { name }
}

export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}
