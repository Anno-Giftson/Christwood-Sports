import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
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

function configured() {
  return Boolean(
    serviceClient &&
    supabaseUrl &&
    anonKey &&
    vapidPublicKey &&
    vapidPrivateKey &&
    vapidSubject
  );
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
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, maxLength);
}

function previewMessage(message: string) {
  const media = /\[MEDIA:(image|video):[^\]]+\]/i.exec(message);
  const text = message.replace(/\[MEDIA:(image|video):[^\]]+\]/gi, "").trim();
  if (text) return text.slice(0, 140);
  if (media?.[1]?.toLowerCase() === "video") return "Sent a video";
  if (media?.[1]?.toLowerCase() === "image") return "Sent a photo";
  return "New message";
}

async function authenticatedUser(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return { error: "Sign in to use push notifications." };

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data, error } = await userClient.auth.getUser(accessToken);
  if (error || !data.user) return { error: "Your session could not be verified." };
  return { user: data.user, userClient };
}

async function profileFor(userId: string) {
  const { data, error } = await serviceClient!
    .from("csw_profiles")
    .select("role,team_id,assigned_team_ids")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not verify the sender.");
  return data;
}

function teamIdsFor(profile: { team_id?: string | null; assigned_team_ids?: string[] | null }) {
  return new Set([profile.team_id, ...(profile.assigned_team_ids || [])].filter(Boolean));
}

async function filterSubscriptionsByPreference(
  subscriptions: Array<{ email: string }>,
  kind: string
) {
  const emails = [...new Set(subscriptions.map(subscription => subscription.email.trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) return [];
  const { data, error } = await serviceClient!.rpc("csw_filter_push_emails", {
    p_emails: emails,
    p_kind: kind
  });
  if (error) throw new Error("Could not apply notification preferences.");
  const allowed = new Set((data || []).map((email: string) => email.toLowerCase()));
  return subscriptions.filter(subscription => allowed.has(subscription.email.toLowerCase()));
}

async function subscriptionsFor(emails?: string[], kind = "general") {
  let query = serviceClient!
    .from("csw_push_subscriptions")
    .select("id,endpoint,p256dh,auth,email,site_url")
    .eq("enabled", true)
    .order("updated_at", { ascending: false })
    .limit(500);

  if (emails) {
    const uniqueEmails = [...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))];
    if (!uniqueEmails.length) return [];
    query = query.in("email", uniqueEmails);
  }

  const { data, error } = await query;
  if (error) throw new Error("Could not load push subscriptions.");
  return filterSubscriptionsByPreference(data || [], kind);
}

