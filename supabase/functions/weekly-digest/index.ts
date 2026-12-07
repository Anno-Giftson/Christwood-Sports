import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:askus@christwood.edu.in";

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

if (vapidPublicKey && vapidPrivateKey) {
  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Access-Control-Allow-Origin": "*" }
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return json({ ok: true });
  if (!serviceClient || !vapidPublicKey || !vapidPrivateKey) {
    return json({ error: "Weekly digest is not configured." }, 503);
  }
  const authorization = request.headers.get("authorization") || "";
  if (authorization !== `Bearer ${serviceRoleKey}`) {
    return json({ error: "Unauthorized." }, 401);
  }

  const { data: subscriptions, error } = await serviceClient
    .from("csw_push_subscriptions")
    .select("id,user_id,email,endpoint,p256dh,auth")
    .eq("enabled", true)
    .limit(1000);
  if (error) return json({ error: "Could not load subscriptions." }, 500);

  const byUser = new Map<string, typeof subscriptions>();
  for (const subscription of subscriptions || []) {
    if (!byUser.has(subscription.user_id)) byUser.set(subscription.user_id, []);
    byUser.get(subscription.user_id)!.push(subscription);
  }

  let sent = 0;
  let failed = 0;
  let removed = 0;
  let skipped = 0;

  for (const [userId, userSubscriptions] of byUser) {
    const { data: preferences } = await serviceClient
      .from("csw_user_preferences")
      .select("notification_preferences")
      .eq("user_id", userId)
      .maybeSingle();
    const prefs = preferences?.notification_preferences || {};
    if (prefs.digest === "off" || prefs.digest === "instant") {
      skipped += 1;
      continue;
    }

    const { data: digest, error: digestError } = await serviceClient
      .rpc("get_csw_weekly_digest_for", { p_user_id: userId });
    if (digestError) {
      skipped += 1;
      continue;
    }
    const games = Array.isArray(digest?.games) ? digest.games : [];
    const practices = Array.isArray(digest?.practices) ? digest.practices : [];
    const forms = Array.isArray(digest?.forms) ? digest.forms : [];
    if (!games.length && !practices.length && !forms.length) {
      skipped += 1;
      continue;
    }

    const body = [
      `${games.length} contest(s)`,
      `${practices.length} practice(s)`,
      forms.length ? `${forms.length} form(s) closing` : ""
    ].filter(Boolean).join(" · ");

    for (const subscription of userSubscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth }
          },
          JSON.stringify({
            title: "This week in Christwood Athletics",
            body,
            url: "./?digest=week",
            action: "digest"
          }),
          { TTL: 3600, urgency: "normal" }
        );
        sent += 1;
      } catch (sendError) {
        const statusCode = (sendError as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await serviceClient.from("csw_push_subscriptions").delete().eq("id", subscription.id);
          removed += 1;
        } else {
          failed += 1;
        }
      }
    }
  }

  return json({ sent, failed, removed, skipped, users: byUser.size });
});
