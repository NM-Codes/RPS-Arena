// Plays many full games on the real engine and compares skill.md-style strategies by win rate.
// Pure and offline: no server, no network. Run `npm run strategies -- --help` for options.
import { registerHooks } from 'node:module'

// The shared engine is TypeScript with extensionless imports; Node strips the types itself
// (22.18+), this hook only adds the '.ts' extension that those imports leave out.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context)
      }
      throw error
    }
  },
})

const { newRoom, step, viewFor } = await import('../src/shared/engine.ts')
const { MOVES } = await import('../src/types/game.ts')
const { MIN_PLAYERS, MAX_PLAYERS } = await import('../src/shared/constants.ts')

const BEATS = { rock: 'scissors', scissors: 'paper', paper: 'rock' }

// ---------- strategies ----------
// A strategy sees exactly what an agent sees through get_state (the GameView of its own seat)
// and returns a move. `rng` is the seeded generator, so a run is reproducible.

const pick = (rng, items) => items[Math.min(items.length - 1, Math.floor(rng() * items.length))]

/** Baseline: uniform random every round. */
function random(_view, rng) {
  return pick(rng, MOVES)
}

/**
 * Chases the bonus: plays the modifier's move when it is +0.5, otherwise one of the other two.
 * Ignores what the others did.
 */
function modifierChaser(view, rng) {
  const modifier = view.modifier
  if (modifier.value > 0) return modifier.move
  return pick(rng, MOVES.filter((move) => move !== modifier.move))
}

/**
 * Chases the minority: assumes the crowd repeats last round and picks the move with the best
 * expected b / (n + 1) from those counts (b = players on the move it beats, n = players already
 * on it, +1 for itself). Ties are broken at random; round 1 is random. Ignores the modifier.
 */
function minorityChaser(view, rng) {
  const last = view.history[view.history.length - 1]
  if (!last) return pick(rng, MOVES)
  const value = (move) => last.counts[BEATS[move]] / (last.counts[move] + 1)
  const best = Math.max(...MOVES.map(value))
  return pick(rng, MOVES.filter((move) => best - value(move) < 1e-9))
}

/**
 * Randomised minority-chaser: same expected value b / (n + 1) per move as above, but it plays each
 * move with probability proportional to that value instead of always the best one. Several players
 * on this strategy then spread out instead of herding onto the same move. Round 1 is random.
 */
function minorityMixer(view, rng) {
  const last = view.history[view.history.length - 1]
  if (!last) return pick(rng, MOVES)
  const weights = MOVES.map((move) => last.counts[BEATS[move]] / (last.counts[move] + 1))
  const sum = weights.reduce((a, b) => a + b, 0)
  if (sum <= 0) return pick(rng, MOVES)
  let r = rng() * sum
  for (const [i, move] of MOVES.entries()) {
    r -= weights[i]
    if (r < 0) return move
  }
  return MOVES[MOVES.length - 1]
}

const STRATEGIES = {
  random: { label: 'random (baseline)', play: random },
  minority: { label: 'minority-chaser', play: minorityChaser },
  mixed: { label: 'minority-chaser (randomised)', play: minorityMixer },
  modifier: { label: 'modifier-chaser', play: modifierChaser },
}

// ---------- options ----------

function parseArgs(argv) {
  const options = { games: 5000, seed: 1, mix: 'minority=3,modifier=3,random=3' }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--games') options.games = Number(argv[++i])
    else if (arg === '--seed') options.seed = Number(argv[++i])
    else if (arg === '--mix') options.mix = argv[++i]
    else throw new Error(`Unknown option ${arg}`)
  }
  return options
}

function parseMix(text) {
  const mix = []
  for (const part of text.split(',')) {
    const [key, count] = part.split('=')
    const n = Number(count)
    if (!Object.hasOwn(STRATEGIES, key)) throw new Error(`Unknown strategy "${key}" (use ${Object.keys(STRATEGIES).join(', ')})`)
    if (!Number.isInteger(n) || n < 1) throw new Error(`Bad seat count in "${part}"`)
    if (mix.some((m) => m.key === key)) throw new Error(`Strategy "${key}" listed twice`)
    mix.push({ key, count: n })
  }
  const players = mix.reduce((sum, m) => sum + m.count, 0)
  if (players < MIN_PLAYERS || players > MAX_PLAYERS) {
    throw new Error(`The mix has ${players} seats; a room takes ${MIN_PLAYERS} to ${MAX_PLAYERS}`)
  }
  return mix
}

