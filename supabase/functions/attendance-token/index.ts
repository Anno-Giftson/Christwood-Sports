import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const tokenTtlMs = 8 * 60 * 60 * 1000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, maxLength);
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function authenticatedClient(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return { error: "Sign in to manage attendance links." };

  const client = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data.user) return { error: "Your staff session could not be verified." };
  return { client, user: data.user };
}

function rpcFailure(error: { message?: string } | null) {
  const message = error?.message || "";
  const status = /Sign in|assigned sports|Only a coach|only close/i.test(message)
    ? 403
    : /not found|not valid|closed|revoked|expired/i.test(message)
      ? 400
      : 500;
  if (status === 500) console.error("Attendance token RPC failed:", message || "unknown error");
  return jsonResponse({
    error: status === 500 ? "The attendance service is temporarily unavailable." : message
  }, status);
}

async function createSession(client: ReturnType<typeof createClient>, body: Record<string, unknown>) {
  const teamId = cleanText(body.teamId, 100);
  if (!teamId) return jsonResponse({ error: "Choose a sport." }, 400);

  const practiceId = cleanText(body.practiceId, 100) || null;
  const gameId = cleanText(body.gameId, 100) || null;
  const kioskLock = body.kioskLock !== false;
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + tokenTtlMs).toISOString();

  const { data, error } = await client.rpc("create_attendance_session", {
    p_team_id: teamId,
    p_practice_id: practiceId,
    p_game_id: gameId,
    p_kiosk_lock: kioskLock,
    p_token_hash: tokenHash,
    p_token_expires_at: expiresAt
  });
  if (error) return rpcFailure(error);
  if (!data?.id) return jsonResponse({ error: "The attendance session could not be created." }, 500);

  return jsonResponse({
    ...data,
    token,
    expiresAt
  });
}

async function revokeSession(client: ReturnType<typeof createClient>, body: Record<string, unknown>) {
  const sessionId = cleanText(body.sessionId, 36);
  if (!isUuid(sessionId)) return jsonResponse({ error: "Choose a valid attendance session." }, 400);

  const { data, error } = await client.rpc("close_attendance_session", {
    p_session_id: sessionId
  });
  if (error) return rpcFailure(error);
  if (data !== true) return jsonResponse({ error: "Attendance session not found." }, 404);

  return jsonResponse({ revoked: true, sessionId });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  if (!supabaseUrl || !anonKey) {
    return jsonResponse({ error: "Attendance token service is not configured." }, 503);
  }

  try {
    const auth = await authenticatedClient(request);
    if ("error" in auth) return jsonResponse({ error: auth.error }, 401);

    const rawBody = await request.text();
    if (rawBody.length > 2_000) return jsonResponse({ error: "Request is too large." }, 413);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonResponse({ error: "Invalid request." }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid request." }, 400);
    }

    if (body.action === "create") return await createSession(auth.client, body);
    if (body.action === "revoke") return await revokeSession(auth.client, body);
    return jsonResponse({ error: "Unsupported attendance action." }, 400);
  } catch (error) {
    console.error("Attendance token request failed:", error instanceof Error ? error.message : "unknown error");
    return jsonResponse({ error: "The attendance service is temporarily unavailable." }, 500);
  }
});
