#!/usr/bin/env node
// End-to-end MCP agent scenarios against a LOCAL `wrangler dev` (npm run dev:server, after npm run build).
//
// Requires Node 22.18+ (built-in fetch/WebSocket and TypeScript stripping for the shared imports).
// Usage: node scripts/agents.mjs [baseUrl] [--slow] [--allow-remote]
//   baseUrl defaults to $SMOKE_URL or http://localhost:8787
//   --slow  also runs the dead-agent scenario (an agent that stops calling lapses after the 45 s lease)
//
// Like scenarios.mjs: no dependencies, every scenario uses its own room, the WebSocket human sends
// Origin = the base URL's origin and a `sync` every 4 s. Room creations (POST /api/create and
// join_game without a code share one per-IP limit) are spaced.
//
// MCP request shapes (from the Task 1 spike against wrangler dev; the spike notes were deleted in Task 9):
// - POST /mcp only (exact path; GET answers 405, /mcp/ is not routed). Every request is independent:
//   stateless JSON-RPC, no session id, no initialize needed.
// - Headers on every request: `Content-Type: application/json` and `Accept: application/json, text/event-stream`.
// - A request that carries an Origin header must be same-origin (else 403); MCP clients send none.
//   Host and Origin hostnames are limited to localhost, 127.0.0.1, [::1] and the workers.dev host.
// - The response is SSE (`Content-Type: text/event-stream`), one block:
//     event: message
//     data: {"result":{...},"jsonrpc":"2.0","id":1}
//   Parse: take the line starting `data: ` and JSON.parse the rest.
// - Examples (curl, port 8787):
//     curl -s http://localhost:8787/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
//       -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
//     -> data: {"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"rps-arena","version":"0.0.0"}},"jsonrpc":"2.0","id":1}
//       -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
//     -> data: {"result":{"tools":[{"name":"join_game",...},...]},"jsonrpc":"2.0","id":2}
//       -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"join_game","arguments":{"name":"Ada"}}}'
//     -> data: {"result":{"content":[{"type":"text","text":"{\"seat\":...,\"code\":...,\"rules\":...,\"state\":{...}}"}]},"jsonrpc":"2.0","id":3}
// - Tool results: content[0].text is JSON (join_game: { seat, code, rules, state }; the others: the agent
//   state, wait_for_next_round adds timedOut: true when it returned without the agent being able to act).
//   Errors: result.isError is true and content[0].text is the message.

import { getWinners, scoreRound } from '../src/shared/scoring.ts'
import { GAME_STARTED, INVALID_CODE, INVALID_SESSION, NAME_TAKEN, ROOM_NOT_FOUND } from '../src/shared/errors.ts'
import { ROOM_CODE_ALPHABET } from '../src/shared/roomCode.ts'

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
const secs = (ms) => Math.round(ms / 100) / 10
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
  t.note = (text) => console.log(`note [${name}] ${text}`)
  return t
}

// ---------- MCP client ----------

const MCP_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
let rpcId = 0

/** One POST to /mcp; returns the HTTP status and the raw body text. */
async function mcpPost(body, { path = '/mcp', headers = {} } = {}) {
  const res = await fetch(`${origin}${path}`, { method: 'POST', headers: { ...MCP_HEADERS, ...headers }, body: JSON.stringify(body) })
  return { status: res.status, text: await res.text() }
}

/** The JSON-RPC message in an SSE body (the `data: ` line), or the body itself when it is plain JSON. */
function parseRpc(text) {
  const line = text.split('\n').find((l) => l.startsWith('data: '))
  try {
    return JSON.parse(line ? line.slice(6) : text)
  } catch {
    return null
  }
}

/**
 * tools/call. Resolves { status, isError, text, data }: data is the parsed content[0].text of a
 * successful call; for errors text is the message (tool error, JSON-RPC error or HTTP body).
 */
