# MCP spike notes (temporary, deleted in Task 9)

## Versions
- `agents` 0.36.2 (`createMcpHandler` from `agents/mcp/server`; McpAgent is deprecated)
- `@modelcontextprotocol/server` 2.4.0, pinned exactly: `agents` 0.36.2 has a peer dependency on exactly 2.4.0 (2.5.0 is latest)
- `zod` 4.6.7 (agents needs `^4`)

## Wiring
- `createMcpHandler(createMcpServer, { route: '/mcp', corsOptions: false })`, passing the factory (stateless: one McpServer per request).
- `worker/index.ts` calls it for `url.pathname === '/mcp'` (all methods) with `(request, env, ctx)`.
- `wrangler.jsonc`: `"/mcp"` added to `assets.run_worker_first`.
- Origin/Host (final): `allowedHostnames` and `allowedOriginHostnames` are both `localhost`, `127.0.0.1`, `[::1]`, `rps-arena.enem-dev.workers.dev`.
  The handler (agents `handler-stateless`) checks the Host header by hostname and the Origin header by hostname only (no scheme/port).
  Defaults would have allowed only the request's own *.workers.dev host, but on a custom domain they check no Host and only localhost Origins, so the list is explicit.
  In addition `fetch()` requires an exact same-origin match (`isSameOrigin`) for any request that carries an Origin header; real MCP clients send none and are unaffected.
  A new custom domain must be added to `MCP_HOSTNAMES` in worker/index.ts.
- Only the exact path `/mcp` is routed; `/mcp/` is not (405 from the Worker's router).
- Verified with a node http script against wrangler dev (real Host header): Host evil.example gives 403 "Invalid Host"; Host rps-arena.enem-dev.workers.dev gives 200;
  Origin evil.example, other.workers.dev, http://localhost:5173 give 403; Origin http://127.0.0.1:8799 (matching the URL) gives 200; no Origin gives 200.
  Not verified: the deployed workers.dev host (no deploy).

## Working requests (wrangler dev, port 8799)
Every request is independent (no session id, no initialize needed). Headers on all:
`Content-Type: application/json` and `Accept: application/json, text/event-stream`.
Response is SSE (`Content-Type: text/event-stream`, one `event: message` / `data: {json-rpc}` block) in the default `responseMode: "auto"`.
`responseMode: "json"` would give plain JSON (drops notifications), not tried.

```
curl -s http://localhost:8799/mcp -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```
-> `data: {"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"rps-arena","version":"0.0.0"}},"jsonrpc":"2.0","id":1}`

```
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```
-> `data: {"result":{"tools":[{"name":"hello","description":"Return a greeting","inputSchema":{"type":"object","$schema":"https://json-schema.org/draft/2020-12/schema","properties":{"name":{"type":"string"}}}}]},"jsonrpc":"2.0","id":2}`

```
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"hello","arguments":{"name":"Najah"}}}'
```
-> `data: {"result":{"content":[{"type":"text","text":"Hello, Najah!"}]},"jsonrpc":"2.0","id":3}`

Parse: take the line starting `data: ` and JSON.parse the rest.