async function sendToSubscriptions(
  subscriptions: Array<{ id: string; endpoint: string; p256dh: string; auth: string; email: string; site_url?: string | null }>,
  payload: Record<string, unknown>,
  excludeEmail = "",
  includeSender = false
) {
  const sender = excludeEmail.trim().toLowerCase();
  const recipients = includeSender
    ? subscriptions
    : subscriptions.filter(subscription => subscription.email.toLowerCase() !== sender);
  let sent = 0;
  let failed = 0;
  let removed = 0;

  for (let index = 0; index < recipients.length; index += 20) {
    const batch = recipients.slice(index, index + 20);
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
          await serviceClient!
            .from("csw_push_subscriptions")
            .delete()
            .eq("id", subscription.id);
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

async function pushChatMessage(body: Record<string, unknown>, user: { id: string; email?: string }, userClient: ReturnType<typeof createClient>) {
  const messageId = cleanText(body.messageId, 64);
  if (!/^[0-9a-f-]{36}$/i.test(messageId)) return jsonResponse({ error: "Invalid message." }, 400);

  const { data: message, error } = await serviceClient!
    .from("csw_chat_messages")
    .select("id,sender_id,sender_name,channel_id,team_id,message")
    .eq("id", messageId)
    .maybeSingle();
  if (error || !message) return jsonResponse({ error: "Message not found." }, 404);
  if (message.sender_id !== user.id) return jsonResponse({ error: "You can only notify for your own messages." }, 403);

  const { data: allowed, error: accessError } = await userClient.rpc("can_access_csw_chat_channel", {
    _channel_id: message.channel_id,
    _team_id: message.team_id
  });
  if (accessError || allowed !== true) return jsonResponse({ error: "You cannot notify this channel." }, 403);

  const { data: channel } = await serviceClient!
    .from("csw_chat_channels")
    .select("name")
    .eq("id", message.channel_id)
    .maybeSingle();
  const { data: recipients, error: recipientError } = await serviceClient!
    .rpc("csw_chat_push_recipients", { _channel_id: message.channel_id });
  if (recipientError) return jsonResponse({ error: "Could not load channel recipients." }, 500);

  const emails = (recipients || []).map((row: { email: string }) => row.email);
  const subscriptions = await subscriptionsFor(emails, "chat");
  const channelName = cleanText(channel?.name, 80) || "Team Chat";
  const result = await sendToSubscriptions(subscriptions, {
    title: `${cleanText(message.sender_name, 60) || "Christwood Athletics"} • ${channelName}`,
    body: previewMessage(message.message || ""),
    url: `./?push=chat&channel=${encodeURIComponent(message.channel_id)}`,
    action: "chat",
    channelId: message.channel_id
  }, user.email || "");

  return jsonResponse({
    ...result,
    message: subscriptions.length
      ? `${result.sent} push alert(s) sent${result.failed ? `; ${result.failed} failed` : ""}.`
      : "No enabled push subscriptions are available for this channel."
  });
}

async function announcementRecipientEmails(roles: string[], grades: string[]) {
  if (!roles.length || roles.includes("PUBLIC") || roles.includes("ALL")) return null;
  const emails = new Set<string>();

  if (roles.includes("STUDENTS")) {
    let query = serviceClient!.from("csw_profiles").select("email").eq("role", "STUDENT").limit(5000);
    if (grades.length) query = query.in("grade", grades);
    const { data, error } = await query;
    if (error) throw new Error("Could not load student recipients.");
    (data || []).forEach((row: { email?: string }) => { if (row.email) emails.add(row.email.toLowerCase()); });
  }

  if (roles.includes("COACHES")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "COACH")
      .limit(5000);
    if (error) throw new Error("Could not load coach recipients.");
    (data || []).forEach((row: { email?: string }) => { if (row.email) emails.add(row.email.toLowerCase()); });
  }

  if (roles.includes("STAFF")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .in("role", ["AD", "COACH", "NURSE", "SUPERVISOR"])
      .limit(5000);
    if (error) throw new Error("Could not load staff recipients.");
    (data || []).forEach((row: { email?: string }) => { if (row.email) emails.add(row.email.toLowerCase()); });
  }

  if (roles.includes("ADMINS")) {
    const { data, error } = await serviceClient!
      .from("csw_profiles")
      .select("email")
      .eq("role", "AD")
      .limit(5000);
    if (error) throw new Error("Could not load athletic director recipients.");
    (data || []).forEach((row: { email?: string }) => { if (row.email) emails.add(row.email.toLowerCase()); });
  }

  if (roles.includes("PARENTS")) {
    if (!grades.length) {
      const { data, error } = await serviceClient!.from("csw_parent_profiles").select("email").limit(5000);
      if (error) throw new Error("Could not load parent recipients.");
      (data || []).forEach((row: { email?: string }) => { if (row.email) emails.add(row.email.toLowerCase()); });
    } else {
      const { data: students, error: studentError } = await serviceClient!
        .from("csw_profiles")
        .select("email")
        .eq("role", "STUDENT")
        .in("grade", grades)
        .limit(5000);
      if (studentError) throw new Error("Could not load student recipients.");
      const studentEmails = (students || []).map((row: { email?: string }) => String(row.email || "").toLowerCase()).filter(Boolean);
      if (studentEmails.length) {
        const { data: links, error: linkError } = await serviceClient!
          .from("csw_parent_links")
          .select("parent_id")
          .in("student_email", studentEmails)
          .limit(5000);
        if (linkError) throw new Error("Could not load parent links.");
        const parentIds = [...new Set((links || []).map((row: { parent_id?: string }) => row.parent_id).filter(Boolean))];
        if (parentIds.length) {
          const { data: parents, error: parentError } = await serviceClient!
            .from("csw_parent_profiles")
            .select("email")
            .in("id", parentIds)
            .limit(5000);
          if (parentError) throw new Error("Could not load parent recipients.");
          (parents || []).forEach((row: { email?: string }) => { if (row.email) emails.add(row.email.toLowerCase()); });
        }
      }
    }
  }

  return [...emails];
}

async function acknowledgedEmails(announcementId: string) {
  const { data: acks, error } = await serviceClient!
    .from("csw_announcement_acknowledgements")
    .select("user_id")
    .eq("announcement_id", announcementId)
    .limit(5000);
  if (error || !acks?.length) return new Set<string>();
  const acknowledgedIds = [...new Set(acks.map((row: { user_id?: string }) => row.user_id).filter(Boolean))];
  if (!acknowledgedIds.length) return new Set<string>();
  const [{ data: profiles }, { data: parents }] = await Promise.all([
    serviceClient!.from("csw_profiles").select("email").in("id", acknowledgedIds),
    serviceClient!.from("csw_parent_profiles").select("email").in("id", acknowledgedIds)
  ]);
  const emails = new Set<string>();
  [...(profiles || []), ...(parents || [])].forEach((row: { email?: string }) => {
    const email = String(row.email || "").trim().toLowerCase();
    if (email) emails.add(email);
  });
  return emails;
}

async function pushAnnouncement(body: Record<string, unknown>, profile: { role?: string }, user: { email?: string }) {
  if (profile.role !== "AD") return jsonResponse({ error: "Only an Athletic Director can send announcement pushes." }, 403);
  const title = cleanText(body.title, 160);
  const detail = cleanText(body.body, 500);
  if (!title) return jsonResponse({ error: "Announcement title is required." }, 400);

  const roles = Array.isArray(body.audienceRoles)
    ? body.audienceRoles.map(value => cleanText(value, 20).toUpperCase()).filter(Boolean).slice(0, 8)
    : [];
  const grades = Array.isArray(body.audienceGrades)
    ? body.audienceGrades.map(value => cleanText(value, 20)).filter(Boolean).slice(0, 20)
    : [];
  const emails = await announcementRecipientEmails(roles, grades);
  const announcementId = cleanText(body.announcementId, 80);
  if (emails !== null && !emails.length) {
    return jsonResponse({ skipped: true, reason: "No push subscribers match this announcement audience." });
  }

  let subscriptions = await subscriptionsFor(emails ?? undefined, "announcement");
  const acknowledged = body.reminder === true && announcementId
    ? await acknowledgedEmails(announcementId)
    : new Set<string>();
  if (acknowledged.size) {
    subscriptions = subscriptions.filter(subscription => !acknowledged.has(subscription.email.toLowerCase()));
    if (!subscriptions.length) {
      return jsonResponse({ skipped: true, reason: "Everyone in this audience has already acknowledged." });
    }
  }
  const result = await sendToSubscriptions(subscriptions, {
    title: body.urgent === true
      ? "Urgent athletics announcement"
      : body.reminder === true ? "Athletics announcement reminder" : "New athletics announcement",
    body: `${title}${detail ? ` — ${detail}` : ""}`.slice(0, 180),
    url: "./?push=news",
    action: "news"
  }, user.email || "", true);

  return jsonResponse({
    ...result,
    message: subscriptions.length
      ? `${result.sent} push alert(s) sent${result.failed ? `; ${result.failed} failed` : ""}.`
      : "No enabled push subscriptions are available."
  });
}

async function pushGame(
  body: Record<string, unknown>,
  profile: { role?: string; team_id?: string | null; assigned_team_ids?: string[] | null },
  user: { email?: string },
  mode: "game" | "schedule" | "score"
) {
  if (!["AD", "COACH"].includes(profile.role || "")) {
    return jsonResponse({ error: "Only authorized staff can send schedule pushes." }, 403);
  }
  const teamId = cleanText(body.teamId, 80);
  if (!teamId) return jsonResponse({ error: "Team is required." }, 400);
  if (profile.role === "COACH" && !teamIdsFor(profile).has(teamId)) {
    return jsonResponse({ error: "You can only notify your assigned programs." }, 403);
  }

  const teamName = cleanText(body.teamName, 120) || "Christwood";
  const opponent = cleanText(body.opponent, 120) || "TBD";
  const date = cleanText(body.date, 40);
  const time = cleanText(body.time, 40);
  const location = cleanText(body.location, 160);
  const homeAway = cleanText(body.homeAway, 20);
  const score = cleanText(body.score, 40);
  const status = cleanText(body.status, 40);
  const detail = mode === "score"
    ? [score, opponent, status, date].filter(Boolean).join(" • ")
    : [status, homeAway, opponent, date, time, location].filter(Boolean).join(" • ");
  const title = mode === "score"
    ? `Score update: ${teamName}`
    : mode === "schedule"
      ? `Schedule change: ${teamName}`
      : `Schedule update: ${teamName}`;

  const { data: recipients, error: recipientError } = await serviceClient!
    .rpc("csw_game_push_recipients", { p_team_id: teamId });
  if (recipientError) return jsonResponse({ error: "Could not load team recipients." }, 500);

  const emails = (recipients || []).filter((email: unknown): email is string => typeof email === "string");
  const kind = mode === "score" ? "scores" : "schedule";
  const subscriptions = await subscriptionsFor(emails, kind);
  const result = await sendToSubscriptions(subscriptions, {
    title,
    body: detail.slice(0, 180),
    url: mode === "score" ? "./?push=score" : "./?push=schedule",
    action: mode === "score" ? "score" : "schedule"
  }, user.email || "");

  return jsonResponse({
    ...result,
    message: subscriptions.length
      ? `${result.sent} push alert(s) sent${result.failed ? `; ${result.failed} failed` : ""}.`
      : "No enabled push subscriptions are available for this team."
  });
}

async function pushVolunteerReminder(
  body: Record<string, unknown>,
  profile: { role?: string; team_id?: string | null; assigned_team_ids?: string[] | null },
  user: { email?: string }
) {
  if (!["AD", "COACH"].includes(profile.role || "")) {
    return jsonResponse({ error: "Only authorized staff can send volunteer reminders." }, 403);
  }
  const signupId = cleanText(body.signupId, 60);
  const requestedTeamId = cleanText(body.teamId, 80);
  const requestedEmail = cleanText(body.email, 320).toLowerCase();
  let signupQuery = serviceClient!
    .from("csw_volunteer_signups")
    .select("team_id,email")
    .limit(1);
  signupQuery = signupId
    ? signupQuery.eq("id", signupId)
    : signupQuery.eq("team_id", requestedTeamId).eq("email", requestedEmail);
  const { data: signups, error: signupError } = await signupQuery;
  if (signupError) return jsonResponse({ error: "Could not load the volunteer signup." }, 500);
  const signup = (signups || [])[0] as { team_id?: string; email?: string } | undefined;
  if (!signup?.team_id || !signup.email) return jsonResponse({ error: "Volunteer signup not found." }, 404);
  const teamId = signup.team_id;
  const email = String(signup.email).trim().toLowerCase();
  const title = cleanText(body.title, 160) || "Volunteer reminder";
  const detail = cleanText(body.body, 500);
  if (profile.role === "COACH" && !teamIdsFor(profile).has(teamId)) {
    return jsonResponse({ error: "You can only notify your assigned programs." }, 403);
  }

  const subscriptions = await subscriptionsFor([email], "volunteer");
  const result = await sendToSubscriptions(subscriptions, {
    title,
    body: detail.slice(0, 180),
    url: "./?push=volunteer",
    action: "volunteer"
  }, user.email || "");

  return jsonResponse({
    ...result,
    message: subscriptions.length
      ? `${result.sent} push alert(s) sent${result.failed ? `; ${result.failed} failed` : ""}.`
      : "No enabled push subscription is available for this volunteer."
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  if (!configured()) return jsonResponse({ error: "Push notifications are not configured yet." }, 503);

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 16_000) return jsonResponse({ error: "Request is too large." }, 413);
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid request." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  try {
    const auth = await authenticatedUser(request);
    if ("error" in auth) return jsonResponse({ error: auth.error }, 401);
    const profile = await profileFor(auth.user.id);
    if (!profile) return jsonResponse({ error: "Portal profile not found." }, 403);

    if (body.type === "chat") return await pushChatMessage(body, auth.user, auth.userClient);
    if (body.type === "announcement") return await pushAnnouncement(body, profile, auth.user);
    if (body.type === "game") return await pushGame(body, profile, auth.user, "game");
    if (body.type === "schedule") return await pushGame(body, profile, auth.user, "schedule");
    if (body.type === "score") return await pushGame(body, profile, auth.user, "score");
    if (body.type === "volunteer_reminder") return await pushVolunteerReminder(body, profile, auth.user);
    return jsonResponse({ error: "Unsupported push type." }, 400);
  } catch (error) {
    console.error("Push notification request failed:", error instanceof Error ? error.message : "unknown error");
    return jsonResponse({ error: "The push notification service is temporarily unavailable." }, 500);
  }
});
