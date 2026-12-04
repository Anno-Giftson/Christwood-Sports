const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/media-storage.js"), "utf8");
const context = vm.createContext({ console, URL, FormData, File, fetch });
vm.runInContext(
  `${source}\n;globalThis.__media = { CLOUDINARY_MEDIA_CONFIG, isCloudinaryMediaConfigured, isCloudinaryMediaUrl, getCloudinaryAssetFromUrl, getCloudinaryAssetFromRef, getCloudinaryStorageRef, getCloudinaryStorageRefFromUrl, isCloudinaryMediaRef };`,
  context
);
const media = context.__media;

test("Cloudinary image URLs resolve to a resource type and public id", () => {
  const asset = media.getCloudinaryAssetFromUrl("https://res.cloudinary.com/x34fc7dq/image/upload/v1712345678/christwood-school/team-photos/abc123.jpg");
  assert.equal(asset.resourceType, "image");
  assert.equal(asset.publicId, "christwood-school/team-photos/abc123");
});

test("Cloudinary video URLs resolve to a resource type and public id", () => {
  const asset = media.getCloudinaryAssetFromUrl("https://res.cloudinary.com/x34fc7dq/video/upload/v1712345678/christwood-school/announcements/clip.mp4");
  assert.equal(asset.resourceType, "video");
  assert.equal(asset.publicId, "christwood-school/announcements/clip");
});

test("Cloudinary transformation segments are skipped when finding the public id", () => {
  const asset = media.getCloudinaryAssetFromUrl("https://res.cloudinary.com/x34fc7dq/image/upload/c_fill,w_300/v1712345678/christwood-school/pages/hero.jpg");
  assert.equal(asset.resourceType, "image");
  assert.equal(asset.publicId, "christwood-school/pages/hero");
});

test("stored Cloudinary references resolve without a URL", () => {
  const asset = media.getCloudinaryAssetFromRef("cloudinary:image:christwood-school/team-photos/abc123");
  assert.equal(asset.resourceType, "image");
  assert.equal(asset.publicId, "christwood-school/team-photos/abc123");
  assert.equal(
    media.getCloudinaryStorageRef("image", "christwood-school/team-photos/abc123"),
    "cloudinary:image:christwood-school/team-photos/abc123"
  );
  assert.equal(
    media.getCloudinaryStorageRefFromUrl("https://res.cloudinary.com/x34fc7dq/video/upload/v123/christwood-school/announcements/clip.mp4"),
    "cloudinary:video:christwood-school/announcements/clip"
  );
  assert.equal(media.isCloudinaryMediaRef("cloudinary:video:christwood-school/announcements/clip"), true);
});

test("only this Cloudinary cloud's image and video URLs are trusted", () => {
  assert.equal(media.isCloudinaryMediaUrl("https://res.cloudinary.com/x34fc7dq/image/upload/v123/christwood-school/team-photos/photo.jpg"), true);
  assert.equal(media.isCloudinaryMediaUrl("https://res.cloudinary.com/x34fc7dq/video/upload/v123/christwood-school/announcements/clip.mp4"), true);
  assert.equal(media.isCloudinaryMediaUrl("https://res.cloudinary.com/other-cloud/image/upload/v123/christwood-school/photo.jpg"), false);
  assert.equal(media.isCloudinaryMediaUrl("https://res.cloudinary.com/x34fc7dq/raw/upload/v123/christwood-school/file.pdf"), false);
  assert.equal(media.isCloudinaryMediaUrl("http://res.cloudinary.com/x34fc7dq/image/upload/v123/christwood-school/photo.jpg"), false);
});

test("Cloudinary media is configured by the cloud name", () => {
  assert.equal(media.isCloudinaryMediaConfigured(), true);
  media.CLOUDINARY_MEDIA_CONFIG.cloudName = "";
  assert.equal(media.isCloudinaryMediaConfigured(), false);
  media.CLOUDINARY_MEDIA_CONFIG.cloudName = "x34fc7dq";
});

test("Cloudinary uploads sign through the Edge Function and post directly to Cloudinary", async () => {
  const calls = [];
  const context = vm.createContext({
    console,
    URL,
    FormData,
    File,
    supabaseClient: {
      auth: {
        getSession: async () => ({ data: { session: { access_token: "session-token" } }, error: null })
      }
    },
    state: { supabaseConfig: { url: "https://project.supabase.co", anonKey: "anon-key" } },
    SUPABASE_DEFAULT: { url: "https://project.supabase.co", anonKey: "anon-key" },
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (String(url).includes("/functions/v1/cloudinary-media")) {
        return {
          ok: true,
          json: async () => ({
            cloudName: "x34fc7dq",
            apiKey: "cloud-key",
            timestamp: 1712345678,
            signature: "signed-value",
            folder: "christwood-school/team-photos",
            uploadUrl: "https://api.cloudinary.com/v1_1/x34fc7dq/auto/upload"
          })
        };
      }
      return {
        ok: true,
        json: async () => ({
          secure_url: "https://res.cloudinary.com/x34fc7dq/image/upload/v123/christwood-school/team-photos/abc123.jpg",
          public_id: "christwood-school/team-photos/abc123",
          resource_type: "image",
          bytes: 123
        })
      };
    }
  });
  vm.runInContext(
    `${source}\n;globalThis.__upload = { uploadCloudinaryMediaObject, deleteCloudinaryMediaObject };`,
    context
  );

  const file = new File(["image-bytes"], "photo.jpg", { type: "image/jpeg" });
  const uploaded = await context.__upload.uploadCloudinaryMediaObject(file, "fall-fb/photo.jpg");
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.publicUrl, "https://res.cloudinary.com/x34fc7dq/image/upload/v123/christwood-school/team-photos/abc123.jpg");
  assert.equal(uploaded.storagePath, "cloudinary:image:christwood-school/team-photos/abc123");
  assert.equal(calls[0].url, "https://project.supabase.co/functions/v1/cloudinary-media");
  assert.equal(calls[0].options.headers.Authorization, "Bearer session-token");
  assert.equal(JSON.parse(calls[0].options.body).action, "sign");
  assert.equal(calls[1].url, "https://api.cloudinary.com/v1_1/x34fc7dq/auto/upload");
  assert.equal(calls[1].options.body.get("api_key"), "cloud-key");
  assert.equal(calls[1].options.body.get("signature"), "signed-value");
  assert.equal(calls[1].options.body.get("folder"), "christwood-school/team-photos");

  const deleted = await context.__upload.deleteCloudinaryMediaObject("cloudinary:image:christwood-school/team-photos/abc123");
  assert.equal(deleted.ok, true);
  assert.deepEqual(JSON.parse(calls[2].options.body), {
    action: "delete",
    publicId: "christwood-school/team-photos/abc123",
    resourceType: "image"
  });
});
