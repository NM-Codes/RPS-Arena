# RPS Arena UX Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A playable, server-less RPS Arena prototype (home → lobby → 10 rounds vs bots → results) on mobile and desktop, whose screens talk only to a `GameClient` interface.

**Architecture:** A fake server (`MockGameClient`) implements `GameClient`, owns all state, bots, timer and scoring, and pushes immutable `GameState` snapshots to subscribers. React reads it through one hook (`useGame`, `useSyncExternalStore`). Screens are chosen by `state.phase` plus a small local "route" (home/rules/lobby…); no router library.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind CSS, beUI components, Vitest. (Cloudflare Workers / `McpAgent` come later; out of scope.)

**Spec:** `docs/superpowers/specs/2026-12-07-ux-prototype-design.md`

## Global Constraints

- UI language: **English**; every move has a text label, never emoji alone.
- Mood: dark arena, tense and strategic, sparse motion. Motion must honour `prefers-reduced-motion`.
- Scoring: `points = b / n + modifier(if you picked the modifier's move)`; Rock > Scissors > Paper > Rock; non-submitters score 0 and count in neither `b` nor `n`; 10 rounds; highest total wins, ties share the win.
- Round timer: **15 s**, starts automatically; round ends when all have locked in or the timer hits 0.
- Move choice: tap a move to select, tap **Lock in** to submit; one lock-in per round, final.
- Modifier is shown **before** the choice; 10 modifiers drawn at game start (±0.5 on one move per round).
- Client never sees others' moves before reveal. All scoring lives in `src/mock/` only.
- Screens: home, rules, lobby, game (with side panel; bottom sheet on mobile), reveal (distribution bar + calculation line), results.
- Verify at ~375 px and ~1280 px in Chrome. Styling is Tailwind with tokens in `src/styles/tokens.css`.
- No new dependencies beyond Tailwind, beUI components and Vitest (+ their direct tooling).
- **No commit, push or deploy without Najah's explicit approval**; commit steps below mean "propose and, once approved, commit".

## Review Focus

1. Lock-in pressed twice, or after the timer has ended → rejected, state unchanged (Task 3).
2. Everyone picks the same move → nobody scores except via the modifier (Task 2).
3. Round timer expires with the human never locking in → human scores 0, round still reveals (Task 3).
4. Empty, whitespace-only or very long display name, malformed room code → rejected with an error the UI can show (Task 3).
5. Tab throttled or backgrounded → remaining time derives from `endsAt` timestamp, not tick counts (Task 3).

---

### Task 1: Tooling and skeleton

**Files:**
- Modify: `package.json`, `vite.config.ts`, `index.html` (title), `tsconfig.app.json` (only if types are needed)
- Create: `src/main.tsx`, `src/App.tsx`, `src/styles/globals.css`, `src/styles/tokens.css`, `src/smoke.test.ts`, `components.json` (beUI/shadcn, if the registry route needs it)

**Interfaces:**
- Produces: `npm test` (Vitest), `npm run dev`, `npm run build`, `npm run lint` all working; Tailwind active; dark tokens as CSS variables (`--color-bg`, `--color-surface`, `--color-text`, `--color-muted`, `--color-accent`, `--color-modifier`, `--color-win`, `--color-danger`).

- [ ] **Step 1:** On `feature/claude-agents` (it holds the agents and spec), create `feature/ux-prototype`. Note: spec suggested branching from `develop`, but `develop` would restore the old empty `src/` stubs and lacks `.claude/`.
- [ ] **Step 2:** Look up current Tailwind (Vite plugin), Vitest and beUI install instructions with Context7 / the `beui` skill and check they support the Vite/React/TypeScript versions in `package.json`. If any is incompatible, stop and tell Najah.
- [ ] **Step 3:** Install Tailwind (Vite plugin), Vitest, and set up beUI per its docs. Add scripts: `"test": "vitest run"`.
- [ ] **Step 4: Write the failing test** `src/smoke.test.ts`: `it('runs vitest', () => expect(1 + 1).toBe(2))`. Run `npm test`; expect PASS only once Vitest is configured (before setup: command fails).
- [ ] **Step 5:** Create `src/main.tsx`, `src/App.tsx` (renders `<h1>RPS Arena</h1>` with a Tailwind class), `globals.css` (imports Tailwind and `tokens.css`) and dark tokens; delete the smoke test.
- [ ] **Step 6:** Verify: `npm run lint`, `npm run build`, `npm test` pass; `npm run dev` shows a dark page in the browser.
- [ ] **Step 7: Commit** (after approval): `chore: add Tailwind, beUI, Vitest and app skeleton`.

