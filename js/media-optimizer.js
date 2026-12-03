const MEDIA_IMAGE_MAX_DIMENSION = 1600;
const MEDIA_IMAGE_QUALITY = 0.78;
const MEDIA_IMAGE_MIN_BYTES = 180 * 1024;
const MEDIA_VIDEO_MAX_DIMENSION = 1280;
const MEDIA_VIDEO_MIN_BYTES = 4 * 1024 * 1024;
const MEDIA_VIDEO_MAX_SECONDS = 600;
const MEDIA_VIDEO_TARGET_BYTES = 42 * 1024 * 1024;
const MEDIA_VIDEO_AUDIO_BPS = 96 * 1000;

function replaceMediaExtension(storagePath, extension) {
  if (!storagePath) return storagePath;
  const slash = storagePath.lastIndexOf("/");
  const dot = storagePath.lastIndexOf(".");
  if (dot > slash) return `${storagePath.slice(0, dot)}${extension}`;
  return `${storagePath}${extension}`;
}

function baseVideoMimeType(mimeType) {
  return /^video\/mp4/i.test(mimeType) ? "video/mp4" : "video/webm";
}

function videoExtensionForMime(mimeType) {
  return baseVideoMimeType(mimeType) === "video/mp4" ? ".mp4" : ".webm";
}

function videoMimeCandidates() {
  return [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=h264,aac",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm"
  ];
}

function chooseVideoMimeType(sourceType = "") {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  const supported = videoMimeCandidates().filter(type => MediaRecorder.isTypeSupported(type));
  const mp4 = supported.find(type => /^video\/mp4/i.test(type));
  if (mp4) return mp4;
  // WebM is not playable on iPhone, so only use it when the source is already WebM.
  return /^video\/webm/i.test(sourceType)
    ? supported.find(type => /^video\/webm/i.test(type)) || ""
    : "";
}

function videoBitrateForDuration(duration) {
  const seconds = Math.max(1, Number(duration) || 1);
  const totalBitsPerSecond = (MEDIA_VIDEO_TARGET_BYTES * 8) / seconds;
  return Math.round(Math.min(2_500_000, Math.max(400_000, totalBitsPerSecond - MEDIA_VIDEO_AUDIO_BPS)));
}

function canvasToBlob(canvas, type, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

function showMediaProgress(label) {
  if (typeof document === "undefined") return null;
  document.getElementById("media-optimization-progress")?.remove();
  const box = document.createElement("div");
  box.id = "media-optimization-progress";
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");
  box.style.cssText = "position:fixed;left:1rem;right:1rem;bottom:1rem;z-index:80;max-width:24rem;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:1rem;padding:1rem;box-shadow:0 12px 35px rgba(15,23,42,.22);font:600 12px/1.4 system-ui,sans-serif;color:#0f172a";

  const text = document.createElement("div");
  text.textContent = label;
  const track = document.createElement("div");
  track.style.cssText = "height:8px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:.6rem";
  const fill = document.createElement("div");
  fill.style.cssText = "height:100%;width:0%;background:#0369a1;transition:width .2s linear";
  track.appendChild(fill);
  box.append(text, track);
  document.body.appendChild(box);

  return {
    update(percent, nextLabel = label) {
      text.textContent = nextLabel;
      fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    },
    hide() {
      box.remove();
    }
  };
}

async function decodeImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return createImageBitmap(file);
  }
}

async function optimizeImageFile(file, storagePath) {
  const type = (file?.type || "").toLowerCase();
  if (!file || !type.startsWith("image/") || type === "image/gif" || file.size < MEDIA_IMAGE_MIN_BYTES) {
    return { file, storagePath, compressed: false };
  }

  let bitmap;
  try {
    bitmap = await decodeImage(file);
  } catch {
    return { file, storagePath, compressed: false };
  }

  try {
    const scale = Math.min(1, MEDIA_IMAGE_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 700 * 1024) return { file, storagePath, compressed: false };

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const preserveAlpha = type === "image/png" || type === "image/webp" || type === "image/avif";
    let blob = await canvasToBlob(canvas, preserveAlpha ? "image/webp" : "image/jpeg", MEDIA_IMAGE_QUALITY);
    if (!blob && preserveAlpha) blob = await canvasToBlob(canvas, "image/png", 1);
    if (!blob || blob.size >= file.size) return { file, storagePath, compressed: false };

    const extension = blob.type === "image/webp" ? ".webp" : blob.type === "image/png" ? ".png" : ".jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
    return {
      file: new File([blob], `${baseName}${extension}`, { type: blob.type, lastModified: Date.now() }),
      storagePath: replaceMediaExtension(storagePath, extension),
      compressed: true,
      originalSize: file.size,
      newSize: blob.size
    };
  } catch {
    return { file, storagePath, compressed: false };
  } finally {
    bitmap.close?.();
  }
}

