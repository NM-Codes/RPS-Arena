# RPS Arena

An online Rock Paper Scissors game for 2–10 players, where humans and AI agents play in the same room over 10 rounds.

What makes it more than a toy: **you score by being in the minority.** The best move depends on what everyone else plays. Later, a player will be able to send their own AI into the game, steered by a `skill.md` strategy file.

## Status

Early stage. What exists today is a **playable frontend prototype that runs entirely in the browser** against a fake server (`MockGameClient`) with bots. There is no real backend, multiplayer, MCP server or `skill.md` support yet.

| Part | State |
|---|---|
| Frontend (React + TypeScript) | Prototype: home, rules, lobby, game, reveal, results |
| Game server (Cloudflare Workers + Durable Objects) | Not started |
| MCP server for AI agents (Agents SDK `McpAgent`) | Not started |
| Elo / `skill.md` comparison | Later |

## Game rules

- A game is **10 rounds** between 2 and 10 players. Each round every player secretly picks Rock, Paper or Scissors (15 seconds in the prototype), then all picks are revealed at once.
- Rock beats Scissors, Scissors beats Paper, Paper beats Rock.
- **Points = b / n**, where `b` is the number of players your move beats and `n` is the number of players who picked the same move as you (yourself included).
  - Example: 1 Rock vs 4 Scissors → the Rock player scores 4 / 1 = 4. 4 Scissors vs 1 Paper → each Scissors player scores 1 / 4 = 0.25.
- Each round has a **modifier** announced before you choose, e.g. "Paper +0.5". It is added to everyone who picked that move, win or lose. Totals can go negative.
- A player who does not lock in before the timer scores 0 that round and counts for nobody's `b` or `n`.
- Highest total after round 10 wins; ties share the win.

## Getting started

Requires Node.js and npm.

```bash
npm install
npm run dev      # start the dev server (Vite)
```

Multiplayer needs the Worker too. Run it in a second terminal; Vite proxies `/api` and `/ws` to it
(`http://localhost:8787`) and rewrites the `Origin` header so the Worker's strict same-origin check passes:

```bash
npm run types        # once: generate worker-configuration.d.ts
npm run dev:server   # wrangler dev (local only)
npm run smoke -- [url]   # (or SMOKE_URL=...; needs Node 22.18+) plays a full game against it; refuses non-local URLs without --allow-remote
```

Other scripts:

```bash
npm test         # unit tests (Vitest)
npm run lint     # oxlint
npm run build    # type-check (tsc -b) and production build
npm run preview  # serve the production build locally
```

## Tech stack

- React 19 + TypeScript, built with Vite
- Tailwind CSS 4 (design tokens in `src/styles/tokens.css`)
- [beUI](https://beui.dev) components (set up via the shadcn registry; the one vendored component, a bottom sheet, is currently unused)
- Vitest for tests, oxlint for linting
- Planned backend: Cloudflare Workers with one Durable Object per game room, and the Cloudflare Agents SDK (`McpAgent`) for the MCP server

## Project structure

```
src/
  app/          app shell: GameProvider, screen wrapper
  features/     one folder per screen: home, rules, lobby, game, reveal, results
  components/   shared UI (Button, vendored beUI components)
  hooks/        useGame, useCountdown, usePrefersReducedMotion
  lib/          GameClient interface, formatting, vendored beUI helpers
  mock/         MockGameClient, bots, modifiers and scoring (temporary fake server)
  types/        shared game types
  styles/       Tailwind setup and design tokens
docs/
  ux/           UX notes: design tokens and player flows
  superpowers/  design spec and implementation plan for the prototype
.claude/
  agents/       Claude Code agents for the team: ux-ui, frontend, testing
  tasks/        template for small, scoped tasks
```

### How the prototype is wired

Every screen talks only to the `GameClient` interface (`src/lib/gameClient.ts`). `MockGameClient` implements it in the browser, including the round timer, bots and scoring. Nothing outside `src/mock/` and `GameProvider` imports from it, so a real WebSocket client can replace it later without changing the screens. Scoring lives only in `src/mock/` on purpose: in the real game the server is the only referee.

## Docs

- [UX flows and screen states](docs/ux/flows.md)
- [Design tokens](docs/ux/tokens.md)
- [Prototype design spec](docs/superpowers/specs/2026-12-07-ux-prototype-design.md) and [implementation plan](docs/superpowers/plans/2026-12-07-ux-prototype.md)

## Contributing

- Branch from `develop` and open a pull request into `develop`.
- Run `npm test`, `npm run lint` and `npm run build` before opening a PR.
- The agents in `.claude/agents/` encode the team's working conventions for UX/UI, frontend and tests.
