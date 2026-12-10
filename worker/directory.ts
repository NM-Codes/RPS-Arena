import { DurableObject } from 'cloudflare:workers'
import type { DirectoryMessage } from '../src/shared/protocol'
import type { RoomSummary } from '../src/types/game'
import { acceptUpsert, checkCreateRate, type CreateCheck, DIRECTORY_MAX_ROWS, DIRECTORY_TTL_MS, isRoomSummary, isWebSocketUpgrade, missingRoomColumnStatements } from './lib'

const CLOSE_POLICY = 1008

type Row = { code: string; name: string; players: number; max_players: number; host_name: string; starts_at: number | null }

/**
 * The list of joinable rooms (singleton: env.DIRECTORY.getByName('main')). Rooms report themselves
 * with upsert/remove after every change; the list is advisory, each Room stays authoritative.
 * Rows live in SQLite, so they survive eviction. Rows not updated for DIRECTORY_TTL_MS are dropped,
 * by an alarm (reads only filter them), in case a Room never says remove. /ws/rooms sockets (hibernatable) get
 * the whole list on connect and after every change; they send nothing but plain-text pings.
 */
export class Directory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        players INTEGER NOT NULL,
        max_players INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `)
    // Tables created by an older deploy lack the newer columns: add them once, keep the old rows.
    const columns = ctx.storage.sql.exec<{ name: string }>('PRAGMA table_info(rooms)').toArray().map((c) => c.name)
    for (const statement of missingRoomColumnStatements(columns)) ctx.storage.sql.exec(statement)
  }

  /** In-memory hits per IP for POST /api/create. Lost when the object is evicted: fine for a flood guard. */
  private readonly createHits = new Map<string, number[]>()

  /** RPC: counts a room creation for `key` (the client IP) and says whether it is allowed. */
  async checkCreate(key: string): Promise<CreateCheck> {
    if (typeof key !== 'string' || key === '') return { allowed: true, retryAfterSeconds: 0 }
    return checkCreateRate(this.createHits, key, Date.now())
  }

  /** RPC: add or refresh a room. Broadcasts only when what clients see has changed. */
  async upsert(summary: RoomSummary): Promise<void> {
    if (!isRoomSummary(summary)) return
    const hostName = summary.hostName ?? ''
    const startsAt = summary.startsAt ?? null
    const now = Date.now()
    const sql = this.ctx.storage.sql
    // Write path: stale rows may go (and free their slots) here.
    const pruned = sql.exec('DELETE FROM rooms WHERE updated_at < ?', now - DIRECTORY_TTL_MS).rowsWritten > 0
    const count = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM rooms').one().n
    const before = sql
      .exec<Row>('SELECT code, name, players, max_players, host_name, starts_at FROM rooms WHERE code = ?', summary.code)
      .toArray()[0]
    if (!acceptUpsert(before !== undefined, count)) {
      if (pruned) this.broadcast()
      return // full: a new code is ignored (it appears once a slot frees up and the Room reports again)
    }
    sql.exec(
      `INSERT INTO rooms (code, name, players, max_players, host_name, starts_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (code) DO UPDATE SET name = excluded.name, players = excluded.players,
         max_players = excluded.max_players, host_name = excluded.host_name, starts_at = excluded.starts_at,
         updated_at = excluded.updated_at`,
      summary.code, summary.name, summary.players, summary.maxPlayers, hostName, startsAt, now, now,
    )
    const changed =
      before === undefined ||
      before.name !== summary.name ||
      before.players !== summary.players ||
      before.max_players !== summary.maxPlayers ||
      before.host_name !== hostName ||
      before.starts_at !== startsAt
    if (changed || pruned) this.broadcast()
    await this.scheduleAlarm()
  }

  /** RPC: forget a room (full, started, closed). */
  async remove(code: string): Promise<void> {
    if (typeof code !== 'string') return
    const cursor = this.ctx.storage.sql.exec('DELETE FROM rooms WHERE code = ?', code)
    if (cursor.rowsWritten > 0) this.broadcast()
  }

  /** RPC: the joinable rooms, newest first. Read-only: stale rows are filtered, never deleted here. */
  async list(): Promise<RoomSummary[]> {
    return selectRooms(this.ctx.storage.sql)
  }

  async fetch(request: Request): Promise<Response> {
    if (!isWebSocketUpgrade(request.headers.get('Upgrade'))) {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)
    send(server, { type: 'rooms', rooms: selectRooms(this.ctx.storage.sql) })
    return new Response(null, { status: 101, webSocket: client })
  }

  /** 'ping' is answered by the auto-response without waking us; anything else is not allowed. */
  async webSocketMessage(ws: WebSocket): Promise<void> {
    closeQuietly(ws, CLOSE_POLICY, 'This socket accepts no messages')
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    closeQuietly(ws, 1000, 'Closed')
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    closeQuietly(ws, 1000, 'Closed')
  }

  /** Drops stale rows, tells listeners if any went, and wakes again for the next one to expire. */
  async alarm(): Promise<void> {
    this.prune()
    await this.scheduleAlarm()
  }

  // ---------- internals ----------

  /** Alarm path: physically drops stale rows and broadcasts if any went. */
  private prune(): void {
    const pruned = this.ctx.storage.sql.exec('DELETE FROM rooms WHERE updated_at < ?', Date.now() - DIRECTORY_TTL_MS)
    if (pruned.rowsWritten > 0) this.broadcast()
  }

  private broadcast(): void {
    this.broadcastList(selectRooms(this.ctx.storage.sql))
  }

  private broadcastList(rooms: RoomSummary[]): void {
    const message: DirectoryMessage = { type: 'rooms', rooms }
    for (const ws of this.ctx.getWebSockets()) send(ws, message)
  }

  /** Alarm at the time the oldest row goes stale; none when the table is empty. */
  private async scheduleAlarm(): Promise<void> {
    const oldest = this.ctx.storage.sql
      .exec<{ oldest: number | null }>('SELECT MIN(updated_at) AS oldest FROM rooms')
      .one().oldest
    const due = oldest === null ? null : oldest + DIRECTORY_TTL_MS + 1
    const current = await this.ctx.storage.getAlarm()
    if (due === current) return
    if (due === null) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(due)
  }
}

/** Fresh rows only, newest first, at most DIRECTORY_MAX_ROWS. */
function selectRooms(sql: SqlStorage): RoomSummary[] {
  return sql
    .exec<Row>(
      'SELECT code, name, players, max_players, host_name, starts_at FROM rooms WHERE updated_at >= ? ORDER BY created_at DESC, code ASC LIMIT ?',
      Date.now() - DIRECTORY_TTL_MS,
      DIRECTORY_MAX_ROWS,
    )
    .toArray()
    .map((r) => ({ code: r.code, name: r.name, players: r.players, maxPlayers: r.max_players, hostName: r.host_name, startsAt: r.starts_at }))
}

function send(ws: WebSocket, message: DirectoryMessage): void {
  try {
    ws.send(JSON.stringify(message))
  } catch {
    // Closing already.
  }
}

function closeQuietly(ws: WebSocket, code: number, reason: string): void {
  try {
    ws.close(code, reason)
  } catch {
    // Already closed.
  }
}
