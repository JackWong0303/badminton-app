import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Action = "createSession" | "getSession" | "setMatchPlayed";

interface ScheduledMatchPayload {
  match: {
    key: string;
  };
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const SESSION_TTL_HOURS = 24;

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const body = await request.json();
    const action = body.action as Action | undefined;

    if (action === "createSession") {
      return jsonResponse(await createSession(body));
    }

    if (action === "getSession") {
      return jsonResponse(await getSession(body));
    }

    if (action === "setMatchPlayed") {
      return jsonResponse(await setMatchPlayed(body));
    }

    return jsonResponse({ error: "Unknown action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Shared session request failed.";
    return jsonResponse({ error: message }, 400);
  }
});

async function createSession(body: Record<string, unknown>) {
  const players = parseStringArray(body.players, "players");
  const schedule = parseSchedule(body.schedule);
  const shareOrigin = parseShareOrigin(body.shareOrigin);
  const token = createToken();
  const tokenHash = await hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000).toISOString();
  const client = getServiceClient();

  const { data: session, error: sessionError } = await client
    .from("shared_sessions")
    .insert({
      token_hash: tokenHash,
      players,
      schedule,
      expires_at: expiresAt
    })
    .select("id, expires_at")
    .single();

  if (sessionError) {
    throw new Error(sessionError.message);
  }

  const matchRows = schedule.map((scheduledMatch) => ({
    session_id: session.id,
    match_key: scheduledMatch.match.key,
    played: false
  }));

  const { error: statesError } = await client.from("shared_match_states").insert(matchRows);

  if (statesError) {
    throw new Error(statesError.message);
  }

  return {
    token,
    expiresAt: session.expires_at,
    shareUrl: `${shareOrigin}/?session=${encodeURIComponent(token)}`
  };
}

async function getSession(body: Record<string, unknown>) {
  const token = parseToken(body.token);
  const session = await findActiveSession(token);
  const playedMatchKeys = await getPlayedMatchKeys(session.id);

  return {
    token,
    players: session.players,
    schedule: session.schedule,
    playedMatchKeys,
    expiresAt: session.expires_at
  };
}

async function setMatchPlayed(body: Record<string, unknown>) {
  const token = parseToken(body.token);
  const matchKey = parseText(body.matchKey, "matchKey");
  const played = parseBoolean(body.played, "played");
  const session = await findActiveSession(token);

  if (!session.schedule.some((scheduledMatch) => scheduledMatch.match.key === matchKey)) {
    throw new Error("Match does not belong to this session.");
  }

  const client = getServiceClient();
  const { error } = await client
    .from("shared_match_states")
    .update({ played })
    .eq("session_id", session.id)
    .eq("match_key", matchKey)
    .select("match_key")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return {
    playedMatchKeys: await getPlayedMatchKeys(session.id)
  };
}

async function findActiveSession(token: string) {
  const client = getServiceClient();
  const tokenHash = await hashToken(token);
  const { data, error } = await client
    .from("shared_sessions")
    .select("id, players, schedule, expires_at")
    .eq("token_hash", tokenHash)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("Session expired or not found.");
  }

  return {
    id: data.id as string,
    players: parseStringArray(data.players, "players"),
    schedule: parseSchedule(data.schedule),
    expires_at: data.expires_at as string
  };
}

async function getPlayedMatchKeys(sessionId: string): Promise<string[]> {
  const client = getServiceClient();
  const { data, error } = await client
    .from("shared_match_states")
    .select("match_key")
    .eq("session_id", sessionId)
    .eq("played", true)
    .order("updated_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return data.map((row) => row.match_key as string);
}

function getServiceClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase service credentials are not configured.");
  }

  return createClient(supabaseUrl, serviceRoleKey);
}

function parseSchedule(value: unknown): ScheduledMatchPayload[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 1600) {
    throw new Error("schedule must contain 1-1600 matches.");
  }

  for (const item of value) {
    if (
      !item ||
      typeof item !== "object" ||
      !("match" in item) ||
      !item.match ||
      typeof item.match !== "object" ||
      !("key" in item.match) ||
      typeof item.match.key !== "string" ||
      item.match.key.trim().length === 0
    ) {
      throw new Error("schedule contains an invalid match.");
    }
  }

  const scheduledMatches = value as ScheduledMatchPayload[];
  const matchKeys = scheduledMatches.map((item) => item.match.key);

  if (new Set(matchKeys).size !== matchKeys.length) {
    throw new Error("schedule match keys must be unique.");
  }

  return scheduledMatches;
}

function parseStringArray(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((item) => typeof item === "string" && item.trim().length > 0)
  ) {
    throw new Error(`${field} must be a non-empty string array.`);
  }

  return value;
}

function parseShareOrigin(value: unknown): string {
  const origin = parseText(value, "shareOrigin");
  const parsed = new URL(origin);

  return parsed.origin;
}

function parseToken(value: unknown): string {
  const token = parseText(value, "token");

  if (!/^[A-Za-z0-9_-]{32,}$/.test(token)) {
    throw new Error("token is invalid.");
  }

  return token;
}

function parseText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} is required.`);
  }

  return value;
}

function parseBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`${field} must be a boolean.`);
  }

  return value;
}

function createToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function hashToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
}