async function call(tool, toolArgs, opts) {
  const { status, text } = await mcpPost({ jsonrpc: '2.0', id: (rpcId += 1), method: 'tools/call', params: { name: tool, arguments: toolArgs } }, opts)
  const rpc = status === 200 ? parseRpc(text) : null
  if (rpc === null) return { status, isError: true, text }
  if (rpc.error) return { status, isError: true, text: rpc.error.message, rpcError: rpc.error }
  const body = rpc.result?.content?.[0]?.text ?? ''
  if (rpc.result?.isError) return { status, isError: true, text: body }
  let data = null
  try {
    data = JSON.parse(body)
  } catch {}
  return { status, isError: data === null, text: body, data }
}

let lastCreateAt = 0
let createSlot = Promise.resolve()
/**
 * Spaces room creations (POST /api/create and join_game without a code share the per-IP limit).
 * Each caller reserves its slot on a chain first, so concurrent scenarios never create at the same instant.
 */
function spaceCreate() {
  createSlot = createSlot.then(async () => {
    const gap = 800 - (Date.now() - lastCreateAt)
    if (gap > 0) await sleep(gap)
    lastCreateAt = Date.now()
  })
  return createSlot
}

const MOVES = ['rock', 'paper', 'scissors']
const randomMove = () => MOVES[Math.floor(Math.random() * 3)]

/** An agent over MCP: keeps its seat handle and its last state. */
class Agent {
  constructor(name) {
    this.name = name
    this.seat = null
    this.code = null
    this.state = null
    this.waiting = false // a wait_for_next_round call is in flight
    this.lockedRound = 0 // last round this agent locked a move in
    this.moveErrors = []
    this.waits = 0
    this.timeouts = 0
  }

  get playerId() {
    return this.seat?.split('.')[1]
  }

  get token() {
    return this.seat?.split('.')[2]
  }

  async join(code) {
    let r
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (code === undefined) await spaceCreate()
      r = await call('join_game', code === undefined ? { name: this.name } : { name: this.name, code })
      // The per-IP limit has no Retry-After over MCP; its window is one minute, so wait it out once.
      if (!(r.isError && r.text.startsWith('Too many requests') && attempt === 0)) break
      console.log(`note join_game for ${this.name} was rate limited; waiting 61 s and retrying once`)
      await sleep(61000)
    }
    if (!r.isError) {
      this.joined = r.data
      this.seat = r.data.seat
      this.code = r.data.code
      this.state = r.data.state
    }
    return r
  }

  async getState() {
    const r = await call('get_state', { seat: this.seat })
    if (!r.isError) this.state = r.data
    return r
  }

  async wait() {
    this.waiting = true
    try {
      const r = await call('wait_for_next_round', { seat: this.seat })
      this.waits += 1
      if (!r.isError) {
        this.state = r.data
        if (r.data.timedOut) this.timeouts += 1
        if (r.data.phase !== 'lobby') this.startedAt ??= Date.now()
      }
      return r
    } finally {
      this.waiting = false
    }
  }

  async move(move) {
    const r = await call('submit_move', { seat: this.seat, move })
    if (!r.isError) {
      this.state = r.data
      this.lockedRound = r.data.round
    }
    return r
  }

  /** Loops wait_for_next_round / submit_move (random moves) until the game is finished. */
  async play(deadline) {
    for (;;) {
      if (Date.now() > deadline) throw new Error(`${this.name}: game not finished in time (phase ${this.state?.phase}, round ${this.state?.round})`)
      const r = await this.wait()
      if (r.isError) throw new Error(`${this.name}: wait_for_next_round failed (${r.status}): ${r.text}`)
      const s = r.data
      if (s.phase === 'finished') return s
      if (s.phase === 'choosing' && s.you.lockedMove === null) {
        const m = await this.move(randomMove())
        if (m.isError) this.moveErrors.push(`round ${s.round}: ${m.text}`)
      }
    }
  }
}

// ---------- WebSocket human (same as scenarios.mjs) ----------

class Client {
  constructor(code, label) {
    this.label = label
    this.state = null
    this.playerId = null
    this.token = null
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
    // Like the real client: a periodic `sync` makes the room apply overdue timers.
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
    if (text === 'pong') return this.notify()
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
    return this.request('join', { name })
  }

