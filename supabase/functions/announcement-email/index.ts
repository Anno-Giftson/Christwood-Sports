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

function addEmails(target: Set<string>, rows: Array<{ email?: string }> | null) {
  (rows || []).forEach(row => {
    const email = cleanText(row.email, 320).toLowerCase();
    if (email) target.add(email);
  });
}

async function recipientsFor(roles: string[], grades: string[]) {
  const emails = new Set<string>();
  const wantsAll = !roles.length || roles.includes("PUBLIC") || roles.includes("ALL");

  if (wantsAll || roles.includes("STUDENTS")) {
    let query = serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "STUDENT")
      .limit(5000);
    if (grades.length) query = query.in("grade", grades);
    const { data, error } = await query;
    if (error) throw new Error("Could not load student emails.");
    addEmails(emails, data);
  }

  if (wantsAll || roles.includes("PARENTS")) {
    if (!grades.length) {
      const { data, error } = await serviceClient!.from("csw_parent_profiles").select("email").limit(5000);
      if (error) throw new Error("Could not load parent emails.");
      addEmails(emails, data);
    } else {
      const { data: students, error: studentError } = await serviceClient!
        .from("csw_profiles")
        .select("email")
        .eq("role", "STUDENT")
        .in("grade", grades)
        .limit(5000);
      if (studentError) throw new Error("Could not load student emails for the selected grades.");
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
            .select("email")
            .in("id", parentIds)
            .limit(5000);
          if (parentError) throw new Error("Could not load parent emails.");
          addEmails(emails, parents);
        }
      }
    }
  }

  if (wantsAll || roles.includes("COACHES")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "COACH")
      .limit(5000);
    if (error) throw new Error("Could not load coach emails.");
    addEmails(emails, data);
  }

  if (wantsAll || roles.includes("STAFF")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .in("role", ["AD", "COACH", "NURSE", "SUPERVISOR"])
      .limit(5000);
    if (error) throw new Error("Could not load staff emails.");
    addEmails(emails, data);
  }

  if (wantsAll || roles.includes("ADMINS")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "AD")
      .limit(5000);
    if (error) throw new Error("Could not load athletic director emails.");
    addEmails(emails, data);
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
  if (!user) return jsonResponse({ error: "Only an Athletic Director can email announcements." }, 403);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  const title = cleanText(body.title, 160);
  const detail = cleanText(body.body, 5000);
  if (!title) return jsonResponse({ error: "Announcement title is required." }, 400);
  if (!resendApiKey || !emailFrom) {
    return jsonResponse({ error: "Email is not configured yet. The announcement was still published in the portal." }, 503);
  }

  const roles = cleanRoles(body.roles);
  const grades = cleanGrades(body.grades);
  let recipients: string[];
  try {
    recipients = await recipientsFor(roles, grades);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Could not load recipients." }, 500);
  }
  if (!recipients.length) {
    return jsonResponse({ sent: 0, failed: 0, total: 0, message: "No email recipients matched the audience." });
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

  let sent = 0;
  let failed = 0;
  for (const recipient of recipients.slice(0, 500)) {
    try {
      await sendEmail(recipient, subject, text);
      sent += 1;
    } catch {
      failed += 1;
    }
  }

  return jsonResponse({ sent, failed, total: recipients.length });
});
