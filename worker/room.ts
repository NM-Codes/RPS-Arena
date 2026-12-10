import { DurableObject } from 'cloudflare:workers'
import { newRoom, nextDueAt, roomSummary, step, tick, viewFor } from '../src/shared/engine'
import type { Action, Ctx, Room as RoomState } from '../src/shared/engine'
import { INVALID_SESSION, JOIN_FIRST, ROOM_CLOSED, ROOM_NOT_FOUND } from '../src/shared/errors'
import { parseClientMessage } from '../src/shared/protocol'
import type { ClientMessage, ServerMessage } from '../src/shared/protocol'
import type { Directory } from './directory'
import {
  DIRECTORY_REFRESH_MS, earliest, ghostSeatIds, isWebSocketUpgrade, normalizeStoredRoom, randomToken, readFrame, safeEqual,
  summaryKey, toAction,
} from './lib'

/** Per-socket data that survives hibernation. playerId is null until join/resume succeeds. */
type Attachment = { playerId: string | null }

const CLOSE_NORMAL = 1000
const CLOSE_POLICY = 1008
/** Another socket resumed the same seat. */
const CLOSE_REPLACED = 4000

const OPEN = 1 // WebSocket.READY_STATE_OPEN

/**
 * One game room. The engine (src/shared/engine.ts) makes every rule decision; this class only
 * authenticates sockets, translates messages into engine actions, stores state, keeps the alarm
 * on the next due event and sends each socket its own view.
 */
