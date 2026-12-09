import type { GameClient } from '../lib/gameClient'

/** Leaves the room and moves focus to the home heading, since the screen that held focus unmounts. */
export function leaveAndFocusHome(client: GameClient): void {
  client.leave()
  // Wait for the home screen to render before looking for its heading.
  requestAnimationFrame(() => document.getElementById('home-heading')?.focus())
}
