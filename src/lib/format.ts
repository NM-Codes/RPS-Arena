const MINUS = '−'

/** At most two decimals, at least one: 3 -> "3.0", 2.5 -> "2.5", 2/3 -> "0.67". */
function magnitude(abs: number): string {
  const two = (Math.round(abs * 100) / 100).toFixed(2)
  return two.endsWith('0') ? two.slice(0, -1) : two
}

function isZero(value: number): boolean {
  return Math.round(Math.abs(value) * 100) === 0
}

/** Points with a real minus sign (U+2212); negative zero shows as "0.0". */
export function formatPoints(value: number): string {
  const text = magnitude(Math.abs(value))
  return value < 0 && !isZero(value) ? `${MINUS}${text}` : text
}

/** Like formatPoints, but non-zero values always carry a sign: "+0.5", "−0.5". */
export function formatSigned(value: number): string {
  if (isZero(value)) return magnitude(0)
  return value < 0 ? formatPoints(value) : `+${formatPoints(value)}`
}
