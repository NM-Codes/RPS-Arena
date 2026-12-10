import { RoomListClient } from '../lib/RoomListClient'

let client: RoomListClient | null = null

/**
 * The app's one room-list client, created on first use. A module-level singleton for the same reason as
 * `getClient()`: React StrictMode and HMR must not leave two sockets running. The socket only exists while
 * a component is subscribed (the Home screen), so it costs nothing in a game.
 */
export function getRoomList(): RoomListClient {
  client ??= new RoomListClient({
    createSocket: (url) => new WebSocket(url),
    origin: window.location.origin,
  })
  return client
}

/** Disposes and forgets the current client. For HMR and tests. */
export function resetRoomList(): void {
  client?.dispose()
  client = null
}

if (import.meta.hot) {
  import.meta.hot.dispose(resetRoomList)
}
