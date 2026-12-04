import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendApiKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("EMAIL_FROM");
const rateLimitSecret = Deno.env.get("SCHEDULE_ALERT_RATE_LIMIT_SECRET");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  : null;

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function htmlResponse(message: string, success: boolean) {
  const color = success ? "#047857" : "#b91c1c";
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Christwood Athletics Alerts</title><body style="font-family:Arial,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#0f172a"><h1 style="color:${color}">Christwood Athletics Alerts</h1><p>${message}</p><p>You can close this page.</p></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

function tokenActionPage(action: "confirm" | "unsubscribe") {
  const actionLabel = action === "confirm" ? "Confirm email address" : "Unsubscribe";
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Christwood Athletics Alerts</title><body style="font-family:Arial,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#0f172a"><h1 style="color:#047857">Christwood Athletics Alerts</h1><p id="status" role="status">Select the button below to continue.</p><button id="action" type="button" style="padding:.7rem 1rem;border:0;border-radius:.5rem;background:#0b2341;color:white;font-weight:bold">${actionLabel}</button><script>const statusNode=document.getElementById("status");const actionButton=document.getElementById("action");actionButton.addEventListener("click",async()=>{const token=new URLSearchParams(location.hash.slice(1)).get("token");if(!token){statusNode.textContent="This link is invalid or expired. Request a new one from the portal.";actionButton.disabled=true;return}actionButton.disabled=true;statusNode.textContent="Updating your preference...";try{const response=await fetch(location.pathname+location.search,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"${action}",token})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Request failed.");statusNode.textContent=result.message;actionButton.hidden=true}catch{statusNode.textContent="We could not update your preference. Please try again later.";actionButton.disabled=false}})</script></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

function configured() {
  return Boolean(
    serviceClient &&
    supabaseUrl &&
    anonKey &&
    resendApiKey &&
    emailFrom &&
    rateLimitSecret &&
    rateLimitSecret.length >= 32
  );
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sendEmail(to: string, subject: string, text: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ from: emailFrom, to: [to], subject, text })
  });
  if (!response.ok) {
    console.error("Email provider rejected a notification:", response.status);
    throw new Error("The email provider could not accept the message.");
  }
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" &&
    value.length <= 320 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function cleanText(value: unknown, maxLength = 200) {
  if (typeof value !== "string") throw new Error("Invalid notification details.");
  const cleaned = value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  if (!cleaned || cleaned.length > maxLength) throw new Error("Invalid notification details.");
  return cleaned;
}

async function checkRateLimit(bucket: string, limit: number) {
  const bucketHash = await sha256(`${rateLimitSecret}:${bucket}`);
  const { data, error } = await serviceClient!.rpc("consume_csw_schedule_alert_rate_limit", {
    p_bucket_hash: bucketHash,
    p_limit: limit,
    p_window_seconds: 3600
  });
  if (error) {
    console.error("Schedule alert rate-limit check failed.");
    throw new Error("The alert service is temporarily unavailable.");
  }
  return data === true;
}

async function createToken(subscriptionId: string, purpose: "confirm" | "unsubscribe", expiresAt: string) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const { error } = await serviceClient!.from("csw_schedule_alert_tokens").insert({
    token_hash: tokenHash,
    subscription_id: subscriptionId,
    purpose,
    expires_at: expiresAt
  });
  if (error) throw new Error("Could not prepare the email action.");
  return token;
}

async function cleanupExpiredRows() {
  const expiration = new Date().toISOString();
  const rateLimitBefore = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const results = await Promise.all([
    serviceClient!.from("csw_schedule_alert_tokens").delete().lt("expires_at", expiration),
    serviceClient!.from("csw_schedule_alert_rate_limits").delete().lt("window_started_at", rateLimitBefore)
  ]);
  if (results.some(result => result.error)) {
    console.error("Could not clean expired schedule-alert data.");
    throw new Error("The alert service is temporarily unavailable.");
  }
}

async function subscribe(request: Request, body: Record<string, unknown>) {
  if (!configured()) return jsonResponse({ error: "Schedule email alerts are not configured yet." }, 503);

  await cleanupExpiredRows();

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!validEmail(email)) return jsonResponse({ error: "Enter a valid email address." }, 400);

  const ip = request.headers.get("cf-connecting-ip");
  if ((ip && !(await checkRateLimit(`ip:${ip}`, 10))) ||
      !(await checkRateLimit(`email:${email}`, 3))) {
    return jsonResponse({ error: "Too many signup attempts. Please try again later." }, 429);
  }

  const { data: existing, error: lookupError } = await serviceClient!
    .from("csw_schedule_alert_subscriptions")
    .select("id,confirmed_at,unsubscribed_at")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not look up a schedule-alert subscription.");
    return jsonResponse({ error: "Could not start the subscription. Please try again later." }, 500);
  }
  if (existing?.confirmed_at && !existing.unsubscribed_at) {
    return jsonResponse({ message: "If this address can be subscribed, a confirmation email will arrive shortly." });
  }

  const { data: subscription, error: upsertError } = await serviceClient!
    .from("csw_schedule_alert_subscriptions")
    .upsert({ email, confirmed_at: null, unsubscribed_at: null }, { onConflict: "email" })
    .select("id")
    .single();
  if (upsertError || !subscription) {
    console.error("Could not save a schedule-alert subscription.");
    return jsonResponse({ error: "Could not start the subscription. Please try again later." }, 500);
  }

  const { error: clearOldTokensError } = await serviceClient!
    .from("csw_schedule_alert_tokens")
    .delete()
    .eq("subscription_id", subscription.id);
  if (clearOldTokensError) {
    console.error("Could not replace an old schedule-alert confirmation token.");
    return jsonResponse({ error: "Could not start the subscription. Please try again later." }, 500);
  }
  const tokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  let token: string;
  try {
    token = await createToken(subscription.id, "confirm", tokenExpiresAt);
    const confirmationUrl = `${supabaseUrl}/functions/v1/schedule-alerts?action=confirm#token=${encodeURIComponent(token)}`;
    await sendEmail(
      email,
      "Confirm Christwood Athletics schedule alerts",
      `Confirm this email address to receive Christwood Athletics schedule updates:\n\n${confirmationUrl}\n\nThis link expires in 24 hours. If you did not request this, you can ignore this message.`
    );
  } catch (error) {
    const { error: cleanupError } = await serviceClient!
      .from("csw_schedule_alert_tokens")
      .delete()
      .eq("subscription_id", subscription.id);
    if (cleanupError) console.error("Could not remove a failed confirmation token.");
    console.error("Could not send schedule-alert confirmation.");
    return jsonResponse({
      error: error instanceof Error ? error.message : "Could not send a confirmation email."
    }, 502);
  }

  return jsonResponse({ message: "If this address can be subscribed, a confirmation email will arrive shortly." });
}

