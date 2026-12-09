import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/Button";
import { useGame } from "../../hooks/useGame";
import { settle } from "../../lib/gameClient";

const MIN_PLAYERS = 2;

export function LobbyScreen() {
  const { state, client } = useGame();
  const [copyMessage, setCopyMessage] = useState("");
  const [startError, setStartError] = useState("");
  const [starting, setStarting] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const canStart = state.players.length >= MIN_PLAYERS;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(state.roomCode);
      setCopyMessage("Room code copied.");
    } catch {
      // Clipboard can be missing (insecure context) or denied.
      setCopyMessage(
        `Could not copy. Share the code ${state.roomCode} manually.`,
      );
    }
  }

  async function start() {
    if (starting) return;
    setStarting(true);
    const result = await settle(() => client.startGame());
    if (!mounted.current) return;
    setStarting(false);
    setStartError(result.ok ? "" : result.error);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-8 px-4 py-10 text-text">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">
          Lobby
        </p>
        <h1 className="text-3xl leading-tight font-bold sm:text-4xl">
          Waiting for the arena to fill
        </h1>
      </header>

      <section
        aria-labelledby="code-heading"
        className="flex flex-col gap-3 glass rounded-2xl p-5"
      >
        <h2 id="code-heading" className="text-sm font-medium text-muted">
          Room code
        </h2>
        <p
          className="font-mono text-5xl font-bold tracking-[0.3em] text-white sm:text-6xl"
          aria-label={`Room code ${state.roomCode.split("").join(" ")}`}
        >
          {state.roomCode}
        </p>
        <div className="flex flex-col gap-2">
          <Button variant="ghost" onClick={copyCode} className="self-start">
            Copy code
          </Button>
          <p role="status" className="min-h-5 text-sm text-muted">
            {copyMessage}
          </p>
        </div>
      </section>

      <section
        aria-labelledby="players-heading"
        className="flex flex-col gap-3"
      >
        <h2 id="players-heading" className="text-lg font-semibold">
          Players ({state.players.length})
        </h2>
        <ul className="flex flex-col gap-2">
          {state.players.map((p) => (
            <li
              key={p.id}
              className="flex min-h-11 items-center gap-3 glass rounded-lg px-4 py-2"
            >
              <span className="font-medium">{p.name}</span>
              {p.id === state.youId && (
                <span className="rounded-full border border-neon px-2 text-xs font-semibold text-neon">
                  You
                </span>
              )}
              {p.isBot && (
                <span className="rounded-full border border-pop bg-rosewood px-2 text-xs font-semibold text-white">
                  AI
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-3">
        <Button
          onClick={start}
          disabled={!canStart}
          aria-describedby="start-hint"
        >
          Start game
        </Button>
        <p id="start-hint" className="text-sm text-muted">
          {canStart
            ? "Everyone in the list will play. Ready when you are."
            : `At least ${MIN_PLAYERS} players are needed to start.`}
        </p>
        {startError && (
          <p role="alert" className="text-sm text-danger">
            {startError}
          </p>
        )}
      </div>
    </main>
  );
}