  close() {
    clearInterval(this.syncTimer)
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

/** POST /api/create. Spaces creations, and on 429 waits Retry-After and retries once. */
async function newRoom(hostName, roomName) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await spaceCreate()
    const res = await fetch(`${origin}/api/create`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostName, roomName }),
    })
    if (res.status === 429 && attempt === 0) {
      const wait = (Number(res.headers.get('Retry-After')) || 10) * 1000
      console.log(`note create answered 429; waiting ${Math.round(wait / 1000)} s (Retry-After) and retrying once`)
      await sleep(wait + 500)
      continue
    }
    const body = await res.json().catch(() => ({}))
    if (res.status !== 200 || typeof body.code !== 'string') throw new Error(`create failed: ${res.status} ${JSON.stringify(body)}`)
    return body.code
  }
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

const ok = (ack) => ack.error === undefined
const near = (a, b) => Math.abs(a - b) < 1e-9

/**
 * Recomputes every round of a history with scoreRound and sums the totals.
 * Returns { totals, roundsMatch } where roundsMatch says every stored round's points equal the recomputed ones.
 */
function recompute(history) {
  const totals = {}
  let roundsMatch = true
  for (const h of history) {
    const pts = scoreRound(h.moves, h.modifier)
    for (const [k, v] of Object.entries(pts)) totals[k] = (totals[k] ?? 0) + v
    if (!Object.keys(pts).every((k) => near(pts[k], h.points[k] ?? NaN))) roundsMatch = false
  }
  return { totals, roundsMatch }
}

const sortedJson = (list) => JSON.stringify([...list].sort())

// ---------- 1. agent-only ----------
async function agentOnly() {
  const t = scenario('A1 agent-only')
  const A = [new Agent('Ada'), new Agent('Bob'), new Agent('Cyd')]
  const t0 = Date.now()
  const r1 = await A[0].join()
  if (!t.check(!r1.isError, `Ada's join_game without a code creates a room (${r1.isError ? r1.text : r1.data.code})`)) return t
  t.check(
    typeof r1.data.seat === 'string' && r1.data.seat.startsWith(`${r1.data.code}.`) && typeof r1.data.rules === 'string' && r1.data.rules.length > 0,
    'join_game returns { seat, code, rules, state } with the seat bound to the code',
  )
  t.check(r1.data.state.phase === 'lobby' && r1.data.state.players.length === 1 && r1.data.state.players[0].kind === 'agent', 'state: lobby with one agent seat')
  for (const a of A.slice(1)) {
    const r = await a.join(A[0].code)
    t.check(!r.isError, `${a.name} joins by code`)
  }
  const deadline = t0 + 150000
  const finals = await Promise.all(A.map((a) => a.play(deadline)))
  const elapsed = Date.now() - t0
  // When the first agent's wait returned out of the lobby: the end of the 30 s countdown.
  const startedAt = Math.min(...A.map((a) => a.startedAt ?? Date.now()))
  t.note(`game length ${elapsed} ms from create: countdown ${startedAt - t0} ms, 10 rounds ${Date.now() - startedAt} ms`)
  const f = finals[0]
  t.check(finals.every((s) => s.phase === 'finished'), 'all three agents see phase finished')
  t.check(f.history.length === 10 && f.history.every((h, i) => h.round === i + 1), '10 rounds in history')
  t.check(elapsed < 150000, `game finished within 150 s (${secs(elapsed)} s; 10 x 30 s reveals alone would be 300 s, so the reveal ended early)`)
  t.check(A.every((a) => a.moveErrors.length === 0), `every submit_move accepted${A.some((a) => a.moveErrors.length) ? ` (${A.flatMap((a) => a.moveErrors).join('; ')})` : ''}`)
  t.check(f.history.every((h) => A.every((a) => h.moves[a.name] !== null && h.moves[a.name] !== undefined)), 'every agent has a move in every round')
  const { totals, roundsMatch } = recompute(f.history)
  t.check(roundsMatch, 'every round\'s points equal scoreRound(moves, modifier)')
  t.check(f.players.every((p) => near(p.total, totals[p.name])), 'every player\'s total equals the sum of the recomputed round points')
  t.check(near(f.you.total, totals[A[0].name]), '`you.total` matches too')
  t.check(sortedJson(f.winners) === sortedJson(getWinners(totals)), `winners match getWinners (${f.winners.join(', ')})`)
  t.check(finals.every((s) => JSON.stringify(s.history) === JSON.stringify(f.history)), 'all three agents see the same history')
  t.check(f.players.every((p) => p.kind === 'agent' && p.connected), 'all three seats are connected agents at the end')
  return t
}