async function handleTokenAction(action: "confirm" | "unsubscribe", token: string) {
  if (!configured() || !token || token.length > 128) {
    return { error: "This link is invalid or expired. Request a new one from the portal." };
  }
  const tokenHash = await sha256(token);
  const { data: tokenRow, error } = await serviceClient!
    .from("csw_schedule_alert_tokens")
    .select("subscription_id,purpose,expires_at")
    .eq("token_hash", tokenHash)
    .eq("purpose", action)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !tokenRow) {
    return { error: "This link is invalid or expired. Request a new one from the portal." };
  }

  const update = action === "confirm"
    ? { confirmed_at: new Date().toISOString(), unsubscribed_at: null }
    : { unsubscribed_at: new Date().toISOString() };
  const { error: updateError } = await serviceClient!
    .from("csw_schedule_alert_subscriptions")
    .update(update)
    .eq("id", tokenRow.subscription_id);
  if (updateError) {
    console.error("Could not update a schedule-alert subscription.");
    return { error: "We could not update your preference. Please try again later." };
  }

  const { error: tokenDeleteError } = await serviceClient!
    .from("csw_schedule_alert_tokens")
    .delete()
    .eq("token_hash", tokenHash);
  if (tokenDeleteError) {
    console.error("Could not invalidate a schedule-alert action token.");
    return { error: "Your preference was updated, but this link could not be invalidated. Contact the portal administrator." };
  }
  return {
    message: action === "confirm"
      ? "Your email is confirmed. You will receive Christwood Athletics schedule alerts."
      : "You are unsubscribed from Christwood Athletics schedule alerts."
  };
}

