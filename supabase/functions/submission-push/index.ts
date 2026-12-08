import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:askus@christwood.edu.in";
const publicSiteUrl = Deno.env.get("PUBLIC_SITE_URL") || "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  : null;

if (vapidPublicKey && vapidPrivateKey) {
  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
}

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function absolutePushUrl(baseUrl: string, path: string) {
  const target = String(path || "");
  try {
    return new URL(target, baseUrl || undefined).href;
  } catch {
    return target;
  }
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, maxLength);
}

function configured() {
  return Boolean(serviceClient && vapidPublicKey && vapidPrivateKey);
}

const submissionTypes = {
  photo: {
    table: "csw_photo_submissions",
    kind: "photo_submission",
    select: "id,team_id,caption,submitted_by,created_at"
  },
  form: {
    table: "csw_team_form_submissions",
    kind: "form_submission",
    select: "id,team_id,submitted_by,created_at"
  },
  page_form: {
    table: "csw_custom_page_submissions",
    kind: "page_form_submission",
    select: "id,page_id,block_id,created_at"
  },
  volunteer: {
    table: "csw_volunteer_signups",
    kind: "volunteer_signup",
    select: "id,team_id,name,role,event_id,created_at"
  }
} as const;

type SubmissionKind = keyof typeof submissionTypes;

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function teamName(teamId: string | null) {
  if (!teamId) return "Athletics";
  const { data } = await serviceClient!
    .from("csw_forces_state")
    .select("payload")
    .eq("id", "primary")
    .maybeSingle();
  const teams = Array.isArray(data?.payload?.teams) ? data.payload.teams : [];
  return cleanText(teams.find((team: { id?: string }) => team.id === teamId)?.name, 120) || "Athletics";
}

async function pageTitle(pageId: string) {
  if (!pageId) return "a custom page";
  const { data } = await serviceClient!
    .from("csw_custom_pages")
    .select("title")
    .eq("id", pageId)
    .maybeSingle();
  return cleanText(data?.title, 120) || "a custom page";
}

async function volunteerEventTitle(eventId: string) {
  if (!eventId) return "a volunteer event";
  const { data } = await serviceClient!
    .from("csw_volunteer_events")
    .select("title")
    .eq("id", eventId)
    .maybeSingle();
  return cleanText(data?.title, 120) || "a volunteer event";
}

async function subscriptionsFor(emails: string[]) {
  const uniqueEmails = [...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))];
  if (!uniqueEmails.length) return [];
  const { data, error } = await serviceClient!
    .from("csw_push_subscriptions")
    .select("id,endpoint,p256dh,auth,email,site_url")
    .eq("enabled", true)
    .in("email", uniqueEmails)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) throw new Error("Could not load push subscriptions.");
  return data || [];
}

async function sendToSubscriptions(
  subscriptions: Array<{ id: string; endpoint: string; p256dh: string; auth: string; email: string; site_url?: string | null }>,
  payload: Record<string, unknown>
) {
  let sent = 0;
  let failed = 0;
  let removed = 0;

  for (let index = 0; index < subscriptions.length; index += 20) {
    const batch = subscriptions.slice(index, index + 20);
    const results = await Promise.allSettled(batch.map(async subscription => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth }
          },
          JSON.stringify({
            ...payload,
            url: absolutePushUrl(subscription.site_url || publicSiteUrl, String(payload.url || ""))
          }),
          { TTL: 3600, urgency: "high" }
        );
        return "sent";
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await serviceClient!.from("csw_push_subscriptions").delete().eq("id", subscription.id);
          return "removed";
        }
        return "failed";
      }
    }));

    for (const result of results) {
      if (result.status === "fulfilled" && result.value === "sent") sent += 1;
      else if (result.status === "fulfilled" && result.value === "removed") removed += 1;
      else failed += 1;
    }
  }

  return { sent, failed, removed };
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  if (!configured()) return jsonResponse({ error: "Push notifications are not configured yet." }, 503);

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 4_000) return jsonResponse({ error: "Request is too large." }, 413);
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid request." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  const kind = cleanText(body.kind, 20) as SubmissionKind;
  const recordId = cleanText(body.id, 64);
  if (!(kind in submissionTypes) || !isUuid(recordId)) {
    return jsonResponse({ error: "Unsupported submission." }, 400);
  }

  try {
    const config = submissionTypes[kind];
    const { data: record, error } = await serviceClient!
      .from(config.table)
      .select(config.select)
      .eq("id", recordId)
      .maybeSingle();
    if (error || !record) return jsonResponse({ error: "Submission not found." }, 404);

    const createdAt = new Date(String(record.created_at || ""));
    if (Number.isNaN(createdAt.getTime()) || Date.now() - createdAt.getTime() > 15 * 60 * 1000) {
      return jsonResponse({ skipped: true, reason: "Submission is too old for a push." });
    }

    const { error: logError } = await serviceClient!
      .from("csw_push_delivery_log")
      .insert({ kind: config.kind, record_id: recordId });
    if (logError) {
      if (logError.code === "23505") return jsonResponse({ skipped: true, reason: "Already pushed." });
      throw new Error("Could not record the push delivery.");
    }

    const teamId = "team_id" in record ? cleanText(record.team_id, 100) : "";
    const { data: recipientEmails, error: recipientError } = await serviceClient!
      .rpc("csw_push_team_recipients", {
        p_team_id: teamId || null,
        p_kind: config.kind
      });
    if (recipientError) throw new Error("Could not load push recipients.");

    const subscriptions = await subscriptionsFor(
      Array.isArray(recipientEmails) ? recipientEmails : []
    );
    if (!subscriptions.length) {
      return jsonResponse({ skipped: true, reason: "No enabled subscriptions.", recipients: 0 });
    }

    const name = await teamName(teamId || null);
    let title = "New athletics update";
    let detail = "";
    let url = "./?push=home";
    let action = "home";

    if (kind === "photo") {
      title = "New photo submission";
      detail = `${cleanText(record.submitted_by, 100) || "A family"} submitted a photo for ${name}.`;
      url = "./?push=photos";
      action = "photos";
    } else if (kind === "form") {
      title = "New team form response";
      detail = `${cleanText(record.submitted_by, 120) || "A family"} submitted a form for ${name}.`;
      url = "./?push=forms";
      action = "forms";
    } else if (kind === "page_form") {
      title = "New page form response";
      detail = `${cleanText(record.submitted_by, 120) || "A visitor"} submitted the form on ${await pageTitle(cleanText(record.page_id, 100))}.`;
      url = "./?push=pages";
      action = "pages";
    } else {
      title = "New volunteer signup";
      detail = `${cleanText(record.name, 120) || "A volunteer"} signed up for ${await volunteerEventTitle(cleanText(record.event_id, 64))}${record.role ? " as " + cleanText(record.role, 80) : ""}.`;
      url = "./?push=volunteer";
      action = "volunteer";
    }

    const result = await sendToSubscriptions(subscriptions, {
      title,
      body: detail.slice(0, 180),
      url,
      action
    });

    return jsonResponse({ ...result, recipients: subscriptions.length });
  } catch (error) {
    console.error("Submission push failed:", error instanceof Error ? error.message : "unknown error");
    return jsonResponse({ error: "The push notification service is temporarily unavailable." }, 500);
  }
});
