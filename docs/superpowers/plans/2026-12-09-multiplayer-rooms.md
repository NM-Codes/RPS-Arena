# Multiplayer Rooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real rooms: one player creates a room and gets a 4-character code, others join with the code and a name, and everyone plays the full 10-round game live, with optional bots added by the host.

**Architecture:** One Cloudflare Worker serves the built app and routes `/api/*` and `/ws/*` to a `Room` Durable Object per room code (SQLite storage, WebSocket Hibernation, alarms for all timers). All rules live in a pure, JSON-serialisable engine in `src/shared/` used by the Room; the browser talks to it through a new `WebSocketGameClient` behind the existing `GameClient` interface.

**Tech Stack:** React 19, TypeScript 7 (`erasableSyntaxOnly`: no enums or constructor parameter properties), Vite 8, Vitest 4, Cloudflare Workers + Durable Objects (wrangler 4, already installed). No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-09-multiplayer-rooms-design.md` (approved by Najah on 2026-12-09)

## Global Constraints

- UI talks only to `GameClient` (`src/lib/gameClient.ts`); only `src/app/GameProvider.tsx` constructs a client.
- 2 to 10 players per room (humans and bots together), 10 rounds, 15 s per round, 30 s reveal auto-advance. Score = b / n plus the modifier; a player who does not lock in scores 0 and counts for nobody's b or n. Existing `scoreRound` / `getWinners` semantics and tests win over any prose.
- Room codes: 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, typed case-insensitively. Names: trimmed, 1 to 20 characters, unique in the room case-insensitively.
- Timings: lobby disconnect grace 60 s; room removed 30 min after the last connected human is gone, or 1 h after it finishes (Play again resets the clock).
- A player's move is never in any message to other players before the reveal.
- Worker names lowercase: `rps-arena`. Durable Object class `Room`, binding `ROOM`, migration tag `v1` with `new_sqlite_classes: ["Room"]`. `assets.run_worker_first: ["/ws/*", "/api/*"]`. Accept WebSocket upgrades only when `Origin` matches the request's own origin.
- Language: all UI text and code in English. Follow `docs/ux/tokens.md` (glass, colour roles, 44 px targets, live regions start empty, focus management as in existing screens).
- Commits: local commits per task only if Najah confirmed that at execution start (message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`). **Never push, open a PR, merge or deploy without Najah's explicit approval in the moment.** Never delete feature branches.
- Every task ends with `npx tsc -b`, `npm run lint` (0 errors; 5 warnings from vendored files are expected) and `npm test` green.

## Review Focus

Failure modes the spec implies but no single task's happy path covers, with the task that pins each:

1. **Hibernation:** the Room is evicted and woken between messages. The engine state must survive a `JSON.parse(JSON.stringify())` round trip and keep working (Task 5); the Room rebuilds everything from storage and socket attachments (Task 6).
2. **Move leaks:** `viewFor` during choosing must contain no other player's move anywhere in the serialised view (Task 5).
3. **Same player, two sockets:** a second tab or a reload resumes the same seat; closing the replaced old socket must not mark the player disconnected (Task 6, checked in Task 7).
4. **Timers:** several events due at the same instant (bot locks, round end), and alarms firing late after hibernation, must all be applied by one `tick` (Task 4).
5. **Dropped players:** a disconnected or left human never blocks the early-reveal check; a room with only bots connected still finishes rounds; the last human leaving mid-game cleans the room up (Task 4).

---

### Task 1: Move the rules into `src/shared/` and extend the shared types

**Files:**
- Move: `src/mock/scoring.ts`, `src/mock/scoring.test.ts`, `src/mock/modifiers.ts`, `src/mock/bots.ts` to `src/shared/` (use `git mv`)
- Modify: `src/mock/MockGameClient.ts` and its test (imports, new state fields), `src/types/game.ts`, any test fixture that builds a `PlayerView` or `GameState` (`src/features/results/standings.test.ts`, `src/features/reveal/summary.test.ts`)

**Interfaces:**
- Produces: `PlayerView` gains `connected: boolean` and `left: boolean`. `GameState` gains `hostId: string`, `connection: ConnectionStatus` and `notice: string`.
- Produces in `src/types/game.ts`: `type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting'` and `type GameView = Omit<GameState, 'connection' | 'notice'>` (what the server sends; the client adds the two omitted fields).

