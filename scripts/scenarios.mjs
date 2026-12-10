#!/usr/bin/env node
// Multi-client scenario tests against a LOCAL `wrangler dev` (npm run dev:server, after npm run build).
//
// Requires Node 22.18+ (built-in WebSocket and TypeScript stripping for the shared imports).
// Usage: node scripts/scenarios.mjs [baseUrl] [--slow] [--allow-remote]
//   baseUrl defaults to $SMOKE_URL or http://localhost:8787
//   --slow  also runs the long scenarios (130 s listing refresh, 35 s no-human wait)
//
// Like smoke.mjs: each socket sends Origin = the base URL's origin, no dependencies. Every scenario
// uses its own room. /api/create may answer 429 (per-IP limit): the script waits Retry-After and
// retries once, and spaces room creations.

import { getWinners, scoreRound } from '../src/shared/scoring.ts'
import { GAME_STARTED } from '../src/shared/errors.ts'

const args = process.argv.slice(2)
const allowRemote = args.includes('--allow-remote')
const slow = args.includes('--slow')
const base = new URL(args.find((a) => !a.startsWith('--')) ?? process.env.SMOKE_URL ?? 'http://localhost:8787')
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
if (!allowRemote && !LOCAL_HOSTS.includes(base.hostname)) {
  console.error(`Refusing to run against non-local target ${base.origin}. Pass --allow-remote to override.`)
  process.exit(2)
}
const origin = base.origin
const wsBase = origin.replace(/^http/, 'ws')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let totalChecks = 0
let totalFailures = 0

/** Per-scenario reporter: prints ok/FAIL lines and counts them. */
function scenario(name) {
  const t = { name, checks: 0, failures: 0 }
  t.check = (cond, label) => {
    t.checks += 1
    totalChecks += 1
    if (cond) console.log(`ok   [${name}] ${label}`)
    else {
      t.failures += 1
      totalFailures += 1
      console.log(`FAIL [${name}] ${label}`)
    }
    return Boolean(cond)
  }
  return t
}

