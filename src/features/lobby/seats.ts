import { MIN_PLAYERS } from '../../shared/constants'
import type { PlayerView } from '../../types/game'
import { presenceLabel } from '../../lib/presence'

export type SeatSlot =
  | { kind: 'filled'; key: string; player: PlayerView; index: number }
  | { kind: 'open'; key: string }

/** Exactly `max` slots: every player first (in join order), then open seats. Never more than `max`. */
export function buildSeatSlots(players: readonly PlayerView[], max: number): SeatSlot[] {
  const filled = players.slice(0, max)
  const slots: SeatSlot[] = filled.map((player, index) => ({ kind: 'filled', key: player.id, player, index }))
  // Open keys count open seats from 0, so when someone joins the last open seat is the one that goes away.
  for (let i = 0; i < max - filled.length; i++) slots.push({ kind: 'open', key: `open-${i}` })
  return slots
}

export function seatSummary(filled: number, max: number): string {
  const f = Math.min(filled, max)
  return `${f} of ${max} seats filled · ${max - f} open`
}

/** Link that opens the Join page with the code filled in. */
export function buildInviteUrl(origin: string, code: string): string {
  return `${origin}/?room=${encodeURIComponent(code)}`
}

export function buildShareText(roomName: string, code: string): string {
  const name = roomName.trim()
  return name ? `Join my Rock Paper Scissors room "${name}". Code: ${code}` : `Join my Rock Paper Scissors room. Code: ${code}`
}

/** Header status line while no countdown is running. */
export function idleStatus(seats: number, host: boolean): string {
  if (seats < MIN_PLAYERS) return 'Waiting for players'
  return host ? 'Ready when you are' : 'Waiting for the host to start'
}

/**
 * Tag for a non-human seat. The visible text differs ("Bot" = built in, "AI" = an outside agent) so colour is
 * never the only cue; the hidden suffix spells "AI" out as "AI agent". Null for humans.
 */
export function aiMarker(p: Pick<PlayerView, 'isBot' | 'isAgent'>): { kind: 'bot' | 'agent'; label: string; srText: string } | null {
  if (p.isAgent) return { kind: 'agent', label: 'AI', srText: ' agent' }
  if (p.isBot) return { kind: 'bot', label: 'Bot', srText: '' }
  return null
}

export function presenceText(p: Pick<PlayerView, 'connected' | 'left'>): string | null {
  const label = presenceLabel(p)
  if (label === 'left') return 'Left'
  if (label === 'away') return 'Disconnected'
  return null
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1']
const LOCAL_WORKER_PORT = '8787'

/**
 * The MCP endpoint for this page's origin. In local development the page is served by Vite (which only proxies
 * /api and /ws), while /mcp lives on the Worker, so a localhost origin points at the Worker's port instead.
 */
export function mcpUrl(origin: string): string {
  const url = new URL(origin)
  if (LOCAL_HOSTS.includes(url.hostname)) url.port = LOCAL_WORKER_PORT
  return `${url.origin}/mcp`
}

/** Claude Code command that connects an AI to the game's MCP server (the first-time setup step). */
export function mcpAddCommand(origin: string): string {
  return `claude mcp add --transport http rps-arena ${mcpUrl(origin)}`
}

/** What the player pastes into their own AI so it joins this room as a player. */
export function buildAgentPrompt(origin: string, code: string): string {
  return (
    `Play Rock Paper Scissors in RPS Arena room ${code}. ` +
    `Use the rps-arena MCP tools (server: ${mcpUrl(origin)}): call join_game with code "${code}" and a short name, ` +
    `then repeat wait_for_next_round and submit_move until the game is finished. ` +
    `Each round lasts 15 seconds, so answer quickly. ` +
    `If you do not have these tools, tell me instead of guessing.`
  )
}