- [ ] Move the four files, fix imports, run the existing tests to confirm they still pass unchanged apart from paths.
- [ ] Add the new type fields; make `MockGameClient` fill them (`connected: true`, `left: false`, `hostId` = you, `connection: 'connected'`, `notice: ''`) and fix the fixtures. Existing tests must pass with only fixture updates.
- [ ] Verify: `npx tsc -b`, `npm test` (78 pass).
- [ ] Commit: `refactor: move game rules to src/shared and extend shared types`.

### Task 2: Shared constants, room code, name validation, protocol

**Files:**
- Create: `src/shared/constants.ts`, `src/shared/roomCode.ts`, `src/shared/validation.ts`, `src/shared/protocol.ts`
- Test: `src/shared/roomCode.test.ts`, `src/shared/validation.test.ts`, `src/shared/protocol.test.ts`

**Interfaces:**
- `constants.ts` exports: `ROUND_MS = 15000`, `REVEAL_MS = 30000`, `LOBBY_GRACE_MS = 60000`, `EMPTY_ROOM_MS = 1800000`, `FINISHED_ROOM_MS = 3600000`, `MIN_PLAYERS = 2`, `MAX_PLAYERS = 10`, `BOT_MIN_DELAY_MS = 1000`, `BOT_MAX_DELAY_MS = 10000`, `BOT_NAMES` (the eight names from the mock), `NAME_MAX = 20`.
- `roomCode.ts`: `ROOM_CODE_ALPHABET: string`, `generateCode(rng: () => number): string`, `normalizeCode(raw: string): string | null` (uppercases; returns null unless exactly 4 characters of `[A-Z0-9]`).
- `validation.ts`: `validateName(raw: string): { name: string } | { error: string }` (messages as in the mock: `Name is required`, `Name must be at most 20 characters`), `sameName(a: string, b: string): boolean` (trimmed, case-insensitive).
- `protocol.ts`: `ClientMessage` = `{ reqId: number } &` one of `{type:'join'; name}`, `{type:'resume'; playerId; token}`, `{type:'start'}`, `{type:'addBot'}`, `{type:'removeBot'; playerId}`, `{type:'submitMove'; move}`, `{type:'next'}`, `{type:'playAgain'}`, `{type:'leave'}`. `ServerMessage` = `{type:'joined'; playerId; token}` | `{type:'state'; state: GameView; serverNow: number}` | `{type:'ack'; reqId: number; error?: string}` | `{type:'error'; message: string}` (fatal, followed by close). `parseClientMessage(raw: unknown): ClientMessage | null`.

- [ ] Tests first. `generateCode` with `rng = () => 0` and `() => 0.999999` yields 4 alphabet characters; `normalizeCode('x3p2')` is `'X3P2'`, `'ABC'`, `'ABCDE'`, `'AB-D'`, `''` are null. `sameName('Najah ', 'najah')` is true. `parseClientMessage` accepts every valid message above and returns null for: non-objects, a missing or non-integer `reqId`, unknown `type`, `submitMove` with a move outside rock/paper/scissors, `join` with a non-string name, a raw string over 1 KB.
- [ ] Implement; `parseClientMessage` must never throw.
- [ ] Verify and commit: `feat: shared constants, room code, validation and protocol`.

### Task 3: Engine, part 1: rooms, lobby, host

**Files:**
- Create: `src/shared/engine.ts` (types and lobby actions), `src/shared/engine.lobby.test.ts`