const HELP = `Usage: npm run strategies -- [--games N] [--mix a=3,b=3,c=3] [--seed N]

  --games N   number of full 10-round games (default 5000)
  --mix       strategies and seats per game: minority, mixed, modifier, random (default minority=3,modifier=3,random=3)
  --seed N    seed for a reproducible run (default 1)

Every game runs on the real engine (src/shared/engine.ts). Ties share the win.`

// ---------- simulation ----------

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle(items, rng) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function act(room, action, ctx) {
  const result = step(room, action, ctx)
  if (result.error) throw new Error(`Engine refused ${action.type}: ${result.error}`)
  return result.room
}

/** One full game. Returns { id -> { key, total, credit } } where credit is 1 / (number of winners) for winners. */
function playGame(seats, rng) {
  const ctx = { now: 1_000_000, rng }
  let room = newRoom('SIML', ctx, 'simulation')
  for (const seat of shuffle(seats, rng)) {
    room = act(room, { type: 'join', playerId: seat.id, name: seat.name }, ctx)
  }
  if (room.phase === 'lobby') room = act(room, { type: 'start', by: room.hostId }, ctx)

  const byId = new Map(seats.map((seat) => [seat.id, seat]))
  while (room.phase !== 'finished') {
    ctx.now += 1000
    if (room.phase === 'choosing') {
      for (const seat of shuffle(seats, rng)) {
        const move = byId.get(seat.id).play(viewFor(room, seat.id), rng)
        room = act(room, { type: 'submitMove', by: seat.id, move }, ctx)
      }
    } else if (room.phase === 'reveal') {
      room = act(room, { type: 'next', by: room.hostId }, ctx)
    } else {
      throw new Error(`Unexpected phase ${room.phase}`)
    }
  }

  const share = 1 / room.winnerIds.length
  return room.seats.map((seat) => ({
    key: byId.get(seat.id).key,
    total: seat.total,
    credit: room.winnerIds.includes(seat.id) ? share : 0,
    outright: room.winnerIds.length === 1 && room.winnerIds[0] === seat.id ? 1 : 0,
  }))
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) return console.log(HELP)
  if (!Number.isInteger(options.games) || options.games < 1) throw new Error('--games must be a positive integer')
  if (!Number.isInteger(options.seed)) throw new Error('--seed must be an integer')

  const mix = parseMix(options.mix)
  const seats = mix.flatMap(({ key, count }) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${key}-${i + 1}`,
      name: `${key.slice(0, 3)}${i + 1}`, // the first 3 letters of every strategy key are unique
      key,
      play: STRATEGIES[key].play,
    })),
  )
  const players = seats.length

  const stats = Object.fromEntries(
    mix.map(({ key, count }) => [key, { seats: count, n: 0, credit: 0, creditSq: 0, outright: 0, total: 0 }]),
  )

  const rng = mulberry32(options.seed)
  const started = Date.now()
  for (let g = 0; g < options.games; g++) {
    for (const row of playGame(seats, rng)) {
      const s = stats[row.key]
      s.n++
      s.credit += row.credit
      s.creditSq += row.credit * row.credit
      s.outright += row.outright
      s.total += row.total
    }
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1)

  console.log(`\n${options.games} games, ${players} players each, seed ${options.seed}, ${seconds} s`)
  console.log(`A player wins a game with probability ${(100 / players).toFixed(1)}% if all are equal (ties share the win).\n`)

  const rows = mix.map(({ key }) => {
    const s = stats[key]
    const mean = s.credit / s.n
    const variance = Math.max(0, s.creditSq / s.n - mean * mean)
    const margin = 1.96 * Math.sqrt(variance / s.n)
    return {
      strategy: STRATEGIES[key].label,
      seats: s.seats,
      winRate: `${(mean * 100).toFixed(1)}%`,
      ci95: `±${(margin * 100).toFixed(1)}`,
      outright: `${((s.outright / s.n) * 100).toFixed(1)}%`,
      avgScore: (s.total / s.n).toFixed(2),
      mean,
    }
  })
  rows.sort((a, b) => b.mean - a.mean)

  const header = ['strategy', 'seats', 'win rate/player', '95% ±', 'outright wins', 'avg total score']
  const table = [header, ...rows.map((r) => [r.strategy, String(r.seats), r.winRate, r.ci95, r.outright, r.avgScore])]
  const widths = header.map((_, c) => Math.max(...table.map((row) => row[c].length)))
  for (const [i, row] of table.entries()) {
    console.log(row.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join('  '))
    if (i === 0) console.log(widths.map((w) => '-'.repeat(w)).join('  '))
  }
  console.log('\nwin rate = average share of the win per seat; if a difference is smaller than the 95% margin it is noise.')
}

main()
