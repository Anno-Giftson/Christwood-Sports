const PUSH_ENDPOINT_KEY = "csw_push_endpoint_v1";
let pushState = "unknown";
let pushRefreshAt = 0;
let pushSyncedForUser = "";
let pushSyncedSite = "";

function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(character => character.charCodeAt(0)));
}

function sameBytes(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function updatePushAlertButton() {
  const button = document.getElementById("btn-push-alerts");
  if (!button) return;
  if (!currentSession || !pushSupported()) {
    button.classList.add("hidden");
    return;
  }
  button.classList.remove("hidden");
  if (pushState === "on") {
    button.textContent = "🔔 Alerts: On";
    button.title = "Background push alerts are on for this browser.";
  } else if (pushState === "blocked") {
    button.textContent = "🔕 Alerts Blocked";
    button.title = "Allow notifications in your browser site settings to turn alerts on.";
  } else if (pushState === "working") {
    button.textContent = "🔔 Alerts: Working...";
    button.title = "Updating push alert settings.";
  } else {
    button.textContent = "🔔 Alerts: Off";
    button.title = "Get push alerts when the portal is closed.";
  }
}

async function syncPushSubscription(subscription) {
  if (!supabaseClient || !currentSession || !subscription) return false;
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
  const siteUrl = new URL(".", window.location.href).href;
  let storedEndpoint = "";
  try { storedEndpoint = localStorage.getItem(PUSH_ENDPOINT_KEY) || ""; } catch {}
  if (pushSyncedForUser === currentSession.id && storedEndpoint === json.endpoint && pushSyncedSite === siteUrl) return true;
  const { error } = await supabaseClient.rpc("csw_register_push_subscription", {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys.p256dh,
    p_auth: json.keys.auth,
    p_user_agent: navigator.userAgent.slice(0, 300),
    p_site_url: siteUrl
  });
  if (error) {
    console.warn("Could not register this browser for push alerts:", error.message);
    return false;
  }
  try { localStorage.setItem(PUSH_ENDPOINT_KEY, json.endpoint); } catch {}
  pushSyncedForUser = currentSession.id;
  pushSyncedSite = siteUrl;
  return true;
}

async function refreshPushState() {
  if (!currentSession || !pushSupported()) {
    pushState = "off";
    updatePushAlertButton();
    return;
  }
  if (pushState !== "unknown" && Date.now() - pushRefreshAt < 5000) {
    updatePushAlertButton();
    return;
  }
  pushRefreshAt = Date.now();
  if (Notification.permission === "denied") {
    pushState = "blocked";
    updatePushAlertButton();
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (!subscription || Notification.permission !== "granted") {
      pushState = "off";
      updatePushAlertButton();
      return;
    }
    pushState = "on";
    updatePushAlertButton();
    await syncPushSubscription(subscription);
  } catch {
    pushState = "off";
    updatePushAlertButton();
  }
}

async function togglePushNotifications() {
  if (!currentSession) {
    showToast("Sign in to turn on background push alerts.", "error");
    return;
  }
  if (!pushSupported()) {
    showToast("This browser does not support background push alerts.", "error");
    return;
  }
  if (pushState === "on") {
    await disablePushNotifications();
    return;
  }
  if (Notification.permission === "denied") {
    pushState = "blocked";
    updatePushAlertButton();
    showToast("Notifications are blocked. Allow them in your browser site settings, then try again.", "error");
    return;
  }

  pushState = "working";
  updatePushAlertButton();
  try {
    let permission = Notification.permission;
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission !== "granted") {
      pushState = "blocked";
      updatePushAlertButton();
      showToast("Notification permission was not granted.", "error");
      return;
    }
    if (!navigator.serviceWorker.controller) {
      await navigator.serviceWorker.register("./sw.js");
    }
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    const expectedKey = urlBase64ToUint8Array(PUSH_PUBLIC_KEY);
    if (subscription?.options?.applicationServerKey &&
        !sameBytes(new Uint8Array(subscription.options.applicationServerKey), expectedKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey
      });
    }
    if (!(await syncPushSubscription(subscription))) {
      throw new Error("The push subscription could not be saved.");
    }
    pushState = "on";
    updatePushAlertButton();
    showToast("Background push alerts are on. You will be notified when the portal is closed.", "success");
  } catch (error) {
    console.warn("Could not enable push alerts:", error);
    pushState = "off";
    updatePushAlertButton();
    showToast("Could not enable background push alerts. Try again from a secure page.", "error");
  }
}

async function disablePushNotifications(showMessage = true) {
  pushState = "working";
  updatePushAlertButton();
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (subscription) {
      if (supabaseClient) {
        await supabaseClient.rpc("csw_delete_push_subscription", { p_endpoint: subscription.endpoint });
      }
      await subscription.unsubscribe();
    }
    try { localStorage.removeItem(PUSH_ENDPOINT_KEY); } catch {}
    pushState = "off";
    updatePushAlertButton();
    if (showMessage) showToast("Background push alerts are off.", "info");
  } catch (error) {
    console.warn("Could not disable push alerts:", error);
    pushState = "off";
    updatePushAlertButton();
    if (showMessage) showToast("Could not fully remove the push subscription.", "error");
  }
}

