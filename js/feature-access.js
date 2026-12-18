(function (root) {
  "use strict";

  const CATALOG = [
    { key: "attendance_mode", label: "Attendance Mode", baseline: ["AD", "COACH"], limited: true, coachGrantable: true },
    { key: "game_scores", label: "Games & Contests", baseline: ["AD", "COACH"], limited: true },
    { key: "team_roster", label: "Programs & Rosters", baseline: ["AD", "COACH"], limited: true },
    { key: "forms_review", label: "Forms Review", baseline: ["AD", "COACH"], limited: true, coachGrantable: true },
    { key: "photos_review", label: "Photo Review", baseline: ["AD", "COACH"], limited: true, coachGrantable: true },
    { key: "volunteers", label: "Volunteers", baseline: ["AD", "COACH"], limited: true, coachGrantable: true },
    { key: "tryouts", label: "Tryouts", baseline: ["AD", "COACH"], limited: true },
    { key: "teamops", label: "Sports Pages & Team Ops", baseline: ["AD", "COACH"], limited: true, coachGrantable: true },
    { key: "facilities", label: "Facilities", baseline: ["AD", "COACH"], limited: true },
    { key: "equipment", label: "Equipment", baseline: ["AD", "COACH"], limited: true },
    { key: "progress_notes", label: "Student Progress", baseline: ["AD", "COACH"], limited: true },
    { key: "media", label: "Photos & Media", baseline: ["AD", "COACH"], limited: true },
    { key: "announcements", label: "Announcements", baseline: ["AD"], limited: false },
    { key: "awards", label: "Awards", baseline: ["AD"], limited: false },
    { key: "honors", label: "Honors", baseline: ["AD"], limited: false },
    { key: "pages", label: "Pages", baseline: ["AD"], limited: false },
    { key: "notifications", label: "Notification Center", baseline: ["AD"], limited: false },
    { key: "chat_archives", label: "Chat Archives", baseline: ["AD"], sensitive: true },
    { key: "student_directory", label: "Student Directory", baseline: ["AD"], sensitive: true },
    { key: "staff_accounts", label: "Staff Accounts", baseline: ["AD"], sensitive: true },
    { key: "parent_accounts", label: "Parent Accounts", baseline: ["AD"], sensitive: true },
    { key: "storage_cleanup", label: "Storage Cleanup", baseline: ["AD"], sensitive: true },
    { key: "data_cleanup", label: "Data Cleanup", baseline: ["AD"], sensitive: true },
    { key: "season_rollover", label: "Season Rollover", baseline: ["AD"], sensitive: true },
    { key: "school_settings", label: "School Settings", baseline: ["AD"], sensitive: true },
    { key: "access_control", label: "Access Control", baseline: ["AD"], sensitive: true },
    { key: "archives", label: "Archives", baseline: ["AD"], sensitive: true },
    { key: "data_quality", label: "Data Quality", baseline: ["AD"], sensitive: true }
  ];

  const BY_KEY = new Map(CATALOG.map(feature => [feature.key, feature]));

  function getFeature(key) {
    return BY_KEY.get(String(key || "")) || null;
  }

  function isSensitive(key) {
    return Boolean(getFeature(key)?.sensitive);
  }

  function normalizeGrant(grant = {}) {
    return {
      featureKey: grant.feature_key || grant.featureKey || "",
      accessLevel: grant.access_level || grant.accessLevel || "",
      teamId: grant.team_id || grant.teamId || "",
      userId: grant.user_id || grant.userId || "",
      expiresAt: grant.expires_at || grant.expiresAt || ""
    };
  }

  function grantMatchesTeam(grant, teamId) {
    const scopedTeam = normalizeGrant(grant).teamId;
    return !scopedTeam || !teamId || scopedTeam === teamId;
  }

  function levelFor({ role, grants, feature, teamId } = {}) {
    if (role === "AD") return "full";
    const definition = getFeature(feature);
    if (!definition || definition.sensitive) return "";
    const matching = (grants || [])
      .map(normalizeGrant)
      .filter(grant => grant.featureKey === feature && grantMatchesTeam(grant, teamId))
      .filter(grant => !grant.expiresAt || new Date(grant.expiresAt) > new Date());
    if (matching.length) {
      const chosen = teamId
        ? matching.find(grant => grant.teamId === teamId) || matching[0]
        : matching.find(grant => grant.accessLevel === "full") || matching[0];
      return chosen.accessLevel === "limited" ? "limited" : "full";
    }
    return definition.baseline.includes(role) ? "full" : "";
  }

  function canGrant({ role, feature, level, targetRole, managedTeam = false } = {}) {
    const definition = getFeature(feature);
    if (!definition || definition.sensitive) return false;
    if (role === "AD") return level === "full" || (level === "limited" && definition.limited);
    if (role !== "COACH") return false;
    return Boolean(level === "limited"
      && definition.limited
      && definition.coachGrantable
      && targetRole === "STUDENT"
      && managedTeam === true);
  }

  function grantableFeatures(role) {
    return CATALOG.filter(feature => !feature.sensitive && (role === "AD" || (role === "COACH" && feature.coachGrantable)));
  }

  root.FeatureAccessTools = {
    CATALOG,
    getFeature,
    isSensitive,
    normalizeGrant,
    levelFor,
    canGrant,
    grantableFeatures
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
