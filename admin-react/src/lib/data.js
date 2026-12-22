import { supabase } from "./supabase";

async function query(promise, fallback) {
  try {
    const { data, error } = await promise;
    if (error) {
      console.warn("Supabase query skipped:", error.message);
      return fallback;
    }
    return data ?? fallback;
  } catch (error) {
    console.warn("Supabase query failed:", error);
    return fallback;
  }
}

export async function loadProfile(user) {
  if (!user) return null;
  const byId = await query(
    supabase.from("csw_profiles").select("*").eq("id", user.id).maybeSingle(),
    null
  );
  if (byId) return byId;
  if (!user.email) return null;
  return query(
    supabase.from("csw_profiles").select("*").eq("email", user.email.toLowerCase()).maybeSingle(),
    null
  );
}

const WORKSPACE_PREF_PREFIX = "christwood-workspace-prefs:";

export function readLocalUiPreferences(user) {
  if (!user?.id) return {};
  try {
    const value = JSON.parse(localStorage.getItem(`${WORKSPACE_PREF_PREFIX}${user.id}`) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export async function loadUiPreferences(user) {
  if (!user?.id) return {};
  const local = readLocalUiPreferences(user);
  const row = await query(
    supabase.from("csw_user_preferences").select("ui_preferences").eq("user_id", user.id).maybeSingle(),
    null
  );
  const remote = Array.isArray(row) ? row[0]?.ui_preferences : row?.ui_preferences;
  return { ...local, ...(remote && typeof remote === "object" ? remote : {}) };
}

export async function saveUiPreferences(user, preferences) {
  if (!user?.id) return false;
  try {
    localStorage.setItem(`${WORKSPACE_PREF_PREFIX}${user.id}`, JSON.stringify(preferences));
  } catch {
    // The shell still applies the preference for this session.
  }
  const { error } = await supabase.from("csw_user_preferences").upsert({
    user_id: user.id,
    ui_preferences: preferences,
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id" });
  return !error;
}

export function roleOf(profile, user) {
  return (
    profile?.role ||
    user?.app_metadata?.role ||
    user?.user_metadata?.role ||
    (profile?.is_administrator ? "AD" : "")
  );
}

export function canUseAdminShell(profile, user) {
  const role = String(roleOf(profile, user)).toUpperCase();
  return ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(role) || Boolean(profile?.is_administrator);
}

export function syncClassicSession(profile, user) {
  if (!user) return;
  const role = String(roleOf(profile, user)).toUpperCase();
  if (!["AD", "COACH", "NURSE", "SUPERVISOR"].includes(role)) return;
  const session = {
    id: user.id,
    role,
    name: profile?.full_name || user.email || "",
    email: profile?.email || user.email || "",
    assignedTeamIds: profile?.assigned_team_ids || (profile?.team_id ? [profile.team_id] : []),
    grade: profile?.grade,
    avatarUrl: profile?.avatar_url || "",
    nurseAccess: profile?.nurse_access === true,
    supervisorActive: profile?.supervisor_active === true,
    supervisorFeatures: profile?.supervisor_features || [],
    supervisorVerification: profile?.supervisor_verification || null,
    mustChangePassword: user.user_metadata?.must_change_password === true,
  };
  try {
    localStorage.setItem("christwood_session_v4", JSON.stringify(session));
  } catch (error) {
    console.warn("Could not sync the classic admin session:", error?.message || error);
  }
}

export function clearClassicSession() {
  try {
    localStorage.removeItem("christwood_session_v4");
  } catch (error) {
    console.warn("Could not clear the classic admin session:", error?.message || error);
  }
}

export async function loadAdminData() {
  const [state, eligibility, travel, alumni, signups, events, forms, injuries, awards, budgets, budgetEntries, practiceAttendance, gameAttendance] =
    await Promise.all([
      query(supabase.from("csw_forces_state").select("payload").eq("id", "primary").maybeSingle(), null),
      query(supabase.from("csw_athlete_eligibility").select("*").limit(2000), []),
      query(supabase.from("csw_travel_consents").select("*").limit(2000), []),
      query(supabase.from("csw_alumni_contacts").select("*").limit(2000), []),
      query(supabase.from("csw_volunteer_signups").select("*").limit(2000), []),
      query(supabase.from("csw_big_events").select("*").order("event_date", { ascending: false }).limit(200), []),
      query(supabase.from("csw_team_form_submissions").select("*").limit(2000), []),
      query(supabase.from("csw_injury_reports").select("*").limit(2000), []),
      query(supabase.from("csw_awards").select("*").limit(2000), []),
      query(supabase.from("csw_budgets").select("*").limit(2000), []),
      query(supabase.from("csw_budget_entries").select("*").limit(2000), []),
      query(supabase.from("csw_practice_attendance").select("*").limit(5000), []),
      query(supabase.from("csw_game_attendance").select("*").limit(5000), []),
    ]);

  return {
    payload: state?.payload || {},
    eligibility,
    travel,
    alumni,
    signups,
    events,
    forms,
    injuries,
    awards,
    budgets,
    budgetEntries,
    practiceAttendance,
    gameAttendance,
  };
}