### Task 2: Types and scoring (TDD)

**Files:**
- Create: `src/types/game.ts`, `src/mock/scoring.ts`
- Test: `src/mock/scoring.test.ts`

**Interfaces:**
- Produces in `src/types/game.ts`:
  - `MOVES = ['rock','paper','scissors'] as const`, `type Move`
  - `type Modifier = { move: Move; value: number }`
  - `type Phase = 'lobby' | 'choosing' | 'reveal' | 'finished'`
  - `type PlayerView = { id: string; name: string; isBot: boolean; hasLocked: boolean; total: number }`
  - `type RoundResult = { round: number; modifier: Modifier; counts: Record<Move, number>; moves: Record<string, Move | null>; points: Record<string, number> }`
  - `type GameState = { roomCode: string; phase: Phase; round: number; totalRounds: number; modifier: Modifier | null; endsAt: number | null; players: PlayerView[]; youId: string; myMove: Move | null; history: RoundResult[]; lastResult: RoundResult | null; winnerIds: string[] }` (`winnerIds` is empty until `phase === 'finished'`, then set by the mock via `getWinners`; `myMove` = locked move only, `null` before lock-in)
- Produces in `src/mock/scoring.ts`:
  - `beats(a: Move, b: Move): boolean`
  - `scoreRound(moves: Record<string, Move | null>, modifier: Modifier): Record<string, number>`
  - `getWinners(totals: Record<string, number>): string[]`

- [ ] **Step 1: Write failing tests** in `scoring.test.ts`:
  - `spec example`: 5 rock, 3 scissors, 2 paper, modifier `{paper, 0.5}` → rock `0.6`, scissors `2/3` (toBeCloseTo), paper `3.0`.
  - `everyone same move gives 0` (modifier on another move) **and** `everyone same move gets only the modifier when it is that move` (all rock, modifier rock +0.5 → 0.5 each). *(Review Focus 2)*
  - `two moves present`: 3 rock, 1 scissors → rock `1/3` each, scissors `0` (b = 0).
  - `null move scores 0 and is not counted in b or n` (rock vs one non-submitter scissors → rock b = 0 when the only scissors player is null).
  - `negative modifier can make totals negative` (lone loser with −0.5 → −0.5).
  - `getWinners returns all tied leaders`; `getWinners with a single leader returns [id]`.
- [ ] **Step 2:** Run `npx vitest run src/mock/scoring.test.ts`; expect FAIL (module missing).
- [ ] **Step 3:** Implement `types/game.ts`, `beats`, `scoreRound`, `getWinners`. Count per move first, then `b` = count of the move it beats.
- [ ] **Step 4:** Run the same command; expect all PASS. Run `npm run lint`.
- [ ] **Step 5: Commit** (after approval): `feat: add game types and pure scoring`.

### Task 3: GameClient interface and MockGameClient (TDD)

**Files:**
- Create: `src/lib/gameClient.ts`, `src/mock/modifiers.ts`, `src/mock/bots.ts`, `src/mock/MockGameClient.ts`
- Test: `src/mock/MockGameClient.test.ts`

**Interfaces:**
- Consumes: Task 2 types, `scoreRound`, `getWinners`.
- Produces in `src/lib/gameClient.ts`:
  ```ts
  type ClientResult = { ok: true } | { ok: false; error: string }
  interface GameClient {
    createRoom(name: string, botCount?: number): ClientResult
    joinRoom(code: string, name: string): ClientResult
    startGame(): ClientResult
    submitMove(move: Move): ClientResult
    continueToNextRound(): void
    playAgain(): void
    getState(): GameState
    subscribe(listener: () => void): () => void
  }
  ```
