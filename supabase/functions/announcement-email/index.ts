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

const ALLOWED_ROLES = ["PUBLIC", "ALL", "STUDENTS", "PARENTS", "COACHES", "STAFF", "ADMINS"];
const ALLOWED_CHANNELS = ["email", "inapp"];

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function cleanText(value: unknown, maxLength: number) {
  return String(value || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, maxLength);
}

function safeLink(value: unknown) {
  const link = cleanText(value, 500);
  return /^https?:\/\//i.test(link) ? link : "";
}

function cleanRoles(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(role => cleanText(role, 20).toUpperCase()).filter(role => ALLOWED_ROLES.includes(role)))].slice(0, 8);
}

function cleanGrades(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(grade => cleanText(grade, 20)).filter(Boolean))].slice(0, 20);
}

function cleanChannels(value: unknown) {
  if (!Array.isArray(value)) return ["email"];
  return [...new Set(value.map(channel => cleanText(channel, 20).toLowerCase()).filter(channel => ALLOWED_CHANNELS.includes(channel)))];
}

async function authenticatedAd(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !serviceClient) return null;
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile, error: profileError } = await serviceClient
    .from("csw_profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError || profile?.role !== "AD") return null;
  return data.user;
}

function addRecipients(target: Map<string, { id: string; email: string }>, rows: Array<{ id?: string; email?: string }> | null) {
  (rows || []).forEach(row => {
    const id = cleanText(row.id, 80);
    const email = cleanText(row.email, 320).toLowerCase();
    if (!id && !email) return;
    const key = id || email;
    const existing = target.get(key) || { id: "", email: "" };
    target.set(key, { id: existing.id || id, email: existing.email || email });
  });
}

async function recipientsFor(roles: string[], grades: string[]) {
  const recipients = new Map<string, { id: string; email: string }>();
  const wantsAll = !roles.length || roles.includes("PUBLIC") || roles.includes("ALL");

  if (wantsAll || roles.includes("STUDENTS")) {
    let query = serviceClient!
      .from("csw_profiles")
      .select("id, email")
      .eq("role", "STUDENT")
      .limit(5000);
    if (grades.length) query = query.in("grade", grades);
    const { data, error } = await query;
    if (error) throw new Error("Could not load student recipients.");
    addRecipients(recipients, data);
  }

  if (wantsAll || roles.includes("PARENTS")) {
    if (!grades.length) {
      const { data, error } = await serviceClient!.from("csw_parent_profiles").select("id, email").limit(5000);
      if (error) throw new Error("Could not load parent recipients.");
      addRecipients(recipients, data);
    } else {
      const { data: students, error: studentError } = await serviceClient!
        .from("csw_profiles")
        .select("email")
        .eq("role", "STUDENT")
        .in("grade", grades)
        .limit(5000);
      if (studentError) throw new Error("Could not load students for the selected grades.");
      const studentEmails = (students || []).map(row => cleanText(row.email, 320).toLowerCase()).filter(Boolean);
      if (studentEmails.length) {
        const { data: links, error: linkError } = await serviceClient!
          .from("csw_parent_links")
          .select("parent_id")
          .in("student_email", studentEmails)
          .limit(5000);
        if (linkError) throw new Error("Could not load parent links.");
        const parentIds = [...new Set((links || []).map(row => row.parent_id).filter(Boolean))];
        if (parentIds.length) {
          const { data: parents, error: parentError } = await serviceClient!
            .from("csw_parent_profiles")
            .select("id, email")
            .in("id", parentIds)
            .limit(5000);
          if (parentError) throw new Error("Could not load parent recipients.");
          addRecipients(recipients, parents);
        }
      }
    }
  }

  if (wantsAll || roles.includes("COACHES")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("id, email")
      .eq("role", "COACH")
      .limit(5000);
    if (error) throw new Error("Could not load coach recipients.");
    addRecipients(recipients, data);
  }

  if (wantsAll || roles.includes("STAFF")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("id, email")
      .in("role", ["AD", "COACH", "NURSE", "SUPERVISOR"])
      .limit(5000);
    if (error) throw new Error("Could not load staff recipients.");
    addRecipients(recipients, data);
  }

  if (wantsAll || roles.includes("ADMINS")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("id, email")
      .eq("role", "AD")
      .limit(5000);
    if (error) throw new Error("Could not load athletic director recipients.");
    addRecipients(recipients, data);
  }

  return [...recipients.values()];
}

async function sendInApp(
  recipients: Array<{ id: string; email: string }>,
  title: string,
  body: string,
  link: string
) {
  const rows = recipients
    .filter(recipient => recipient.id)
    .map(recipient => ({
      user_id: recipient.id,
      kind: "inbox",
      title: title.slice(0, 160),
      body: body.slice(0, 1000),
      link: link.slice(0, 500)
    }));
  let queued = 0;
  for (let index = 0; index < rows.length; index += 500) {
    const chunk = rows.slice(index, index + 500);
    const { error } = await serviceClient!.from("csw_user_notifications").insert(chunk);
    if (error) throw new Error("Could not queue in-app messages.");
    queued += chunk.length;
  }
  return queued;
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
  if (!serviceClient) return jsonResponse({ error: "The announcement service is not configured." }, 503);

  const user = await authenticatedAd(request);
  if (!user) return jsonResponse({ error: "Only an Athletic Director can send announcements." }, 403);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  const title = cleanText(body.title, 160);
  const detail = cleanText(body.body, 5000);
  if (!title) return jsonResponse({ error: "Announcement title is required." }, 400);
  const channels = cleanChannels(body.channels);
  if (!channels.length) {
    return jsonResponse({ error: "Choose email, in-app delivery, or both." }, 400);
  }
  const wantsEmail = channels.includes("email");
  const wantsInApp = channels.includes("inapp");
  if (wantsEmail && (!resendApiKey || !emailFrom)) {
    return jsonResponse({ error: "Email is not configured yet. The announcement was still published in the portal." }, 503);
  }

  const roles = cleanRoles(body.roles);
  const grades = cleanGrades(body.grades);
  let recipients: Array<{ id: string; email: string }>;
  try {
    recipients = await recipientsFor(roles, grades);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Could not load recipients." }, 500);
  }
  if (!recipients.length) {
    return jsonResponse({ sent: 0, failed: 0, inApp: 0, total: 0, message: "No recipients matched the audience." });
  }

  const link = safeLink(body.link);
  const portalLink = publicSiteUrl ? `${publicSiteUrl}/#announcements-section` : "";
  const text = [
    title,
    "",
    detail,
    link ? `\nLink: ${link}` : "",
    portalLink ? `\nOpen the Christwood Athletics portal: ${portalLink}` : "\nSign in to the Christwood Athletics portal to view the full announcement."
  ].filter(Boolean).join("\n");
  const subject = `${title} — Christwood Athletics`;

  let inApp = 0;
  if (wantsInApp) {
    try {
      inApp = await sendInApp(recipients, title, detail, link || "#announcements-section");
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : "Could not queue in-app messages." }, 500);
    }
  }

  let sent = 0;
  let failed = 0;
  if (wantsEmail) {
    for (const recipient of recipients.map(item => item.email).filter(Boolean).slice(0, 500)) {
      try {
        await sendEmail(recipient, subject, text);
        sent += 1;
      } catch {
        failed += 1;
      }
    }
  }

  return jsonResponse({ sent, failed, inApp, total: recipients.length, channels });
});
