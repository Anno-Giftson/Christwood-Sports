import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const resendApiKey = Deno.env.get("RESEND_API_KEY") || "";
const emailFrom = Deno.env.get("EMAIL_FROM") || "";
const publicSiteUrl = (Deno.env.get("PUBLIC_SITE_URL") || "").replace(/\/$/, "");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function cleanText(value: unknown, maxLength: number) {
  return String(value || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, maxLength);
}

function validAudience(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => ["coaches", "students", "students_all", "parents"].includes(String(item)));
}

async function authenticatedAd(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile, error: profileError } = await serviceClient!
    .from("csw_profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError || profile?.role !== "AD") return null;
  return data.user;
}

async function recipientsFor(eventId: string, audience: string[]) {
  const emails = new Set<string>();

  if (audience.includes("coaches")) {
    const { data: collaborators, error } = await serviceClient!
      .from("csw_big_event_collaborators")
      .select("profile_id")
      .eq("event_id", eventId);
    if (error) throw new Error("Could not load collaborators.");
    const ids = (collaborators || []).map(row => row.profile_id).filter(Boolean);
    if (ids.length) {
      const { data: profiles, error: profileError } = await serviceClient!
        .from("csw_profiles")
        .select("email")
        .in("id", ids)
        .in("role", ["COACH", "AD"]);
      if (profileError) throw new Error("Could not load coach emails.");
      (profiles || []).forEach(profile => {
        const email = cleanText(profile.email, 320).toLowerCase();
        if (email) emails.add(email);
      });
    }
  }

  if (audience.includes("students_all")) {
    const { data: profiles, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "STUDENT");
    if (error) throw new Error("Could not load student emails.");
    (profiles || []).forEach(profile => {
      const email = cleanText(profile.email, 320).toLowerCase();
      if (email) emails.add(email);
    });
  } else if (audience.includes("students")) {
    const { data: collaborators, error } = await serviceClient!
      .from("csw_big_event_collaborators")
      .select("profile_id")
      .eq("event_id", eventId);
    if (error) throw new Error("Could not load event students.");
    const ids = (collaborators || []).map(row => row.profile_id).filter(Boolean);
    if (ids.length) {
      const { data: profiles, error: profileError } = await serviceClient!
        .from("csw_profiles")
        .select("email")
        .in("id", ids)
        .eq("role", "STUDENT");
      if (profileError) throw new Error("Could not load assigned student emails.");
      (profiles || []).forEach(profile => {
        const email = cleanText(profile.email, 320).toLowerCase();
        if (email) emails.add(email);
      });
    }
  }

  if (audience.includes("parents")) {
    const { data: profiles, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "PARENT");
    if (error) throw new Error("Could not load parent emails.");
    (profiles || []).forEach(profile => {
      const email = cleanText(profile.email, 320).toLowerCase();
      if (email) emails.add(email);
    });
  }

  return [...emails];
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
    throw new Error(`Email provider rejected a message (${response.status}).`);
  }
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  if (!serviceClient) return jsonResponse({ error: "The email service is not configured." }, 503);

  const user = await authenticatedAd(request);
  if (!user) return jsonResponse({ error: "Only an Athletic Director can send event emails." }, 403);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  const eventId = cleanText(body.event_id, 80);
  const audience = body.audience;
  if (!eventId || !validAudience(audience) || audience.length === 0) {
    return jsonResponse({ error: "Choose at least one audience." }, 400);
  }
  if (!resendApiKey || !emailFrom) {
    return jsonResponse({ error: "Email is not configured yet. In-app notifications were still sent." }, 503);
  }

  const { data: event, error: eventError } = await serviceClient
    .from("csw_big_events")
    .select("id,slug,title,event_date,start_time,end_time,location,public_summary,summary,visibility,status")
    .eq("id", eventId)
    .maybeSingle();
  if (eventError || !event) return jsonResponse({ error: "Big event not found." }, 404);
  if ((audience.includes("students_all") || audience.includes("parents")) && event.visibility !== "public") {
    return jsonResponse({ error: "Make the event public before emailing every student or parent." }, 400);
  }

  let recipients: string[];
  try {
    recipients = await recipientsFor(eventId, audience);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Could not load recipients." }, 500);
  }
  if (!recipients.length) return jsonResponse({ sent: 0, failed: 0, total: 0, message: "No email recipients matched the audience." });

  const link = event.visibility === "public" && publicSiteUrl
    ? `${publicSiteUrl}/#event/${encodeURIComponent(event.slug)}`
    : "";
  const subject = `${cleanText(event.title, 160)} — event plan`;
  const details = [
    cleanText(event.title, 180),
    [event.event_date, event.start_time, event.end_time].filter(Boolean).join(" · "),
    cleanText(event.location, 500),
    "",
    cleanText(event.public_summary || event.summary, 2000),
    link ? `\nView the full plan: ${link}` : "\nSign in to the Christwood Athletics portal to view the full plan."
  ].filter(Boolean).join("\n");

  let sent = 0;
  let failed = 0;
  for (const recipient of recipients.slice(0, 500)) {
    try {
      await sendEmail(recipient, subject, details);
      sent += 1;
    } catch {
      failed += 1;
    }
  }

  await serviceClient.from("csw_big_event_shares").insert({
    event_id: eventId,
    channel: "email",
    audience,
    recipient_count: sent,
    sent_by: user.id,
    status: failed === 0 ? "sent" : sent > 0 ? "partial" : "failed",
    detail: cleanText(`Email sent: ${sent}. Failed: ${failed}.`, 2000)
  });

  return jsonResponse({ sent, failed, total: recipients.length });
});