- Produces in `src/mock/modifiers.ts`: `drawModifiers(rng?: () => number): Modifier[]` (length 10, `value` ∈ {+0.5, −0.5}).
- Produces in `src/mock/bots.ts`: `type BotStrategy = (history: RoundResult[], modifier: Modifier) => Move`; `BOT_STRATEGIES: { name: string; pick: BotStrategy }[]` (at least: random, copies the last majority move, favours the modifier's bonus move).
- Produces `new MockGameClient(options?: { rng?: () => number; roundMs?: number; now?: () => number })`.

- [ ] **Step 1: Write failing tests** using `vi.useFakeTimers()`:
  - `createRoom with 3 bots lists 4 players and a 4-letter uppercase room code`, phase `lobby`.
  - `startGame draws 10 modifiers and opens round 1 in 'choosing' with endsAt = now + 15000`.
  - `during choosing, other players' moves are never exposed` (state contains no moves; only `hasLocked` flags).
  - `submitMove twice → second returns ok:false and state is unchanged`. *(Focus 1)*
  - `submitMove after endsAt → ok:false`. *(Focus 1)*
  - `timer expiry without lock-in → reveal; human scored 0 and lastResult.moves[youId] is null`. *(Focus 3)*
  - `round ends early when all players locked in`.
  - `remaining time derives from endsAt: advancing fake clock 15 s in one jump still reveals once`. *(Focus 5)*
  - `continueToNextRound advances to round 2; after round 10 phase is 'finished'`.
  - `playAgain resets totals and history and returns to lobby`.
  - `createRoom/joinRoom reject: empty name, whitespace-only name, name > 20 chars, code not matching /^[A-Z0-9]{4}$/i` → `{ok:false, error}`. *(Focus 4)*
  - `startGame fails with fewer than 2 players`.
- [ ] **Step 2:** Run `npx vitest run src/mock/MockGameClient.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement the interface, modifiers, bots and the client. Bots lock in after a random 1–10 s delay (via `rng`). Round end uses a single `setTimeout` plus a `now()`-based check on `submitMove`; state snapshots are replaced, never mutated (needed for `useSyncExternalStore`). Mark the file header "temporary fake server".
- [ ] **Step 4:** Run the test file; expect all PASS. Run `npm run lint`.
- [ ] **Step 5: Commit** (after approval): `feat: add GameClient interface and mock server`.

### Task 4: React binding and screen switching

**Files:**
- Create: `src/hooks/useGame.ts`, `src/app/GameProvider.tsx`, `src/hooks/useNow.ts`, `src/hooks/usePrefersReducedMotion.ts`, `src/app/Screen.tsx`
- Modify: `src/App.tsx`
- Create placeholders: `src/features/{home,rules,lobby,game,reveal,results}/*Screen.tsx` each rendering its name

**Interfaces:**
- Produces: `GameProvider` (creates one `MockGameClient`), `useGame(): { state: GameState; client: GameClient }` (via `useSyncExternalStore`), `useCountdown(endsAt: number | null): number` (seconds left, ceil, updates every 250 ms, derived from `Date.now()`), `usePrefersReducedMotion(): boolean`.
- Screen choice: local route `'home' | 'rules'` before a room exists; once a room exists, `state.phase` picks lobby / game / reveal / results.

- [ ] **Step 1:** Implement the hooks and provider; `App.tsx` switches screens as above.
- [ ] **Step 2:** Verify in the browser: clicking placeholder buttons moves home → lobby → game → reveal → results using `MockGameClient` (temporary dev buttons are allowed; remove them in later tasks).
- [ ] **Step 3:** `npm run lint` and `npm run build` pass.
- [ ] **Step 4: Commit** (after approval): `feat: connect screens to GameClient`.

### Task 5: Home and Rules screens

**Files:**
- Modify: `src/features/home/HomeScreen.tsx`, `src/features/rules/RulesScreen.tsx`
- Create: `src/components/ui/Button.tsx` (or use beUI's) and any shared UI used by later tasks

**Interfaces:**
- Consumes: `useGame`.
- Produces: shared `Button` (variants primary/ghost, visible focus ring).

- [ ] **Step 1:** Home: brand, headline, short lede, "Create room" (asks for name, calls `createRoom`) and "Join room" (name + code, calls `joinRoom`), error text for `{ok:false}` shown with `role="alert"`. Rules: three-step explanation and the `b / n` example from the spec.
- [ ] **Step 2:** Verify in browser at 375 px and 1280 px: keyboard-only create and join, error messages for empty name and bad code.
- [ ] **Step 3:** `npm run lint`, `npm run build`.
- [ ] **Step 4: Commit** (after approval): `feat: add home and rules screens`.

### Task 6: Lobby

**Files:**
- Modify: `src/features/lobby/LobbyScreen.tsx`

**Interfaces:**
- Consumes: `state.players`, `state.roomCode`, `client.startGame`.

- [ ] **Step 1:** Show room code (with copy button), player list with an "AI" badge on bots (colour plus text, not colour alone), and a "Start game" button disabled below 2 players with an explanatory hint.
- [ ] **Step 2:** Verify in browser at both widths; screen-reader names make sense (list semantics).
- [ ] **Step 3: Commit** (after approval): `feat: add lobby screen`.

### Task 7: Game screen (choose a move)

**Files:**
- Modify: `src/features/game/GameScreen.tsx`
- Create: `src/features/game/{ModifierBanner,TimerBar,MoveButton,PlayerDots,SidePanel}.tsx`

**Interfaces:**
- Consumes: `useCountdown`, `state.modifier`, `state.players` (`hasLocked`), `state.history`, `client.submitMove`.
- Local state: selected (draft) `Move | null`; "Lock in" calls `submitMove(selected)`.

- [ ] **Step 1:** Layout C: modifier banner on top, timer bar (turns urgent under 5 s, text countdown always present), three move buttons (`role="radiogroup"`, text label + icon), "Lock in" button disabled until a move is selected; after lock-in show the locked move and "Waiting for N players". `PlayerDots` shows who has locked (no moves).
- [ ] **Step 2:** `SidePanel`: standings and per-round distribution history. At ≥ 1024 px it sits beside the game; below, it opens in a beUI bottom sheet/drawer (pick via the `beui` skill) from a "Scores" button; the timer keeps running while open.
- [ ] **Step 3:** Verify in browser at 375 px and 1280 px: play a round with keyboard only, let the timer expire without locking in, check `prefers-reduced-motion` removes non-essential animation, check contrast of the timer and modifier text.
- [ ] **Step 4: Commit** (after approval): `feat: add game screen with side panel`.

### Task 8: Reveal screen (distribution bar)

**Files:**
- Modify: `src/features/reveal/RevealScreen.tsx`
- Create: `src/features/reveal/DistributionBar.tsx`

**Interfaces:**
- Consumes: `state.lastResult`, `state.youId`, `client.continueToNextRound`.

- [ ] **Step 1:** `DistributionBar` renders `counts` as a segmented bar with text labels and numbers (never colour only), highlights the segment containing the player's move (or "You didn't lock in"), and a headline: "The minority won this round" only when the lowest-count move group scored the most; otherwise a neutral headline.
- [ ] **Step 2:** Calculation line from `lastResult`: `Paper beats 5 Rock · 5 ÷ 2 = 2.5 · +0.5 modifier = 3.0 points`; for a non-submitter: "You didn't play this round: 0 points". Round points per player listed below. "Next round" (or "See results" after round 10) button calls `continueToNextRound`; announce the result in an `aria-live="polite"` region.
- [ ] **Step 3:** Verify in browser at both widths, including a round the player skipped and a round with all the same move.
- [ ] **Step 4: Commit** (after approval): `feat: add reveal screen`.

### Task 9: Results screen

**Files:**
- Modify: `src/features/results/ResultsScreen.tsx`

**Interfaces:**
- Consumes: `state.players`, `state.winnerIds`, `client.playAgain` (the UI never imports from `src/mock/`).

- [ ] **Step 1:** Ranked standings, winner(s) highlighted ("Shared win" for ties), "Play again" button. The player's rank is stated in text.
- [ ] **Step 2:** Verify by playing a full 10-round game start to finish in the browser at both widths.
- [ ] **Step 3: Commit** (after approval): `feat: add results screen`.

### Task 10: UX notes and final verification

**Files:**
- Create: `docs/ux/tokens.md`, `docs/ux/flows.md`

- [ ] **Step 1:** `tokens.md`: colour, type, spacing tokens from `tokens.css` and the reasons. `flows.md`: the player flow (home → lobby → choose → reveal → results), states per screen (loading, error, empty), and a short "to replace later" list (`MockGameClient` → WebSocket client).
- [ ] **Step 2:** Run `npm run lint`, `npm run build`, `npm test`; paste the real results into the final report.
- [ ] **Step 3:** Final browser pass at ~375 px and ~1280 px: one complete game, keyboard-only; report honestly what was and was not checked (e.g., no screen-reader run).
- [ ] **Step 4: Commit** (after approval): `docs: add UX notes`.