// ---------- 2. mixed: one human plus two agents ----------
async function mixed() {
  const t = scenario('A2 mixed')
  const code = await newRoom('Hana', 'Mixed')
  const H = connect(code, 'Hana')
  t.check(ok(await H.join('Hana')), 'human host joins over WebSocket')
  const A = [new Agent('Ada'), new Agent('Bob')]
  for (const a of A) t.check(!(await a.join(code)).isError, `${a.name} joins by code`)
  await H.waitState((s) => s.players.length === 3, 'three seats')
  const seen = (name) => H.state.players.find((p) => p.name === name)
  t.check(seen('Ada')?.isAgent === true && seen('Bob')?.isAgent === true, 'the human\'s view shows both agents with isAgent: true')
  t.check(seen('Hana')?.isAgent === false, 'the human seat has isAgent: false')
  t.check(H.state.hostId === H.playerId, 'the human is host (an agent never is)')
  const kinds = (await A[0].getState()).data?.players.map((p) => `${p.name}:${p.kind}`).sort().join(',')
  t.check(kinds === 'Ada:agent,Bob:agent,Hana:human', `the agent sees kinds ${kinds}`)

  const loops = A.map((a) => a.play(Date.now() + 120000))
  loops.forEach((p) => p.catch(() => {}))
  t.check(ok(await H.request('start')), 'host starts the game')
  let held = 0
  for (let r = 1; r <= 10; r += 1) {
    await H.waitState((s) => s.phase === 'choosing' && s.round === r, `round ${r} choosing`, 20000)
    t.check(ok(await H.request('submitMove', { move: randomMove() })), `round ${r}: human locks a move`)
    await H.waitState((s) => s.phase === 'reveal' && s.round === r, `round ${r} reveal`, 20000)
    if (r <= 3) {
      const bothWaiting = await until(() => A.every((a) => a.waiting && a.lockedRound === r), 10000, 50)
      t.check(bothWaiting, `round ${r}: both agents locked and are blocked in wait_for_next_round`)
      const since = Date.now()
      await sleep(3500)
      const view = await A[0].getState()
      const stays = H.state.phase === 'reveal' && H.state.round === r && view.data?.phase === 'reveal' && view.data?.round === r
      if (stays) held += 1
      t.check(stays, `round ${r}: reveal does not end early with a human present (still reveal ${secs(Date.now() - since)} s after both agents waited)`)
    }
    t.check(ok(await H.request('next')), `round ${r}: human presses Next`)
  }
  await H.waitState((s) => s.phase === 'finished', 'finished', 20000)
  const finals = await Promise.all(loops)
  t.check(held === 3, 'reveal held for the human in all 3 checked rounds')
  t.check(finals.every((s) => s.phase === 'finished'), 'both agents see finished')
  const hs = H.state
  t.check(hs.history.length === 10, 'human sees 10 rounds in history')
  const { totals, roundsMatch } = recompute(hs.history)
  t.check(roundsMatch, 'every round\'s points equal scoreRound (human view)')
  t.check(hs.players.every((p) => near(p.total, totals[p.id])), 'totals (human view) equal the recomputed sums')
  t.check(sortedJson(hs.winnerIds) === sortedJson(getWinners(totals)), 'winners (human view) match getWinners')
  const ag = recompute(finals[0].history)
  t.check(finals[0].players.every((p) => near(p.total, ag.totals[p.name])), 'totals (agent view) equal the recomputed sums')
  t.check(A.every((a) => a.moveErrors.length === 0), 'every agent submit_move accepted')
  H.close()
  return t
}

