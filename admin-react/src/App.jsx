import { useEffect, useState } from "react";
import { AccessDenied, Layout, NAV_ITEMS, Splash } from "./components/Layout";
import { Login } from "./components/Login";
import { Today } from "./components/Today";
import { Reports } from "./components/Reports";
import { Consent } from "./components/Consent";
import { VolunteerProof } from "./components/VolunteerProof";
import { supabase } from "./lib/supabase";
import { canUseAdminShell, loadAdminData, loadProfile } from "./lib/data";

const VALID_TABS = new Set(NAV_ITEMS.map((item) => item.id));

function tabFromHash() {
  const value = window.location.hash.replace("#", "");
  return VALID_TABS.has(value) ? value : "today";
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState(tabFromHash);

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
    let active = true;
    const user = session?.user;
    if (!user) {
      setProfile(null);
      setData(null);
      setLoading(false);
      setError("");
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setError("");
    (async () => {
      try {
        const nextProfile = await loadProfile(user);
        if (!active) return;
        setProfile(nextProfile);
        if (!canUseAdminShell(nextProfile, user)) {
          setData(null);
          return;
        }
        const nextData = await loadAdminData();
        if (active) setData(nextData);
      } catch (loadError) {
        if (active) setError(loadError?.message || String(loadError));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [session?.user?.id, session?.user?.email]);

  useEffect(() => {
    window.location.hash = tab;
  }, [tab]);

  async function signOut() {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setData(null);
    setTab("today");
  }

  async function refresh() {
    setRefreshing(true);
    setError("");
    try {
      const nextData = await loadAdminData();
      setData(nextData);
    } catch (refreshError) {
      setError(refreshError?.message || String(refreshError));
    } finally {
      setRefreshing(false);
    }
  }

  if (session === undefined) return <Splash label="Checking your session" />;
  if (!session) return <Login />;
  if (loading) return <Splash label="Loading live admin data" />;
  if (error) {
    return (
      <div className="centered-page">
        <div className="login-card">
          <span className="badge badge-rose">Could not load admin data</span>
          <h1>Something went wrong</h1>
          <p>{error}</p>
          <div className="login-actions">
            <button className="button button-primary" type="button" onClick={refresh}>
              Try again
            </button>
            <button className="button button-ghost" type="button" onClick={signOut}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (!profile || !canUseAdminShell(profile, session.user)) {
    return <AccessDenied profile={profile} user={session.user} onSignOut={signOut} />;
  }
  if (!data) return <Splash label="Loading live admin data" />;

  return (
    <Layout
      activeTab={tab}
      onTabChange={setTab}
      profile={profile}
      user={session.user}
      onSignOut={signOut}
      onRefresh={refresh}
      refreshing={refreshing}
    >
      {tab === "today" ? <Today data={data} profile={profile} /> : null}
      {tab === "reports" ? <Reports data={data} /> : null}
      {tab === "consent" ? <Consent data={data} /> : null}
      {tab === "volunteer" ? <VolunteerProof data={data} profile={profile} /> : null}
    </Layout>
  );
}
