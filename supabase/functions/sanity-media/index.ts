import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const sanityProjectId = Deno.env.get("SANITY_PROJECT_ID") || "";
const sanityDataset = Deno.env.get("SANITY_DATASET") || "production";
const sanityToken = Deno.env.get("SANITY_API_TOKEN") || "";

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

const allowedTypes = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/ogg", "video/quicktime", "video/webm"
]);

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function configured() {
  return Boolean(supabaseUrl && anonKey && serviceClient && sanityProjectId && sanityDataset && sanityToken);
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, maxLength);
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
  return { user: data.user, userClient };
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

async function uploadAsset(request: Request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 55 * 1024 * 1024) return jsonResponse({ error: "Choose a file smaller than 50 MB." }, 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ error: "Invalid upload request." }, 400);
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size <= 0) return jsonResponse({ error: "Choose a file to upload." }, 400);
  if (file.size > 50 * 1024 * 1024) return jsonResponse({ error: "Choose a file smaller than 50 MB." }, 413);
  const contentType = (file.type || "").toLowerCase();
  if (!allowedTypes.has(contentType)) return jsonResponse({ error: "Choose a supported image or video file." }, 415);

  const isImage = contentType.startsWith("image/");
  const label = cleanText(form.get("storagePath"), 200);
  const endpoint = new URL(`https://${sanityProjectId}.api.sanity.io/v2024-06-24/assets/${isImage ? "images" : "files"}/${sanityDataset}`);
  endpoint.searchParams.set("filename", cleanText(file.name, 120) || "upload");
  if (label) endpoint.searchParams.set("label", label);

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sanityToken}`,
      "Content-Type": contentType
    },
    body: await file.arrayBuffer()
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Sanity upload failed:", response.status, payload?.error || payload?.message || "unknown error");
    return jsonResponse({ error: "The media service rejected the upload." }, 502);
  }

  const document = payload?.document || payload;
  if (!document?._id || !document?.url) {
    console.error("Sanity upload returned an unexpected payload.");
    return jsonResponse({ error: "The media service returned an incomplete response." }, 502);
  }

  return jsonResponse({
    assetId: document._id,
    url: document.url,
    mimeType: document.mimeType || contentType,
    size: document.size || file.size
  });
}

async function deleteAsset(body: Record<string, unknown>) {
  const assetId = cleanText(body.assetId, 200);
  if (!/^(image|file)-[A-Za-z0-9_-]+$/.test(assetId)) {
    return jsonResponse({ error: "Invalid media asset." }, 400);
  }

  const response = await fetch(`https://${sanityProjectId}.api.sanity.io/v2024-06-24/data/mutate/${sanityDataset}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sanityToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ mutations: [{ delete: { id: assetId } }] })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Sanity delete failed:", response.status, payload?.error || payload?.message || "unknown error");
    return jsonResponse({ error: "The media service could not delete the file." }, 502);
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

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) return await uploadAsset(request);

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

    if (body.action === "delete") return await deleteAsset(body);
    return jsonResponse({ error: "Unsupported media action." }, 400);
  } catch (error) {
    console.error("Sanity media request failed:", error instanceof Error ? error.message : "unknown error");
    return jsonResponse({ error: "The media service is temporarily unavailable." }, 500);
  }
});
