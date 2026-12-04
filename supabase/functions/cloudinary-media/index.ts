import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const cloudinaryCloudName = Deno.env.get("CLOUDINARY_CLOUD_NAME") || "";
const cloudinaryApiKey = Deno.env.get("CLOUDINARY_API_KEY") || "";
const cloudinaryApiSecret = Deno.env.get("CLOUDINARY_API_SECRET") || "";

const allowedFolders = new Set([
  "christwood-school/team-photos",
  "christwood-school/announcements",
  "christwood-school/pages"
]);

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

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function configured() {
  return Boolean(
    supabaseUrl && anonKey && serviceClient &&
    cloudinaryCloudName && cloudinaryApiKey && cloudinaryApiSecret
  );
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, maxLength);
}

async function sha1Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function authenticatedUser(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return { error: "Sign in to manage media." };

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data, error } = await userClient.auth.getUser(accessToken);
  if (error || !data.user) return { error: "Your session could not be verified." };
  return { user: data.user };
}

async function canManageMedia(userId: string) {
  const { data, error } = await serviceClient!
    .from("csw_profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not verify your portal role.");
  return data?.role === "AD" || data?.role === "COACH";
}

async function signUpload(body: Record<string, unknown>) {
  const folder = cleanText(body.folder, 120) || "christwood-school/team-photos";
  if (!allowedFolders.has(folder)) return jsonResponse({ error: "Invalid media folder." }, 400);

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await sha1Hex(`folder=${folder}&timestamp=${timestamp}${cloudinaryApiSecret}`);
  return jsonResponse({
    cloudName: cloudinaryCloudName,
    apiKey: cloudinaryApiKey,
    timestamp,
    signature,
    folder,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/auto/upload`
  });
}

async function deleteAsset(body: Record<string, unknown>) {
  const publicId = cleanText(body.publicId, 300);
  const resourceType = body.resourceType === "video" ? "video" : body.resourceType === "image" ? "image" : "";
  if (!publicId || !resourceType) return jsonResponse({ error: "Invalid media asset." }, 400);

  const endpoint = new URL(`https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/resources/${resourceType}/upload`);
  endpoint.searchParams.set("public_ids[]", publicId);
  endpoint.searchParams.set("invalidate", "true");

  const response = await fetch(endpoint, {
    method: "DELETE",
    headers: {
      Authorization: `Basic ${btoa(`${cloudinaryApiKey}:${cloudinaryApiSecret}`)}`
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 404) {
    console.error("Cloudinary delete failed:", response.status, payload?.error?.message || "unknown error");
    return jsonResponse({ error: "Cloudinary could not delete the file." }, 502);
  }

  return jsonResponse({ deleted: true });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  if (!configured()) return jsonResponse({ error: "Public media storage is not configured yet." }, 503);

  try {
    const auth = await authenticatedUser(request);
    if ("error" in auth) return jsonResponse({ error: auth.error }, 401);
    if (!(await canManageMedia(auth.user.id))) return jsonResponse({ error: "Only athletics staff can manage public media." }, 403);

    let body: Record<string, unknown>;
    try {
      const rawBody = await request.text();
      if (rawBody.length > 2_000) return jsonResponse({ error: "Request is too large." }, 413);
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonResponse({ error: "Invalid request." }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid request." }, 400);
    }

    if (body.action === "sign") return await signUpload(body);
    if (body.action === "delete") return await deleteAsset(body);
    return jsonResponse({ error: "Unsupported media action." }, 400);
  } catch (error) {
    console.error("Cloudinary media request failed:", error instanceof Error ? error.message : "unknown error");
    return jsonResponse({ error: "The media service is temporarily unavailable." }, 500);
  }
});
