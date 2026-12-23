import { useEffect, useMemo, useState } from "react";
import { AccessDenied, Layout, Splash } from "./components/Layout";
import { Login } from "./components/Login";
import { Today } from "./components/Today";
import { Reports } from "./components/Reports";
import { Consent } from "./components/Consent";
import { VolunteerProof } from "./components/VolunteerProof";
import { ClassicFeature } from "./components/ClassicFeature";
import { SettingsModal } from "./components/SettingsModal";
import { ToastStack } from "./components/ToastStack";
import { supabase } from "./lib/supabase";
import {
  canUseAdminShell,
  clearClassicSession,
  loadAdminData,
  loadProfile,
  loadUiPreferences,
  roleOf,
  saveUiPreferences,
  syncClassicSession,
} from "./lib/data";
import { NATIVE_FEATURES, featureById, featureByTab, featuresForRole, groupById } from "./lib/features";
import { filterDataForTeam, previewProfile, readPreviewConfig } from "./lib/preview";
import { normalizeViewPreferences } from "./lib/view-preferences";

const FALLBACK_FEATURE = NATIVE_FEATURES[0];

function tabFromLocation() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get("tab") || params.get("adminTab") || "";
  const byTab = featureByTab(requested);
  if (byTab) return byTab.id;
  const byId = featureById(requested);
  if (byId) return byId.id;
  const hash = window.location.hash.replace("#", "");
  return featureById(hash) ? hash : FALLBACK_FEATURE.id;
}

function NativeSkeleton({ feature }) {
  return (
    <div className="stack">
      <section className="hero skeleton-hero">
        <div>
          <p className="eyebrow">Loading live data</p>
          <h2>{feature.label}</h2>
          <p>Connecting to the Christwood athletics database.</p>
        </div>
      </section>
      <div className="stats-grid">
        {[0, 1, 2, 3].map((item) => (
          <div className="stat skeleton-card" key={item}>
            <span className="skeleton-line short" />
            <span className="skeleton-line tall" />
            <span className="skeleton-line" />
          </div>
        ))}
      </div>
      <div className="split-grid">
        <div className="card skeleton-card"><span className="skeleton-line tall" /><span className="skeleton-line" /><span className="skeleton-line" /><span className="skeleton-line short" /></div>
        <div className="card skeleton-card"><span className="skeleton-line tall" /><span className="skeleton-line" /><span className="skeleton-line short" /></div>
      </div>
    </div>
  );
}

