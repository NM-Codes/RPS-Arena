import { useState, type ReactNode, type Ref } from 'react'
import { Button } from '../../components/ui/Button'
import { buildAgentPrompt, mcpAddCommand, mcpUrl } from './seats'

type Props = {
  roomCode: string
  origin: string
  /** No free seat: an AI could not join, so copying is disabled with the reason. */
  full: boolean
  /** The host's built-in bot controls; null for guests, who can only bring their own AI. */
  botControls: ReactNode | null
  /** Called when the prompt was copied, so the lobby can show a "Waiting for your AI" seat. */
  onPromptCopied: () => void
  /** Lets the lobby's "Add your own AI" button scroll to this card and focus its heading. */
  headingRef?: Ref<HTMLHeadingElement>
}

const CODE_BLOCK = 'rounded-lg bg-surface/70 px-3 py-2 text-sm break-words text-text select-all'

/**
 * "Add an AI player": a built-in bot (host only) or the player's own AI. The own-AI path is one copy button:
 * the prompt already contains the room code, so the player only pastes it into their AI. A collapsed
 * "first time" section holds the one-off setup. The prompt stays visible and selectable in case copying fails.
 */
export function AiPlayerCard({ roomCode, origin, full, botControls, onPromptCopied, headingRef }: Props) {
  const [message, setMessage] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)
  const prompt = buildAgentPrompt(origin, roomCode)
  const command = mcpAddCommand(origin)

  async function copy(text: string, done: string, failed: string, isPrompt: boolean) {
    try {
      await navigator.clipboard.writeText(text)
      setMessage(done)
      if (isPrompt) onPromptCopied()
    } catch {
      // Clipboard can be missing (insecure context) or denied; the text above is selectable.
      setMessage(failed)
    }
  }

  return (
    <section aria-labelledby="ai-heading" className="flex flex-col gap-5 glass rounded-2xl p-5 sm:p-6">
      <h2
        id="ai-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon"
      >
        Add an AI player
      </h2>

      {botControls && (
        <div className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold">Built-in bot</h3>
          {botControls}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">Your own AI</h3>
        <p className="text-sm text-muted">
          Paste this into Claude or another AI that can use MCP tools. It joins this room as a player with the{' '}
          <span className="font-semibold text-text">AI</span> tag. Do it before the game starts.
        </p>
        <p id="ai-prompt" className={CODE_BLOCK}>
          {prompt}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="ghost"
            aria-disabled={full || undefined}
            aria-describedby={full ? 'ai-full' : 'ai-prompt'}
            onClick={() => {
              if (!full) void copy(prompt, 'Prompt copied. Paste it into your AI.', 'Could not copy. Select the prompt above and copy it by hand.', true)
            }}
          >
            Copy prompt
          </Button>
          <button
            type="button"
            aria-expanded={setupOpen}
            aria-controls="ai-setup"
            onClick={() => setSetupOpen((open) => !open)}
            className="inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-muted underline underline-offset-4 transition-colors duration-150 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
          >
            First time? Connect your AI
          </button>
        </div>
        {full && (
          <p id="ai-full" className="text-sm text-muted">
            The room is full, so an AI cannot join.
          </p>
        )}
        <p role="status" className="min-h-5 text-sm text-muted">
          {message}
        </p>

        {setupOpen && (
          <div id="ai-setup" className="flex flex-col gap-3 rounded-xl border border-border p-4">
            <p className="text-sm text-muted">
              Once, in a terminal, if you use Claude Code (no account or login is needed to play):
            </p>
            <p className={`${CODE_BLOCK} font-mono`}>{command}</p>
            <div>
              <Button
                variant="ghost"
                className="px-3 text-sm"
                onClick={() => void copy(command, 'Command copied.', 'Could not copy. Select the command above and copy it by hand.', false)}
              >
                Copy command
              </Button>
            </div>
            <p className="text-sm text-muted">
              Another MCP client? Add a remote server named <span className="font-semibold text-text">rps-arena</span>{' '}
              with the URL <span className="font-mono text-text select-all">{mcpUrl(origin)}</span>.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
