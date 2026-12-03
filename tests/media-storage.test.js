const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/media-storage.js"), "utf8");
const context = vm.createContext({ console, URL, FormData, fetch });
vm.runInContext(
  `${source}\n;globalThis.__media = { SANITY_MEDIA_CONFIG, isSanityMediaConfigured, isSanityMediaUrl, getSanityAssetIdFromUrl, getSanityAssetId, getSanityStorageRef, isSanityMediaRef };`,
  context
);
const media = context.__media;

test("Sanity image URLs resolve to their asset document id", () => {
  assert.equal(
    media.getSanityAssetIdFromUrl("https://cdn.sanity.io/images/abc123/production/6f3a-538x538.jpg"),
    "image-6f3a-538x538-jpg"
  );
});

test("Sanity file URLs resolve to their asset document id", () => {
  assert.equal(
    media.getSanityAssetIdFromUrl("https://cdn.sanity.io/files/abc123/production/6f3a.mp4"),
    "file-6f3a-mp4"
  );
});

test("stored Sanity references resolve without a URL", () => {
  assert.equal(media.getSanityAssetId("sanity:image-6f3a-538x538-jpg"), "image-6f3a-538x538-jpg");
  assert.equal(media.getSanityStorageRef("image-6f3a-538x538-jpg"), "sanity:image-6f3a-538x538-jpg");
  assert.equal(media.isSanityMediaRef("sanity:file-6f3a-mp4"), true);
});

test("only Sanity CDN asset URLs are trusted", () => {
  assert.equal(media.isSanityMediaUrl("https://cdn.sanity.io/images/abc123/production/photo.jpg"), true);
  assert.equal(media.isSanityMediaUrl("https://cdn.sanity.io/files/abc123/production/clip.mp4"), true);
  assert.equal(media.isSanityMediaUrl("https://example.com/images/abc123/production/photo.jpg"), false);
  assert.equal(media.isSanityMediaUrl("http://cdn.sanity.io/images/abc123/production/photo.jpg"), false);
});

test("Sanity media stays disabled until a project id is configured", () => {
  assert.equal(media.isSanityMediaConfigured(), false);
  media.SANITY_MEDIA_CONFIG.projectId = "abc123";
  assert.equal(media.isSanityMediaConfigured(), true);
});

test("Sanity uploads go through the authenticated Edge Function", async () => {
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
      return {
        ok: true,
        json: async () => ({
          assetId: "image-abc123-100x100-jpg",
          url: "https://cdn.sanity.io/images/abc123/production/abc123-100x100.jpg"
        })
      };
    }
  });
  vm.runInContext(
    `${source}\n;globalThis.__upload = { SANITY_MEDIA_CONFIG, uploadSanityMediaObject, deleteSanityMediaObject };`,
    context
  );
  context.__upload.SANITY_MEDIA_CONFIG.projectId = "abc123";

  const file = new File(["image-bytes"], "photo.jpg", { type: "image/jpeg" });
  const uploaded = await context.__upload.uploadSanityMediaObject(file, "fall-fb/photo.jpg");
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.publicUrl, "https://cdn.sanity.io/images/abc123/production/abc123-100x100.jpg");
  assert.equal(uploaded.storagePath, "sanity:image-abc123-100x100-jpg");
  assert.equal(calls[0].url, "https://project.supabase.co/functions/v1/sanity-media");
  assert.equal(calls[0].options.headers.Authorization, "Bearer session-token");
  assert.equal(calls[0].options.body instanceof FormData, true);

  const deleted = await context.__upload.deleteSanityMediaObject("sanity:image-abc123-100x100-jpg");
  assert.equal(deleted.ok, true);
  assert.equal(calls[1].options.body, JSON.stringify({
    action: "delete",
    assetId: "image-abc123-100x100-jpg"
  }));
});