function clearPushSubscriptionOnLogout() {
  if (!pushSupported()) return;
  let endpoint = "";
  try { endpoint = localStorage.getItem(PUSH_ENDPOINT_KEY) || ""; } catch {}
  if (endpoint && supabaseClient) {
    supabaseClient.rpc("csw_delete_push_subscription", { p_endpoint: endpoint }).then(() => {}, () => {});
  }
  try { localStorage.removeItem(PUSH_ENDPOINT_KEY); } catch {}
  pushSyncedForUser = "";
  pushSyncedSite = "";
  pushState = "off";
  updatePushAlertButton();
  navigator.serviceWorker.getRegistration().then(registration => {
    registration?.pushManager.getSubscription().then(subscription => subscription?.unsubscribe()).catch(() => {});
  }).catch(() => {});
}

async function sendPushNotification(payload) {
  if (!supabaseClient || !currentSession) return null;
  try {
    const { data, error } = await supabaseClient.functions.invoke("send-push", { body: payload });
    if (error) {
      console.warn("Push notification request failed:", error.message || error);
      if (typeof recordNotificationLog === "function") {
        recordNotificationLog({ channel: "Push", action: payload?.type || "push", status: "failed", message: error.message || "Push request failed.", retry: { service: "push", payload } });
      }
      return null;
    }
    if (data?.error) {
      console.warn("Push notification request was rejected:", data.error);
      if (typeof recordNotificationLog === "function") {
        recordNotificationLog({ channel: "Push", action: payload?.type || "push", status: "failed", message: data.error, retry: { service: "push", payload } });
      }
      return null;
    }
    if (typeof recordNotificationLog === "function") {
      recordNotificationLog({
        channel: "Push",
        action: payload?.type || "push",
        recipientCount: Number(data?.recipients || data?.sent || 0),
        status: "accepted",
        message: payload?.title || payload?.body || ""
      });
    }
    return data;
  } catch (error) {
    console.warn("Push notification request failed:", error);
    return null;
  }
}

async function sendSubmissionPush(kind, id) {
  if (!supabaseClient || !kind || !id) return null;
  try {
    const { data, error } = await supabaseClient.functions.invoke("submission-push", {
      body: { kind, id }
    });
    if (error) {
      console.warn("Submission push request failed:", error.message || error);
      return null;
    }
    if (typeof recordNotificationLog === "function") {
      recordNotificationLog({
        channel: "Push",
        action: `submission:${kind}`,
        recipientCount: Number(data?.recipients || 0),
        status: "accepted",
        message: data?.skipped ? (data.reason || "Skipped") : "Submission alert sent."
      });
    }
    return data;
  } catch (error) {
    console.warn("Submission push request failed:", error);
    return null;
  }
}

function handlePushAction(action) {
  const staff = currentSession && ["AD", "COACH"].includes(currentSession.role);
  if (action === "news") {
    switchMainView("public");
    setTimeout(() => scrollToSection("announcements-section"), 100);
  } else if (action === "schedule" || action === "score") {
    switchMainView("public");
    setTimeout(() => scrollToSection("schedules-section"), 100);
  } else if (action === "forms" && staff) {
    switchMainView("admin");
    switchAdminTab("forms");
  } else if (action === "photos" && staff) {
    switchMainView("admin");
    switchAdminTab("photos");
  } else if (action === "pages" && staff) {
    switchMainView("admin");
    switchAdminTab("pages");
  } else if (action === "volunteer" && staff) {
    switchMainView("admin");
    switchAdminTab("volunteers");
  } else if (action === "volunteer") {
    switchMainView("public");
    setTimeout(() => scrollToSection("volunteer-section"), 100);
  } else if (action === "equipment" && staff) {
    switchMainView("admin");
    switchAdminTab("teamops");
  } else if (action === "travel" && staff) {
    switchMainView("admin");
    switchAdminTab("gameday");
  } else if (action === "award" && staff) {
    switchMainView("admin");
    switchAdminTab("awards");
  } else if (action === "digest") {
    switchMainView("public");
  }
}

function handlePushServiceWorkerMessage(event) {
  const data = event.data;
  if (!data || !["CHRISTWOOD_PUSH_OPEN", "CSW_PUSH_OPEN"].includes(data.type)) return;
  if (data.channelId && typeof openChannelFromNotification === "function") {
    openChannelFromNotification(data.channelId);
    return;
  }
  handlePushAction(data.action || "");
}

function handlePushLanding() {
  const params = new URLSearchParams(window.location.search);
  const push = params.get("push");
  if (!push) return;
  const channel = params.get("channel") || "";
  try {
    history.replaceState(null, "", window.location.pathname + window.location.hash);
  } catch {}
  if (push === "chat" && channel && currentSession) {
    openChannelFromNotification(channel);
  } else {
    handlePushAction(push);
  }
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", handlePushServiceWorkerMessage);
}