**Interfaces (these are the contract for Tasks 4 to 6):**
```ts
export type Seat = { id: string; name: string; isBot: boolean; connected: boolean; left: boolean; total: number; joinedAt: number; disconnectedAt: number | null }
export type Room = {
  code: string; phase: Phase; hostId: string | null; round: number; modifiers: Modifier[]
  seats: Seat[]; moves: Record<string, Move>          // locked moves this round, server-only
  botPlan: Record<string, { at: number; move: Move }> // bot locks not yet due
  endsAt: number | null; revealUntil: number | null
  history: RoundResult[]; lastResult: RoundResult | null; winnerIds: string[]
  cleanupAt: number | null; closed: boolean
}
export type Ctx = { now: number; rng: () => number }
export type Action =
  | { type: 'join'; playerId: string; name: string } | { type: 'reconnect'; playerId: string }
  | { type: 'disconnect'; playerId: string } | { type: 'leave'; playerId: string }
  | { type: 'addBot'; by: string } | { type: 'removeBot'; by: string; botId: string }
  | { type: 'start'; by: string } | { type: 'submitMove'; by: string; move: Move }
  | { type: 'next'; by: string } | { type: 'playAgain'; by: string }
export function newRoom(code: string, ctx: Ctx): Room
export function step(room: Room, action: Action, ctx: Ctx): { room: Room; error?: string } // on error `room` is the input, unchanged
```
All functions are pure and return new objects; `Room` must contain only JSON values.

- [ ] Tests first (one `it` each): first `join` becomes host and `hostId`; second join appends; joining with a name that matches case-insensitively errors `Name already taken`; join with an invalid name returns the validation error; join when 10 seats exist errors `Room is full`; join in a non-lobby phase errors `Game already started`; `addBot`/`removeBot` only by the host in the lobby (`Only the host can do that`), bots take the next unused name from `BOT_NAMES`, a bot cannot be added at 10 seats or when the names run out; `start` needs the host, 2 or more seats including bots (1 human plus 1 bot starts; 1 human alone errors `At least 2 players are needed`); lobby `disconnect` sets `connected=false` and `disconnectedAt`; lobby `leave` removes the seat immediately; host removed or gone hands `hostId` to the longest-seated connected human (earliest `joinedAt`) and to null when no human is connected; `reconnect` of a known seat sets `connected=true`, clears `disconnectedAt`, and errors for an unknown id.
- [ ] Implement `newRoom`, `step` for the lobby actions, and a private `recomputeCleanup(room, now)` (sets `cleanupAt = now + EMPTY_ROOM_MS` when no human is connected, else null; Task 4 extends it for finished rooms).
- [ ] Verify and commit: `feat: game engine lobby rules`.

### Task 4: Engine, part 2: rounds, scheduling, cleanup

**Files:**
- Modify: `src/shared/engine.ts`
- Create: `src/shared/engine.rounds.test.ts`

**Interfaces:**
- `export function tick(room: Room, ctx: Ctx): Room` applies every time event that is due at `ctx.now`, repeatedly, until none is: bot locks (`botPlan` entries with `at <= now` move into `moves`), round end (`endsAt <= now` reveals), reveal auto-advance (`revealUntil <= now` runs `next`), lobby grace (a seat disconnected in the lobby for `LOBBY_GRACE_MS` is removed), and cleanup (`cleanupAt <= now` sets `closed = true`).
- `export function nextDueAt(room: Room): number | null` is the earliest pending time among all of those, or null.

- [ ] Tests first: `start` draws 10 modifiers with `drawModifiers(rng)`, enters round 1 with `endsAt = now + ROUND_MS`, schedules each bot lock at a random time in `[BOT_MIN_DELAY_MS, BOT_MAX_DELAY_MS]` using a strategy from `BOT_STRATEGIES`; `submitMove` locks once, errors `Move already locked in` the second time and `Time is up` after `endsAt`, errors for a left player; the round reveals as soon as every connected human and every bot has locked (early reveal) and otherwise at `endsAt`; a human who never locked scores 0 and is in no one's b or n; reveal updates totals, `history`, `lastResult` and sets `revealUntil = now + REVEAL_MS`; `next` (any seat) opens the next round, and after round 10 enters `finished` with `winnerIds` (ties share); `tick` with several events due at once applies all of them in one call; a late `tick` (now far past `endsAt`) reveals exactly once; a disconnected human does not block early reveal and scores 0 that round; a human `leave` mid-game keeps the seat with `left = true`, 0 points every remaining round, and no `reconnect`; a room with only bots connected still reveals by timer and finishes; `playAgain` (host only, in `finished`) returns to the lobby with totals and history cleared and seats kept; a lobby seat disconnected for 60 s is removed by `tick`; `cleanupAt` is set 30 min after the last connected human is gone (lobby or mid-game), 1 h after `finished`, and resets on `playAgain` and on any reconnect; `tick` at `cleanupAt` sets `closed`.
- [ ] Implement the remaining actions and `tick`/`nextDueAt`; reuse `scoreRound` and `getWinners`.
- [ ] Verify and commit: `feat: game engine rounds, timers and cleanup`.