function summarizeScheduleUpdate(body: Record<string, unknown>) {
  const type = body.type;
  if (type === "game_added") {
    const game = body.game as Record<string, unknown>;
    if (!game || typeof game !== "object" || Array.isArray(game)) throw new Error("Invalid game details.");
    const teamId = cleanText(game.teamId, 120);
    const teamName = cleanText(game.teamName, 120);
    const opponent = cleanText(game.opponent, 120);
    const date = cleanText(game.date, 40);
    const time = cleanText(game.time, 80);
    const homeAway = cleanText(game.homeAway, 20);
    const location = cleanText(game.location || "Location to be announced", 200);
    return {
      teamIds: [teamId],
      subject: `Christwood Schedule Update: ${teamName} vs ${opponent}`,
      message: `New contest scheduled for ${teamName} ${homeAway === "Away" ? "@" : "vs"} ${opponent} on ${date} at ${time} (${location}).`
    };
  }
  if (type === "games_imported") {
    const totalCount = typeof body.totalCount === "number" ? body.totalCount : NaN;
    if (!Number.isInteger(totalCount) || totalCount < 1 || totalCount > 500 ||
        !Array.isArray(body.games) || body.games.length === 0 || body.games.length > 15 ||
        body.games.length > totalCount ||
        !Array.isArray(body.teamIds) || body.teamIds.length === 0 || body.teamIds.length > 100) {
      throw new Error("Invalid schedule import details.");
    }
    const teamIds = [...new Set(body.teamIds.map(teamId => cleanText(teamId, 120)))];
    const games = body.games.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid game details.");
      const game = item as Record<string, unknown>;
      const teamId = cleanText(game.teamId, 120);
      if (!teamIds.includes(teamId)) throw new Error("Invalid schedule team assignment.");
      return {
        teamId,
        teamName: cleanText(game.teamName, 120),
        opponent: cleanText(game.opponent, 120),
        date: cleanText(game.date, 40),
        time: cleanText(game.time, 80),
        homeAway: cleanText(game.homeAway, 20)
      };
    });
    const summary = games.slice(0, 15).map(game =>
      `${game.teamName} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent} — ${game.date} at ${game.time}`
    ).join("\n");
    const more = totalCount > games.length ? `\n…and ${totalCount - games.length} more contest(s).` : "";
    return {
      teamIds,
      subject: `Christwood Schedule Update: ${totalCount} contest(s) added`,
      message: `The Christwood schedule has been updated:\n${summary}${more}`
    };
  }
  if (type === "game_status") {
    const game = body.game as Record<string, unknown>;
    if (!game || typeof game !== "object" || Array.isArray(game)) throw new Error("Invalid game details.");
    const status = cleanText(game.status, 20);
    if (status !== "Postponed" && status !== "Cancelled") throw new Error("Invalid schedule status.");
    const teamId = cleanText(game.teamId, 120);
    const teamName = cleanText(game.teamName, 120);
    const opponent = cleanText(game.opponent, 120);
    const date = cleanText(game.date, 40);
    return {
      teamIds: [teamId],
      subject: `ALERT: ${teamName} vs ${opponent} ${status}`,
      message: `The ${teamName} contest against ${opponent} on ${date} has been marked as ${status}.`
    };
  }
  throw new Error("Unsupported schedule alert.");
}

