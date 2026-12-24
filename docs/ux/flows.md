# Player flow and screen states

Status: multiplayer. The Worker and a `Room` Durable Object are the referee; the UI talks only to the
`GameClient` interface (`src/lib/gameClient.ts`), implemented by `WebSocketGameClient`. Routing is state-driven in
`src/App.tsx`: no room code means Home (or Rules); otherwise the screen follows `state.phase`. A
`ConnectionBanner` sits above every room screen while the socket is down.

## Flow

Home -> Lobby -> Game (tap a move) -> Reveal -> (next round: Game ...) -> Results -> Play again -> Lobby.

- **First visit:** the welcome screen, then the tutorial; finishing or skipping the tutorial sets the "seen" flag
  (`rps-arena:tutorial-seen`). After that a fresh page load goes straight to the menu. An invite link (`?room=CODE`) and a stored
  room seat skip the welcome as before, and "How to play" in the menu replays the tutorial.
- **Create:** Home, enter a name, "Create room". The lobby shows the 4-character room code; the creator is the host.
- **Join:** Home, enter the code and a name, "Join room". The player lands in the same lobby. Share the code with
  "Copy code" in the lobby.
- A game has 10 rounds and a 15 s timer per round. A round reveals early once every player who counts has locked
  in. The reveal stays until a player presses the button (that button advances the room for everyone; a second
  press in the same reveal does nothing).
- "Play again" (host only) returns everyone to the Lobby of the same room.
- Rules is reachable from Home only and has a Back button.

## Screens

**Home** (`features/home`). Purpose: create a room (name) or join one (code + name). States: a "Connecting…"
status while a create or join is pending (both buttons disabled); field errors shown under the field with
`role="alert"`, `aria-invalid` and focus moved to the offending input; a notice region for messages that are not a
field error (for example "You joined from another tab or device", shown when this tab was replaced).

Error mapping (`joinErrorField` in `src/shared/errors.ts`): errors about the room go under the **room code** field
and focus it: "Room not found", "Room is full", "Game already started", "Enter a 4-character room code". Everything
else on join (such as "Name is required", "Name already taken", connection errors) goes under the **name** field.
Create has no code field, so every create error is shown under the name field.

**Rules** (`features/rules`). Three numbered steps explaining pick / reveal / score (`b / n`). Static.

**Lobby** (`features/lobby`). Purpose: show the room code and players, start the game. Each row shows the name
plus labels: `Host`, `You`, `AI` (bot) and `Disconnected` (a human whose socket is gone but whose seat is kept).
Two views:
- Host: "Add bot" (aria-disabled at 10 players or when no bot names are left, with the reason in a hint), a
  "Remove" button on every bot row, and "Start game", which is disabled below the minimum player count with the
  reason in a hint linked by `aria-describedby`. Bots count as players. Add/remove results are announced in a
  `role="status"` region ("Added Botty", "Removed Botty") and focus moves to a sensible neighbour after a remove.
  Start and bot errors appear as `role="alert"`.
- Guest: no controls except "Copy code" and "Leave"; a card says "Waiting for the host to start". If the host
  leaves, the earliest-joined connected human becomes host and the host controls appear (code in `engine.ts`; not
  exercised in the browser).
**Add an AI player** card (everyone, below the Start button; an **Add your own AI** button in the Invite row scrolls to it and focuses its heading; the main menu also has a **Play with your own AI** card that opens Create): a "Built-in bot" part with the host's Add bot button (host only) and
a "Your own AI" part for outside AI agents. That part shows a ready prompt that already contains the room code and the
MCP URL, and one "Copy prompt" button (the prompt is also selectable, for when copying fails). Copying turns the first open seat
into "Waiting for your AI..." until an AI agent joins; then "<name> joined as an AI player" is announced in a `role="status"`
region and the seat shows the AI tag. A collapsed "First time? Connect your AI" section (`aria-expanded`) holds the one-off
`claude mcp add ...` command and the plain URL for other MCP clients. When the room is full, Copy prompt is `aria-disabled` with the reason.
On localhost the MCP URL points at the Worker port (8787), since Vite only proxies `/api` and `/ws`.
"Copy code" reports success or clipboard failure in a `role="status"` region. The list is never empty (the
creator is always in it).

**Game** (`features/game`). Purpose: pick a move and lock it in before the timer ends. Parts: round heading,
modifier banner, timer, move picker, lock-in status dots. Deliberately no scores or history here, to keep the
choice uncluttered; they are shown on the Reveal screen. States:
- Choosing: tapping a move plays it at once (no confirm button); the choice is final. Arrow keys only move focus, Enter/Space play.
- Locked: picker replaced by a "You played: X / Waiting for N players" card.
- Timed out: picker and button disabled, heading "Time is up", hint says the round scores 0. This state was seen only in the earlier mock-based
  browser pass, not re-checked with the multiplayer server.
- Submit error: `role="alert"` under the button (code path exists; not seen in the browser).
- A player who dropped shows `away` in the lock-in dots (seen in the browser).

