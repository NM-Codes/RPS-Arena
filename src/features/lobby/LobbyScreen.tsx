import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Button } from "../../components/ui/Button";
import { PageShell } from "../../components/ui/PageShell";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";
import { useGame } from "../../hooks/useGame";
import { settle, type ClientResult } from "../../lib/gameClient";
import { MAX_PLAYERS, MIN_PLAYERS } from "../../shared/constants";
import { leaveAndFocusHome } from "../../app/leave";
import { LobbyCountdown } from "./LobbyCountdown";
import { SeatTag } from "./SeatTag";
import { buildInviteUrl, buildSeatSlots, buildShareText, idleStatus, presenceText, seatSummary } from "./seats";
import { AiPlayerCard } from "./AiPlayerCard";
import { addedAgent, addedPlayer, canAddAgent, canAddBot, canStart as canStartGame, isHost, nextRemoveIndex } from "./rules";

export function LobbyScreen() {
  const { state, client } = useGame();
  const [copyMessage, setCopyMessage] = useState("");
  // Errors remember which host they belong to, so a host change hides them.
  const [startErr, setStartErr] = useState({ message: "", hostId: "" });
  const [botErr, setBotErr] = useState({ message: "", hostId: "" });
  const [starting, setStarting] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [botMessage, setBotMessage] = useState("");
  // Set when the player copied the AI prompt (re-set on every copy): the ids present then, so the next AI agent to join is noticed.
  const [aiWait, setAiWait] = useState<{ ids: Set<string> } | null>(null);
  const mounted = useRef(true);
  const playersHeadingRef = useRef<HTMLHeadingElement>(null);
  const addBotRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const aiHeadingRef = useRef<HTMLHeadingElement>(null);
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
    const removeButtons = (except: string) =>
      Array.from(
        listRef.current?.querySelectorAll<HTMLButtonElement>("[data-remove-bot]") ?? [],
      ).filter((b) => b.dataset.removeBot !== except);
    if (it.kind === "remove") {
      if (state.players.some((p) => p.id === it.id)) return;
      intent.current = null;
      const buttons = removeButtons(it.id);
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

  const reduceMotion = usePrefersReducedMotion();
  const seatsFilled = state.players.filter((p) => !p.left).length;
  const slots = buildSeatSlots(state.players, MAX_PLAYERS);
  const host = isHost(state);
  const canStart = canStartGame(state.players);
  const addBotAllowed = canAddBot(state.players);
  // Derived, not stored: an AI agent that joined after the prompt was copied ends the wait and is announced.
  const joinedAgent = aiWait ? addedAgent(aiWait.ids, state.players) : undefined;
  const waitingForAi = aiWait !== null && !joinedAgent;
  const firstOpenKey = slots.find((s) => s.kind === "open")?.key;

  const inviteUrl = buildInviteUrl(window.location.origin, state.roomCode);
  const canShare = typeof navigator.share === "function";

  // The card sits below the seats, out of sight on a normal screen: this button, in the Invite row, takes you to it.
  function goToAiCard() {
    const heading = aiHeadingRef.current;
    if (!heading) return;
    heading.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    heading.focus({ preventScroll: true });
  }

  async function copy(text: string, done: string, fallback: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage(done);
    } catch {
      // Clipboard can be missing (insecure context) or denied.
      setCopyMessage(fallback);
    }
  }

  function copyCode() {
    void copy(
      state.roomCode,
      "Room code copied.",
      `Could not copy. Share the code ${state.roomCode} manually.`,
    );
  }

  function copyInvite() {
    void copy(inviteUrl, "Invite link copied.", `Could not copy. Share this link manually: ${inviteUrl}`);
  }

  async function share() {
    try {
      await navigator.share({
        title: state.roomName || "RPS Arena",
        text: buildShareText(state.roomName, state.roomCode),
        url: inviteUrl,
      });
    } catch (e) {
      // Closing the share sheet is not an error.
      if (e instanceof DOMException && e.name === "AbortError") return;
      setCopyMessage(`Could not open sharing. Share this link manually: ${inviteUrl}`);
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

  const botControls = host ? (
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
    </>
  ) : null;

  const seatMotion = reduceMotion
    ? { initial: false as const, exit: { opacity: 0, transition: { duration: 0 } } }
    : {
        layout: true,
        initial: { opacity: 0, scale: 0.9 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.9 },
        transition: { duration: 0.22, ease: "easeOut" as const },
      };
  const badge = "shrink-0 rounded-full border px-2 text-xs font-semibold whitespace-nowrap";

  return (
    <PageShell title={state.roomName || "Waiting for the arena to fill"} eyebrow="Lobby" width="xl">
      <LobbyCountdown
        startsAt={state.lobbyStartsAt}
        idleLabel={idleStatus(seatsFilled, host)}
      />

      <section aria-labelledby="code-heading" className="flex flex-col gap-4 glass rounded-2xl p-5 sm:p-6">
        <h2 id="code-heading" className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">
          Invite players
        </h2>
        <p
          className="font-mono text-5xl font-bold tracking-[0.25em] break-all text-white sm:text-7xl"
          aria-label={`Room code ${state.roomCode.split("").join(" ")}`}
        >
          {state.roomCode}
        </p>
        <p className="text-sm break-all text-muted">
          Invite link: <span className="text-text select-all">{inviteUrl}</span>
        </p>
        <div className="flex flex-wrap gap-3">
          <Button variant="ghost" onClick={copyCode}>
            Copy code
          </Button>
          <Button variant="ghost" onClick={copyInvite}>
            Copy invite link
          </Button>
          {canShare && (
            <Button variant="ghost" onClick={() => void share()}>
              Share
            </Button>
          )}
          <Button variant="ghost" onClick={goToAiCard}>
            Add your own AI
          </Button>
        </div>
        <p role="status" className="min-h-5 text-sm text-muted">
          {copyMessage}
        </p>
      </section>

      <section aria-labelledby="players-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2
            id="players-heading"
            ref={playersHeadingRef}
            tabIndex={-1}
            className="text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon"
          >
            Players
          </h2>
          <p className="text-sm text-muted">{seatSummary(state.players.length, MAX_PLAYERS)}</p>
        </div>
        <ul ref={listRef} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <AnimatePresence mode="popLayout" initial={false}>
            {slots.map((slot) => {
              if (slot.kind === "open") {
                return (
                  <motion.li
                    key={slot.key}
                    {...seatMotion}
                    className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neon/45 bg-neon/5 p-3 text-center"
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-8 items-center justify-center rounded-full border border-neon/60 text-lg leading-none text-neon motion-safe:animate-pulse"
                    >
                      +
                    </span>
                    <span className="text-sm text-muted">
                      {waitingForAi && slot.key === firstOpenKey ? "Waiting for your AI…" : "Open seat"}
                    </span>
                  </motion.li>
                );
              }
              const p = slot.player;
              const presence = presenceText(p);
              const botIndex = state.players.filter((q) => q.isBot).findIndex((q) => q.id === p.id);
              return (
                <motion.li
                  key={slot.key}
                  {...seatMotion}
                  className="flex min-h-28 flex-col gap-2 glass rounded-2xl p-3"
                >
                  <span className="min-w-0 font-medium break-words text-text">{p.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {p.id === state.hostId && (
                      <span className={`${badge} border-muted text-text`}>Host</span>
                    )}
                    {p.id === state.youId && (
                      <span className={`${badge} border-neon text-neon`}>You</span>
                    )}
                    <SeatTag player={p} />
                    {presence && <span className="text-sm whitespace-nowrap text-muted">{presence}</span>}
                  </span>
                  {host && p.isBot && (
                    <Button
                      variant="ghost"
                      className="mt-auto px-3 text-sm"
                      data-remove-bot={p.id}
                      aria-disabled={botBusy || undefined}
                      aria-label={`Remove ${p.name}`}
                      onClick={() => removeBot(p.id, p.name, botIndex)}
                    >
                      Remove
                    </Button>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      </section>

      <div className="flex flex-col gap-4">
        <p role="status" className="sr-only">
          {botMessage || (joinedAgent ? `${joinedAgent.name} joined as an AI player` : "")}
        </p>
        {host ? (
          <>
            <div className="flex flex-col gap-2">
              <Button
                size="lg"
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
            </div>
          </>
        ) : (
          <p className="glass rounded-2xl px-5 py-3 text-muted">Waiting for the host to start</p>
        )}
        <AiPlayerCard
          roomCode={state.roomCode}
          origin={window.location.origin}
          full={!canAddAgent(state.players)}
          botControls={botControls}
          headingRef={aiHeadingRef}
          onPromptCopied={() => setAiWait({ ids: new Set(state.players.map((p) => p.id)) })}
        />
        <Button variant="ghost" onClick={() => leaveAndFocusHome(client)}>
          Leave
        </Button>
      </div>
    </PageShell>
  );
}
