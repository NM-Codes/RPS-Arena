#!/usr/bin/env node
// End-to-end smoke test: plays a full game against a LOCAL `wrangler dev` (npm run dev:server).
//
// Requires Node 22.18+ (built-in WebSocket and TypeScript stripping for the scoring import).
// Usage: node scripts/smoke.mjs [baseUrl] [--allow-remote]
//   baseUrl defaults to $SMOKE_URL or http://localhost:8787
//
// Origin: the Worker only accepts WebSocket upgrades whose Origin equals its own origin.
// Node's built-in WebSocket (undici) accepts a non-standard `headers` option, so each
// socket sends Origin = the base URL's origin. No dependencies are needed.

// Shared scoring rules (type-only imports, so Node's built-in TypeScript stripping is enough).
import { getWinners, scoreRound } from '../src/shared/scoring.ts'

const args = process.argv.slice(2)
const allowRemote = args.includes('--allow-remote')
const base = new URL(args.find((a) => !a.startsWith('--')) ?? process.env.SMOKE_URL ?? 'http://localhost:8787')
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
if (!allowRemote && !LOCAL_HOSTS.includes(base.hostname)) {
  console.error(`Refusing to run against non-local target ${base.origin}. Pass --allow-remote to override.`)
  process.exit(2)
}
const origin = base.origin
const wsBase = origin.replace(/^http/, 'ws')

let failures = 0
let step = 0
function check(cond, label) {
  step += 1
  if (cond) console.log(`ok   ${step} - ${label}`)
  else {
    failures += 1
    console.log(`FAIL ${step} - ${label}`)
  }
  return cond
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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
      this.notify()
    })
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

