# Start experience: welcome, tutorial, menu, create, join, waiting lobby

Date: 2026-12-10. Status: approved by Najah ("Rita en egen logotyp, kör på planen, och ha den som favicon också").
Builds on the multiplayer rooms and lobby/room-list specs. The game rules, scoring, WebSocket protocol and
server behaviour must keep working; backend changes are limited to the small additive ones in track E.

## Goal
RPS should feel like stepping into a game, not opening a web app: an animated entrance built around an own
RPS logo, a short first-time tutorial, a clear two-card main menu (Join room / Create room), separate Create and
Join pages, a designed empty state, a waiting lobby with free seats and an invite link, and smooth, consistent
transitions between all views. Modern, playful, premium; not a generic dashboard.

## Non-goals
Rebuilding the backend or game mechanics; accounts; a router library; new npm dependencies (`motion` is already
installed); configurable rounds or player count (shown as read-only info, see Decisions).

## Design constraints (binding, from Najah's earlier decisions, see docs/ux/tokens.md)
- Glass cards (`.glass`), navy `#020024` background with a faint cyan glimpse. NO decorative round blobs.
- One colour per role: yellow `accent` for the one primary button per screen only; `neon` cyan for state, glass
  edge, hover and focus; `pop-text` pink for small labels; white headings. `#C2396B` only for borders/glow.
- WCAG 2.2: text contrast 4.5:1, touch targets at least 44 px (`min-h-11`), visible focus, keyboard operable,
  `aria-live` for async changes, every animation respects `prefers-reduced-motion` (static or crossfade only).
- Animations feel alive but short: entrance at most about 1.6 s and skippable, view transitions 200-350 ms.

## Decisions (my calls, correct me)
- Navigation is a small view state in the app, no router. Views outside a room: `welcome`, `tutorial`, `menu`,
  `create`, `join`, `rules`. Inside a room the existing phase screens stay (lobby, choosing, reveal, finished).
- The browser Back button and the mobile back gesture move between views (History API, no library).
- Welcome is shown on every fresh open, except when a stored room session exists (then resume goes straight to
  the room). Tutorial shows automatically only if `localStorage['rps-arena:tutorial-seen']` is not `'1'`; it is
  set when the tutorial is finished or skipped; "How to play" on the menu reopens it any time.
- Player name is asked once (top of Create and Join pages), prefilled from `localStorage['rps-arena:player-name']`.
- Settings on Create are read-only info chips ("10 rounds", "2-10 players", "15 s per round"): the engine has them
  hardcoded. Making them selectable is a later, separate backend change.
- Invite link is `/?room=CODE`: opening it goes to Join with the code filled in.
- Own logo: three move glyphs (rock, paper, scissors) interlocked in a ring/triangle with the word RPS, drawn as
  inline SVG, usable static and animated, also as `public/favicon.svg`.

## Shared contract (all tracks code against exactly this)

Storage keys (use `src/lib/storage.ts`, written in phase 0, tolerant of blocked storage):
`TUTORIAL_SEEN_KEY = 'rps-arena:tutorial-seen'`, `PLAYER_NAME_KEY = 'rps-arena:player-name'`;
`readFlag(key): boolean`, `writeFlag(key): void`, `readString(key): string`, `writeString(key, value): void`.

Navigation (`src/app/nav.ts` pure logic + `src/hooks/useNav.ts`):
`type View = 'welcome' | 'tutorial' | 'menu' | 'create' | 'join' | 'rules'`;
`initialView(opts: { tutorialSeen: boolean; hasSession: boolean; roomParam: string | null }): View`
(room param goes to `join`; hasSession means a room view is expected, return `menu`);
`afterWelcome(tutorialSeen: boolean): View`; `afterTutorial(): View` (`menu`);
`useNav(): { view: View; go: (v: View, opts?: { replace?: boolean }) => void; back: () => void; roomParam: string | null }`
(provided by `NavProvider` in `src/app/NavProvider.tsx`, consumed everywhere via `useNav`). `go` pushes a
history entry; popstate updates `view`.

Shared UI (`src/components/`):
- `brand/LogoMark.tsx`: `<LogoMark size={number} animated?: boolean />` (SVG, `aria-hidden` unless `title` given)
  and `brand/Wordmark.tsx` (`<Wordmark />`: mark + "RPS" text for headers).
- `ui/PageShell.tsx`: `<PageShell title={string} eyebrow?: string onBack?: () => void>{children}</PageShell>`
  (page width, glass header row with a Back button, `h1`, consistent spacing, focus moves to the `h1` on mount).
- `motion/ViewTransition.tsx`: `<ViewTransition viewKey={string}>{children}</ViewTransition>` (AnimatePresence,
  fade + slight slide 200-300 ms, crossfade only when reduced motion).
- `ui/Button.tsx` keeps its API; a `size?: 'md' | 'lg'` prop may be added.

Backend (track E): `RoomSummary` in `src/types/game.ts` becomes
`{ code; name; players; maxPlayers; hostName: string; startsAt: number | null }` (`startsAt` = lobby countdown end
in server epoch ms, null while waiting for a 2nd player). Status text on a room card is derived by the UI:
`startsAt === null` -> "Waiting for players", else "Starting in N s".

## Tracks (disjoint files)
- Phase 0 (first): navigation, storage, shared UI, logo, favicon, `App.tsx` wiring with placeholder views.
- E Backend (parallel with phase 0): `RoomSummary` extension through engine, Directory, `RoomListClient` parsing.
- A Welcome: `src/features/welcome/*`. B Tutorial: `src/features/tutorial/*` (+ RulesScreen becomes the "How to
  play" entry that replays it). C Menu + Create + Join: `src/features/home/*` (replaces HomeScreen; keep all its
  validation, notice and error handling). D Waiting lobby: `src/features/lobby/*`.
- Review (after A-E): independent read-only review, accessibility, browser checks at 375, 820, 1180, 1440 px.

## Verification
tsc clean, all tests, oxlint 0 errors, pure logic unit-tested (nav, storage, status text), browser run of the
whole flow (welcome, tutorial first time only, menu, create, waiting lobby with invite link, join with list and
empty state, refresh, game start) on mobile and desktop widths with reduced motion on and off, local smoke and
scenarios still pass.
