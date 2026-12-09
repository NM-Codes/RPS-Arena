// Worker entry. Only /api/* and /ws/* reach this code (assets.run_worker_first in wrangler.jsonc);
// everything else is served from dist/ with the SPA fallback.
import { generateCode } from '../src/shared/roomCode'
import { isSameOrigin, isWebSocketUpgrade, parseRoute } from './lib'

export { Room } from './room'

const CREATE_ATTEMPTS = 5

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

async function createRoom(env: Env): Promise<Response> {
  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
    const code = generateCode(Math.random)
    if (await env.ROOM.getByName(code).init(code)) return json({ code })
  }
  return json({ error: 'No free room code, try again' }, 503)
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    const route = parseRoute(request.method, url.pathname)
    switch (route.kind) {
      case 'create': {
        // A browser always sends Origin on POST; refuse cross-site pages. Non-browser callers send none.
        const origin = request.headers.get('Origin')
        if (origin !== null && !isSameOrigin(origin, request.url)) return json({ error: 'Forbidden' }, 403)
        return createRoom(env)
      }
      case 'ws': {
        if (!isWebSocketUpgrade(request.headers.get('Upgrade'))) {
          return new Response('Expected WebSocket', { status: 426 })
        }
        if (!isSameOrigin(request.headers.get('Origin'), request.url)) {
          return new Response('Forbidden', { status: 403 })
        }
        return env.ROOM.getByName(route.code).fetch(request)
      }
      case 'methodNotAllowed':
        return new Response('Method not allowed', { status: 405 })
      case 'notFound':
        return new Response('Not found', { status: 404 })
    }
  },
} satisfies ExportedHandler<Env>
