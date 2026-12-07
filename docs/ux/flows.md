# Player flow and screen states

Prototype status: all game logic runs in the browser against `MockGameClient`. The UI talks only to the
`GameClient` interface (`src/lib/gameClient.ts`). Routing is state-driven in `src/App.tsx`: no room code means
Home (or Rules); otherwise the screen follows `state.phase`.

## Flow

Home -> Lobby -> Game (choose, lock in) -> Reveal -> (next round: Game ...) -> Results -> Play again -> Lobby.

The mock game has 10 rounds and a 15 s timer per round. "Play again" returns to the Lobby of the same room.
Rules is reachable from Home only and has a Back button.

## Screens

**Home** (`features/home`). Purpose: create a room (name) or join one (code + name). States: field errors
("Name is required", etc.) shown under the field with `role="alert"`, `aria-invalid` and focus moved to the
offending input. No loading state (mock calls are synchronous).

**Rules** (`features/rules`). Three numbered steps explaining pick / reveal / score (`b / n`). Static.

**Lobby** (`features/lobby`). Purpose: show the room code and players, start the game. States: "Start game" is
disabled below the minimum player count, with the reason in a hint linked by `aria-describedby`; start errors
appear as `role="alert"`; "Copy code" reports success or clipboard failure in a `role="status"` region.
Empty state: not reachable with the mock (the creator is always listed).

**Game** (`features/game`). Purpose: pick a move and lock it in before the timer ends. Parts: round heading,
modifier banner, timer, move picker, lock-in status dots. Deliberately no scores or history here, to keep the
choice uncluttered; they are shown on the Reveal screen. States:
- Choosing: "Lock in" disabled until a move is picked; hint text changes ("Locking in is final").
- Locked: picker replaced by a "Locked in: X / Waiting for N players" card.
- Timed out: picker and button disabled, heading "Time is up", hint says the round scores 0. In the browser
  run the reveal followed so quickly that this state was not seen on screen.
- Submit error: `role="alert"` under the button (code path exists; mock never returns it).

**Reveal** (`features/reveal`). Purpose: show how many players picked each move, your calculation and
everyone's points, then the running scores. Distribution bar plus a text list with the same numbers. A "Scores"
section (standings with shared ranks, and a table of past rounds' move counts; empty state "No rounds played yet.")
sits beside the result at 1024px and wider, and below it (above the Next button) on narrower screens. States: "didn't lock in" variant
(0 points, red note); fallback "Waiting for results..." if there is no result yet (guard only). The reveal
stays until the player presses the button; the mock auto-advances after 30 s as a fallback.

**Results** (`features/results`). Purpose: final ranking. Ties share a rank and show "Winner" on each winner, or "Shared win" on a tie;
negative totals are formatted with a real minus sign. "Play again" restarts.

## Accessibility actually implemented

- Move picker: `role="radiogroup"` labelled by the heading, `role="radio"` + `aria-checked`, roving
  `tabIndex`, arrow keys move and select, disabled when time is up.
- Focus: Reveal, Results and Game focus their `h1` on mount (`tabIndex=-1`; Game once per round); after locking in, focus moves to the
  "Locked in" card; Home moves focus to the invalid field. Lobby and Rules do not move focus on mount.
- Live regions: Reveal and Results use a visually hidden `role="status"` that is empty on mount and filled one
  frame later so it is announced. Timer text is `role="timer"` with `aria-live="off"`; a separate sr-only status
  speaks only "10 seconds left", "5 seconds left", "Time is up" (and only while you have not locked in).
  Lock-in status dots carry sr-only text; waiting count is a `role="status"`.
- Reduced motion: see `tokens.md`.
- Tap targets 44px or larger; colour is never the only signal.

## Verified and not verified

Verified: `npm run lint`, `npx tsc -b`, `npm run build`, `npm test` (see the task report for output); a browser
pass at 375 px and 1280 px (Playwright, Chromium) covering Home (empty-name error), Lobby, a full 10-round game
to Results, Play again, keyboard lock-in (Tab, arrows, Enter), and one timed-out round. No console errors or
warnings. After moving the scores to the Reveal screen, the Game and Reveal screens were re-checked at 375 px and
1280 px (no scores on Game; Scores section on Reveal, no horizontal overflow); the rest of that pass predates it.

Not verified:
- No real screen-reader run (VoiceOver, NVDA, TalkBack). Live-region behaviour is by construction and the
  accessibility tree only.
- Shared-win and negative totals are unit-tested only; not seen in the browser.
- The null-result fallback on Reveal is unreachable through the mock.
- Error path of `submitMove` and `startGame` not exercised in the browser.
- `prefers-reduced-motion` not toggled in the browser; contrast ratios not measured; no real touch device.
- Join flow (entering a code) not exercised in the browser.

## Prototype deviations

- Join creates a room with 2 bots and Create with 3. The bot count is not adjustable in the UI (the spec
  said 3-5, adjustable).
- Each bot re-draws its strategy on every lock-in instead of keeping a stable behaviour.
- The reveal auto-advances to the next round after 30 s (`revealAutoAdvanceMs` in `MockGameClient`).

## To replace later

- `MockGameClient` (`src/mock/`, whole folder is temporary: bots, modifiers, scoring) -> WebSocket client
  implementing the same `GameClient` interface. Real network adds loading, disconnect and error states that
  do not exist yet. `ClientResult` is synchronous and will probably need to become async.
- Home treats `roomCode === ''` as "no room"; a real client needs an explicit connection/room state.
- Vendored beUI files: `src/components/motion/bottom-sheet.tsx` (**currently unused** since the scores moved to
  the Reveal screen; removable together with the `motion` dependency) and its helpers in `src/lib/`
  (`ease.ts`, `focusable.ts`, `layers.ts`, `touch.ts`, `scroll-lock.ts`, `presence-gate.tsx`, `i18n.tsx`,
  `hooks/use-focus-trap.ts`, `hooks/use-on-open.ts`, `utils.ts`). They produce 5 oxlint warnings
  (`i18n.tsx`, `bottom-sheet.tsx`). Unused shadcn variables in `globals.css`.
- Local routing via `useState` in `App.tsx` -> a router if deep links are needed.
- Current UI strings are hard-coded English.
