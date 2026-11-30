import type { RealtimeChannel, SupabaseClient, User } from "@supabase/supabase-js";

export interface RacePlayer {
  userId: string;
  displayName: string;
}

export interface RaceSnapshot extends RacePlayer {
  score: number;
  isDead: boolean;
  hasStarted: boolean;
  birdY: number;
  updatedAt: number;
}

export interface RaceHandlers {
  onPlayers: (players: RacePlayer[]) => void;
  onSnapshot: (snapshot: RaceSnapshot) => void;
  onStart: (startedAt: number) => void;
  onStatus: (status: "connecting" | "connected" | "closed") => void;
  onError: (message: string) => void;
}

export function createRaceCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function normalizeRaceCode(value: string): string | null {
  const trimmed = value.trim();
  const directCode = trimmed.match(/^[a-f0-9]{32}$/i)?.[0];
  const urlCode = trimmed.match(/[?&]race=([a-f0-9]{32})(?:&|$)/i)?.[1];
  const code = (directCode ?? urlCode)?.toLowerCase();
  return code && /^[a-f0-9]{32}$/.test(code) ? code : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRaceSnapshot(value: unknown): value is RaceSnapshot {
  return (
    isRecord(value) &&
    typeof value.userId === "string" &&
    typeof value.displayName === "string" &&
    value.displayName.length <= 32 &&
    typeof value.score === "number" &&
    Number.isInteger(value.score) &&
    value.score >= 0 &&
    value.score <= 100_000 &&
    typeof value.isDead === "boolean" &&
    typeof value.hasStarted === "boolean" &&
    typeof value.birdY === "number" &&
    Number.isFinite(value.birdY) &&
    value.birdY >= -1000 &&
    value.birdY <= 1000 &&
    typeof value.updatedAt === "number" &&
    Number.isFinite(value.updatedAt)
  );
}

export function connectToRace(
  client: SupabaseClient,
  roomCode: string,
  user: User,
  displayName: string,
  handlers: RaceHandlers,
): RealtimeChannel {
  const channel = client.channel(`flappy-race:${roomCode}`, {
    config: {
      broadcast: { self: false },
      presence: { key: user.id },
      private: true,
    },
  });

  channel
    .on("presence", { event: "sync" }, () => {
      const entries = Object.values(channel.presenceState<RacePlayer>()).flat();
      const playersById = new Map<string, RacePlayer>();

      for (const entry of entries) {
        if (typeof entry.userId === "string" && typeof entry.displayName === "string") {
          playersById.set(entry.userId, entry);
        }
      }

      handlers.onPlayers(Array.from(playersById.values()));
    })
    .on("broadcast", { event: "race-state" }, ({ payload }) => {
      if (isRaceSnapshot(payload)) handlers.onSnapshot(payload);
    })
    .on("broadcast", { event: "race-start" }, ({ payload }) => {
      if (
        isRecord(payload) &&
        typeof payload.startedAt === "number" &&
        Number.isFinite(payload.startedAt)
      ) {
        handlers.onStart(payload.startedAt);
      }
    })
    .subscribe((status, error) => {
      if (status === "SUBSCRIBED") {
        handlers.onStatus("connected");
        void channel.track({ userId: user.id, displayName }).then(
          (trackStatus) => {
            if (trackStatus !== "ok") {
              handlers.onError(`Could not publish room presence (${trackStatus}).`);
            }
          },
          (trackError: unknown) => {
            handlers.onError(
              `Could not publish room presence: ${trackError instanceof Error ? trackError.message : String(trackError)}`,
            );
          },
        );
      } else if (status === "CLOSED") {
        handlers.onStatus("closed");
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        handlers.onStatus("connecting");
        handlers.onError(error?.message ?? `Realtime channel ${status.toLowerCase()}.`);
      }
    });

  return channel;
}

export async function broadcastRaceStart(
  channel: RealtimeChannel,
  startedAt: number,
): Promise<void> {
  const status = await channel.send({
    type: "broadcast",
    event: "race-start",
    payload: { startedAt },
  });

  if (status !== "ok") throw new Error(`Could not start race (${status}).`);
}

export async function broadcastRaceSnapshot(
  channel: RealtimeChannel,
  snapshot: RaceSnapshot,
): Promise<void> {
  const status = await channel.send({
    type: "broadcast",
    event: "race-state",
    payload: snapshot,
  });

  if (status !== "ok") throw new Error(`Could not sync race state (${status}).`);
}
