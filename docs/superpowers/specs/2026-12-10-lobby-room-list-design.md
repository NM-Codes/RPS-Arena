# Lobby, room names, open-room list and auto-start countdown

Date: 2026-12-10. Status: approved by Najah ("Kör på, bottar räknas som spelare"). Builds on
`2026-12-09-multiplayer-rooms-design.md`. Must not break the game rules, scoring or the existing
WebSocket protocol for a room.

## Goals
1. Create room takes a player name and a room name; empty room name becomes `"{Name}'s room"`.
2. Home shows a live list of joinable rooms: name, code (large, copyable), players `n/10`, a Join button.
   Typing a code in "Room code" keeps working.
3. A room with at least 2 seats (humans and bots) starts a lobby countdown (30 s, one constant).
   At zero the game starts with whoever is in. At 10 seats it starts at once.
4. A room that is full or started leaves the list and refuses joins. The list is live.

Non-goals: private rooms, passwords, room search, MCP code (none exists in the repo; `GET /api/rooms`
is the machine-readable surface for later).

## Decisions (my calls, correct me)
- Seats count humans and bots; `left` seats do not count. Disconnected lobby seats count until the
  existing 60 s lobby grace removes them.
- The countdown starts when seats reach 2 and is NOT restarted by later joins. It is cancelled
  (`lobbyStartsAt = null`) when seats drop below 2 and starts again at 2. The host can still press Start.
- `LOBBY_COUNTDOWN_MS = 30000` in `src/shared/constants.ts`.
- The list is advisory. The room stays authoritative: a join to a full/started room fails with the
  existing `ROOM_FULL` / `GAME_STARTED` errors, the client then shows the error and the list refreshes.
- Room name rules: trimmed, collapsed internal whitespace, 1-30 characters, no control characters.
  Rendered only as React text (never as HTML).
- New Durable Object class `Directory` (singleton, `getByName('main')`) holds the list. This needs
  wrangler migration `v2` (`new_sqlite_classes: ["Directory"]`): a production migration, so deploying it
  needs Najah's explicit approval.

## Shared contract (all tracks code against exactly this)

`src/shared/constants.ts`: add `LOBBY_COUNTDOWN_MS = 30000`, `ROOM_NAME_MAX = 30`.

`src/shared/validation.ts`: add `validateRoomName(raw: string): { ok: true; name: string } | { ok: false; error: string }`
and `defaultRoomName(playerName: string): string` returning `` `${playerName}'s room` ``
(trimmed to `ROOM_NAME_MAX` characters).

`src/types/game.ts`: `GameState` (and so `GameView`) gains
`roomName: string` and `lobbyStartsAt: number | null` (server epoch ms; null when no countdown runs).
Add `export type RoomSummary = { code: string; name: string; players: number; maxPlayers: number }`.

`src/shared/engine.ts`: `Room` gains `name: string` and `lobbyStartsAt: number | null`;
`newRoom(code, ctx, name)`; `viewFor` exposes both. New exported pure helper
`roomSummary(room: Room): RoomSummary | null` returns null when the room is not joinable
(phase is not `lobby`, `closed`, or seats not `left` count >= `MAX_PLAYERS`), else the summary.
Engine rules: after every lobby action and in `tick`, recompute the countdown (see Decisions);
`nextDueAt` includes `lobbyStartsAt`; `tick` starts the game when it is due and there are >= 2 seats;
a join that makes 10 seats starts the game at once. Starting by countdown follows the same path as
the host's `start` (rounds, modifiers, bot plans).

Worker HTTP:
- `POST /api/create` body `{ roomName?: string, hostName: string }` (same-origin check as today) ->
  `{ code }`. The Worker validates; an empty `roomName` gives `defaultRoomName(hostName)`; invalid -> 400
  `{ error }`.
- `GET /api/rooms` -> `{ rooms: RoomSummary[] }` (no-store; same-origin not required, read-only).
- `GET /ws/rooms` (WebSocket, same-origin check) -> server sends `{ type: 'rooms', rooms: RoomSummary[] }`
  immediately and after every change. Client sends nothing (plain-text `ping` answered with `pong`
  as in rooms). Defined in `src/shared/protocol.ts` as `export type DirectoryMessage`.

`Directory` Durable Object (`worker/directory.ts`): RPC methods `upsert(summary: RoomSummary)`,
`remove(code: string)`, `list(): RoomSummary[]`, plus WebSocket Hibernation for `/ws/rooms`
broadcasting the sorted list (newest first). Rows live in storage, so they survive eviction.
Entries older than 2 minutes without an update are dropped on read (safety net if a Room never calls
`remove`). `Room` (`worker/room.ts`) reports after every commit whose `roomSummary` changed:
`upsert` when non-null, `remove` when null, and `remove` on cleanup/close. Reporting is best effort:
a Directory failure must never fail or delay a game action.

Client (`src/lib`, `src/app`): `GameClient.createRoom(name: string, roomName: string)`;
`WebSocketGameClient` posts `{ roomName, hostName }`. New `RoomListClient` (singleton, `src/app/roomList.ts`)
with `getRooms(): RoomSummary[]`, `subscribe`, `dispose`, auto-reconnect with backoff, and a
`GET /api/rooms` fallback while the socket is down. Hook `useRoomList()`.

UI: Home gets the "Room name" field under "Your name" for Create, and the open-rooms list; clicking
Join on a row uses that code with the entered name (name required first). Lobby shows the room name,
the code, and a clear countdown ("Game starts in 23 s", `aria-live="polite"`, updates at most every
second, respects `prefers-reduced-motion`) computed from `lobbyStartsAt` and the server clock offset
the client already tracks (`serverNow`).

## Tracks (disjoint files)
- A Engine: `src/shared/engine.ts`, `constants.ts`, `validation.ts`, `src/types/game.ts`, `bots.ts` if
  needed, engine tests. Owns the Contract above for shared types.
- B Worker: `worker/*`, `wrangler.jsonc`, `src/shared/protocol.ts`, worker tests, `scripts/smoke.mjs`.
- C Frontend: `src/features/home`, `src/features/lobby`, `src/lib`, `src/app`, i18n strings, component tests.
- D (after A-C) Review + verification: full checks, two-browser Playwright run, smoke script.

## Verification
tsc clean, all tests, oxlint 0 errors, smoke script extended (create with name, list shows room,
fill to 10 removes it, countdown start), browser check of Home list updating live in a second
browser context, countdown visible, and a 375 px layout check.

## Changes after review (2026-12-10)
- A countdown runs only with >= 2 seats (not `left`) AND at least one connected human; it is cancelled
  when that stops holding, and expiry never starts a game without a connected human.
- "10 seats start at once" applies to join/addBot only, never to Play again or a tick.
- `roomSummary` lists a room only when it is an open lobby with at least one connected human, so
  abandoned or empty rooms leave the list at once.
- Directory: at most 100 rows (new codes are ignored when full), `list()` is read-only, `Room.init`
  never waits for it, the room name (also the default) passes `validateRoomName`, which now also
  rejects bidi and zero-width characters.
- The client also sends `sync` while a lobby countdown runs (late-alarm workaround); the room list
  socket closes and falls back to HTTP polling if no pong arrives within 10 s.
- Not done: per-IP rate limit on `POST /api/create` (needs a Cloudflare rate-limit binding, separate
  decision); pong timeout in the game socket client (pre-existing).