class Client {
  constructor(code, label) {
    this.label = label
    this.raw = [] // every text frame received
    this.state = null
    this.playerId = null
    this.token = null
    this.pongs = 0
    this.closed = null // { code, reason }
    this.fatal = null
    this.waiters = []
    this.acks = new Map()
    this.reqId = 0
    this.ws = new WebSocket(`${wsBase}/ws/${code}`, { headers: { Origin: origin } })
    this.ws.addEventListener('message', (e) => this.onMessage(String(e.data)))
    this.ws.addEventListener('close', (e) => {
      this.closed = { code: e.code, reason: e.reason }
      clearInterval(this.syncTimer)
      this.notify()
    })
    // Like the real client: a periodic `sync` makes the room apply overdue timers, because Cloudflare
    // alarms can arrive late in production (see SYNC_INTERVAL_MS in src/lib/WebSocketGameClient.ts).
    this.syncTimer = setInterval(() => {
      if (this.ws.readyState === WebSocket.OPEN && this.playerId !== null) {
        this.ws.send(JSON.stringify({ reqId: (this.reqId += 1), type: 'sync' }))
      }
    }, 4000)
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', () => reject(new Error(`${label}: socket error`)))
    })
  }

  onMessage(text) {
    if (text === 'pong') {
      this.pongs += 1 // the auto-response is plain text, not JSON
      return this.notify()
    }
    this.raw.push(text)
    const m = JSON.parse(text)
    if (m.type === 'joined') {
      this.playerId = m.playerId
      this.token = m.token
    } else if (m.type === 'state') this.state = m.state
    else if (m.type === 'ack') this.acks.get(m.reqId)?.(m)
    else if (m.type === 'error') this.fatal = m.message
    this.notify()
  }

  notify() {
    for (const w of [...this.waiters]) w()
  }

  /** Resolves when pred() is true (checked now and after every event), or rejects after ms. */
  waitFor(pred, what, ms = 8000) {
    return new Promise((resolve, reject) => {
      const done = () => {
        if (!pred()) return
        clearTimeout(timer)
        this.waiters = this.waiters.filter((w) => w !== done)
        resolve()
      }
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== done)
        reject(new Error(`${this.label}: timed out waiting for ${what}`))
      }, ms)
      this.waiters.push(done)
      done()
    })
  }

  /** Sends a request and resolves with its ack. */
  request(type, extra = {}) {
    const reqId = (this.reqId += 1)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.label}: no ack for ${type}`)), 8000)
      this.acks.set(reqId, (m) => {
        clearTimeout(timer)
        this.acks.delete(reqId)
        resolve(m)
      })
      this.ws.send(JSON.stringify({ reqId, type, ...extra }))
    })
  }

  waitState(pred, what, ms) {
    return this.waitFor(() => this.state && pred(this.state), what, ms)
  }

  async join(name) {
    await this.opened
    const ack = await this.request('join', { name })
    return ack
  }

  close() {
    clearInterval(this.syncTimer)
    try {
      this.ws.close()
    } catch {}
  }
}

/** Live /ws/rooms listener: keeps the latest list. */
class RoomList {
  constructor() {
    this.rooms = null
    this.frames = 0
    this.waiters = []
    this.ws = new WebSocket(`${wsBase}/ws/rooms`, { headers: { Origin: origin } })
    this.ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data))
      if (m.type === 'rooms') {
        this.rooms = m.rooms
        this.frames += 1
      }
      for (const w of [...this.waiters]) w()
    })
  }
  find(code) {
    return this.rooms?.find((r) => r.code === code)
  }
  waitFor(pred, what, ms = 8000) {
    return new Promise((resolve, reject) => {
      const done = () => {
        if (!(this.rooms && pred())) return
        clearTimeout(timer)
        this.waiters = this.waiters.filter((w) => w !== done)
        resolve()
      }
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== done)
        reject(new Error(`room list: timed out waiting for ${what}`))
      }, ms)
      this.waiters.push(done)
      done()
    })
  }
  close() {
    try {
      this.ws.close()
    } catch {}
  }
}


const open = []
function connect(code, label) {
  const c = new Client(code, label)
  open.push(c)
  return c
}

let lastCreateAt = 0
/** POST /api/create. Spaces creations, and on 429 waits Retry-After and retries once. */
async function createRoom(body) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const gap = 800 - (Date.now() - lastCreateAt)
    if (gap > 0) await sleep(gap)
    lastCreateAt = Date.now()
    const res = await fetch(`${origin}/api/create`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.status === 429 && attempt === 0) {
      const wait = (Number(res.headers.get('Retry-After')) || 10) * 1000
      console.log(`note create answered 429; waiting ${Math.round(wait / 1000)} s (Retry-After) and retrying once`)
      await sleep(wait + 500)
      continue
    }
    let json = {}
    try {
      json = await res.json()
    } catch {}
    return { status: res.status, body: json }
  }
}

async function newRoom(hostName, roomName) {
  const r = await createRoom({ hostName, roomName })
  if (r.status !== 200 || typeof r.body.code !== 'string') throw new Error(`create failed: ${r.status} ${JSON.stringify(r.body)}`)
  return r.body.code
}

async function listRooms() {
  const res = await fetch(`${origin}/api/rooms`)
  return (await res.json()).rooms
}

/** Polls fn() until truthy; resolves true, or false after ms. */
async function until(fn, ms = 5000, every = 150) {
  const end = Date.now() + ms
  for (;;) {
    if (await fn()) return true
    if (Date.now() > end) return false
    await sleep(every)
  }
}

async function listed(code) {
  return (await listRooms()).find((r) => r.code === code)
}

const MOVES = ['rock', 'paper', 'scissors']
const ok = (ack) => ack.error === undefined

// ---------- 1. ten players ----------
async function tenPlayers() {
  const t = scenario('S1 ten players')
  const list = new RoomList()
  open.push(list)
  await list.waitFor(() => true, 'initial rooms frame')
  const code = await newRoom('P1', 'Ten players')
  const P = [connect(code, 'P1')]
  t.check(ok(await P[0].join('P1')), 'host joins')
  t.check(await until(async () => (await listed(code))?.players === 1), 'listing shows 1/10')
  for (let n = 2; n <= 9; n += 1) {
    const c = connect(code, `P${n}`)
    P.push(c)
    if (!t.check(ok(await c.join(`P${n}`)), `P${n} joins`)) throw new Error('join failed')
    const grew = await until(async () => (await listed(code))?.players === n)
    t.check(grew, `GET /api/rooms shows ${n}/10`)
    if (n === 2) await P[0].waitState((s) => s.lobbyStartsAt !== null, 'countdown at 2 seats')
  }
  t.check((await listed(code))?.maxPlayers === 10, 'listing carries maxPlayers 10')
  await list.waitFor(() => list.find(code)?.players === 9, '/ws/rooms shows 9/10').catch(() => {})
  t.check(list.find(code)?.players === 9, '/ws/rooms shows 9/10')

  const c10 = connect(code, 'P10')
  P.push(c10)
  t.check(ok(await c10.join('P10')), 'P10 joins (10th seat)')
  await Promise.all(P.map((c) => c.waitState((s) => s.phase === 'choosing', 'game started')))
  t.check(
    P.every((c) => c.state.phase === 'choosing' && c.state.round === 1 && c.state.players.length === 10),
    'all 10 see phase choosing, round 1, 10 players (started at once, before the 30 s countdown)',
  )
  t.check(await until(async () => !(await listed(code))), 'room left GET /api/rooms')
  await list.waitFor(() => !list.find(code), 'gone from /ws/rooms').catch(() => {})
  t.check(!list.find(code), 'room left /ws/rooms')

  const c11 = connect(code, 'P11')
  const ack11 = await c11.join('P11')
  t.check(ack11.error === GAME_STARTED, `11th join refused with "${ack11.error}"`)
  c11.close()

  // Lock 9 moves; nobody may see them before the reveal.
  const marks = P.map((c) => c.raw.length)
  for (let i = 0; i < 9; i += 1) {
    t.check(ok(await P[i].request('submitMove', { move: MOVES[i % 3] })), `P${i + 1} locks ${MOVES[i % 3]}`)
  }
  await Promise.all(P.map((c) => c.waitState((s) => s.players.filter((p) => p.hasLocked).length === 9, '9 locked')))
  const ids = P.map((c) => c.playerId)
  let leaks = 0
  P.forEach((c, i) => {
    const frames = c.raw.slice(marks[i])
    ids.forEach((id, j) => {
      if (j === i) return
      const re = new RegExp(`"${id}"\\s*:\\s*"(rock|paper|scissors)"`)
      if (frames.some((f) => re.test(f))) leaks += 1
    })
  })
  t.check(leaks === 0, 'no client received another player\'s unlocked move (checked every frame of all 10)')
  t.check(
    P.every((c, i) => c.state.phase === 'choosing' && c.state.lastResult === null && c.state.myMove === (i < 9 ? MOVES[i % 3] : null)),
    'during choosing each client sees only its own move and no result',
  )

  t.check(ok(await c10.request('submitMove', { move: MOVES[9 % 3] })), 'P10 locks the last move')
  await Promise.all(P.map((c) => c.waitState((s) => s.phase === 'reveal' && s.round === 1, 'reveal', 4000)))
  const res = P[0].state.lastResult
  const sent = Object.fromEntries(ids.map((id, i) => [id, MOVES[i % 3]]))
  t.check(JSON.stringify(res.moves) === JSON.stringify(sent) || ids.every((id) => res.moves[id] === sent[id]), 'reveal shows the 10 moves that were locked')
  const pts = scoreRound(sent, res.modifier)
  t.check(ids.every((id) => Math.abs(res.points[id] - pts[id]) < 1e-9), 'round points match scoreRound (shared/scoring.ts)')
  t.check(
    P.every((c) => ids.every((id) => Math.abs(c.state.players.find((p) => p.id === id).total - pts[id]) < 1e-9)),
    'every client sees totals equal to the round-1 points for all 10 players',
  )
  t.check(P.every((c) => JSON.stringify(c.state.lastResult.points) === JSON.stringify(res.points)), 'all 10 clients got identical results')
  list.close()
  for (const c of P) c.close()
  return t
}

// ---------- 2. host leaves in lobby ----------
async function hostLeaves() {
  const t = scenario('S2 host leaves lobby')
  const code = await newRoom('Ann', 'Host leaves')
  const A = connect(code, 'Ann')
  const B = connect(code, 'Ben')
  const C = connect(code, 'Cyd')
  t.check(ok(await A.join('Ann')) && ok(await B.join('Ben')) && ok(await C.join('Cyd')), 'host + 2 humans join')
  await C.waitState((s) => s.players.length === 3, '3 seats')
  t.check(B.state.hostId === A.playerId, 'Ann is host')
  t.check(ok(await A.request('leave')), 'host sends leave')
  await B.waitState((s) => s.players.length === 2, 'Ann removed (B)')
  await C.waitState((s) => s.players.length === 2, 'Ann removed (C)')
  t.check(B.state.hostId === B.playerId && C.state.hostId === B.playerId, 'host moved to Ben (earliest-seated connected human)')
  t.check(await until(async () => (await listed(code))?.players === 2), 'room still listed with 2/10')
  t.check((await C.request('addBot')).error !== undefined, 'a non-host (Cyd) cannot add a bot')
  t.check(ok(await B.request('addBot')), 'new host adds a bot')
  await B.waitState((s) => s.players.length === 3, 'bot added')
  t.check((await listed(code))?.players === 3 || (await until(async () => (await listed(code))?.players === 3)), 'listing shows 3/10 and the room is still listed')
  t.check(ok(await B.request('start')), 'new host starts the game')
  await C.waitState((s) => s.phase === 'choosing', 'started')
  t.check(C.state.phase === 'choosing' && C.state.hostId === B.playerId, 'game started under the new host')
  t.check(await until(async () => !(await listed(code))), 'room leaves the list once started')
  for (const c of [A, B, C]) c.close()
  return t
}

// ---------- 3. host disconnects mid-game ----------
async function hostDisconnects() {
  const t = scenario('S3 host disconnect')
  const code = await newRoom('Ann', 'Host drops')
  const A = connect(code, 'Ann')
  const B = connect(code, 'Ben')
  t.check(ok(await A.join('Ann')) && ok(await B.join('Ben')), 'host + human join')
  t.check(ok(await A.request('addBot')), 'host adds a bot')
  t.check(ok(await A.request('start')), 'host starts')
  await B.waitState((s) => s.phase === 'choosing' && s.round === 1 && s.players.length === 3, 'choosing with 3 seats')
  const seatIds = B.state.players.map((p) => p.id).sort()
  A.ws.close() // no leave: only a disconnect
  await B.waitState((s) => s.players.find((p) => p.id === A.playerId)?.connected === false, 'host shown disconnected')
  t.check(true, 'host socket dropped without leave; others see connected=false')
  t.check(B.state.hostId === A.playerId, 'a disconnected host keeps the host role mid-game (spec: handover only when finished)')
  t.check(B.state.players.length === 3 && B.state.phase === 'choosing', 'seat kept and game still running')
  t.check(ok(await B.request('submitMove', { move: 'rock' })), 'remaining human locks in')
  await B.waitState((s) => s.phase === 'reveal' && s.round === 1, 'round reveals without the host', 17000)
  const res = B.state.lastResult
  t.check(!res.moves[A.playerId] && res.points[A.playerId] === 0, 'dropped host scored 0 and has no move (does not hold the round up)')

  const A2 = connect(code, 'Ann again')
  await A2.opened
  const ack = await A2.request('resume', { playerId: A.playerId, token: A.token })
  t.check(ok(ack), 'host resumes with playerId/token')
  await A2.waitState((s) => s.youId === A.playerId && s.phase === 'reveal', 'resumed state')
  const s2 = A2.state
  t.check(
    s2.youId === A.playerId && s2.hostId === A.playerId && s2.round === 1 &&
      JSON.stringify(s2.players.map((p) => p.id).sort()) === JSON.stringify(seatIds) &&
      s2.players.find((p) => p.id === A.playerId).connected === true,
    'same seat, host role and round after resume; connected again',
  )
  t.check(s2.lastResult?.round === 1, 'resumed host sees the round-1 result')
  await B.waitState((s) => s.players.find((p) => p.id === A.playerId)?.connected === true, 'B sees host back')
  t.check(true, 'other player sees the host connected again')
  for (const c of [A, A2, B]) c.close()
  return t
}

// ---------- 4. tie ----------
async function tie() {
  const t = scenario('S4 tie')
  const code = await newRoom('Ann', 'Tie')
  const A = connect(code, 'Ann')
  const B = connect(code, 'Ben')
  t.check(ok(await A.join('Ann')) && ok(await B.join('Ben')), 'two humans join')
  t.check(ok(await A.request('start')), 'host starts')
  const expected = { [A.playerId]: 0, [B.playerId]: 0 }
  let bad = 0
  for (let r = 1; r <= 10; r += 1) {
    await A.waitState((s) => s.phase === 'choosing' && s.round === r, `round ${r} choosing`)
    const move = MOVES[r % 3]
    const acks = [await A.request('submitMove', { move }), await B.request('submitMove', { move })]
    if (acks.some((a) => a.error)) bad += 1
    await A.waitState((s) => s.phase === 'reveal' && s.round === r, `round ${r} reveal`, 4000)
    const res = A.state.lastResult
    const pts = scoreRound({ [A.playerId]: move, [B.playerId]: move }, res.modifier)
    for (const id of Object.keys(pts)) expected[id] += pts[id]
    if (Math.abs(res.points[A.playerId] - res.points[B.playerId]) > 1e-9) bad += 1
    if (r < 10) await A.request('next')
  }
  t.check(bad === 0, 'all 10 rounds: same move, equal points, no ack errors')
  await B.request('next')
  await A.waitState((s) => s.phase === 'finished', 'finished')
  t.check(
    A.state.players.every((p) => Math.abs(p.total - expected[p.id]) < 1e-9),
    'totals match the sum of scored rounds',
  )
  const want = getWinners(expected).sort()
  t.check(want.length === 2, 'scoring says a two-way tie')
  t.check(
    JSON.stringify([...A.state.winnerIds].sort()) === JSON.stringify(want) && A.state.winnerIds.length === 2,
    'finished state lists both players in winnerIds (shared win)',
  )
  A.close()
  B.close()
  return t
}

// ---------- 5. no human ----------
async function noHuman() {
  const t = scenario('S5 no human')
  const code = await newRoom('Ann', 'No human')
  const A = connect(code, 'Ann')
  t.check(ok(await A.join('Ann')), 'host joins')
  t.check(ok(await A.request('addBot')), 'host adds a bot')
  await A.waitState((s) => s.players.length === 2 && s.lobbyStartsAt !== null, 'countdown running')
  t.check(await until(async () => (await listed(code))?.players === 2), 'room listed with 2/10 while the host is connected')
  const dropped = Date.now()
  A.ws.close()
  const gone = await until(async () => !(await listed(code)), 6000, 250)
  t.check(gone, `room left /api/rooms ${Math.round((Date.now() - dropped) / 100) / 10} s after the host closed (limit 5 s)`)
  if (!slow) {
    console.log('note [S5 no human] 35 s no-game wait skipped (use --slow)')
    return t
  }
  await sleep(35000)
  const A2 = connect(code, 'Ann again')
  await A2.opened
  const ack = await A2.request('resume', { playerId: A.playerId, token: A.token })
  if (t.check(ok(ack), 'host resumes 35 s later (still inside the 60 s lobby grace)')) {
    await A2.waitState((s) => s.phase !== undefined, 'state')
    t.check(A2.state.phase === 'lobby' && A2.state.round === 0, `no game started while nobody was connected (phase ${A2.state.phase})`)
  }
  A2.close()
  return t
}

// ---------- 6. slow: refresh keeps a lobby listed ----------
async function longListing() {
  const t = scenario('S6 long listing')
  const code = await newRoom('Ann', 'Long lobby')
  const A = connect(code, 'Ann')
  t.check(ok(await A.join('Ann')), 'host joins (single human, no countdown)')
  const start = Date.now()
  let stillListed = true
  for (const at of [30, 65, 100, 130]) {
    await sleep(Math.max(0, start + at * 1000 - Date.now()))
    const there = Boolean(await listed(code))
    stillListed &&= there
    t.check(there, `still listed ${at} s after joining (stale TTL is 120 s)`)
  }
  t.check(stillListed, 'lobby stayed listed for 130 s')
  A.close()
  t.check(await until(async () => !(await listed(code)), 6000, 250), 'room disappears after the human disconnects')
  return t
}

// ---------- runner ----------
const watchdog = setTimeout(() => {
  console.error('Scenarios timed out')
  process.exit(1)
}, slow ? 420000 : 240000)

const started = Date.now()
const timings = []
async function run(fn) {
  const t0 = Date.now()
  let t
  try {
    t = await fn()
  } catch (err) {
    totalFailures += 1
    console.log(`FAIL [${fn.name}] ${err.message}`)
  }
  timings.push(`${fn.name} ${Math.round((Date.now() - t0) / 100) / 10}s`)
  return t
}

console.log(`Scenarios against ${origin}${slow ? ' (with --slow)' : ''}`)
// The 130 s scenario runs in the background next to the others.
const longRun = slow ? run(longListing) : null
await run(tenPlayers)
await run(hostLeaves)
await run(hostDisconnects)
await run(tie)
await run(noHuman)
if (longRun) await longRun
clearTimeout(watchdog)
for (const c of open) c.close()
console.log(`\n${timings.join(', ')}; total ${Math.round((Date.now() - started) / 1000)} s`)
console.log(
  totalFailures === 0
    ? `SCENARIOS PASSED (${totalChecks} checks) against ${origin}`
    : `SCENARIOS FAILED (${totalFailures} failure(s), ${totalChecks} checks) against ${origin}`,
)
process.exit(totalFailures === 0 ? 0 : 1)