export class Room extends DurableObject<Env> {
  private room: RoomState | null = null
  private tokens: Record<string, string> = {}
  /**
   * What was last sent to the Directory and when (in memory only: after an eviction the next
   * check simply reports again). Reports are chained so they reach the Directory in order.
   */
  private reported: { key: string; at: number } | null = null
  private reportChain: Promise<void> = Promise.resolve()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Answer keep-alive pings without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    void ctx.blockConcurrencyWhile(async () => {
      // Rooms stored before room names existed lack name/lobbyStartsAt: fill the defaults.
      this.room = normalizeStoredRoom(await ctx.storage.get<RoomState>('room'))
      this.tokens = (await ctx.storage.get<Record<string, string>>('tokens')) ?? {}
      await this.dropGhostSeats()
      // Apply what came due while asleep (incl. the lobby countdown of a room stored before it
      // existed), persist/reschedule if it changed, and re-report. Never awaits the Directory.
      await this.advanceTime()
    })
  }

  /** RPC from the Worker entry. False if this code is already in use. `name` is already validated. */
  async init(code: string, name: string): Promise<boolean> {
    if (this.room !== null) return false
    this.room = newRoom(code, this.makeCtx(), name)
    this.tokens = {}
    // A new room has no connected human, so it is not listed: nothing to report or remove yet.
    // It is reported by the save that follows the creator's join (reporting never delays a request).
    this.reported = { key: 'null', at: Date.now() }
    await this.save()
    return true
  }

  async fetch(request: Request): Promise<Response> {
    if (!isWebSocketUpgrade(request.headers.get('Upgrade'))) {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ playerId: null } satisfies Attachment)
    if (!this.isOpen()) await this.fail(server, ROOM_NOT_FOUND)
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.isOpen()) {
      await this.fail(ws, ROOM_NOT_FOUND)
      return
    }
    const text = readFrame(message)
    const msg = text === null ? null : parseClientMessage(text)
    if (msg === null) {
      await this.fail(ws, 'Invalid message')
      return
    }

    // Apply anything overdue first (a late alarm), so the action sees the current phase.
    await this.advanceTime()
    if (!this.isOpen()) return

    const playerId = attachmentOf(ws).playerId
    if (playerId === null) {
      if (msg.type === 'join') await this.handleJoin(ws, msg)
      else if (msg.type === 'resume') await this.handleResume(ws, msg)
      else await this.fail(ws, JOIN_FIRST)
      return
    }
    if (msg.type === 'join' || msg.type === 'resume') {
      send(ws, { type: 'ack', reqId: msg.reqId, error: 'Already joined' })
      return
    }

    if (msg.type === 'sync') {
      // advanceTime above already applied (and broadcast) anything overdue.
      send(ws, { type: 'ack', reqId: msg.reqId })
      return
    }

    const roomBefore = this.room
    const error = await this.apply(toAction(msg, playerId))
    send(ws, error === undefined ? { type: 'ack', reqId: msg.reqId } : { type: 'ack', reqId: msg.reqId, error })
    if (msg.type === 'leave' && error === undefined) {
      // The seat is given up for good: forget the token and detach the socket before closing it,
      // so the close below does not count as a disconnect.
      delete this.tokens[playerId]
      await this.save()
      ws.serializeAttachment({ playerId: null } satisfies Attachment)
      closeQuietly(ws, CLOSE_NORMAL, 'Left the room')
    }
    if (this.room !== roomBefore) this.broadcast()
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws)
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws)
  }

  async alarm(): Promise<void> {
    if (this.room === null) {
      await this.ctx.storage.deleteAlarm()
      return
    }
    await this.advanceTime()
  }

  // ---------- message handlers ----------

  private async handleJoin(ws: WebSocket, msg: Extract<ClientMessage, { type: 'join' }>): Promise<void> {
    const playerId = crypto.randomUUID()
    const error = await this.apply({ type: 'join', playerId, name: msg.name }, () => {
      this.tokens[playerId] = randomToken()
    })
    if (error !== undefined) {
      // Not fatal: the client may retry with another name on the same socket.
      send(ws, { type: 'ack', reqId: msg.reqId, error })
      return
    }
    ws.serializeAttachment({ playerId } satisfies Attachment)
    send(ws, { type: 'joined', playerId, token: this.tokens[playerId] })
    send(ws, { type: 'ack', reqId: msg.reqId })
    this.broadcast()
  }

  private async handleResume(ws: WebSocket, msg: Extract<ClientMessage, { type: 'resume' }>): Promise<void> {
    const expected = Object.hasOwn(this.tokens, msg.playerId) ? this.tokens[msg.playerId] : null
    if (expected === null || !safeEqual(expected, msg.token)) {
      await this.fail(ws, INVALID_SESSION)
      return
    }
    const error = await this.apply({ type: 'reconnect', playerId: msg.playerId })
    if (error !== undefined) {
      await this.fail(ws, error)
      return
    }
    // Attach the new socket before closing the old ones, so their close is not a disconnect.
    ws.serializeAttachment({ playerId: msg.playerId } satisfies Attachment)
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws || attachmentOf(other).playerId !== msg.playerId) continue
      other.serializeAttachment({ playerId: null } satisfies Attachment)
      closeQuietly(other, CLOSE_REPLACED, 'Replaced by a newer connection')
    }
    send(ws, { type: 'ack', reqId: msg.reqId })
    this.broadcast()
  }

  private async onSocketGone(ws: WebSocket): Promise<void> {
    const playerId = attachmentOf(ws).playerId
    // Detach first so a close following an error is not handled twice.
    ws.serializeAttachment({ playerId: null } satisfies Attachment)
    closeQuietly(ws, CLOSE_NORMAL, 'Closed')
    if (playerId !== null) await this.dropPlayer(ws, playerId)
  }

  /** Marks the player disconnected unless another open socket still holds the seat. */
  private async dropPlayer(ws: WebSocket, playerId: string): Promise<void> {
    if (!this.isOpen()) return
    const stillConnected = this.ctx.getWebSockets().some(
      (other) => other !== ws && other.readyState === OPEN && attachmentOf(other).playerId === playerId,
    )
    if (stillConnected) return
    await this.advanceTime()
    if (!this.isOpen()) return
    await this.apply({ type: 'disconnect', playerId })
    this.broadcast()
  }

  // ---------- state ----------

  private makeCtx(): Ctx {
    return { now: Date.now(), rng: Math.random }
  }

  private isOpen(): boolean {
    return this.room !== null && !this.room.closed
  }

  /**
   * Runs one engine action. On success, `onSuccess` may update tokens, then the room is ticked,
   * stored and the alarm reset. Returns the engine's error, if any (state unchanged then).
   */
  private async apply(action: Action, onSuccess?: () => void): Promise<string | undefined> {
    if (this.room === null) return ROOM_NOT_FOUND
    const ctx = this.makeCtx()
    const result = step(this.room, action, ctx)
    if (result.error !== undefined) return result.error
    onSuccess?.()
    const before = this.room
    this.room = tick(result.room, ctx)
    // A no-op (e.g. 'next' outside the reveal) leaves the room untouched: nothing to store or announce.
    if (this.room !== before) await this.commit()
    return undefined
  }

  /**
   * Applies every time event due now. If anything changed it stores, reschedules and broadcasts
   * here, because callers may return without broadcasting (e.g. a rejected join) and the alarm that
   * would have announced these events has just been replaced.
   */
  private async advanceTime(): Promise<void> {
    if (this.room === null) return
    const before = this.room
    this.room = tick(before, this.makeCtx())
    if (this.room === before) {
      await this.scheduleAlarm()
      return
    }
    await this.commit()
    this.broadcast()
  }

  /**
   * After a restart (deploy, crash) every socket is gone and webSocketClose is not guaranteed to
   * run, so seats can still say connected. Disconnect each connected human seat that no listed
   * socket is attached to. After a normal hibernation wake the sockets are still listed: no-op.
   */
  private async dropGhostSeats(): Promise<void> {
    if (this.room === null || this.room.closed) return
    const attached = new Set<string>()
    for (const ws of this.ctx.getWebSockets()) {
      const id = attachmentOf(ws).playerId
      if (id !== null) attached.add(id)
    }
    const ghosts = ghostSeatIds(this.room, attached)
    if (ghosts.length === 0) return
    const ctx = this.makeCtx()
    let room = this.room
    for (const playerId of ghosts) room = step(room, { type: 'disconnect', playerId }, ctx).room
    this.room = tick(room, ctx)
    await this.commit()
    this.broadcast()
  }

  /** Stores the room, or shuts it down for good when it has closed. */
  private async commit(): Promise<void> {
    if (this.room?.closed) await this.shutdown()
    else await this.save()
  }

  private async save(): Promise<void> {
    if (this.room === null) return
    const room = this.room
    // Drop tokens of seats that no longer exist (removed in the lobby, or left).
    const live = new Set(room.seats.filter((s) => !s.isBot && !s.left).map((s) => s.id))
    this.tokens = Object.fromEntries(Object.entries(this.tokens).filter(([id]) => live.has(id)))
    await this.ctx.storage.put({ room, tokens: this.tokens })
    await this.scheduleAlarm()
  }

  /**
   * Keeps the alarm on the next engine event (nextDueAt, which includes the lobby countdown) or,
   * while the room is listed, on the next Directory refresh, whichever is first. Reports to the
   * Directory first, so every store and every alarm also refreshes the list.
   */
  private async scheduleAlarm(): Promise<void> {
    this.reportToDirectory()
    const room = this.room
    // A listed room refreshes DIRECTORY_REFRESH_MS after its last report (or after now, when the
    // last report failed and was forgotten, so it is retried).
    const listed = room !== null && !room.closed && roomSummary(room) !== null
    const refreshAt = listed ? (this.reported?.at ?? Date.now()) + DIRECTORY_REFRESH_MS : null
    const due = room === null ? null : earliest(nextDueAt(room), refreshAt)
    const current = await this.ctx.storage.getAlarm()
    if (due === current) return
    if (due === null) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(due)
  }

  /** Closed room: tell every socket, close it, and delete all stored state and the alarm. */
  private async shutdown(): Promise<void> {
    const code = this.room?.code
    for (const ws of this.ctx.getWebSockets()) {
      ws.serializeAttachment({ playerId: null } satisfies Attachment)
      send(ws, { type: 'error', message: ROOM_CLOSED })
      closeQuietly(ws, CLOSE_NORMAL, ROOM_CLOSED)
    }
    this.room = null
    this.tokens = {}
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    if (code !== undefined) this.sendToDirectory({ key: 'null', at: Date.now() }, (dir) => dir.remove(code))
  }

  // ---------- open-room list ----------

  /**
   * Tells the Directory about this room when its summary changed since the last report, or when a
   * listed room is due for a refresh (the Directory drops entries it has not heard about for a while).
   */
  private reportToDirectory(): void {
    const room = this.room
    if (room === null) return
    const summary = room.closed ? null : roomSummary(room)
    const key = summaryKey(summary)
    const now = Date.now()
    const last = this.reported
    if (last !== null && last.key === key && (summary === null || now - last.at < DIRECTORY_REFRESH_MS)) return
    const code = room.code
    this.sendToDirectory({ key, at: now }, (dir) => (summary === null ? dir.remove(code) : dir.upsert(summary)))
  }

  /**
   * Best effort and never awaited by game code: a Directory failure or slowness must not fail or
   * delay a game action. Calls run one after another so an upsert cannot overtake a later remove.
   */
  private sendToDirectory(next: { key: string; at: number }, call: (dir: DurableObjectStub<Directory>) => Promise<void>): void {
    this.reported = next
    const run = this.reportChain.then(async () => {
      try {
        await call(this.env.DIRECTORY.getByName('main'))
      } catch (err) {
        // Forget what we sent so the next check tries again.
        if (this.reported === next) this.reported = null
        console.warn('Directory report failed', err)
      }
    })
    this.reportChain = run
    this.ctx.waitUntil(run)
  }

  /** Sends every joined socket its own view. Never one shared view: that would leak moves. */
  private broadcast(): void {
    const room = this.room
    if (room === null || room.closed) return
    const serverNow = Date.now()
    for (const ws of this.ctx.getWebSockets()) {
      const playerId = attachmentOf(ws).playerId
      if (playerId === null || !room.seats.some((s) => s.id === playerId && !s.isBot)) continue
      send(ws, { type: 'state', state: viewFor(room, playerId), serverNow })
    }
  }

  /** Fatal error: send it, close the socket, and disconnect its player if it had one. */
  private async fail(ws: WebSocket, message: string): Promise<void> {
    const playerId = attachmentOf(ws).playerId
    ws.serializeAttachment({ playerId: null } satisfies Attachment)
    send(ws, { type: 'error', message })
    closeQuietly(ws, CLOSE_POLICY, message.slice(0, 100))
    if (playerId !== null) await this.dropPlayer(ws, playerId)
  }
}

function attachmentOf(ws: WebSocket): Attachment {
  const value: unknown = ws.deserializeAttachment()
  if (typeof value === 'object' && value !== null && 'playerId' in value && typeof value.playerId === 'string') {
    return { playerId: value.playerId }
  }
  return { playerId: null }
}

function send(ws: WebSocket, message: ServerMessage): void {
  try {
    ws.send(JSON.stringify(message))
  } catch {
    // The socket is already closing; its close handler takes care of the seat.
  }
}

function closeQuietly(ws: WebSocket, code: number, reason: string): void {
  try {
    ws.close(code, reason)
  } catch {
    // Already closed.
  }
}
