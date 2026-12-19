const CACHE_NAME = "christwood-shell-v235";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./scoreboard.html",
  "./css/tailwind.css",
  "./css/app.css",
  "./christwood-logo.png",
  "./christwood-logo-192.png",
  "./christwood-logo-512.png",
  "./christwood-favicon.png",
  "./manifest.webmanifest",
  "./js/websocket-fallback.js",
  "./js/app-state.js",
  "./js/media-storage.js",
  "./js/recovery-link.js",
  "./js/auth-policy.js",
  "./js/portal-tools.js",
  "./js/department-tools.js",
  "./js/program-settings.js",
  "./js/scoped-data.js",
  "./js/operations-tools.js",
  "./js/team-operations.js",
  "./js/feature-access.js",
  "./js/core.js",
  "./js/preview-as.js",
  "./js/media-optimizer.js",
  "./js/public-portal.js",
  "./js/engagement.js",
  "./js/chat.js",
  "./js/family.js",
  "./js/chat-advanced.js",
  "./js/admin-confirm.js",
  "./js/admin-portal.js",
  "./js/draft-store.js",
  "./js/autosave-undo.js",
  "./js/event-planner.js",
  "./js/page-builder.js",
  "./js/live-edit.js",
  "./js/admin-productivity.js",
  "./js/admin-tools.js",
  "./js/chat-archive.js",
  "./js/push-notifications.js",
  "./js/advanced-core.js",
  "./js/admin-workspace.js",
  "./js/workspace-preferences.js",
  "./js/department-ops.js",
  "./js/today-center.js",
  "./js/report-center.js",
  "./js/consent-center.js",
  "./js/volunteer-proof.js",
  "./js/advanced-admin.js",
  "./js/command-center-suite.js",
  "./js/health-gameday.js",
  "./js/supervisor-ops.js",
  "./js/qrcode.min.js",
  "./js/qr-code.js",
  "./js/staff-directory.js",
  "./js/profile-photo.js",
  "./js/athlete-profile.js",
  "./js/student-team-page.js",
  "./js/athletics-ops.js",
  "./js/game-day-live.js",
  "./js/offline-coach.js",
  "./js/role-guides.js",
  "./js/athletics-hub-public.js",
  "./js/athletics-growth.js",
  "./js/whats-new.js",
  "./js/app-init.js"
];

const SHELL_ROOT = new URL("./", self.registration.scope).pathname;
const SHELL_INDEX = new URL("./index.html", self.registration.scope).pathname;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(SHELL_ASSETS.map(asset => cache.add(asset))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    const isShellPage = url.pathname === SHELL_ROOT || url.pathname === SHELL_INDEX;
    if (!isShellPage) {
      event.respondWith(
        fetch(request, { cache: "no-store" })
          .then(response => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => caches.match(request).then(cached => cached || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } })))
      );
      return;
    }
    event.respondWith(
      caches.match("./index.html").then(cached => {
        const network = fetch(request, { cache: "no-store" })
          .then(response => {
            if (response.ok) {
              const copy = response.clone();
              const indexCopy = response.clone();
              caches.open(CACHE_NAME).then(cache => Promise.all([
                cache.put(request, copy),
                cache.put("./index.html", indexCopy)
              ])).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  const isCode = request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "worker";
  if (isCode) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(cached => {
        const network = fetch(request)
          .then(response => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(cached => {
      const network = fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Christwood Athletics", body: event.data ? event.data.text() : "New athletics update." };
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "Christwood Athletics", {
      body: payload.body || "New athletics update.",
      icon: "./christwood-favicon.png",
      badge: "./christwood-favicon.png",
      data: {
        url: payload.url || "./",
        action: payload.action || "",
        channelId: payload.channelId || ""
      }
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const scope = self.registration.scope || new URL("./", self.location.href).href;
  let target;
  try {
    target = new URL(event.notification.data?.url || "./", scope);
    if (target.origin !== self.location.origin) target = new URL(scope);
  } catch {
    target = new URL(scope);
  }
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(windowClients => {
      const existing = windowClients.find(client => {
        try {
          return new URL(client.url).href.startsWith(scope);
        } catch {
          return false;
        }
      });
      if (existing) {
        existing.postMessage({
          type: "CHRISTWOOD_PUSH_OPEN",
          action: event.notification.data?.action || "",
          channelId: event.notification.data?.channelId || ""
        });
        return existing.focus();
      }
      return clients.openWindow(target.href);
    })
  );
});
