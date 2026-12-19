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
  return role === "AD" || role === "COACH" || Boolean(profile?.is_administrator);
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
