import { useState } from "react";
import { Button } from "../../components/ui/Button";
import type { RoomSummary } from "../../types/game";
import { roomCountMessage } from "./createForm";

type Props = {
  rooms: RoomSummary[];
  loaded: boolean;
  /** Disables the Join buttons while a join or create is running. */
  busy: boolean;
  onJoin: (code: string) => void;
  /** Error from joining a listed room (full, started, gone). The list itself updates live. */
  error: string;
};

/**
 * Live list of joinable rooms. The list is advisory: the room decides on the join.
 * Only the number of rooms is announced (politely), not every player-count change.
 */
export function OpenRooms({ rooms, loaded, busy, onJoin, error }: Props) {
  const [copyMessage, setCopyMessage] = useState("");

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopyMessage(`Room code ${code} copied.`);
    } catch {
      // Clipboard can be missing (insecure context) or denied.
      setCopyMessage(`Could not copy. The code is ${code}.`);
    }
  }

  return (
    <section
      aria-labelledby="open-rooms-heading"
      className="flex flex-col gap-4 border-t border-muted/20 pt-8"
    >
      <h2 id="open-rooms-heading" className="text-lg font-semibold">
        Open rooms
      </h2>
      <p role="status" className="sr-only">
        {loaded ? roomCountMessage(rooms.length) : ""}
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!loaded ? (
        <p className="text-muted">Looking for rooms…</p>
      ) : rooms.length === 0 ? (
        <p className="glass rounded-lg px-4 py-3 text-muted">
          No open rooms right now. Create one and share the code.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rooms.map((listed) => {
            const room = {
              ...listed,
              name: listed.name.trim() || "Unnamed room",
            };
            return (
              <li
                key={room.code}
                className="flex flex-col gap-3 glass rounded-xl p-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 font-medium break-words">
                    {room.name}
                  </span>
                  <span className="text-sm whitespace-nowrap text-muted">
                    {room.players}/{room.maxPlayers} players
                  </span>
                </div>
                <p className="font-mono text-3xl font-bold tracking-[0.3em] text-white">
                  <span className="sr-only">Room code </span>
                  {room.code}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    className="px-4 text-sm"
                    aria-label={`Copy code ${room.code} for ${room.name}`}
                    onClick={() => void copy(room.code)}
                  >
                    Copy code
                  </Button>
                  <Button
                    variant="ghost"
                    className="px-4 text-sm"
                    aria-label={`Join ${room.name}`}
                    disabled={busy}
                    onClick={() => onJoin(room.code)}
                  >
                    Join
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p role="status" className="min-h-5 text-sm text-muted">
        {copyMessage}
      </p>
    </section>
  );
}
