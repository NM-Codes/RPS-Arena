import type { GameClient } from '../lib/gameClient'

/** Leaves the room. The menu's page shell moves focus to its heading when it mounts. */
export function leaveAndFocusHome(client: GameClient): void {
  client.leave()
}
