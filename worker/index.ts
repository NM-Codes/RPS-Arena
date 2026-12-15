// Worker entry. Only /api/*, /ws/* and /mcp reach this code (assets.run_worker_first in wrangler.jsonc);
// everything else is served from dist/ with the SPA fallback.
import { createMcpHandler } from 'agents/mcp/server'
import { generateCode } from '../src/shared/roomCode'
import type { AgentDeps } from './agentTools'
import { createAgentServer } from './mcp'
import {
  createLimitKey,
  createRateLimitedBody,
  isSameOrigin,
  isWebSocketUpgrade,
  MAX_CREATE_BODY_BYTES,
  parseCreateBody,
  parseRoute,
} from './lib'

export { Directory } from './directory'
export { Room } from './room'

const CREATE_ATTEMPTS = 5

// No CORS (MCP clients are not browsers). Host and Origin hostnames are limited to this app's host and
// localhost; the exact-origin check in fetch() below is stricter still for browser requests.
const MCP_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]', 'rps-arena.enem-dev.workers.dev']
const MCP_OPTIONS = {
  route: '/mcp',
  corsOptions: false as const,
  allowedHostnames: MCP_HOSTNAMES,
  allowedOriginHostnames: MCP_HOSTNAMES,
}

/**
 * Creates a room under a free code (shared by POST /api/create and the MCP join_game tool).
 * Null when every attempt hit an existing room.
 */
async function createRoomWithFreeCode(env: Env, roomName: string): Promise<string | null> {
  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
    const code = generateCode(Math.random)
    if (await env.ROOM.getByName(code).init(code, roomName)) return code
  }
  return null
}

/** Per-IP limit shared through the Directory. Fails open: a Directory outage must not block agents. */
async function allowedByLimiter(env: Env, key: string): Promise<boolean> {
  try {
    return (await env.DIRECTORY.getByName('main').checkCreate(key)).allowed
  } catch (error) {
    console.warn('mcp rate limiter failed, allowing request', error)
    return true
  }
}

function agentDeps(env: Env, request: Request): AgentDeps {
  const ip = request.headers.get('CF-Connecting-IP')
  return {
    createRoom: (name) => createRoomWithFreeCode(env, name),
    room: (code) => env.ROOM.getByName(code),
    // Creating shares the counter of POST /api/create; joining by code has its own key.
    allowCreate: () => allowedByLimiter(env, createLimitKey(ip)),
    allowJoin: () => allowedByLimiter(env, `mcp-join:${createLimitKey(ip)}`),
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

/** Reads the body as UTF-8 text, or null as soon as it exceeds maxBytes (never buffers more). */
async function readBodyText(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(declared) && declared > maxBytes) return null
  if (request.body === null) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

async function createRoom(request: Request, env: Env): Promise<Response> {
  const text = await readBodyText(request, MAX_CREATE_BODY_BYTES)
  if (text === null) return json({ error: 'Request body too large' }, 413)
  const body = parseCreateBody(text)
  if (!body.ok) return json({ error: body.error }, 400)
  const code = await createRoomWithFreeCode(env, body.roomName)
  return code === null ? json({ error: 'No free room code, try again' }, 503) : json({ code })
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url)
    const route = parseRoute(request.method, url.pathname)
    switch (route.kind) {
      case 'mcp': {
        // MCP clients send no Origin; a request that carries one (a browser) must be our own origin.
        const origin = request.headers.get('Origin')
        if (origin !== null && !isSameOrigin(origin, request.url)) return json({ error: 'Forbidden' }, 403)
        // Stateless: one server per request, its deps bound to this request's env and client IP.
        return createMcpHandler(() => createAgentServer(agentDeps(env, request)), MCP_OPTIONS)(request, env, ctx)
      }
      case 'create': {
        // A browser always sends Origin on POST; refuse cross-site pages. Non-browser callers send none.
        const origin = request.headers.get('Origin')
        if (origin !== null && !isSameOrigin(origin, request.url)) return json({ error: 'Forbidden' }, 403)
        // Per-IP limit before the body is read, counted exactly in the Directory object (one shared counter).
        // Fail open: a Directory outage must not block creating rooms.
        try {
          const check = await env.DIRECTORY.getByName('main').checkCreate(
            createLimitKey(request.headers.get('CF-Connecting-IP')),
          )
          if (!check.allowed) {
            const limited = json(createRateLimitedBody(), 429)
            limited.headers.set('Retry-After', String(check.retryAfterSeconds))
            return limited
          }
        } catch (error) {
          console.warn('create rate limiter failed, allowing request', error)
        }
        return createRoom(request, env)
      }
      case 'listRooms': {
        // Read-only and public: the same list every visitor sees on the home screen.
        try {
          return json({ rooms: await env.DIRECTORY.getByName('main').list() })
        } catch {
          return json({ error: 'Room list unavailable' }, 503)
        }
      }
      case 'roomsWs': {
        if (!isWebSocketUpgrade(request.headers.get('Upgrade'))) {
          return new Response('Expected WebSocket', { status: 426 })
        }
        if (!isSameOrigin(request.headers.get('Origin'), request.url)) {
          return new Response('Forbidden', { status: 403 })
        }
        return env.DIRECTORY.getByName('main').fetch(request)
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
