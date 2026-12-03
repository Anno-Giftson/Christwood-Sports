const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/media-optimizer.js");

const {
  replaceMediaExtension,
  baseVideoMimeType,
  videoExtensionForMime,
  chooseVideoMimeType,
  videoBitrateForDuration,
  prepareMediaUploadFile
} = globalThis.MediaOptimizer;

test("media extension replacement keeps the directory and base name", () => {
  assert.equal(replaceMediaExtension("team/photo.png", ".webp"), "team/photo.webp");
  assert.equal(replaceMediaExtension("team/clip.mov", ".mp4"), "team/clip.mp4");
  assert.equal(replaceMediaExtension("team/no-extension", ".webm"), "team/no-extension.webm");
  assert.equal(replaceMediaExtension("", ".jpg"), "");
});

test("video MIME helpers normalize codec strings for storage", () => {
  assert.equal(baseVideoMimeType("video/mp4;codecs=avc1"), "video/mp4");
  assert.equal(baseVideoMimeType("video/webm;codecs=vp9,opus"), "video/webm");
  assert.equal(videoExtensionForMime("video/mp4;codecs=avc1"), ".mp4");
  assert.equal(videoExtensionForMime("video/webm;codecs=vp9,opus"), ".webm");
});

test("video MIME selection prefers MP4 for cross-device playback", () => {
  const original = globalThis.MediaRecorder;
  try {
    globalThis.MediaRecorder = {
      isTypeSupported: type => type === "video/mp4" || type === "video/webm;codecs=vp8,opus"
    };
    assert.equal(chooseVideoMimeType("video/quicktime"), "video/mp4");
    globalThis.MediaRecorder = {
      isTypeSupported: type => type === "video/webm;codecs=vp8,opus"
    };
    assert.equal(chooseVideoMimeType("video/quicktime"), "");
    assert.equal(chooseVideoMimeType("video/webm"), "video/webm;codecs=vp8,opus");
    globalThis.MediaRecorder = { isTypeSupported: () => false };
    assert.equal(chooseVideoMimeType("video/webm"), "");
  } finally {
    if (original) globalThis.MediaRecorder = original;
    else delete globalThis.MediaRecorder;
  }
});

test("video bitrate stays inside the storage-safe range", () => {
  for (const duration of [5, 30, 60, 300, 600, 3600]) {
    const bitrate = videoBitrateForDuration(duration);
    assert.ok(bitrate >= 400000, String(bitrate));
    assert.ok(bitrate <= 2500000, String(bitrate));
  }
  assert.ok(videoBitrateForDuration(600) < videoBitrateForDuration(30));
});

test("non-media files are returned unchanged", async () => {
  const file = new File(["hello"], "notes.txt", { type: "text/plain" });
  const result = await prepareMediaUploadFile(file, "team/notes.txt");
  assert.equal(result.file, file);
  assert.equal(result.storagePath, "team/notes.txt");
  assert.equal(result.compressed, false);
});