/** POST /api/create with a JSON body; resolves with { status, body }. */
async function createRoom(body) {
  const res = await fetch(`${origin}/api/create`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

async function listRooms() {
  const res = await fetch(`${origin}/api/rooms`)
  const body = await res.json()
  return { status: res.status, cache: res.headers.get('Cache-Control'), rooms: body.rooms }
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

async function main() {
  // --- live room list (connect first so it sees the rooms appear)
  const list = new RoomList()
  open.push(list)
  await list.waitFor(() => true, 'initial rooms frame')
  check(Array.isArray(list.rooms), '/ws/rooms sends the list on connect')

  const foreign = new WebSocket(`${wsBase}/ws/rooms`, { headers: { Origin: 'http://evil.example' } })
  const foreignOpened = await new Promise((resolve) => {
    foreign.addEventListener('open', () => resolve(true))
    foreign.addEventListener('error', () => resolve(false))
    foreign.addEventListener('close', () => resolve(false))
  })
  check(!foreignOpened, '/ws/rooms refuses a cross-origin socket')
  try {
    foreign.close()
  } catch {}

  // --- create validation
  const badName = await createRoom({ hostName: 'Ann', roomName: 'x'.repeat(31) })
  check(badName.status === 400 && typeof badName.body.error === 'string', `too-long room name -> 400 (${badName.body.error})`)
  const noHost = await createRoom({ roomName: 'Fine' })
  check(noHost.status === 400, 'missing hostName -> 400')
  const dflt = await createRoom({ hostName: 'Ann', roomName: '' })
  check(dflt.status === 200, 'empty room name accepted')
  await sleep(20) // distinct creation times for the newest-first check

  // --- create a named room; it is listed (HTTP and live socket)
  const created = await createRoom({ hostName: 'Ann', roomName: '  Smoke   room ' })
  check(created.status === 200 && /^[A-Z0-9]{4,}$/.test(created.body.code ?? ''), `create room -> ${created.body.code}`)
  const code = created.body.code
  // A created room has no player yet: it is NOT listed until its creator joins.
  await sleep(300)
  const before = await listRooms()
  check(
    before.status === 200 && before.cache === 'no-store' && !before.rooms.some((r) => r.code === code || r.code === dflt.body.code),
    'GET /api/rooms does not list rooms nobody has joined',
  )
  check(!list.find(code) && !list.find(dflt.body.code), '/ws/rooms does not list rooms nobody has joined')
  const DH = connect(dflt.body.code, 'Ann')
  check((await DH.join('Ann')).error === undefined, 'default-name room: host joins')
  await list.waitFor(() => list.find(dflt.body.code), 'default-name room appears').catch(() => {})
  await sleep(20) // distinct listing times for the newest-first check
  const A = connect(code, 'Ann')
  check((await A.join('Ann')).error === undefined, 'host joins')
  await list.waitFor(() => list.find(code), 'room appears on /ws/rooms').catch(() => {})
  check(Boolean(list.find(code)), '/ws/rooms pushes the room once its creator joined')
  const listed = await listRooms()
  const entry = listed.rooms.find((r) => r.code === code)
  check(entry?.name === 'Smoke room' && entry.players === 1 && entry.maxPlayers === 10, 'GET /api/rooms lists the room as "Smoke room" 1/10')
  check(listed.rooms.find((r) => r.code === dflt.body.code)?.name === "Ann's room", 'empty room name became "Ann\'s room"')
  check(listed.rooms[0]?.code === code, 'newest listed room is first')
  DH.close()

  // --- countdown room, started now and checked at the end (LOBBY_COUNTDOWN_MS is 30 s)
  const countdownRoom = (await createRoom({ hostName: 'Cat', roomName: 'Countdown' })).body.code
  const C1 = connect(countdownRoom, 'Cat')
  const C2 = connect(countdownRoom, 'Dan')
  check((await C1.join('Cat')).error === undefined && (await C2.join('Dan')).error === undefined, 'countdown room: 2 players join')
  await C1.waitState((s) => s.players.length === 2 && s.lobbyStartsAt !== null, 'countdown starts')
  const countdownSetAt = Date.now()
  check(C1.state.lobbyStartsAt !== null, `countdown room: lobbyStartsAt set (${C1.state.lobbyStartsAt})`)
  check(C1.state.roomName === 'Countdown', 'state carries the room name')

  // --- fill a room to 10 seats: it starts at once and leaves the list
  const fullRoom = (await createRoom({ hostName: 'Hal', roomName: 'Full house' })).body.code
  const H = connect(fullRoom, 'Hal')
  check((await H.join('Hal')).error === undefined, 'full room: host joins')
  await list.waitFor(() => list.find(fullRoom)?.players === 1, 'full room shows 1/10').catch(() => {})
  check(list.find(fullRoom)?.players === 1, '/ws/rooms shows the full-room host as 1/10')
  // BOT_NAMES has 8 names, so 10 seats = 2 humans + 8 bots.
  const I = connect(fullRoom, 'Ida')
  check((await I.join('Ida')).error === undefined, 'full room: second human joins')
  for (let i = 0; i < 8; i += 1) {
    const ack = await H.request('addBot')
    if (ack.error !== undefined) check(false, `addBot ${i + 1}: ${ack.error}`)
  }
  await H.waitState((s) => s.phase === 'choosing', 'full room starts at 10 seats')
  check(H.state.phase === 'choosing' && H.state.players.length === 10, '10 seats start the game at once')
  await list.waitFor(() => !list.find(fullRoom), 'full room leaves /ws/rooms').catch(() => {})
  check(!list.find(fullRoom), '/ws/rooms drops the started room')
  check(!(await listRooms()).rooms.some((r) => r.code === fullRoom), 'GET /api/rooms no longer lists the started room')
  const late = connect(fullRoom, 'Late')
  check(typeof (await late.join('Late')).error === 'string', 'join to the started room is refused')
  late.close()
  H.close()
  I.close()

  // --- host and second player
  const B = connect(code, 'Ben')
  check((await B.join('Ben')).error === undefined, 'second player joins')
  await A.waitState((s) => s.players.length === 2, 'host sees 2 players')
  await B.waitState((s) => s.players.length === 2, 'second player sees 2 players')
  check(A.state.players.length === 2 && B.state.players.length === 2, 'both see 2 players')
  check(A.state.hostId === A.playerId && B.state.youId === B.playerId, 'host is the creator; youId is correct')

  // --- plain-text pong
  A.ws.send('ping')
  await A.waitFor(() => A.pongs === 1, 'pong').catch(() => {})
  check(A.pongs === 1, 'ping gets plain-text pong (not JSON)')

  // --- duplicate name, different case
  const D0 = connect(code, 'Dup')
  const dupAck = await D0.join('bEN')
  check(typeof dupAck.error === 'string', `duplicate name (other case) rejected: "${dupAck.error}"`)
  D0.close()

  // --- bot add/remove, host-only start
  check((await A.request('addBot')).error === undefined, 'host adds a bot')
  await A.waitState((s) => s.players.length === 3, 'bot appears')
  const bot = A.state.players.find((p) => p.isBot)
  check(Boolean(bot), 'bot is in the player list')
  check((await B.request('start')).error !== undefined, 'non-host start rejected')
  check((await A.request('removeBot', { playerId: bot.id })).error === undefined, 'host removes the bot (keeps the game fast)')
  await A.waitState((s) => s.players.length === 2, 'bot removed')

  // --- start, no move leak before reveal
  check((await A.request('start')).error === undefined, 'host starts')
  await B.waitState((s) => s.phase === 'choosing' && s.round === 1, 'round 1 choosing')
  const rawBefore = B.raw.length
  check((await A.request('submitMove', { move: 'rock' })).error === undefined, 'host locks in')
  await A.waitState((s) => s.myMove === 'rock', 'host sees own move')
  await B.waitState((s) => s.players.find((p) => p.id === A.playerId)?.hasLocked, 'B sees A locked')
  const leakRe = new RegExp(`"${A.playerId}"\\s*:\\s*"(rock|paper|scissors)"`)
  const bFrames = B.raw.slice(rawBefore)
  check(
    bFrames.length > 0 && !bFrames.some((f) => leakRe.test(f)) && B.state.myMove === null &&
      B.state.lastResult === null && B.state.history.length === 0,
    "B's frames contain no move of A before the reveal",
  )

  const hostRawStart = A.raw.length
  // --- resume mid-round (new socket) keeps the seat; duplicate resume replaces the first
  const B2 = connect(code, 'Ben2')
  await B2.opened
  check((await B2.request('resume', { playerId: B.playerId, token: B.token })).error === undefined, 'resume on a new socket acked')
  await B.waitFor(() => B.closed !== null, 'old socket closed').catch(() => {})
  check(B.closed?.code === 4000, `old socket closed with 4000 (${B.closed?.code})`)
  await B2.waitState((s) => s.youId === B.playerId && s.phase === 'choosing', 'resumed state')
  check(B2.state.youId === B.playerId && B2.state.players.find((p) => p.id === B.playerId)?.connected === true, 'resumed player keeps the seat and is connected')

  const B3 = connect(code, 'Ben3')
  await B3.opened
  check((await B3.request('resume', { playerId: B.playerId, token: B.token })).error === undefined, 'duplicate resume acked')
  await B2.waitFor(() => B2.closed !== null, 'first resumed socket closed').catch(() => {})
  await sleep(300)
  check(B2.closed?.code === 4000, 'duplicate resume replaced the first socket (4000)')
  check(
    A.state.players.find((p) => p.id === B.playerId)?.connected === true,
    'no disconnect was shown to the host during the replacement',
  )
  const Bc = B3 // B's live socket from here on
  const flap = new RegExp(`"id"\\s*:\\s*"${B.playerId}"[^{}]*"connected"\\s*:\\s*false`)
  check(
    !A.raw.slice(hostRawStart).some((f) => f.includes('"type":"state"') && flap.test(f)),
    'no frame to the host ever showed the replaced player as disconnected',
  )

  // --- join after start rejected
  const E = connect(code, 'Eve')
  check(typeof (await E.join('Eve')).error === 'string', 'join after start rejected')
  E.close()

  // --- early reveal
  check((await Bc.request('submitMove', { move: 'scissors' })).error === undefined, 'second player locks in')
  await A.waitState((s) => s.phase === 'reveal' && s.round === 1, 'round 1 reveals early', 4000)
  check(A.state.phase === 'reveal', 'both locked -> reveal well before the 15 s timer')
  const expected = { [A.playerId]: 0, [B.playerId]: 0 }
  const verifyRound = (r, aMove, bMove) => {
    const res = A.state.lastResult
    const pts = scoreRound({ [A.playerId]: aMove, [B.playerId]: bMove }, res.modifier)
    const same = Object.keys(pts).every((id) => Math.abs((res.points[id] ?? NaN) - pts[id]) < 1e-9)
    for (const id of Object.keys(pts)) expected[id] += pts[id]
    return check(res.round === r && same, `round ${r} points match the scoring rules (A ${pts[A.playerId]}, B ${pts[B.playerId]})`)
  }
  verifyRound(1, 'rock', 'scissors')
  check(A.state.lastResult?.moves[B.playerId] === 'scissors', 'after reveal the result shows the moves')

  // --- play to round 10
  const moves = ['rock', 'paper', 'scissors']
  for (let r = 2; r <= 10; r += 1) {
    const acks = [await A.request('next')]
    await A.waitState((s) => s.phase === 'choosing' && s.round === r, `round ${r} choosing`)
    acks.push(await A.request('submitMove', { move: moves[r % 3] }))
    acks.push(await Bc.request('submitMove', { move: moves[(r + 1) % 3] }))
    await A.waitState((s) => s.phase === 'reveal' && s.round === r, `round ${r} reveal`, 4000)
    if (acks.some((a) => a.error)) check(false, `round ${r} acks: ${acks.map((a) => a.error).join(', ')}`)
    verifyRound(r, moves[r % 3], moves[(r + 1) % 3])
  }
  check(A.state.round === 10 && A.state.phase === 'reveal', 'reached round 10 reveal')
  await Bc.request('next')
  await A.waitState((s) => s.phase === 'finished', 'finished')
  const totalsOk = A.state.players.every((p) => Math.abs(p.total - expected[p.id]) < 1e-9)
  check(totalsOk, `player totals match the sum of scored rounds (A ${expected[A.playerId]}, B ${expected[B.playerId]})`)
  const wantWinners = getWinners(expected).sort()
  check(
    A.state.phase === 'finished' && JSON.stringify([...A.state.winnerIds].sort()) === JSON.stringify(wantWinners),
    `finished with the expected winnerIds (${wantWinners.length})`,
  )
  check(A.state.history.length === 10, 'history holds 10 rounds')

  // --- play again
  check((await Bc.request('playAgain')).error !== undefined, 'non-host playAgain rejected')
  check((await A.request('playAgain')).error === undefined, 'host playAgain acked')
  await A.waitState((s) => s.phase === 'lobby', 'back in lobby')
  check(A.state.phase === 'lobby' && A.state.winnerIds.length === 0 && A.state.players.length === 2, 'back in the lobby with both players')

  // --- countdown room: the game starts by itself with the 2 players
  const left = C1.state.lobbyStartsAt - Date.now()
  await C1.waitState((s) => s.phase === 'choosing', 'countdown starts the game', Math.max(left, 0) + 10000)
  check(
    C1.state.phase === 'choosing' && C1.state.round === 1 && C1.state.players.length === 2 && C1.state.lobbyStartsAt === null,
    `countdown started the game with 2 players (${Math.round((Date.now() - countdownSetAt) / 1000)} s after it began)`,
  )
  check(!(await listRooms()).rooms.some((r) => r.code === countdownRoom), 'started countdown room is no longer listed')
}

const watchdog = setTimeout(() => {
  console.error('Smoke test timed out')
  process.exit(1)
}, 180000)

try {
  await main()
} catch (err) {
  failures += 1
  console.log(`FAIL ${step + 1} - ${err.message}`)
}
clearTimeout(watchdog)
for (const c of open) c.close()
console.log(failures === 0 ? `\nSMOKE PASSED (${step} checks) against ${origin}` : `\nSMOKE FAILED (${failures} failure(s)) against ${origin}`)
process.exit(failures === 0 ? 0 : 1)
