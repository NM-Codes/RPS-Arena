import { WebSocketGameClient } from '../lib/WebSocketGameClient'

let client: WebSocketGameClient | null = null

/**
 * The app's one game client, created on first use.
 *
 * Why a module-level singleton and not `useState(() => new ...)`: the constructor connects and
 * resumes a stored seat. React StrictMode runs state initializers twice in development and throws
 * one result away, so two clients would resume the same seat; the server then closes the older
 * socket with 4000 and the two instances fight over the seat. A singleton is created exactly once
 * no matter how often React renders or mounts the provider.
 *
 * Vite HMR: when this module (or WebSocketGameClient) is edited it is evaluated again and makes a
 * new client. The old one is disposed first (socket closed, timers stopped, stored seat kept), so
 * no orphan keeps holding the seat; the new client resumes it.
 */
export function getClient(): WebSocketGameClient {
  client ??= new WebSocketGameClient({
    createSocket: (url) => new WebSocket(url),
    storage: window.localStorage,
    origin: window.location.origin,
  })
  return client
}

/** Disposes and forgets the current client. For HMR and tests. */
export function resetClient(): void {
  client?.dispose()
  client = null
}

if (import.meta.hot) {
  import.meta.hot.dispose(resetClient)
}
