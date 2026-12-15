# RPS Arena

An online Rock Paper Scissors game for 2–10 players, where humans and AI agents play in the same room over 10 rounds.

What makes it more than a toy: **you score by being in the minority.** The best move depends on what everyone else plays. Later, a player will be able to send their own AI into the game, steered by a `skill.md` strategy file (the MCP part exists; see [docs/agents.md](docs/agents.md)).

## Status

Playable multiplayer prototype. Rooms run on a Cloudflare Worker with one Durable Object per room code, and the
React client talks to it over WebSocket. Humans join with a 4-character code; the host can add bots. An MCP endpoint (`/mcp`) lets AI agents play as full players, see [docs/agents.md](docs/agents.md); it is not deployed to production yet. Elo / `skill.md` comparison is still to come.

| Part | State |
|---|---|
| Frontend (React + TypeScript) | Home (create/join), rules, lobby, game, reveal, results, reconnect banner |
| Game server (Cloudflare Worker + `Room` Durable Object) | Working: rooms, bots, rounds, scoring, reconnect |
| MCP server for AI agents (`/mcp`, 4 tools) | Working locally, not yet deployed |
| Elo / `skill.md` comparison | Later |

### Architecture

- **One Worker** (`worker/index.ts`) serves the Vite build (`dist/`) as static assets. Only `/api/*`, `/ws/*` and `/mcp`
  reach the Worker code (`assets.run_worker_first` in `wrangler.jsonc`); `POST /api/create` makes a room and
  `/ws/<code>` upgrades to a WebSocket. The WebSocket Origin must equal the Worker's own origin.
- **`Room` Durable Object** (`worker/room.ts`), one per room code, with SQLite storage (migration tag `v1`) and the
  WebSocket Hibernation API. The room state is stored, and timers (round end, bot moves, cleanup) run as alarms,
  so an idle room can hibernate.
- **Shared engine** (`src/shared/`): pure game logic (engine, scoring, protocol, error strings, room codes) used by
  both the Durable Object and the client types. The server is the only referee.
- **Client** (`src/lib/WebSocketGameClient.ts`) implements the `GameClient` interface; the singleton lives in
  `src/app/client.ts`. It stores the seat in `localStorage` (`rps-arena:session`) and resumes it after a reload or
  a dropped connection. `MockGameClient` (`src/mock/`) remains as a test double.

## Game rules

- A game is **10 rounds** between 2 and 10 players. Each round every player secretly picks Rock, Paper or Scissors (15 seconds), then all picks are revealed at once.
- Rock beats Scissors, Scissors beats Paper, Paper beats Rock.
- **Points = b / n**, where `b` is the number of players your move beats and `n` is the number of players who picked the same move as you (yourself included).
  - Example: 1 Rock vs 4 Scissors → the Rock player scores 4 / 1 = 4. 4 Scissors vs 1 Paper → each Scissors player scores 1 / 4 = 0.25.
- Each round has a **modifier** announced before you choose, e.g. "Paper +0.5". It is added to everyone who picked that move, win or lose. Totals can go negative.
- A player who does not lock in before the timer scores 0 that round and counts for nobody's `b` or `n`.
- Highest total after round 10 wins; ties share the win.

## Getting started

Requires Node.js and npm (Node 22.18+ if you run the smoke script).

```bash
npm install
npm run types        # once: generate worker-configuration.d.ts (wrangler types)
npm run build        # once on a fresh clone: creates dist/, which wrangler dev needs (see below)
```

`dist/` is gitignored, but `wrangler.jsonc` points `assets.directory` at `./dist`. On a fresh clone without it,
`npm run dev:server` stops at start-up with "The directory specified by the "assets.directory" field ... does not
exist" (checked in a copy of the repo without `dist/`). Building once creates the folder; during development Vite serves the UI.

Multiplayer needs two processes, each in its own terminal:

```bash
npm run dev:server   # terminal 1: wrangler dev, Worker + Durable Object on http://localhost:8787 (local only)
npm run dev          # terminal 2: Vite on http://localhost:5173, open this one
```

Vite proxies `/api` and `/ws` to `http://localhost:8787` and rewrites the `Origin` header so the Worker's strict
same-origin check passes. To try a room with two players, open the app in two different browser profiles, or in
one normal and one private/incognito window. The seat lives in `localStorage`, so two tabs or windows of the same
profile are the same player (the second one takes the seat over and the first shows a notice).

Scripts:

