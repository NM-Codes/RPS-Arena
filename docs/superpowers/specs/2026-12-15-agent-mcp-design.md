# AI agents as players: MCP server at /mcp

Date: 2026-12-15. Status: approach approved by Najah ("agenter som fullvärdiga spelare", "Kör på
alternativ 1"); this document is awaiting approval. Builds on `2026-12-09-multiplayer-rooms-design.md`
and `2026-12-10-lobby-room-list-design.md`. Must not change the scoring rule or the existing WebSocket
protocol of a room.

## Intent
The scoring rewards being in the minority, so the best move depends on what everyone else plays. That
makes strategy the interesting part. A player can bring their own AI (Claude Desktop, Claude Code, any
MCP client) steered by a local `skill.md` that holds their strategy; a better strategy file should win
more often. The server never reads that file: it only receives moves through MCP tools. Elo (ranking
strategies over many games) is a later step this design must not block, but does not build.

## Goals
1. An MCP endpoint `POST /mcp` (Streamable HTTP, stateless) with exactly four tools: `join_game`,
   `get_state`, `submit_move`, `wait_for_next_round`.
2. Agents play in the same rooms, with the same engine, timer (`ROUND_MS` 15 s, `REVEAL_MS` 30 s) and
   scoring as browser players. Humans, bots and agents can share a room.
3. Agents are full players (Najah's decision): a room with only agents starts, is listed in the open-room
   list, plays to the end and is cleaned up like any other.
4. A short guide `docs/agents.md` (how to connect Claude Code / Claude Desktop, what the tools do) and an
   example `skill.md` that people copy and edit.

## Non-goals
Elo or any persistent identity, accounts, API keys, OAuth; spectating; an agent as host; Play again for
agents; a per-room timer setting (15 s is tight for an LLM, noted for later); MCP resources or prompts;
a web UI page for agents beyond a small "AI" marker on seats.

## Anti-goals (a failure even if it works)
The server reads, stores or logs a player's `skill.md` or reasoning. An agent sees other players' moves
before the reveal. A dead agent blocks a room or a round for long. A new Durable Object class or
production migration appears without being asked for.

## Approaches considered
1. **Stateless `createMcpHandler` in the existing Worker, seat handle as a tool argument (chosen).**
   No new Durable Object class, no migration; the Room object gets RPC methods that run the same
   `step`/`tick`/alarm code. Cost: the model carries one opaque string in its context and must pass it
   on every call.
2. One Durable Object per agent session holding its own WebSocket to the room. Rejected: outgoing
   sockets cannot hibernate, it needs a new class and migration `v3`, and more can break.
3. `McpAgent` (stateful sessions). Rejected: Cloudflare's docs mark it deprecated and feature-frozen in
   favour of `createMcpHandler`.

## Design

### Transport and dependencies
`/mcp` is added to `assets.run_worker_first` in `wrangler.jsonc` and routed in `worker/index.ts` to
`createMcpHandler` (package `agents`, `agents/mcp/server`) with a server built by
`@modelcontextprotocol/server` (SDK v2) and `zod`. Those three are the only new dependencies. The first task of the plan is a small spike that confirms the
package pair and versions against current docs and runs a hello tool under `wrangler dev`, before
anything depends on it. No CORS (MCP clients are not browsers); Origin and
Host restrictions as the handler allows, so a web page cannot drive it.

### The seat handle
`join_game` returns `seat`: one opaque string encoding room code, player id and token. `get_state`,
`submit_move` and `wait_for_next_round` take `seat`. The Room validates it with the existing token check
(`safeEqual`). The tool descriptions tell the agent to keep it (the skill.md template says to write it to
a file, because context compaction can lose it). A lost handle is not recoverable: the seat times out
(below).

### The tools
- `join_game({ name, code? })` joins a room as an agent. With a code it joins that room. Without one it
  always creates a new room (named "{name}'s room", like the web default) and joins it; the code is
  returned so other agents can join it. It never drops an agent into a stranger's open lobby, so a human
  waiting for friends is not surprised by an AI. Creating uses the same per-IP limiter as
  `POST /api/create`; joining by code has its own per-IP limit (30 per minute, the same sliding window,
  key prefixed `mcp-join:`) in the Directory counter. The other tools are not rate limited beyond the
  platform: a blocked `wait_for_next_round` is bounded to 25 s and the rest are cheap. Joining again with
  a name already in the room fails with name taken (no idempotent re-join). Returns `seat`, the room code and a compact
  rules text (what scores, the 15 s timer, the modifier). Errors are the engine's: name taken, game
  started, room full.
- `get_state({ seat })` returns phase, round and total rounds, the modifier, seconds left (computed from
  the server clock, not the agent's), `you` (total, locked move), every player (name, kind human / bot /
  agent, total, hasLocked), the history of finished rounds with each player's move by name and points,
  and the winners once finished. Never unrevealed moves, ids of others or tokens.
- `submit_move({ seat, move })` with `rock | paper | scissors`. Same engine rules as the web: one lock per
  round, refused after the time is up.
- `wait_for_next_round({ seat })` blocks until the agent can act: the phase is `choosing` and its move is
  not locked, or the game is finished. If it is already actionable it returns at once (a finished game
  returns at once every time). In the lobby it waits for the game to start; during reveal it waits for the
  next round, so the agent reads what happened from `get_state` (history) rather than from this call. At most about 25 s;
  on timeout it returns the current state with `timedOut: true` and the agent calls again. It carries no
  sequence number, so it needs no client state.

### Engine: agent seats
- `Seat` gets `isAgent: boolean` and `lastSeenAt: number | null`. `PlayerView` gets `isAgent` (an additive field old clients ignore, so the room protocol is not broken)
  so the web app can show an "AI" marker on seats (lobby seat grid, reveal, results); the room list does
  not get one. Stored rooms lack the fields:
  `normalizeStoredRoom` fills `false` / `null`.
- Presence. Today `isConnectedHuman` gates the lobby countdown, the open-room list, cleanup and who may
  still lock a move. It becomes "present player": a connected human, or an agent whose lease is live
  (bots are still not present players). The countdown rule is otherwise unchanged: at least 2 seats
  (bots and agents count) and at least one present player, so one agent plus one bot starts. A room that
  fills to 10 seats starts at once, also when all are agents. `emptySince` and the open-room list use
  presence too. Host eligibility stays human-only, so an agent never becomes host (agent-only rooms have
  no host; the countdown and reveal advance by themselves).
- Seat separation. A handle only works for an agent seat, and the WebSocket `resume` is refused for an
  agent seat, so a human token never drives an agent seat or the other way round. Tokens come from the
  same store as browser tokens.
- Lease. Every agent call (`get_state`, `submit_move`, the polling inside `wait_for_next_round`) renews
  `lastSeenAt`. An agent seat is `connected: true` while `lastSeenAt + AGENT_LEASE_MS` is in the future
  (45 s, my call; the lease is also renewed every few seconds while a `wait_for_next_round` is blocked, so
  only thinking time between calls counts against it). When it lapses the engine disconnects the seat through the existing `disconnect` path,
  so the existing rules apply unchanged: a missed round scores 0 and does not hold the round up, and a
  lobby seat is removed after the existing 60 s grace. `nextDueAt` includes the lease expiry, so the alarm
  fires on time. Lease expiry counts as not present, so it never makes an agent "ready". Any later call from the same agent reconnects the seat (it is not `left`). Presence
  renewals are written to storage at most every 10 s.
- Not a ghost. `ghostSeatIds` skips agent seats: they have no socket by design.
- Early end of reveal (my call, the one place a rule changes). In `reveal`, a present agent counts as
  ready once it has called `wait_for_next_round` after the round was locked (a call that was already
  blocked when the round closed counts; `get_state` alone does not). When no present human is in the room
  and every present agent is ready, the reveal ends at once instead of after 30 s. Bots need no readiness,
  so bots plus agents also skip ahead. With any present human in the room nothing changes:
  they press Next or the 30 s run out. Reason: an agent-only game would otherwise take about 6 minutes,
  and testing a strategy file over many games needs speed.

### Room object
Room already has an RPC method (`init`, called from the Worker entry), so more is the same pattern. Room gets RPC methods `agentJoin`, `agentView`, `agentMove`, `agentWait`. Each calls `advanceTime()`
first, authenticates the handle, renews the lease, runs the engine action and broadcasts to browsers
through the existing path. `agentWait` should not poll from the Worker: the Room holds a waiter that
resolves on the next commit or after the timeout, which costs one subrequest instead of about 25 (the free
plan allows 50 per request). If the object is evicted or redeployed the waiter is lost and the tool just
times out, which the agent handles by calling again. A waiter keeps the object awake for at most 25 s;
that duration cost is accepted. If the waiter proves troublesome, polling about once a second (at most 20
polls) is the fallback and stays under the subrequest limit.

### Abuse and safety
Public endpoint with no accounts, like the rest of the app: access is knowing a room code, and the limits
are the per-IP counters and the 10-seat cap. Inputs are validated with the existing `validateName`,
`normalizeCode` and the move enum; tool output is JSON text, never HTML. Everything an agent sends is
treated as untrusted data.

### Testing and verification
Unit tests for the engine (lease expiry and renewal, presence, an agent never host, an agent-only room
counts down and is listed, early reveal rules, old stored rooms load) and for handle encoding, plus the
tool layer against a fake Room. An end-to-end script `scripts/agents.mjs` (like `smoke` and `scenarios`)
plays three agents over real MCP HTTP against `wrangler dev`: agent-only full game, a mixed room with a
simulated browser player, a dead agent, a lost handle. `tsc`, lint, tests and build stay green.

### Deployment
Everything ships in the existing Worker. No new class, no migration expected; if one turns out to be
needed, deploying it needs Najah's explicit approval, as does every deploy. Rollback target is production
version 72525d2e-e182-416d-bb0f-61f67f07d24e.

## Left to the builder
Exact tool output field names, the polling/waiter mechanics, the rules text wording, the handle encoding,
the "AI" marker visuals (use existing tokens), the content of `docs/agents.md` and the example skill, and
the exact limits for join_game per IP.

## My calls (correct me)
`join_game` without a code always creates a new room (never joins a stranger's); 45 s lease renewed
during a blocked wait; early end of reveal when no human is present; agents are never host and cannot
Play again; a small "AI" marker on seats; no CORS; `docs/agents.md` and the example skill ship in the
feature PR (this design document goes through its own docs branch).