// ---------- 3. handles and refusals ----------
async function handles() {
  const t = scenario('A3 handles')
  const code = await newRoom('Hal', 'Handles')
  const H = connect(code, 'Hal')
  t.check(ok(await H.join('Hal')), 'human host joins')
  const ada = new Agent('Ada')
  t.check(!(await ada.join(code)).isError, 'Ada joins by code')

  const dupe = await call('join_game', { name: 'ada', code })
  t.check(dupe.isError && dupe.text === NAME_TAKEN, `join with a name already in the room (other case) fails: "${dupe.text}"`)
  const dupeHuman = await call('join_game', { name: 'Hal', code })
  t.check(dupeHuman.isError && dupeHuman.text === NAME_TAKEN, `join with the human's name fails: "${dupeHuman.text}"`)

  // A second room, created by an agent, for the cross-room handle.
  const other = new Agent('Oz')
  t.check(!(await other.join()).isError, 'another agent creates a second room')
  const [, id, token] = ada.seat.split('.')
  const badToken = token.slice(0, -1) + (token.endsWith('0') ? '1' : '0')
  const cases = [
    ['garbage', 'garbage', INVALID_SESSION],
    ['empty', '', INVALID_SESSION],
    ['wrong token', `${code}.${id}.${badToken}`, INVALID_SESSION],
    ['wrong room (valid id/token, other room code)', `${other.code}.${id}.${token}`, INVALID_SESSION],
    ['over-long (250 chars)', 'A'.repeat(250), null],
  ]
  for (const [label, seat, want] of cases) {
    for (const tool of ['get_state', 'wait_for_next_round', 'submit_move']) {
      const t1 = Date.now()
      const r = await call(tool, tool === 'submit_move' ? { seat, move: 'rock' } : { seat })
      const fast = Date.now() - t1 < 5000
      const textOk = want === null ? /Invalid session|Input validation error/.test(r.text) : r.text === want
      t.check(r.status === 200 && r.isError && textOk && fast, `${tool} with a ${label} seat: isError, HTTP ${r.status}, at once: "${r.text.slice(0, 90)}"`)
    }
  }
  t.check((await ada.getState()).data?.phase === 'lobby', 'the real handle still works')

  // A human's own id and token must not work as an agent seat handle.
  const humanSeat = `${code}.${H.playerId}.${H.token}` // same format as encodeSeat in src/shared/agent.ts
  for (const tool of ['get_state', 'submit_move', 'wait_for_next_round']) {
    const r = await call(tool, tool === 'submit_move' ? { seat: humanSeat, move: 'rock' } : { seat: humanSeat })
    t.check(r.isError && r.text === INVALID_SESSION, `${tool} with the human's id and token: "${r.text.slice(0, 90)}"`)
  }
  const halSeat = H.state.players.find((p) => p.name === 'Hal')
  t.check(halSeat?.isAgent === false && halSeat?.connected === true && H.state.players.length === 2, "Hal's seat is unchanged after the human-token attempts")

  // A browser must not drive an agent seat.
  const thief = connect(code, 'Thief')
  await thief.opened
  thief.ws.send(JSON.stringify({ reqId: 1, type: 'resume', playerId: id, token }))
  await thief.waitFor(() => thief.fatal !== null || thief.closed !== null, 'resume refused').catch(() => {})
  t.check(thief.fatal === INVALID_SESSION, `WebSocket resume with the agent's id and token is refused ("${thief.fatal}")`)
  await thief.waitFor(() => thief.closed !== null, 'socket closed').catch(() => {})
  t.check(thief.closed !== null, `the refused socket is closed (${thief.closed?.code})`)
  t.check(thief.state === null, 'the refused socket never got a state')
  const adaSeat = H.state.players.find((p) => p.name === 'Ada')
  t.check(adaSeat?.isAgent === true && adaSeat?.connected === true && H.state.players.length === 2, 'Ada\'s seat is unchanged after the refused resume')

  let unknown
  do unknown = Array.from({ length: 4 }, () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]).join('')
  while (unknown === code || unknown === other.code)
  const nf = await call('join_game', { name: 'Ghost', code: unknown })
  t.check(nf.isError && nf.text.startsWith(ROOM_NOT_FOUND), `join_game with unknown code ${unknown}: "${nf.text}"`)
  const bad = await call('join_game', { name: 'Ghost', code: 'O0I1' })
  t.check(bad.isError && bad.text === INVALID_CODE, `join_game with an invalid code: "${bad.text}"`)

  t.check(ok(await H.request('start')), 'host starts the game')
  await H.waitState((s) => s.phase === 'choosing', 'started')
  const late = await call('join_game', { name: 'Late', code })
  t.check(late.isError && late.text === GAME_STARTED, `join_game after the start fails: "${late.text}"`)

  // Origin checks on /mcp.
  const foreign = await call('get_state', { seat: ada.seat }, { headers: { Origin: 'https://evil.example' } })
  t.check(foreign.status === 403 && !foreign.text.includes('"content"'), `foreign Origin gets ${foreign.status}`)
  const same = await call('get_state', { seat: ada.seat }, { headers: { Origin: origin } })
  t.check(same.status === 200 && !same.isError, `same-origin Origin gets ${same.status} with a result`)
  const none = await call('get_state', { seat: ada.seat })
  t.check(none.status === 200 && !none.isError && none.data.phase === 'choosing', `no Origin gets ${none.status} with a result`)

  const list = await mcpPost({ jsonrpc: '2.0', id: (rpcId += 1), method: 'tools/list' })
  const names = parseRpc(list.text)?.result?.tools?.map((x) => x.name).sort().join(',')
  t.check(names === 'get_state,join_game,submit_move,wait_for_next_round', `tools/list: ${names}`)

  const get = await fetch(`${origin}/mcp`, { headers: { Accept: 'application/json, text/event-stream' } })
  const getText = await get.text()
  t.check(get.status !== 200 && get.status < 500 && !getText.includes('"content"'), `GET /mcp gives no tool result (${get.status})`)
  const slash = await call('get_state', { seat: ada.seat }, { path: '/mcp/' })
  t.check(slash.status !== 200 && slash.status < 500 && !slash.text.includes('"content"'), `POST /mcp/ is not routed (${slash.status})`)
  const getSlash = await fetch(`${origin}/mcp/`)
  t.check(getSlash.status !== 200 || !(await getSlash.text()).includes('"content"'), `GET /mcp/ gives no tool result (${getSlash.status})`)
  thief.close()
  H.close()
  return t
}