function waitForVideoMetadata(video) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Video metadata timed out.")), 15000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve();
    };
    video.onerror = () => {
      clearTimeout(timer);
      reject(new Error("This video format cannot be read in the browser."));
    };
  });
}

async function compressVideoFile(file, storagePath) {
  const type = (file?.type || "").toLowerCase();
  if (!file || !type.startsWith("video/") || file.size < MEDIA_VIDEO_MIN_BYTES) {
    return { file, storagePath, compressed: false };
  }
  if (typeof MediaRecorder === "undefined" || typeof document === "undefined") {
    return { file, storagePath, compressed: false };
  }

  const mimeType = chooseVideoMimeType(type);
  if (!mimeType) return { file, storagePath, compressed: false };

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.playsInline = true;
  video.muted = true;
  // The URL is created from a local File object, not from user-authored HTML.
  const safeObjectUrl = new URL(objectUrl);
  if (safeObjectUrl.protocol !== "blob:") throw new Error("Unexpected file link.");
  video.src = safeObjectUrl.href;

  let frameId = 0;
  let recorder = null;
  let progress = null;

  try {
    await waitForVideoMetadata(video);
    const duration = Number(video.duration);
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (!Number.isFinite(duration) || duration <= 0 || duration > MEDIA_VIDEO_MAX_SECONDS ||
        !sourceWidth || !sourceHeight) {
      return { file, storagePath, compressed: false };
    }

    const scale = Math.min(1, MEDIA_VIDEO_MAX_DIMENSION / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(2, Math.round((sourceWidth * scale) / 2) * 2);
    const height = Math.max(2, Math.round((sourceHeight * scale) / 2) * 2);

    progress = showMediaProgress(`Compressing ${file.name}...`);
    const updateProgress = () => {
      const percent = Math.min(99, Math.round((video.currentTime / duration) * 100));
      progress?.update(percent, `Compressing video... ${percent}%`);
    };
    video.ontimeupdate = updateProgress;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const stream = canvas.captureStream(30);

    try {
      const sourceStream = typeof video.captureStream === "function"
        ? video.captureStream()
        : typeof video.mozCaptureStream === "function"
          ? video.mozCaptureStream()
          : null;
      for (const track of sourceStream?.getAudioTracks?.() || []) stream.addTrack(track);
    } catch {}

    const chunks = [];
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: videoBitrateForDuration(duration),
      audioBitsPerSecond: MEDIA_VIDEO_AUDIO_BPS
    });
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = event => reject(event?.error || new Error("Video compression failed."));
    });

    const ended = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Video compression timed out.")), (duration + 30) * 1000);
      video.onended = () => {
        clearTimeout(timer);
        resolve();
      };
    });

    const draw = () => {
      if (video.ended || video.paused) return;
      context.drawImage(video, 0, 0, width, height);
      frameId = requestAnimationFrame(draw);
    };

    recorder.start(1000);
    await video.play();
    draw();
    await ended;
    cancelAnimationFrame(frameId);
    recorder.stop();
    await stopped;

    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size || blob.size >= file.size) return { file, storagePath, compressed: false };

    const extension = videoExtensionForMime(mimeType);
    const baseName = file.name.replace(/\.[^.]+$/, "") || "video";
    return {
      file: new File([blob], `${baseName}${extension}`, { type: baseVideoMimeType(mimeType), lastModified: Date.now() }),
      storagePath: replaceMediaExtension(storagePath, extension),
      compressed: true,
      originalSize: file.size,
      newSize: blob.size
    };
  } catch {
    return { file, storagePath, compressed: false };
  } finally {
    progress?.hide();
    cancelAnimationFrame(frameId);
    if (recorder && recorder.state !== "inactive") {
      try { recorder.stop(); } catch {}
    }
    video.pause?.();
    video.removeAttribute("src");
    video.load?.();
    URL.revokeObjectURL(objectUrl);
  }
}

async function prepareMediaUploadFile(file, storagePath = "") {
  const type = (file?.type || "").toLowerCase();
  if (type.startsWith("image/")) return optimizeImageFile(file, storagePath);
  if (type.startsWith("video/")) return compressVideoFile(file, storagePath);
  return { file, storagePath, compressed: false };
}

globalThis.MediaOptimizer = {
  MEDIA_IMAGE_MAX_DIMENSION,
  MEDIA_IMAGE_QUALITY,
  MEDIA_VIDEO_MAX_DIMENSION,
  MEDIA_VIDEO_MAX_SECONDS,
  MEDIA_VIDEO_TARGET_BYTES,
  replaceMediaExtension,
  baseVideoMimeType,
  videoExtensionForMime,
  videoMimeCandidates,
  chooseVideoMimeType,
  videoBitrateForDuration,
  prepareMediaUploadFile
};
