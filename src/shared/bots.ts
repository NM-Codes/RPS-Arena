import { MOVES, type Modifier, type Move, type RoundResult } from '../types/game'

export type BotStrategy = (history: RoundResult[], modifier: Modifier) => Move

export type BotStrategyEntry = { name: string; pick: BotStrategy }

function pickRandom(): Move {
  return MOVES[Math.floor(Math.random() * MOVES.length)]
}

/** Plays the move most players chose last round (random in round 1). */
const copyLastMajority: BotStrategy = (history) => {
  const last = history[history.length - 1]
  if (!last) return pickRandom()
  return MOVES.reduce((best, move) => (last.counts[move] > last.counts[best] ? move : best))
}

/** Chases the bonus when positive, avoids that move when negative. */
const favourModifier: BotStrategy = (_history, modifier) => {
  if (modifier.value > 0) return modifier.move
  const others = MOVES.filter((move) => move !== modifier.move)
  return others[Math.floor(Math.random() * others.length)]
}

export const BOT_STRATEGIES: BotStrategyEntry[] = [
  { name: 'random', pick: pickRandom },
  { name: 'copy-last-majority', pick: copyLastMajority },
  { name: 'favour-modifier', pick: favourModifier },
]