// ---------- 4. wait timeout and lease renewal ----------
async function waitAndLease() {
  const t = scenario('A4 wait-and-lease')
  const w = new Agent('Wes')
  const joinedAt = Date.now()
  t.check(!(await w.join()).isError, 'agent creates a room and sits alone in the lobby')
  // Observer: GET /api/rooms. A lobby is listed only while it has a present player, so this lone room stays
  // listed exactly while Wes's seat is connected. It is not Wes and renews nothing (a second seat would
  // start the 30 s countdown and end the lobby wait). At 48 s Wes has made no call since wait 2 began
  // at about 25 s; without renewal inside the waits his lease (from the join at 0 s) would have lapsed at 45 s.
  const listedNow = async () => Boolean((await (await fetch(`${origin}/api/rooms`)).json()).rooms.find((r) => r.code === w.code && r.players === 1))
  t.check(await until(listedNow), 'the lone lobby is listed (Wes is a present player)')
  let observed = null
  const observer = (async () => {
    await sleep(Math.max(0, joinedAt + 48000 - Date.now()))
    observed = { at: Date.now() - joinedAt, waiting: w.waits === 1 && w.waiting, listed: await listedNow() }
  })()
  for (const n of [1, 2]) {
    const t1 = Date.now()
    const r = await w.wait()
    const took = Date.now() - t1
    t.note(`wait ${n} returned after ${secs(took)} s${r.isError ? ` with error: ${r.text}` : ''}`)
    t.check(!r.isError && r.data.timedOut === true, `wait ${n} returns timedOut: true`)
    t.check(took >= 20000 && took <= 30000, `wait ${n} took ${secs(took)} s (expected about 25 s, 20-30 s)`)
    t.check(r.data?.phase === 'lobby' && r.data?.roomCode === w.code && r.data?.players.length === 1, `wait ${n} carries the current state (lobby, 1 seat)`)
  }
  await observer
  t.note(`observer at ${secs(observed.at)} s: Wes inside wait 2 ${observed.waiting}, room listed ${observed.listed}`)
  t.check(observed.waiting, 'the observation ran while Wes was blocked in wait 2 (no other call from him)')
  t.check(observed.at > 46000 && observed.listed, `still present ${secs(observed.at)} s after joining, seen from GET /api/rooms (lease renewed by the waits)`)
  return t
}