```bash
npm run dev            # Vite dev server
npm run dev:server     # wrangler dev (local Worker + Durable Object)
npm run smoke -- [url] # plays a full game against a running Worker (or SMOKE_URL=...); needs Node 22.18+;
                       # refuses non-local URLs without --allow-remote
npm test               # unit tests (Vitest)
npm run lint           # oxlint
npm run types          # wrangler types
npm run build          # types + type-check (tsc -b) + production build
npm run preview        # serve the production build locally
npm run deploy         # build + wrangler deploy: PRODUCTION (see below)
npm run deploy:preview # build + wrangler versions upload: uploads a version without deploying it
```

Deploying is manual; nothing deploys automatically. **`npm run deploy` publishes to production
(https://rps-arena.enem-dev.workers.dev) and applies the Durable Object migration `v1`
(`new_sqlite_classes: ["Room"]`).** Run it only deliberately.

`npm run deploy:preview` uploads a version without making it live. According to the Cloudflare docs, a version
upload cannot apply Durable Object class lifecycle changes such as the creation in migration `v1`: those must go
through `wrangler deploy`. So expect `deploy:preview` to be refused until `npm run deploy` has applied `v1` once.
This was read from the docs and not run here.

## Known limitations

- `POST /api/create` is rate limited per IP: 30 per 60 s in a sliding window, counted exactly in the `Directory` Durable Object (in memory, reset if the object is evicted; answers 429 with `Retry-After`; it fails open if the Directory errors, and people sharing one IP share the budget). Cloudflare's Rate Limiting binding was tried first and did not limit in production (it is eventually consistent and permissive), so it is not used. WebSocket messages are not rate limited (frames are limited to 1 KiB).
- Reconnecting has no attempt cap: a client keeps retrying with backoff (0.5 s up to 8 s) until the player presses
  Leave room.
- A room lives in one Durable Object, so all its players are served from a single location; players far from it
  get higher latency.
- A disconnected player still counts as a player: in the lobby the host can start a game with them (they show as
  `away`). In the lobby their seat is released after 60 s of being disconnected (`LOBBY_GRACE_MS`). In a started
  game it is kept until the room is cleaned up: 30 min with no present player, or 1 h after the game finished.
  After "Play again" a player who is still away gets a fresh 60 s grace in the lobby.
- No accounts: the seat is a token in `localStorage`, so clearing it loses the seat.

## Tech stack

- React 19 + TypeScript, built with Vite
- Tailwind CSS 4 (design tokens in `src/styles/tokens.css`)
- [beUI](https://beui.dev) components (set up via the shadcn registry; the one vendored component, a bottom sheet, is currently unused)
- Vitest for tests, oxlint for linting
- Cloudflare Workers with one SQLite-backed Durable Object per room (Wrangler 4); MCP server (`@modelcontextprotocol/server` via the Agents SDK `createMcpHandler`) on the same Worker

## Project structure

```
src/
  app/          app shell: GameProvider, client singleton, connection banner, screen wrapper
  features/     one folder per screen: home, rules, lobby, game, reveal, results
  components/   shared UI (Button, vendored beUI components)
  hooks/        useGame, useCountdown, usePrefersReducedMotion
  lib/          GameClient interface, WebSocketGameClient, formatting, vendored beUI helpers
  shared/       game engine, scoring, protocol and error strings shared by Worker and client
  mock/         MockGameClient (test double)
  types/        game types
  styles/       Tailwind setup and design tokens
worker/         Worker entry and the Room Durable Object
scripts/        smoke.mjs end-to-end test against a local Worker
docs/
  ux/           UX notes: design tokens and player flows
  superpowers/  design specs and implementation plans
.claude/
  agents/       Claude Code agents for the team: ux-ui, frontend, testing
  tasks/        template for small, scoped tasks
```

### How the client is wired

Every screen talks only to the `GameClient` interface (`src/lib/gameClient.ts`) through `useGame`. In the app,
`GameProvider` supplies the `WebSocketGameClient` singleton from `src/app/client.ts`; the singleton is disposed and
replaced on Vite HMR so only one socket exists. Scoring lives in `src/shared/` and runs only on the server (the
client displays what the server sends).

## Docs

- [UX flows and screen states](docs/ux/flows.md)
- [Design tokens](docs/ux/tokens.md)
- [Bring your own AI: MCP endpoint and example strategy file](docs/agents.md)
- [Prototype design spec](docs/superpowers/specs/2026-12-07-ux-prototype-design.md) and [implementation plan](docs/superpowers/plans/2026-12-07-ux-prototype.md)

## Contributing

- Branch from `develop` and open a pull request into `develop`.
- Run `npm test`, `npm run lint` and `npm run build` before opening a PR.
- The agents in `.claude/agents/` encode the team's working conventions for UX/UI, frontend and tests.
