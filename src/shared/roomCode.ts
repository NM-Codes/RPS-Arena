export const ROOM_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const CODE_LENGTH = 4

export function generateCode(rng: () => number): string {
  let code = ''
  for (let i = 0; i < CODE_LENGTH; i++) {
    const index = Math.floor(rng() * ROOM_CODE_ALPHABET.length) % ROOM_CODE_ALPHABET.length
    code += ROOM_CODE_ALPHABET[index]
  }
  return code
}

/** Uppercases; returns null unless exactly 4 characters of [A-Z0-9]. */
export function normalizeCode(raw: string): string | null {
  const code = raw.toUpperCase()
  return /^[A-Z0-9]{4}$/.test(code) ? code : null
}
