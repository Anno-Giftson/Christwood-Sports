const SANITY_MEDIA_CONFIG = {
  projectId: "", // Set this to enable public photo/video storage on Sanity.
  dataset: "production",
  uploadFunction: "sanity-media"
};

if (typeof window !== "undefined" && window.FORCES_SANITY_MEDIA_CONFIG) {
  Object.assign(SANITY_MEDIA_CONFIG, window.FORCES_SANITY_MEDIA_CONFIG);
}

function isSanityMediaConfigured() {
  return Boolean(SANITY_MEDIA_CONFIG.projectId && SANITY_MEDIA_CONFIG.dataset);
}

function isSanityMediaEnabled() {
  return isSanityMediaConfigured() && typeof supabaseClient !== "undefined" && Boolean(supabaseClient);
}

function getSanityStorageRef(assetId) {
  return assetId ? `sanity:${assetId}` : "";
}

function isSanityMediaRef(value) {
  return String(value || "").startsWith("sanity:");
}

function getSanityAssetIdFromUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.origin !== "https://cdn.sanity.io") return "";
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 4 || !["images", "files"].includes(parts[0])) return "";
    if (SANITY_MEDIA_CONFIG.projectId && parts[1] !== SANITY_MEDIA_CONFIG.projectId) return "";
    const filename = decodeURIComponent(parts[3]);
    const dot = filename.lastIndexOf(".");
    const stem = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot + 1) : "";
    if (!stem) return "";
    return `${parts[0] === "images" ? "image" : "file"}-${stem}${extension ? `-${extension}` : ""}`;
  } catch {
    return "";
  }
}

function getSanityAssetId(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (isSanityMediaRef(text)) return text.slice("sanity:".length);
  return getSanityAssetIdFromUrl(text);
}

function isSanityMediaUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.origin !== "https://cdn.sanity.io") return false;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 4 || !["images", "files"].includes(parts[0])) return false;
    return !SANITY_MEDIA_CONFIG.projectId || parts[1] === SANITY_MEDIA_CONFIG.projectId;
  } catch {
    return false;
  }
}

async function callSanityMediaFunction(body) {
  if (!supabaseClient) throw new Error("Cloud connection is unavailable.");
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionError || !accessToken) throw new Error("Sign in again to manage media.");

  const cfg = (typeof state !== "undefined" && state.supabaseConfig) || SUPABASE_DEFAULT;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const response = await fetch(`${cfg.url}/functions/v1/${SANITY_MEDIA_CONFIG.uploadFunction}`, {
    method: "POST",
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${accessToken}`,
      ...(isForm ? {} : { "Content-Type": "application/json" })
    },
    body: isForm ? body : JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || "Media storage request failed.");
  return payload;
}

async function uploadSanityMediaObject(file, storagePath) {
  if (!isSanityMediaEnabled()) {
    return { ok: false, error: "Sanity media storage is not configured." };
  }
  const form = new FormData();
  form.append("file", file, file.name || "upload");
  form.append("storagePath", storagePath || "");
  try {
    const payload = await callSanityMediaFunction(form);
    if (!payload?.assetId || !payload?.url) throw new Error("Sanity did not return a file link.");
    return {
      ok: true,
      publicUrl: payload.url,
      storagePath: getSanityStorageRef(payload.assetId),
      sanityAssetId: payload.assetId
    };
  } catch (error) {
    return { ok: false, error: error?.message || "Sanity upload failed." };
  }
}

async function deleteSanityMediaObject(value) {
  const assetId = getSanityAssetId(value);
  if (!assetId) return { ok: true };
  if (!isSanityMediaEnabled()) return { ok: false, error: "Sanity media storage is not configured." };
  try {
    await callSanityMediaFunction({ action: "delete", assetId });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error?.message || "Sanity delete failed." };
  }
}