// ---------- 5. slow: an agent that stops calling lapses ----------
async function deadAgent() {
  const t = scenario('A5 dead agent')
  const live = new Agent('Liv')
  const dead = new Agent('Ded')
  t.check(!(await live.join()).isError, 'Liv creates a room')
  t.check(!(await dead.join(live.code)).isError, 'Ded joins by code and then never calls again')
  const joinedAt = Date.now()
  const loop = live.play(Date.now() + 240000)
  loop.catch(() => {})
  let lapsedAt = null
  // Poll the dead seat through a separate get_state (renews only Liv's lease).
  const watcher = new Agent('Liv')
  watcher.seat = live.seat
  await until(async () => {
    const r = await watcher.getState()
    const d = r.data?.players.find((p) => p.name === 'Ded')
    if (d && d.connected === false) lapsedAt = Date.now()
    return lapsedAt !== null
  }, 75000, 1000)
  const lapse = lapsedAt === null ? null : lapsedAt - joinedAt
  t.note(`Ded shown connected: false ${lapse === null ? 'never' : `${secs(lapse)} s`} after joining`)
  t.check(lapse !== null && lapse >= 40000 && lapse <= 55000, 'dead agent shown connected: false after about 45 s (40-55 s)')
  const final = await loop
  t.note(`game finished ${secs(Date.now() - joinedAt)} s after Ded joined`)
  t.check(final.phase === 'finished' && final.history.length === 10, 'the game still runs to finished (10 rounds) without it')
  t.check(final.history.every((h) => h.moves.Ded === null), 'Ded has no move in any round')
  t.check(final.history.every((h) => h.moves.Liv !== null), 'Liv moved every round')
  const { totals, roundsMatch } = recompute(final.history)
  t.check(roundsMatch && final.players.every((p) => near(p.total, totals[p.name])), 'totals equal the recomputed sums')
  t.check(final.players.find((p) => p.name === 'Ded')?.connected === false, 'Ded is still disconnected at the end')
  return t
}

// ---------- runner ----------
const watchdog = setTimeout(() => {
  console.error('Agent scenarios timed out')
  process.exit(1)
}, slow ? 420000 : 300000)

const started = Date.now()
const timings = []
async function run(fn) {
  const t0 = Date.now()
  try {
    await fn()
  } catch (err) {
    totalFailures += 1
    console.log(`FAIL [${fn.name}] ${err.message}`)
  }
  timings.push(`${fn.name} ${secs(Date.now() - t0)}s`)
}

console.log(`Agent scenarios against ${origin}${slow ? ' (with --slow)' : ''}`)
// The long waits run in the background next to the others; each uses its own room.
const background = [run(waitAndLease)]
if (slow) background.push(run(deadAgent))
else console.log('note [A5 dead agent] 45 s lease-lapse scenario skipped (use --slow)')
console.log('note closing a room during a wait is not exercised: a room only closes after 30-60 min (EMPTY_ROOM_MS / FINISHED_ROOM_MS)')
await run(agentOnly)
await run(mixed)
await run(handles)
await Promise.all(background)
clearTimeout(watchdog)
for (const c of open) c.close()
console.log(`\n${timings.join(', ')}; total ${Math.round((Date.now() - started) / 1000)} s`)
console.log(
  totalFailures === 0
    ? `AGENT SCENARIOS PASSED (${totalChecks} checks) against ${origin}`
    : `AGENT SCENARIOS FAILED (${totalFailures} failure(s), ${totalChecks} checks) against ${origin}`,
)
process.exit(totalFailures === 0 ? 0 : 1)
