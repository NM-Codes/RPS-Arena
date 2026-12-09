# Multiplayer rooms: design

Date: 2026-12-09. Status: draft for approval.

## Intent

Today the whole game runs in one browser tab against `MockGameClient`; the room code on screen is only a random string, so nobody else can join. Najah wants real rooms: one player creates a room and gets a code, other people type the code and their name, appear in the lobby, and everyone then plays the full 10-round game together, live.

Why it matters: it turns the prototype into the actual product. It is also the first step towards AI agents joining the same rooms later through MCP.

## Goals

- Create a room, get a 4-character code, share it. Anyone with the code and a name can join while the room is in the lobby.
- Everyone in the room sees the same lobby live (players appear and disappear as they join and leave).
- The full game is playable by several people at once: choose, lock in, timed rounds, reveal, scores, final results, play again.
- The host can optionally add bots in the lobby (Najah's decision), so one person can also play alone.
- A refresh or a short network drop returns you to your seat.
- The existing screens look and behave as they do now; the change is behind the `GameClient` interface.

## Non-goals (this step)

- Accounts, login, Elo, leaderboards, saved history across games.
- MCP server, `skill.md`, or any external AI agent. Bots stay the simple built-in strategies.
- Spectators, chat, public room list, matchmaking.
- A custom domain (hosting stays on `rps-arena.enem-dev.workers.dev`).
- Joining a game that has already started.

## Anti-goals (would make it a failure even if it "works")

- A player can see another player's move before the reveal (network tab included).
- A player can act as someone else, or change the score, by sending messages by hand.
- A room that never ends or never cleans up, quietly using up the free quota.
- The simulated server and the real server drifting apart in rules (scoring lives in one place).

## Constraints

- Cloudflare only: one Worker serving the built app (static assets) plus a Durable Object per room. Najah's global preferences: TypeScript, raw platform APIs, no ORM, avoid unnecessary dependencies.
- Durable Objects with the SQLite storage backend are available on the Workers Free plan (checked in Cloudflare's docs, 2026-12-09); the class must be declared in a `migrations` entry with `new_sqlite_classes`.
- 2 to 10 players per room, humans and bots together.
- Rules unchanged: 10 rounds, score = b / n plus the round modifier, a player who does not lock in scores 0 and counts for nobody's b or n, ties share the win.
- The UI may only talk to `GameClient` (`src/lib/gameClient.ts`); only `src/app/GameProvider.tsx` constructs a client.
- Production deploys, and the first deploy that adds the Durable Object migration, need Najah's explicit approval in the moment.

## Approaches considered

- **A. Plain Durable Object per room with the WebSocket Hibernation API (chosen).** Each room is one Durable Object, addressed by the room code. The server sends each player their own view of the state. Least magic, easy to test, leaves room for the Agents SDK / MCP later.
- B. Cloudflare Agents SDK for the rooms. Gives state sync and a React hook for free, but syncs one state to everyone, which would leak other players' moves unless secrets are kept outside the synced state, and adds a layer to learn. Rejected for now; an MCP agent can call the room later either way.
- C. Polling against D1 or KV. Sluggish, uneven timers, more requests. Rejected.

Najah chose A.

## Behaviour (decided with Najah, or proposed by me and not objected to)

Decided by Najah: full game, not lobby-only; bots are optional and added by the host.

My proposals, accepted in the conversation:
- The creator is the host and presses Start. Minimum 2 players to start, maximum 10.
- Joining after the game has started fails with a clear message.
- Reloading or reconnecting restores your seat using a secret token kept in the browser. Nobody else can take your name.
- A player who is disconnected during a round scores 0 for that round (same as not locking in). The game never waits for anyone.
- The server owns the timer, the random modifiers, the bot moves and the scoring. The browser only sends your move.

My calls (mark for review):
- **Lobby disconnects:** a player who disconnects in the lobby is removed after a 60 s grace period, or immediately if they press Leave. In a started game the seat is kept until the game ends.
- **Host role:** held by the creator. If the host is gone (left the lobby, or disconnected in the finished phase), it passes to the longest-seated connected human. The host can start, add and remove bots, and press Play again. Everyone can press Next round (as today), not just the host. If no human is connected, the room is cleaned up.
- **Names:** 1 to 20 characters after trimming (as today), unique within the room, case-insensitive. A duplicate gets a clear error.
- **Room codes:** 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I), typed case-insensitively. The Worker picks a random code and asks the room to initialise itself; if that code is already taken it tries another.
- **Early reveal:** when every player, human and bot, has locked in, the round reveals at once (as today). Otherwise it reveals when the 15 s timer ends.
- **Automatic next round:** the reveal screen advances by itself after 30 s (as today).
- **Cleanup:** a room is deleted 1 hour after it finishes, or after 30 minutes with no connected human, whichever comes first.

More calls, made after an independent read of this document (mine, mark for review):
- **Bots count toward the minimum.** 1 human plus 1 bot can start; the start rule is "2 or more players in total". A room with no humans cannot start.
- **Disconnected humans do not hold up a round.** The early-reveal check ("everyone locked in") only waits for connected humans and for bots; a disconnected human is counted as not playing that round (0 points, not in anyone's b or n), the same as not locking in.
- **Leaving in a started game** (Leave button) gives up the seat for good: the player stays in the standings marked as left, scores 0 in every remaining round, and cannot resume. Closing the tab is only a disconnect and the seat can be resumed. If the last connected human is gone, the cleanup rule below applies.
- **Cleanup clock:** Play again resets it. A room abandoned mid-game (no connected human) is removed after 30 minutes, same as in the lobby.
- **The room code is not a secret.** Anyone can try codes; there is no rate limiting in this step, and that is accepted (see Risks). Joining is still limited by the room being in the lobby and not full.
- **Scoring:** b and n mean what the README and `src/mock/scoring.ts` say; if the mock and this document ever disagree, the existing scoring code and its tests win, since they are already agreed.
- **Mock and tests:** the screens behave the same with the mock or the real client. `MockGameClient` is adapted to the async interface (same behaviour, resolved promises) and its tests are kept.

## Architecture

```
Browser                           Cloudflare Worker (one deploy)
  React screens                     static assets: dist/ (SPA)
  GameClient  <---- WebSocket ----> Worker entry: /ws/<CODE> and /api/create
  (WebSocketGameClient)               |  getByName(CODE)
                                      v
                                    Room (Durable Object, SQLite storage)
                                      game engine, timers via alarms, bots
```

- `wrangler.jsonc` gains `main`, a `ROOM` Durable Object binding, a `migrations` entry (`new_sqlite_classes: ["Room"]`), and `assets.run_worker_first: ["/ws/*", "/api/*"]` so only those paths reach the Worker and everything else is still served as static files with the SPA fallback.
- **Create:** `POST /api/create` picks a code, initialises that room and returns `{ code }`. The browser then opens the WebSocket and joins as host. Joining is `GET /ws/<CODE>` (WebSocket upgrade) followed by a `join` message.
- **Hibernation:** the Room uses `ctx.acceptWebSocket`, so idle rooms can be evicted from memory. All game state therefore lives in storage, not only in memory, and every wake-up must work from storage.
- **Timers:** the Room's alarm API drives everything time-based: bot lock-in times, round end, reveal auto-advance, lobby grace, cleanup. One alarm is always set to the next due event, so timers survive hibernation. Nothing depends on `setTimeout` in the Durable Object.
- **Game engine:** a pure module (no Cloudflare or DOM imports): given the current game, an action and `now`, it returns the new game and the events to schedule. It is the only place that knows the rules. Scoring, modifier drawing and bot strategies move from `src/mock/` into this shared module, and the mock and the real server both use them.
- **Per-player view:** the server builds the existing `GameState` type for each connection (it already contains `youId` and `myMove`, and `hasLocked` instead of other players' moves). After a reveal, `lastResult` and `history` contain everyone's moves, which is public by then. Players' moves are never sent before the reveal.
- **Clock:** every state message carries `serverNow`; the client computes an offset so the countdown follows the server's `endsAt`, not the user's clock.

## Protocol (WebSocket, JSON)

Client to server:
- `join { name }` or `resume { playerId, token }` (the first message after connecting)
- `start`, `addBot`, `removeBot { playerId }`, `submitMove { move }`, `next`, `playAgain`, `leave`
- `sync`: a no-op the client sends every 4 s while a round or reveal is running. Every message makes the room apply overdue timer events first, so this keeps the game moving when a Durable Object alarm arrives late (observed in production, added after the first deploy).
- Every client message carries a `reqId`; the server answers each with `ack { reqId, error? }`.

Server to client:
- `joined { playerId, token }` (the client stores it per room code and uses it for `resume`)
- `state { state: GameState, serverNow }` (sent to each player after every change)
- `ack { reqId, error? }`: the result of one request. Rule errors (room full, name taken, game already started, not the host) arrive here and are not fatal, so a rejected `join` can be retried on the same socket. (As built; the first draft had these as `error`.)
- `error { message }`: fatal. The server closes the socket right after (invalid session, malformed or oversized frame, room closed).

Messages are small, strictly validated (type, move values, name length), and anything unknown or malformed gets an `error` and the socket is closed with code 1008 (as built; not merely ignored). A second socket that resumes the same player closes the older one with code 4000, and a client closed with 4000 does not reconnect. The server checks the `Origin` header on the upgrade and accepts only its own origin.

## Client changes

- `GameClient` methods that talk to the server become async (`Promise<ClientResult>`), and the state gains a connection status (`connecting`, `connected`, `reconnecting`; a room that is gone or closed returns to the empty state with a `notice`, so there is no separate `closed` status). A new `WebSocketGameClient` implements it, including reconnect with backoff and `resume`.
- `GameProvider` builds the `WebSocketGameClient`. `MockGameClient` and its tests stay as a test double.
- Home: create and join show a busy state and show server errors (unknown code, room full, name taken, already started). A code field that is empty or malformed is rejected before connecting.
- Lobby: shows live players; only the host sees Start (enabled at 2 or more) and the add/remove bot controls; everyone else sees "Waiting for the host to start". A Leave button.
- Game, reveal, results: unchanged except a small connection banner while reconnecting, and the "Play again" button only for the host.
- The existing accessibility rules still apply (live regions, focus handling, 44 px targets, text plus colour).

## Testing

- The pure engine is covered by plain Vitest tests (the current scoring and mock tests move over, plus lobby rules: min/max players, duplicate names, host handover, grace removal, disconnect scoring, early reveal, play again).
- The Durable Object and WebSocket wiring is kept thin and verified by running it locally with two or three browser pages (Playwright) through a full game: create, join by code, lobby live-updates, a full round, reconnect after reload, and a game with bots.
- Verification claims must say what was actually run; nothing is reported as working on the live site until it has been checked there.

## Left to the builder

- Exact file layout (suggested: `src/shared/` for the engine and protocol types, `worker/` for the Worker entry and the Room class).
- Whether to use the Cloudflare Vite plugin for `npm run dev` or run `wrangler dev` next to Vite (check compatibility with Vite 8 first).
- Storage schema inside the Room (key-value or SQL).
- Visual details of the lobby host controls (follow the existing glass style and colour roles in `docs/ux/tokens.md`).

## Risks and open items

- Free-plan quotas for Durable Object requests and WebSocket messages are limited; fine for a handful of rooms, to be re-checked if it is shared widely.
- No abuse protection beyond validation and origin check (no rate limiting yet).
- This work changes `wrangler.jsonc`, which also contains the hosting config that is currently uncommitted on `feature/cloudflare-hosting`; that branch should be merged first.
