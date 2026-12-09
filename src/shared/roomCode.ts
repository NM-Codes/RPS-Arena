export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 4

export function generateCode(rng: () => number): string {
  let code = ''
  for (let i = 0; i < CODE_LENGTH; i++) {
    const index = Math.floor(rng() * ROOM_CODE_ALPHABET.length) % ROOM_CODE_ALPHABET.length
    code += ROOM_CODE_ALPHABET[index]
  }
  return code
}

/** Uppercases; returns null unless exactly 4 characters from ROOM_CODE_ALPHABET (so never 0, O, 1, I). */
export function normalizeCode(raw: string): string | null {
  const code = raw.toUpperCase()
  if (code.length !== CODE_LENGTH) return null
  for (const ch of code) if (!ROOM_CODE_ALPHABET.includes(ch)) return null
  return code
}