async function sendScheduleUpdate(request: Request, body: Record<string, unknown>) {
  if (!configured()) return jsonResponse({ error: "Schedule email alerts are not configured yet." }, 503);
  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse({ error: "Sign in as staff to send schedule alerts." }, 401);

  const userClient = createClient(supabaseUrl!, anonKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userData.user) return jsonResponse({ error: "Your staff session could not be verified." }, 401);

  const { data: profile, error: profileError } = await serviceClient!
    .from("csw_profiles")
    .select("role,assigned_team_ids,team_id")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError || !profile || !["AD", "COACH"].includes(profile.role)) {
    return jsonResponse({ error: "Only authorized staff can send schedule alerts." }, 403);
  }
  if (!(await checkRateLimit(`staff:${userData.user.id}`, 20))) {
    return jsonResponse({ error: "Too many schedule alerts were requested. Please try again later." }, 429);
  }

  let update;
  try {
    update = summarizeScheduleUpdate(body);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Invalid schedule update." }, 400);
  }
  if (profile.role === "COACH") {
    const assignedTeamIds = new Set([...(profile.assigned_team_ids || []), profile.team_id].filter(Boolean));
    if (update.teamIds.some(teamId => !assignedTeamIds.has(teamId))) {
      return jsonResponse({ error: "You can only notify subscribers about your assigned programs." }, 403);
    }
  }

  const { data: subscriptions, error: subscriptionsError, count: subscriberCount } = await serviceClient!
    .from("csw_schedule_alert_subscriptions")
    .select("id,email", { count: "exact" })
    .not("confirmed_at", "is", null)
    .is("unsubscribed_at", null)
    .limit(200);
  if (subscriptionsError) {
    console.error("Could not load confirmed schedule-alert subscriptions.");
    return jsonResponse({ error: "Could not load confirmed subscribers." }, 500);
  }
  if ((subscriberCount || 0) > 200) {
    return jsonResponse({ error: "There are too many subscribers for one alert. Contact the portal administrator." }, 413);
  }

  await cleanupExpiredRows();

  let sent = 0;
  let failed = 0;
  for (let index = 0; index < (subscriptions || []).length; index += 10) {
    const batch = subscriptions!.slice(index, index + 10);
    const results = await Promise.allSettled(batch.map(async subscription => {
      const expiresAt = new Date(Date.now() + 730 * 24 * 60 * 60 * 1000).toISOString();
      const token = await createToken(subscription.id, "unsubscribe", expiresAt);
      const tokenHash = await sha256(token);
      const unsubscribeUrl = `${supabaseUrl}/functions/v1/schedule-alerts?action=unsubscribe#token=${encodeURIComponent(token)}`;
      try {
        await sendEmail(
          subscription.email,
          update.subject,
          `${update.message}\n\nYou are receiving this message because you confirmed Christwood Athletics schedule alerts.\nUnsubscribe: ${unsubscribeUrl}`
        );
      } catch (error) {
        await serviceClient!.from("csw_schedule_alert_tokens").delete().eq("token_hash", tokenHash);
        throw error;
      }
    }));
    sent += results.filter(result => result.status === "fulfilled").length;
    failed += results.filter(result => result.status === "rejected").length;
  }

  return jsonResponse({
    sent,
    failed,
    message: subscriptions?.length
      ? `${sent} message(s) accepted by the email provider${failed ? `; ${failed} failed` : ""}. Inbox delivery is not guaranteed.`
      : "No confirmed subscribers are currently enrolled."
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!serviceClient) return jsonResponse({ error: "The alert service is not configured." }, 503);

  const url = new URL(request.url);
  if (request.method === "GET") {
    const action = url.searchParams.get("action") || "";
    if (action !== "confirm" && action !== "unsubscribe") {
      return htmlResponse("This link is invalid or expired. Request a new one from the portal.", false);
    }
    return tokenActionPage(action);
  }
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 32_000) return jsonResponse({ error: "Request is too large." }, 413);
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid request." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  try {
    if (body.action === "confirm" || body.action === "unsubscribe") {
      if (typeof body.token !== "string") return jsonResponse({ error: "This link is invalid or expired." }, 400);
      const result = await handleTokenAction(body.action, body.token);
      return result.error
        ? jsonResponse({ error: result.error }, 400)
        : jsonResponse(result);
    }
    if (body.action === "subscribe") return await subscribe(request, body);
    if (body.action === "send") return await sendScheduleUpdate(request, body);
    return jsonResponse({ error: "Unsupported action." }, 400);
  } catch {
    console.error("Schedule-alert request failed.");
    return jsonResponse({ error: "The schedule-alert service is temporarily unavailable." }, 500);
  }
});
