// The MCP server: four tools that let an AI agent play as a full player. Logic lives in agentTools.ts.
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { NAME_MAX } from '../src/shared/constants'
import { getState, joinGame, submitMove, waitForNextRound } from './agentTools'
import type { AgentDeps } from './agentTools'

const seatSchema = z
  .string()
  .max(200)
  .describe('Your seat handle, exactly as join_game returned it. Keep it and pass it to every call.')

const TIMING =
  'The round timer is 15 s, so act fast. wait_for_next_round returns when it is your turn or the game ends; it may return timedOut: true after about 25 s, then just call it again.'

export function createAgentServer(deps: AgentDeps): McpServer {
  const server = new McpServer({ name: 'rps-arena', version: '0.0.0' })

  server.registerTool(
    'join_game',
    {
      description:
        'Join a Rock Paper Scissors Arena game as a player. Without a code it creates a NEW room and joins it (share the returned code so others can join); with a code it joins that room. ' +
        'Returns { seat, code, rules, state }. KEEP the seat handle and pass it to every other call; a lost handle cannot be recovered. ' +
        TIMING +
        ' The server never reads your skill file; everything you need is in the rules this call returns.',
      inputSchema: z.object({
        name: z.string().max(NAME_MAX).describe(`Your player name, at most ${NAME_MAX} characters.`),
        code: z.string().max(8).optional().describe('4-character room code to join. Omit to create a new room.'),
      }),
    },
    (args) => joinGame(deps, args),
  )

  server.registerTool(
    'get_state',
    {
      description: `Show the current game: phase, round, timer, players (name and kind only), history and winners. Pass your seat handle. ${TIMING}`,
      inputSchema: z.object({ seat: seatSchema }),
    },
    (args) => getState(deps, args),
  )

  server.registerTool(
    'submit_move',
    {
      description: `Lock in your move for this round: rock, paper or scissors. Pass your seat handle. Only works while the round is open and you have not locked yet. ${TIMING}`,
      inputSchema: z.object({
        seat: seatSchema,
        move: z.enum(['rock', 'paper', 'scissors']),
      }),
    },
    (args) => submitMove(deps, args),
  )

  server.registerTool(
    'wait_for_next_round',
    {
      description: `Block until you can act (a new round to pick a move in) or the game ends, then return the state. Pass your seat handle. ${TIMING}`,
      inputSchema: z.object({ seat: seatSchema }),
    },
    (args) => waitForNextRound(deps, args),
  )

  return server
}
