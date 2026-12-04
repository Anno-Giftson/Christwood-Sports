const CLOUDINARY_MEDIA_CONFIG = {
  cloudName: "x34fc7dq",
  uploadFunction: "cloudinary-media"
};

if (typeof window !== "undefined" && (window.CHRISTWOOD_CLOUDINARY_MEDIA_CONFIG || window.FORCES_CLOUDINARY_MEDIA_CONFIG)) {
  Object.assign(CLOUDINARY_MEDIA_CONFIG, window.CHRISTWOOD_CLOUDINARY_MEDIA_CONFIG || window.FORCES_CLOUDINARY_MEDIA_CONFIG);
}

function isCloudinaryMediaConfigured() {
  return Boolean(CLOUDINARY_MEDIA_CONFIG.cloudName);
}

function isCloudinaryMediaEnabled() {
  return isCloudinaryMediaConfigured() && typeof supabaseClient !== "undefined" && Boolean(supabaseClient);
}

function getCloudinaryStorageRef(resourceType, publicId) {
  if (!["image", "video"].includes(resourceType) || !publicId) return "";
  return `cloudinary:${resourceType}:${publicId}`;
}

function isCloudinaryMediaRef(value) {
  return /^cloudinary:(image|video):.+/.test(String(value || ""));
}

function getCloudinaryAssetFromRef(value) {
  const match = /^cloudinary:(image|video):(.+)$/.exec(String(value || "").trim());
  return match ? { resourceType: match[1], publicId: match[2] } : null;
}

function getCloudinaryAssetFromUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.origin !== "https://res.cloudinary.com") return null;
    if (!CLOUDINARY_MEDIA_CONFIG.cloudName) return null;

    const parts = url.pathname.split("/").filter(Boolean).map(part => decodeURIComponent(part));
    if (parts.length < 4) return null;
    const [cloudName, resourceType, action] = parts;
    if (cloudName !== CLOUDINARY_MEDIA_CONFIG.cloudName) return null;
    if (action !== "upload" || !["image", "video"].includes(resourceType)) return null;

    let rest = parts.slice(3);
    const versionIndex = rest.findIndex(part => /^v\d+$/.test(part));
    if (versionIndex >= 0) rest = rest.slice(versionIndex + 1);
    if (!rest.length) return null;

    let publicId = rest.join("/");
    const slash = publicId.lastIndexOf("/");
    const filename = publicId.slice(slash + 1);
    const dot = filename.lastIndexOf(".");
    if (dot > 0) publicId = `${publicId.slice(0, slash + 1)}${filename.slice(0, dot)}`;
    return publicId ? { resourceType, publicId } : null;
  } catch {
    return null;
  }
}

function getCloudinaryStorageRefFromUrl(value) {
  const asset = getCloudinaryAssetFromUrl(value);
  return asset ? getCloudinaryStorageRef(asset.resourceType, asset.publicId) : "";
}

function isCloudinaryMediaUrl(value) {
  return Boolean(getCloudinaryAssetFromUrl(value));
}

function cloudinaryFolderForPath(storagePath) {
  const path = String(storagePath || "");
  if (path.startsWith("pages/")) return "christwood-school/pages";
  if (path.startsWith("announcements/")) return "christwood-school/announcements";
  return "christwood-school/team-photos";
}

async function callCloudinaryMediaFunction(body) {
  if (!supabaseClient) throw new Error("Cloud connection is unavailable.");
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionError || !accessToken) throw new Error("Sign in again to manage media.");

  const cfg = (typeof state !== "undefined" && state.supabaseConfig) || SUPABASE_DEFAULT;
  const response = await fetch(`${cfg.url}/functions/v1/${CLOUDINARY_MEDIA_CONFIG.uploadFunction}`, {
    method: "POST",
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || "Media storage request failed.");
  return payload;
}

async function uploadCloudinaryMediaObject(file, storagePath) {
  if (!isCloudinaryMediaEnabled()) {
    return { ok: false, error: "Cloudinary media storage is not configured." };
  }

  try {
    const signature = await callCloudinaryMediaFunction({
      action: "sign",
      folder: cloudinaryFolderForPath(storagePath)
    });
    if (!signature?.uploadUrl || !signature?.apiKey || !signature?.signature) {
      throw new Error("Cloudinary did not return upload credentials.");
    }

    const form = new FormData();
    form.append("file", file, file.name || "upload");
    form.append("api_key", signature.apiKey);
    form.append("timestamp", String(signature.timestamp));
    form.append("signature", signature.signature);
    form.append("folder", signature.folder);

    const response = await fetch(signature.uploadUrl, { method: "POST", body: form });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.error) {
      throw new Error(payload?.error?.message || "Cloudinary rejected the upload.");
    }
    if (!payload?.secure_url || !payload?.public_id || !payload?.resource_type) {
      throw new Error("Cloudinary returned an incomplete response.");
    }

    const publicId = String(payload.public_id);
    const fullPublicId = publicId.startsWith(`${signature.folder}/`) ? publicId : `${signature.folder}/${publicId}`;
    return {
      ok: true,
      publicUrl: payload.secure_url,
      storagePath: getCloudinaryStorageRef(payload.resource_type, fullPublicId),
      mimeType: payload.resource_type === "video" ? "video/mp4" : "image/jpeg",
      bytes: payload.bytes || file.size || 0
    };
  } catch (error) {
    return { ok: false, error: error?.message || "Cloudinary upload failed." };
  }
}

async function deleteCloudinaryMediaObject(value) {
  const asset = getCloudinaryAssetFromRef(value) || getCloudinaryAssetFromUrl(value);
  if (!asset) return { ok: true };
  if (!isCloudinaryMediaEnabled()) return { ok: false, error: "Cloudinary media storage is not configured." };

  try {
    await callCloudinaryMediaFunction({
      action: "delete",
      publicId: asset.publicId,
      resourceType: asset.resourceType
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error?.message || "Cloudinary delete failed." };
  }
}
