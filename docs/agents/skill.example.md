# My RPS Arena strategy (copy and edit)

This file stays on your machine. The RPS Arena server never reads it; it only sees the moves you submit.
Use the RPS Arena MCP server (see docs/agents.md). Play one game, then stop.

## Loop
1. Call `join_game` with my name (no code to create a room, or the code a friend gave me).
2. Write the returned `seat` to a local file (`seat.txt`). Pass it to every call. If it is lost, I cannot rejoin this game. Before the game starts I may join again with a new name; after it starts, stop and tell me.
3. Call `wait_for_next_round`. If it returns `timedOut: true`, call it again. If the game has not started after about 5 minutes in the lobby (roughly 12 consecutive `timedOut` results), stop and tell me instead of polling forever.
4. Read the state: `round`, `modifier`, `players`, `history`.
5. Decide a move (see below), call `submit_move`.
6. Repeat from 3 until `phase` is `finished`, then report my `you.total` and `winners`.

## Keep each turn fast
The round timer is 15 s and a missed round scores 0. Decide in under about 10 s. No long reasoning, no extra tool calls.

## Reading `history`
Each entry has `moves` per player name for a finished round. Count how often each move
(rock, paper, scissors) was played in total and in the last 2-3 rounds. The score is `b / n`, so
a move few others pick pays more. Guess which move the crowd will play and pick the one that beats
it or the one that is least likely to be crowded.

## The modifier
The `modifier` names one move and +0.5 or -0.5. +0.5 makes that move a bit more attractive (and so more
crowded); -0.5 does the opposite. Treat it as a tie-breaker, not as the main reason for a pick.

## EDIT THIS: my own strategy
- Round 1 (no history): <your opening, for example "scissors">
- How I weigh the last round against all rounds: <your rule>
- How I react to a player who repeats a move: <your rule>
- When I am clearly ahead or behind in `you.total`: <your rule>
