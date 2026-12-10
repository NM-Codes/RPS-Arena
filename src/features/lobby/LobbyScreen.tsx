import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/Button";
import { useGame } from "../../hooks/useGame";
import { settle, type ClientResult } from "../../lib/gameClient";
import { MAX_PLAYERS, MIN_PLAYERS } from "../../shared/constants";
import { leaveAndFocusHome } from "../../app/leave";
import { LobbyCountdown } from "./LobbyCountdown";
import { addedPlayer, canAddBot, canStart as canStartGame, isHost, nextRemoveIndex } from "./rules";

export function LobbyScreen() {
  const { state, client } = useGame();
  const [copyMessage, setCopyMessage] = useState("");
  // Errors remember which host they belong to, so a host change hides them.
  const [startErr, setStartErr] = useState({ message: "", hostId: "" });
  const [botErr, setBotErr] = useState({ message: "", hostId: "" });
  const [starting, setStarting] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [botMessage, setBotMessage] = useState("");
  const mounted = useRef(true);
  const playersHeadingRef = useRef<HTMLHeadingElement>(null);
  const addBotRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // What to do with focus once the state that follows an add/remove arrives.
  const intent = useRef<
    | { kind: "remove"; id: string; name: string; index: number }
    | { kind: "add"; prevIds: Set<string> }
    | null
  >(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const startError = startErr.hostId === state.hostId ? startErr.message : "";
  const botError = botErr.hostId === state.hostId ? botErr.message : "";

  // Runs when the player list changes: the removed row is gone or the new bot is in.
  useEffect(() => {
    const it = intent.current;
    if (!it) return;
    const removeButtons = () =>
      Array.from(
        listRef.current?.querySelectorAll<HTMLButtonElement>("[data-remove-bot]") ?? [],
      );
    if (it.kind === "remove") {
      if (state.players.some((p) => p.id === it.id)) return;
      intent.current = null;
      const buttons = removeButtons();
      const next = nextRemoveIndex(buttons.length, it.index);
      (next !== null ? buttons[next] : addBotRef.current ?? playersHeadingRef.current)?.focus();
      setBotMessage(`Removed ${it.name}`);
    } else {
      const added = addedPlayer(it.prevIds, state.players);
      if (!added) return;
      intent.current = null;
      setBotMessage(`Added ${added.name}`);
      // Add bot stays focusable (aria-disabled) at the cap, so focus can stay on it.
    }
  }, [state.players]);

  const host = isHost(state);
  const canStart = canStartGame(state.players);
  const addBotAllowed = canAddBot(state.players);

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
    if (starting || !canStart) return;
    setStartErr({ message: "", hostId: state.hostId });
    setStarting(true);
    const result = await settle(() => client.startGame());
    if (!mounted.current) return;
    setStarting(false);
    setStartErr({ message: result.ok ? "" : result.error, hostId: state.hostId });
  }

  async function botAction(
    call: () => Promise<ClientResult>,
    next: NonNullable<typeof intent.current>,
  ) {
    if (botBusy) return;
    setBotErr({ message: "", hostId: state.hostId });
    setBotMessage("");
    setBotBusy(true);
    intent.current = next;
    const result = await settle(call);
    if (!mounted.current) return;
    setBotBusy(false);
    if (!result.ok) {
      intent.current = null;
      setBotErr({ message: result.error, hostId: state.hostId });
    }
  }

  function addBot() {
    if (!addBotAllowed) return;
    void botAction(() => client.addBot(), {
      kind: "add",
      prevIds: new Set(state.players.map((p) => p.id)),
    });
  }

  function removeBot(id: string, name: string, index: number) {
    void botAction(() => client.removeBot(id), { kind: "remove", id, name, index });
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-8 px-4 py-10 text-text">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">
          Lobby
        </p>
        <h1 className="text-3xl leading-tight font-bold break-words sm:text-4xl">
          {state.roomName || "Waiting for the arena to fill"}
        </h1>
      </header>

      <LobbyCountdown
        startsAt={state.lobbyStartsAt}
        seats={state.players.filter((p) => !p.left).length}
      />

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
        <h2
          id="players-heading"
          ref={playersHeadingRef}
          tabIndex={-1}
          className="text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon"
        >
          Players ({state.players.length})
        </h2>
        <ul ref={listRef} className="flex flex-col gap-2">
          {state.players.map((p) => {
            const botIndex = state.players.filter((q) => q.isBot).findIndex((q) => q.id === p.id);
            return (
            <li
              key={p.id}
              className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 glass rounded-lg px-4 py-2"
            >
              <span className="min-w-0 font-medium break-words">{p.name}</span>
              {p.id === state.hostId && (
                <span className="rounded-full border border-muted px-2 text-xs whitespace-nowrap shrink-0 font-semibold text-text">
                  Host
                </span>
              )}
              {p.id === state.youId && (
                <span className="rounded-full border border-neon px-2 text-xs whitespace-nowrap shrink-0 font-semibold text-neon">
                  You
                </span>
              )}
              {p.isBot && (
                <span className="rounded-full border border-pop bg-rosewood px-2 text-xs whitespace-nowrap shrink-0 font-semibold text-white">
                  AI
                </span>
              )}
              {!p.connected && (
                <span className="text-sm whitespace-nowrap text-muted">Disconnected</span>
              )}
              {host && p.isBot && (
                <Button
                  variant="ghost"
                  className="ml-auto px-3 text-sm"
                  data-remove-bot=""
                  aria-disabled={botBusy || undefined}
                  aria-label={`Remove ${p.name}`}
                  onClick={() => removeBot(p.id, p.name, botIndex)}
                >
                  Remove
                </Button>
              )}
            </li>
            );
          })}
        </ul>
      </section>

      <div className="flex flex-col gap-3">
        <p role="status" className="sr-only">
          {botMessage}
        </p>
        {host ? (
          <>
            <Button
              variant="ghost"
              ref={addBotRef}
              onClick={addBot}
              aria-disabled={!addBotAllowed || botBusy || undefined}
              aria-describedby="bot-hint"
            >
              Add bot
            </Button>
            <p id="bot-hint" className="text-sm text-muted">
              {state.players.length >= MAX_PLAYERS
                ? `The room is full (${MAX_PLAYERS} players).`
                : addBotAllowed
                  ? "Bots count as players and pick on their own."
                  : "No more bot names are available."}
            </p>
            {botError && (
              <p role="alert" className="text-sm text-danger">
                {botError}
              </p>
            )}
            <Button
              onClick={start}
              aria-disabled={!canStart || starting || undefined}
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
          </>
        ) : (
          <p className="glass rounded-lg px-4 py-3 text-muted">
            Waiting for the host to start
          </p>
        )}
        <Button variant="ghost" onClick={() => leaveAndFocusHome(client)}>
          Leave
        </Button>
      </div>
    </main>
  );
}
