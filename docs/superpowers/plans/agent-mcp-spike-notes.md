# MCP spike notes (temporary, deleted in Task 9)

## Versions
- `agents` 0.36.2 (`createMcpHandler` from `agents/mcp/server`; McpAgent is deprecated)
- `@modelcontextprotocol/server` 2.4.0, pinned exactly: `agents` 0.36.2 has a peer dependency on exactly 2.4.0 (2.5.0 is latest)
- `zod` 4.6.7 (agents needs `^4`)

## Wiring
- `createMcpHandler(createMcpServer, { route: '/mcp', corsOptions: false })`, passing the factory (stateless: one McpServer per request).
- `worker/index.ts` calls it for `url.pathname === '/mcp'` (all methods) with `(request, env, ctx)`.
- `wrangler.jsonc`: `"/mcp"` added to `assets.run_worker_first`.
- Origin/Host: defaults are localhost and workers.dev. A custom domain needs `allowedHostnames` / `allowedOriginHostnames`.
  Verified: `Origin: https://evil.example` gives 403 `Invalid Origin`. Host spoofing via curl `-H Host:` is not effective locally (not verified).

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