### Task 5: Engine, part 3: per-player view and serialisation

**Files:**
- Modify: `src/shared/engine.ts`
- Create: `src/shared/engine.view.test.ts`

**Interfaces:**
- `export function viewFor(room: Room, playerId: string): GameView` builds the existing `GameState` shape for one player: `players` from seats in join order with `hasLocked` = the id is in `moves`, `connected`, `left`, `total`; `youId = playerId`; `myMove = moves[playerId] ?? null`; `endsAt`, `modifier` (null in lobby and finished), `round`, `totalRounds`, `phase`, `hostId` (empty string when null), `history`, `lastResult`, `winnerIds`, `roomCode`.

- [ ] Tests first: during `choosing`, `JSON.stringify(viewFor(room, a))` contains no `moves` key and player B's chosen move does not appear anywhere other than as A's own `myMove` when A is B; after reveal `lastResult.moves` lists everyone; `viewFor` for an unknown id still returns a valid view with `myMove: null`; a `Room` round-tripped through `JSON.parse(JSON.stringify(room))` in the middle of a round, after a reveal and in the lobby keeps working (`step`, `tick`, `viewFor` give identical results to the original).
- [ ] Implement and commit: `feat: engine per-player view`.

### Task 6: Worker and Room Durable Object

**Files:**
- Create: `worker/index.ts` (entry), `worker/room.ts` (`Room` Durable Object class, exported from the entry), `tsconfig.worker.json`, generated `worker-configuration.d.ts` (from `npx wrangler types`; commit it if small, otherwise ignore it and generate it in an npm script)
- Modify: `wrangler.jsonc`, `tsconfig.json` (add the reference), `package.json` (a `types` script if needed)