function DataError({ feature, error, onRetry, onSignOut }) {
  return (
    <div className="centered-page">
      <div className="login-card">
        <span className="badge badge-rose">Could not load {feature.label}</span>
        <h1>Something went wrong</h1>
        <p>{error}</p>
        <div className="login-actions">
          <button className="button button-primary" type="button" onClick={onRetry}>Try again</button>
          <button className="button button-ghost" type="button" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [data, setData] = useState(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [frameNonce, setFrameNonce] = useState(0);
  const [tab, setTab] = useState(tabFromLocation);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uiPreferences, setUiPreferences] = useState({});
  const [toasts, setToasts] = useState([]);

  const preview = useMemo(() => readPreviewConfig(), []);
  const viewPreferences = useMemo(() => normalizeViewPreferences(uiPreferences), [uiPreferences]);
  const displayProfile = preview ? previewProfile(preview) : profile;
  const role = preview ? preview.role : roleOf(profile, session?.user);
  const allowedFeatures = useMemo(() => featuresForRole(role), [role]);
  const activeFeature =
    allowedFeatures.find((feature) => feature.id === tab) || allowedFeatures[0] || FALLBACK_FEATURE;
  const activeGroup = activeFeature.group ? groupById(activeFeature.group) : null;
  const needsNativeData = activeFeature.kind === "native";

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data: authData }) => {
      if (active) setSession(authData.session ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    function handleMessage(event) {
      if (event.origin !== window.location.origin) return;
      const payload = event.data;
      if (payload?.type === "csw-workspace-prefs-updated" && payload.preferences && typeof payload.preferences === "object") {
        setUiPreferences((current) => ({ ...current, ...payload.preferences }));
        return;
      }
      if (payload?.type === "csw-profile-updated") {
        const user = session?.user;
        if (!user) return;
        loadProfile(user)
          .then((nextProfile) => {
            if (nextProfile) setProfile(nextProfile);
          })
          .catch((error) => console.warn("Could not refresh the staff profile:", error?.message || error));
        return;
      }
      if (payload?.type === "csw-admin-navigate" && payload.tab) {
        const next = featureByTab(String(payload.tab)) || featureById(String(payload.tab));
        if (next) setTab(next.id);
        return;
      }
      if (payload?.type !== "csw-toast" || !payload.message) return;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setToasts((current) => [...current.slice(-3), { id, message: String(payload.message), tone: payload.tone || "info" }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, 4200);
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [session?.user?.id]);

  useEffect(() => {
    if (window.parent === window || activeFeature.id === "__newtab") return;
    window.parent.postMessage(
      { type: "csw-admin-tab-changed", tab: activeFeature.tab || activeFeature.id },
      window.location.origin
    );
  }, [activeFeature.id]);

  useEffect(() => {
    let active = true;
    const user = session?.user;
    if (!user) {
      setProfile(null);
      setData(null);
      setUiPreferences({});
      setProfileLoading(false);
      setProfileError("");
      setDataError("");
      return () => {
        active = false;
      };
    }

    setProfileLoading(true);
    setProfileError("");
    (async () => {
      try {
        const nextProfile = await loadProfile(user);
        if (active) setProfile(nextProfile);
      } catch (loadError) {
        if (active) setProfileError(loadError?.message || String(loadError));
      } finally {
        if (active) setProfileLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [session?.user?.id, session?.user?.email]);

  useEffect(() => {
    let active = true;
    const user = session?.user;
    if (!user) {
      setUiPreferences({});
      return undefined;
    }
    loadUiPreferences(user)
      .then((nextPreferences) => {
        if (active) setUiPreferences(nextPreferences);
      })
      .catch((error) => console.warn("Could not load workspace preferences:", error?.message || error));
    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    function handleStorage(event) {
      if (!event.key?.startsWith("christwood-workspace-prefs:")) return;
      try {
        const nextPreferences = JSON.parse(event.newValue || "{}");
        if (nextPreferences && typeof nextPreferences === "object") {
          setUiPreferences((current) => ({ ...current, ...nextPreferences }));
        }
      } catch {
        // Ignore malformed preference payloads.
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    if (profile && session?.user) syncClassicSession(profile, session.user);
  }, [profile, session?.user?.id]);

  useEffect(() => {
    if (!profile || !session?.user) return;
    if (!allowedFeatures.some((feature) => feature.id === tab)) {
      setTab(allowedFeatures[0]?.id || FALLBACK_FEATURE.id);
    }
  }, [allowedFeatures, profile, session?.user?.id, tab]);

  useEffect(() => {
    window.location.hash = activeFeature.id;
  }, [activeFeature.id]);

  useEffect(() => {
    if (!needsNativeData || !session?.user || (!profile && !preview)) return undefined;
    if (!preview && !canUseAdminShell(profile, session.user)) return undefined;
    if (data) return undefined;
    let active = true;
    setDataLoading(true);
    setDataError("");
    loadAdminData()
      .then((nextData) => {
        if (active) setData(preview ? filterDataForTeam(nextData, preview.teamId) : nextData);
      })
      .catch((loadError) => {
        if (active) setDataError(loadError?.message || String(loadError));
      })
      .finally(() => {
        if (active) setDataLoading(false);
      });
    return () => {
      active = false;
    };
  }, [needsNativeData, profile, preview, session?.user?.id, data]);

  async function signOut() {
    await supabase.auth.signOut();
    clearClassicSession();
    setSession(null);
    setProfile(null);
    setData(null);
    setProfileError("");
    setDataError("");
    setSettingsOpen(false);
    setToasts([]);
    setTab(FALLBACK_FEATURE.id);
  }

  async function closeSettings() {
    setSettingsOpen(false);
    const user = session?.user;
    if (!user) return;
    try {
      const [nextProfile, nextPreferences] = await Promise.all([
        loadProfile(user),
        loadUiPreferences(user),
      ]);
      if (nextProfile) setProfile(nextProfile);
      setUiPreferences(nextPreferences);
    } catch (error) {
      console.warn("Could not refresh the staff profile:", error?.message || error);
    }
  }

  function updateViewPreferences(patch) {
    const next = { ...viewPreferences, ...patch };
    setUiPreferences(next);
    if (session?.user) {
      saveUiPreferences(session.user, next)
        .then((ok) => {
          if (!ok) console.warn("Workspace preferences were saved on this device only.");
        })
        .catch((error) => console.warn("Could not save workspace preferences:", error?.message || error));
    }
  }

  async function refresh() {
    if (activeFeature.kind === "classic") {
      setRefreshing(true);
      setFrameNonce((value) => value + 1);
      window.setTimeout(() => setRefreshing(false), 800);
      return;
    }
    setRefreshing(true);
    setDataError("");
    try {
      const nextData = await loadAdminData();
      setData(nextData);
    } catch (refreshError) {
      setDataError(refreshError?.message || String(refreshError));
    } finally {
      setRefreshing(false);
    }
  }

  if (session === undefined) return <Splash label="Checking your session" />;
  if (!session) return <Login />;
  if (profileLoading && !profile && !preview) return <Splash label="Loading your staff profile" />;
  if (profileError) {
    return <DataError feature={{ label: "your profile" }} error={profileError} onRetry={() => window.location.reload()} onSignOut={signOut} />;
  }
  if (!preview && (!profile || !canUseAdminShell(profile, session.user))) {
    return <AccessDenied profile={profile} user={session.user} onSignOut={signOut} />;
  }

  function renderFeature(feature) {
    return (
      <div className="feature-content" key={`${feature.id}-${frameNonce}`}>
        {feature.kind === "classic" ? (
          <ClassicFeature feature={feature} nonce={frameNonce} preview={preview} />
        ) : dataLoading && !data ? (
          <NativeSkeleton feature={feature} />
        ) : dataError && !data ? (
          <DataError feature={feature} error={dataError} onRetry={refresh} onSignOut={signOut} />
        ) : data ? (
          <>
            {feature.id === "today" ? <Today data={data} profile={displayProfile} /> : null}
            {feature.id === "reports" ? <Reports data={data} /> : null}
            {feature.id === "consent" ? <Consent data={data} /> : null}
            {feature.id === "volunteer" ? <VolunteerProof data={data} profile={displayProfile} /> : null}
          </>
        ) : (
          <div className="loading-block" role="status">
            <span className="spinner" />
            <span>Preparing {feature.label}…</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <Layout
        activeTab={activeFeature.id}
        onTabChange={setTab}
        profile={displayProfile}
        user={session.user}
        onSignOut={signOut}
        onRefresh={refresh}
        refreshing={refreshing}
        navGroupMode={viewPreferences.navGroupMode}
        onOpenSettings={() => setSettingsOpen(true)}
        preview={preview}
        viewMode={viewPreferences.viewMode}
        accent={viewPreferences.accent}
        density={viewPreferences.density}
        style={viewPreferences.style}
        onViewPreferenceChange={updateViewPreferences}
        renderFeature={renderFeature}
      />
      {!preview ? <SettingsModal open={settingsOpen} onClose={closeSettings} /> : null}
      <ToastStack toasts={toasts} />
    </>
  );
}