**Reveal** (`features/reveal`). Purpose: show how many players picked each move, your calculation and
everyone's points, then the running scores. Distribution bar plus a text list with the same numbers. A "Scores"
section (standings with shared ranks, and a table of past rounds' move counts; empty state "No rounds played yet.")
sits beside the result at 1024px and wider, and below it (above the Next button) on narrower screens. States: "didn't lock in" variant
(0 points, red note); fallback "Waiting for results..." if there is no result yet (guard only). The server
advances by itself after 12 s (`REVEAL_MS`). Under the result, a countdown ("Next round in N s", "Results in N s" after
the last round) with a bar, and a big 3-2-1 for the last 3 s; it follows the server's `revealUntil`, so everyone sees the
same time. The button ("Next round now" / "See results now") is a secondary, ghost button that only skips the wait.
Screen readers hear the countdown once, at 3 s; the 3-2-1 is aria-hidden; the bar stops animating under reduced motion.
Next to "Next round now" there is a **Pause** button (WCAG 2.2.1 Timing Adjustable). Any present human can pause or resume the
reveal for the whole room; agents and bots cannot. While paused the bar is frozen and the line reads "Paused by Ann" or
"You paused", with the time that was left and "Resumes by itself in N s" (`PAUSE_MAX_MS`, 60 s, so a room is never held for good).
Resume is then the one yellow button, and "Next round now" is `aria-disabled` and ignored by the server. After a resume the
countdown has at least 3 s left (`RESUME_MIN_MS`) so the 3-2-1 can play. Pause and Resume are one button, so focus stays on it.
The pause and the resume are each announced once ("Paused by Ann. The next round waits...", "Resumed.").

**Results** (`features/results`). Purpose: final ranking. Ties share a rank and show "Winner" on each winner, or "Shared win" on a tie;
negative totals are formatted with a real minus sign. "Play again" is shown only to the host; everyone else sees "Waiting for the host to play again". A player who has
left or dropped gets a presence label next to their name.

## Reconnect, leave and tabs

- The seat (room code, player id, token) is kept in `localStorage` under `rps-arena:session`. A reload resumes the
  same player: in a round the player is still in the same room with their move state (a locked-in move shows as
  "Locked in").
- When the socket drops, the client shows `ConnectionBanner`: "Reconnecting…" with a "Leave room" button, above
  the current screen (in the page flow, so it never covers content). It retries with backoff (0.5 s up to 8 s) and
  has no attempt cap; "Leave room" is the way out. On success the banner disappears and the screen is current again.
- Other players see the dropped human as `Disconnected` in the lobby, and as `away` in the game dots and on Results.
- "Leave" in the lobby and "Leave room" in the banner clear the stored seat, return to Home and focus its heading.
- Opening the same player in a second tab or device takes the seat: the first tab goes back to Home with the notice
  "You joined from another tab or device" and does not reconnect (it does not fight for the seat).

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

Verified in the browser (Playwright, Chromium, local `wrangler dev` + Vite, two separate browser contexts):
create, join with code and name, lobby for host and guest, add bot, start, rounds through the early reveal,
a guest reload mid-round (same player, locked-in state kept, no "another tab" notice), a full 10 rounds to
Results (Winner badge, Play again for the host only), Play again back to the lobby on both sides; `Disconnected`
(lobby) and `away` (game) after a guest closed its browser context; error mapping (Room not found, short code,
Name already taken, Name is required, Game already started) with focus on the right field; second tab taking the
seat (first tab shows the notice and stays on Home); `Reconnecting…` banner with "Leave room", recovery after the
socket was allowed again, and Leave room clearing the seat; Lobby, Round and Results at 375 px and 1280 px.
Not re-run for multiplayer (results from the mock era): `npm run lint`, `npx tsc -b`, `npm run build`, `npm test`, keyboard lock-in, a timed-out round.

Not verified:
- No real screen-reader run (VoiceOver, NVDA, TalkBack). Live-region behaviour is by construction and the
  accessibility tree only.
- Shared-win and negative totals are unit-tested only; not seen in the browser.
- The null-result fallback on Reveal is unreachable in practice.
- A real network outage: `context.setOffline` did not drop an already open WebSocket in Chromium, so the
  banner was tested by closing the socket through Playwright's WebSocket routing instead.
- Host handover when the host leaves; the 60 s lobby grace (`LOBBY_GRACE_MS`) for a disconnected player.
- `prefers-reduced-motion` not toggled in the browser; contrast ratios not measured; no real touch device.

## Known UI gaps

- (Fixed) A notice left over from an earlier attempt, for example "Room not found" after a failed resume, is now hidden
  once the user submits again; a newer, different notice still shows.

## To replace later

- `MockGameClient` (`src/mock/`) is kept only as a test double and can be removed when the tests no longer need it.
- Vendored beUI files: `src/components/motion/bottom-sheet.tsx` (**currently unused** since the scores moved to
  the Reveal screen; removable together with the `motion` dependency) and its helpers in `src/lib/`
  (`ease.ts`, `focusable.ts`, `layers.ts`, `touch.ts`, `scroll-lock.ts`, `presence-gate.tsx`, `i18n.tsx`,
  `hooks/use-focus-trap.ts`, `hooks/use-on-open.ts`, `utils.ts`). They produce 5 oxlint warnings
  (`i18n.tsx`, `bottom-sheet.tsx`). Unused shadcn variables in `globals.css`.
- Local routing via `useState` in `App.tsx` -> a router if deep links are needed.
- Current UI strings are hard-coded English.