**Interfaces:**
- Entry: `POST /api/create` returns `{ code }` (picks `generateCode(Math.random)`, calls the Room's `init(code)` RPC, retries up to 5 times if the code is taken, otherwise 503); `GET /ws/<CODE>` with `Upgrade: websocket` and a matching `Origin` forwards to `env.ROOM.getByName(code)`; everything else is not handled (static assets serve it, so `/ws` and `/api` are the only worker-first paths).
- Room: `init(code: string): Promise<boolean>` (false if already initialised); `fetch` accepts the socket with `ctx.acceptWebSocket`; for an uninitialised room it sends `{type:'error', message:'Room not found'}` and closes the socket.
- Behaviour: first message must be `join` or `resume`. `join` creates `playerId = crypto.randomUUID()` and a random token, stores `tokens[playerId]`, replies `joined`. `resume` checks the token (wrong or unknown gives `error` and close), runs `reconnect`, and closes any other socket of the same player with code 4000 (replaced). The player id is kept in `ws.serializeAttachment` so it survives hibernation. Each later message is validated with `parseClientMessage`, mapped to an engine `Action`, replied to with `ack { reqId, error? }`, and followed by a broadcast of each player's own `viewFor` with `serverNow`. Socket close or error runs `disconnect` only if the player has no other open socket. After every change: persist `room` and `tokens` to storage, then set or clear the alarm from `nextDueAt`. `alarm()` runs `tick`, persists, broadcasts, and if `closed` closes every socket and `deleteAll()`s storage. Register `setWebSocketAutoResponse` for `ping`/`pong`. Messages over 1 KB are rejected.
- `wrangler.jsonc`: add `main: "worker/index.ts"`, the `ROOM` binding, the `v1` migration, and `run_worker_first`, keeping the existing `assets` block and name.

- [ ] Add the config and a minimal Worker that typechecks under `tsconfig.worker.json` (no DOM lib; do not use constructor parameter properties). Make `npm run build` (`tsc -b`) typecheck the worker too.
- [ ] Implement the Room as above, with the engine doing all rule decisions; the Room only translates, stores and broadcasts.
- [ ] Verify: `npx tsc -b`, lint, tests. Runtime checks happen in Task 7.
- [ ] Commit: `feat: Cloudflare Worker and Room Durable Object`.

### Task 7: Local dev wiring and a scripted end-to-end check

**Files:**
- Modify: `vite.config.ts` (dev proxy of `/api` and `/ws` to `http://localhost:8787` with `ws: true`), `package.json` (scripts `dev:server` = `wrangler dev`, plus a short note in `README.md`)
- Create: `scripts/smoke.mjs` (plain Node, uses Node's built-in `WebSocket` and `fetch`; no dependencies)

- [ ] `scripts/smoke.mjs` takes a base URL (default `http://localhost:8787`) and plays through, asserting each step: create a room; connect host and a second player; both see 2 players; a third join with the same name (different case) is rejected; the host adds a bot; non-host `start` is rejected; host starts; neither player's messages contain the other's move before the reveal; both lock in and the round reveals early; a player reconnects with `resume` mid-round and keeps their seat; a duplicate `resume` replaces the first socket without a disconnect; a join after start is rejected; play to round 10 (use `next` after each reveal) and see `finished` with `winnerIds`; `playAgain` by the host returns to the lobby. Exit code 0 only if every assertion passes.
- [ ] Run `npm run dev:server` in the background (stop it afterwards, but only this one), run the script, fix the Worker or engine until it passes. Report any step that could not be run.
- [ ] Commit: `feat: local dev proxy and end-to-end smoke script`.

### Task 8: Async `GameClient`, adapt the mock and the screens

**Files:**
- Modify: `src/lib/gameClient.ts`, `src/mock/MockGameClient.ts`, `src/mock/MockGameClient.test.ts`, `src/features/home/HomeScreen.tsx`, `src/features/lobby/LobbyScreen.tsx`, `src/features/game/GameScreen.tsx`, `src/features/reveal/RevealScreen.tsx`, `src/features/results/ResultsScreen.tsx`

**Interfaces:**
```ts
export interface GameClient {
  createRoom(name: string): Promise<ClientResult>
  joinRoom(code: string, name: string): Promise<ClientResult>
  startGame(): Promise<ClientResult>
  addBot(): Promise<ClientResult>
  removeBot(playerId: string): Promise<ClientResult>
  submitMove(move: Move): Promise<ClientResult>
  continueToNextRound(): void
  playAgain(): void
  leave(): void
  getState(): GameState
  subscribe(listener: () => void): () => void
}
```
`MockGameClient.createRoom` keeps an optional second `botCount` parameter (default 3) for its tests.

- [ ] Make the mock implement the interface: methods are `async` but change state synchronously, so tests only add `await` where they read a `ClientResult`. Add `addBot`, `removeBot` (lobby only, host is you), `leave` (back to the empty state).
- [ ] Update the screens to `await` the results; behaviour and look stay the same. Existing screen logic that attributes errors to a field stays.
- [ ] Verify (78 tests plus any updated) and commit: `refactor: async GameClient`.

### Task 9: `WebSocketGameClient`

**Files:**
- Create: `src/lib/WebSocketGameClient.ts`, `src/lib/WebSocketGameClient.test.ts`
- Modify: `src/app/GameProvider.tsx` (construct `WebSocketGameClient`; the mock is no longer used in the app)

**Interfaces:**
- `new WebSocketGameClient(options: { createSocket: (url: string) => SocketLike; storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>; origin: string; fetchFn?: typeof fetch; now?: () => number; random?: () => number })` where `SocketLike` is the subset of `WebSocket` it uses (`send`, `close`, `onopen`, `onmessage`, `onclose`, `onerror`, `readyState`). The provider passes `window.location.origin`, `localStorage` and `(url) => new WebSocket(url)`.
- Behaviour: `createRoom(name)` validates the name, `POST /api/create`, connects to `ws(s)://<origin>/ws/<CODE>`, sends `join`. `joinRoom(code, name)` validates the name then `normalizeCode`, connects, sends `join`. Each request carries an increasing `reqId`; the returned promise resolves with the matching `ack` (`{ok:true}` or `{ok:false,error}`), and with `{ok:false, error: 'Connection lost'}` if the socket closes first. On `joined` it stores `{code, playerId, token}` under the key `rps-arena:session`. On construction, if a session exists, it connects and sends `resume` with state `connection: 'connecting'`. On an unexpected close it reconnects with backoff (0.5 s doubling to 8 s, jittered with `random`) and `connection: 'reconnecting'`, resuming with the stored session. A `ping` is sent every 25 s while open. An `error` message before `joined`, or a failed `resume`, clears the session, returns to the empty state and sets `notice` (for example `Room not found`, `That room is no longer available`). `leave()` sends `leave`, clears the session, returns to the empty state. Every `state` message updates `getState()` (same reference until it changes) with `connection: 'connected'`, `notice: ''`, and `endsAt` converted to the local clock using `serverNow - now()` (so countdowns follow the server).
- [ ] Tests first with a fake socket and fake timers: create and join happy paths send the right messages; a rejected ack resolves `{ok:false}` with the message and does not store a session; `ack`s are matched by `reqId` even when out of order; reload with a stored session sends `resume` first; a close schedules reconnect with the documented backoff and resumes; a failed `resume` clears the session and sets `notice`; `endsAt` is shifted by the clock offset; `getState()` keeps its reference between unrelated events.
- [ ] Implement, switch the provider, verify and commit: `feat: WebSocket game client`.

### Task 10: UI for rooms: home, lobby, presence, connection

**Files:**
- Modify: `src/features/home/HomeScreen.tsx`, `src/features/lobby/LobbyScreen.tsx`, `src/features/game/PlayerDots.tsx`, `src/features/reveal/ScoresPanel.tsx`, `src/features/reveal/RevealScreen.tsx`, `src/features/results/ResultsScreen.tsx`, `src/App.tsx`
- Create: `src/app/ConnectionBanner.tsx`

- [ ] Home: while a create or join request is in flight, disable both buttons, show `Connecting…` in a polite live region that starts empty; show server errors (unknown room, room full, name taken, already started) the same way the current errors show, focusing the relevant field; show `state.notice` in a live region when present.
- [ ] Lobby: the host sees `Start game` (enabled at 2 or more players, bots included), `Add bot` (disabled at 10 players or when names run out) and a `Remove <name>` button on each bot row. Everyone else sees `Waiting for the host to start`. Rows show a `Host` badge, `You`, `AI`, and a muted `Disconnected` label when `connected` is false. A `Leave` ghost button calls `client.leave()`.
- [ ] Game, reveal, results: `PlayerDots`, `ScoresPanel` and the points list mark a disconnected player `away` and a player who left `left`, as text (never colour alone). `Play again` shows only for the host; others see `Waiting for the host to play again`. `Next round` stays for everyone.
- [ ] `ConnectionBanner`: a `role="status"` pill (glass, top of the page) showing `Reconnecting…` when `connection === 'reconnecting'` and a room is open; nothing otherwise.
- [ ] Verify: tsc, lint, tests; look at every screen at 375 px and 1280 px against the dev server with the Worker running.
- [ ] Commit: `feat: room UI with host controls and connection status`.

### Task 11: Verify in two browsers, update docs

**Files:**
- Modify: `README.md`, `docs/ux/flows.md`

- [ ] With `npm run dev:server` and `npm run dev` running, use Playwright (one `browser_run_code_unsafe` call for the whole flow) with two browser contexts: A creates a room and reads the code from the lobby; B joins with the code and a name; both lobbies list both players; A adds a bot and starts; both play rounds through the early reveal; B reloads mid-round and keeps its seat; A plays to the end; the results show on both; Play again appears only for A. Screenshot the lobby, a round and results at 375 px and 1280 px under `.playwright-mcp/`.
- [ ] README: replace the "runs entirely in the browser" status with the real architecture, the new scripts, and how to run both servers; flows doc: the join flow and the new lobby states.
- [ ] Report exactly what ran and what did not. Commit: `docs: multiplayer rooms`.

### Task 12: Deploy (stops for Najah's approval)

- [ ] Ask Najah for explicit approval to deploy; this publishes the Durable Object migration `v1` to production on `https://rps-arena.enem-dev.workers.dev`.
- [ ] After approval only: `npm run deploy`, then run `node scripts/smoke.mjs https://rps-arena.enem-dev.workers.dev` and one Playwright pass against the live URL. If the live URL does not return 200 on `/`, redeploy the previous configuration immediately and tell Najah.
- [ ] Update the status memory file with the new hosted state and the room design.
