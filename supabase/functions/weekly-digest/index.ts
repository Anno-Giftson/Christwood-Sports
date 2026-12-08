import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:askus@christwood.edu.in";
const resendApiKey = Deno.env.get("RESEND_API_KEY") || "";
const emailFrom = Deno.env.get("EMAIL_FROM") || "";
const publicSiteUrl = Deno.env.get("PUBLIC_SITE_URL") || "";

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

if (vapidPublicKey && vapidPrivateKey) {
  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
}

function absolutePushUrl(baseUrl: string, path: string) {
  const target = String(path || "");
  try {
    return new URL(target, baseUrl || undefined).href;
  } catch {
    return target;
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Access-Control-Allow-Origin": "*" }
  });
}

function digestText(digest: Record<string, unknown>, portalUrl: string) {
  const games = Array.isArray(digest.games) ? digest.games : [];
  const practices = Array.isArray(digest.practices) ? digest.practices : [];
  const forms = Array.isArray(digest.forms) ? digest.forms : [];
  const attendance = Array.isArray(digest.attendance) ? digest.attendance : [];
  const volunteer = Array.isArray(digest.volunteer) ? digest.volunteer : [];
  const photos = Array.isArray(digest.photos) ? digest.photos : [];

  const present = attendance.filter((row: { status?: string }) => row.status === "Present").length;
  const absent = attendance.filter((row: { status?: string }) => row.status === "Absent").length;

  const lines = ["This week in Christwood Athletics", ""];
  lines.push(`Contests: ${games.length}`);
  games.slice(0, 5).forEach((game: Record<string, unknown>) => {
    lines.push(`- ${game.opponent || "TBD"} on ${game.date || ""}${game.time ? ` at ${game.time}` : ""}${game.location ? ` (${game.location})` : ""}`);
  });
  lines.push("", `Practices: ${practices.length}`);
  practices.slice(0, 5).forEach((practice: Record<string, unknown>) => {
    lines.push(`- ${practice.date || ""}${practice.time ? ` at ${practice.time}` : ""}${practice.location ? ` (${practice.location})` : ""}`);
  });
  if (forms.length) {
    lines.push("", "Forms closing soon:");
    forms.slice(0, 5).forEach((form: Record<string, unknown>) => {
      lines.push(`- ${form.title || "Team form"}${form.closesAt ? ` closes ${String(form.closesAt).slice(0, 10)}` : ""}`);
    });
  }
  if (attendance.length) {
    lines.push("", `Attendance this week: ${present} present, ${absent} absent.`);
  }
  if (volunteer.length) {
    lines.push("", "Volunteer needs:");
    volunteer.slice(0, 5).forEach((event: Record<string, unknown>) => {
      lines.push(`- ${event.title || "Volunteer event"} on ${event.eventDate || ""}${event.location ? ` at ${event.location}` : ""}`);
    });
  }
  if (photos.length) {
    lines.push("", `${photos.length} new team photo(s) were approved this week.`);
  }
  lines.push("", portalUrl ? `Open the portal for details: ${portalUrl}` : "Open the portal for details.");
  return lines.join("\n");
}

async function sendDigestEmail(to: string, text: string) {
  if (!resendApiKey || !emailFrom) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: emailFrom,
      to: [to],
      subject: "This week in Christwood Athletics",
      text
    })
  });
  return response.ok;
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
    .select("id,user_id,email,endpoint,p256dh,auth,site_url")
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
  let emailSent = 0;
  let emailFailed = 0;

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
    const attendance = Array.isArray(digest?.attendance) ? digest.attendance : [];
    const volunteer = Array.isArray(digest?.volunteer) ? digest.volunteer : [];
    const photos = Array.isArray(digest?.photos) ? digest.photos : [];
    if (!games.length && !practices.length && !forms.length && !attendance.length && !volunteer.length && !photos.length) {
      skipped += 1;
      continue;
    }

    const body = [
      `${games.length} contest(s)`,
      `${practices.length} practice(s)`,
      forms.length ? `${forms.length} form(s) closing` : "",
      volunteer.length ? `${volunteer.length} volunteer need(s)` : "",
      photos.length ? `${photos.length} new photo(s)` : ""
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
            url: absolutePushUrl(subscription.site_url || publicSiteUrl, "./?digest=week"),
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

  if (resendApiKey && emailFrom) {
    const { data: parents } = await serviceClient
      .from("csw_parent_profiles")
      .select("id,email,full_name")
      .limit(1000);

    for (const parent of parents || []) {
      const email = String(parent.email || "").trim().toLowerCase();
      if (!email) continue;

      const { data: preferences } = await serviceClient
        .from("csw_user_preferences")
        .select("notification_preferences")
        .eq("user_id", parent.id)
        .maybeSingle();
      const prefs = preferences?.notification_preferences || {};
      if (prefs.digest === "off" || prefs.digest === "instant") continue;

      const { data: digest, error: digestError } = await serviceClient
        .rpc("get_csw_weekly_digest_for", { p_user_id: parent.id });
      if (digestError || !digest) continue;

      const games = Array.isArray(digest.games) ? digest.games : [];
      const practices = Array.isArray(digest.practices) ? digest.practices : [];
      const forms = Array.isArray(digest.forms) ? digest.forms : [];
      const attendance = Array.isArray(digest.attendance) ? digest.attendance : [];
      const volunteer = Array.isArray(digest.volunteer) ? digest.volunteer : [];
      const photos = Array.isArray(digest.photos) ? digest.photos : [];
      if (!games.length && !practices.length && !forms.length && !attendance.length && !volunteer.length && !photos.length) {
        continue;
      }

      try {
        if (await sendDigestEmail(email, digestText(digest, Deno.env.get("PORTAL_URL") || ""))) emailSent += 1;
        else emailFailed += 1;
      } catch {
        emailFailed += 1;
      }
    }
  }

  return json({ sent, failed, removed, skipped, emailSent, emailFailed, users: byUser.size });
});
