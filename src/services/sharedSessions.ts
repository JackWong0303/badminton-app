import type { ScheduledMatch } from "../domain/badminton";
import { supabase } from "../utils/supabase";

export interface CreateSharedSessionInput {
  players: string[];
  schedule: ScheduledMatch[];
}

export interface CreateSharedSessionResult {
  token: string;
  expiresAt: string;
  shareUrl: string;
}

export interface SharedSessionSnapshot {
  token: string;
  players: string[];
  schedule: ScheduledMatch[];
  playedMatchKeys: string[];
  expiresAt: string;
}

export interface SetSharedMatchPlayedInput {
  token: string;
  matchKey: string;
  played: boolean;
}

export interface SetSharedMatchPlayedResult {
  playedMatchKeys: string[];
}

export interface SharedSessionSubscription {
  unsubscribe: () => void;
}

interface EdgeFunctionResponse<T> {
  data: T | null;
  error: { message?: string } | Error | null;
}

interface BroadcastChannel {
  on: (
    type: "broadcast",
    filter: { event: string },
    callback: () => void
  ) => BroadcastChannel;
  send: (payload: {
    type: "broadcast";
    event: string;
    payload: Record<string, never>;
  }) => Promise<unknown>;
  subscribe: (callback?: (status: string, error?: unknown) => void) => unknown;
}

export interface SharedSessionRealtimeClient {
  functions: {
    invoke: <T>(
      name: string,
      options: { body: Record<string, unknown> }
    ) => Promise<EdgeFunctionResponse<T>>;
  };
  channel: (topic: string, options?: Record<string, unknown>) => BroadcastChannel;
  removeChannel: (channel: BroadcastChannel) => unknown;
}

interface SharedSessionApiOptions {
  client: SharedSessionRealtimeClient | null;
  getShareOrigin: () => string;
}

const FUNCTION_NAME = "shared-session";
const BROADCAST_EVENT = "match-state-changed";

export function createSharedSessionApi({ client, getShareOrigin }: SharedSessionApiOptions) {
  async function invoke<T>(body: Record<string, unknown>): Promise<T> {
    if (!client) {
      throw new Error("Supabase is not configured.");
    }

    const { data, error } = await client.functions.invoke<T>(FUNCTION_NAME, { body });

    if (error) {
      throw new Error(
        "message" in error && error.message ? error.message : "Supabase request failed."
      );
    }

    if (!data) {
      throw new Error("Supabase response was empty.");
    }

    return data;
  }

  return {
    createSession(input: CreateSharedSessionInput): Promise<CreateSharedSessionResult> {
      return invoke<CreateSharedSessionResult>({
        action: "createSession",
        players: input.players,
        schedule: input.schedule,
        shareOrigin: getShareOrigin()
      });
    },

    getSession(token: string): Promise<SharedSessionSnapshot> {
      return invoke<SharedSessionSnapshot>({
        action: "getSession",
        token
      });
    },

    setMatchPlayed(input: SetSharedMatchPlayedInput): Promise<SetSharedMatchPlayedResult> {
      return invoke<SetSharedMatchPlayedResult>({
        action: "setMatchPlayed",
        token: input.token,
        matchKey: input.matchKey,
        played: input.played
      });
    },

    async publishSessionChange(token: string): Promise<void> {
      if (!client) {
        return;
      }

      const channel = client.channel(getSessionTopic(token), {
        config: { broadcast: { ack: true } }
      });

      try {
        await channel.send({
          type: "broadcast",
          event: BROADCAST_EVENT,
          payload: {}
        });
      } finally {
        client.removeChannel(channel);
      }
    },

    subscribeToSession(
      token: string,
      onChange: () => void,
      onStatusChange: (status: "connected" | "reconnecting") => void
    ): SharedSessionSubscription {
      if (!client) {
        onStatusChange("reconnecting");
        return { unsubscribe: () => undefined };
      }

      const channel = client
        .channel(getSessionTopic(token))
        .on("broadcast", { event: BROADCAST_EVENT }, onChange);

      channel.subscribe((status) => {
        onStatusChange(status === "SUBSCRIBED" ? "connected" : "reconnecting");
      });

      return {
        unsubscribe: () => {
          client.removeChannel(channel);
        }
      };
    }
  };
}

function getSessionTopic(token: string): string {
  return `shared-session:${token}`;
}

function getDefaultClient(): SharedSessionRealtimeClient | null {
  return supabase as unknown as SharedSessionRealtimeClient | null;
}

export const sharedSessionApi = createSharedSessionApi({
  client: getDefaultClient(),
  getShareOrigin: () => window.location.origin
});
