    const SUPABASE_DEFAULT = {
  url: "https://abzaisrkoqexyxupxbzm.supabase.co",
  anonKey: "sb_publishable_Vn4tP1mwXCJz5H-FA56j5Q_CJid6AEz",
  tableName: "csw_forces_state"
};

window.cswIsPreviewMode = () => new URLSearchParams(window.location.search).get("preview") === "1";

// AD "view as" sessions are temporary and read-only unless the AD explicitly
// enables saving. Keep the guard in one place so persistence helpers and the
// Supabase request guard agree.
window.cswPreviewState = window.cswPreviewState || { active: false, allowWrites: false };
window.cswPreviewActive = () => Boolean(window.cswPreviewState?.active);
window.cswPreviewCanWrite = () => !window.cswPreviewActive() || window.cswPreviewState?.allowWrites === true;

    const PUSH_PUBLIC_KEY = "BJE9f_Ud2KzsTKLJl_R4jTlKUNSmxx11qTJszx2UxOe2dag83cxuVp9PcHMLZ5ZBlOb5qXGy9mGFTEJtlhbT2DY";

    const GAS_DEFAULT = {
      url: "https://script.google.com/macros/s/AKfycbwPjRbE3tdCPa5kdWveIK0itvOnwdp0vDTwggBxedSSOw98-wTfZqu5fLPRrg4iLkSV8g/exec"
    };

    // Staff and student sign-in use a password plus a Supabase Auth email code.
    // "required" fails closed, "fallback" completes sign-in with the verified
    // password when Supabase cannot send the email, and "disabled" skips the
    // code. Configure custom SMTP before choosing "required". See README.
    const AUTH_EMAIL_OTP_MODE =
      (typeof window !== "undefined" && window.CHRISTWOOD_AUTH_EMAIL_OTP_MODE) || "fallback";

    const LOCAL_CACHE_KEY = "christwood_portal_cache_v1";
    const SESSION_KEY = "christwood_session_v4";
    const CHAT_READ_KEY = "christwood_chat_read_v1";
    const CHAT_PREFS_KEY = "christwood_chat_prefs_v1";
    const ORIGINAL_PAGE_TITLE = document.title;
    const DEFAULT_PARTICIPATION_FEES = "Contact the Christwood School office for current sports participation fees, transport, and equipment details.";
    const LEGACY_PARTICIPATION_FEES_PLACEHOLDER = "Contact the Athletics Office for current participation fees and sibling discounts.";

    const DEFAULT_FAMILY_RESOURCES = {
      registrationUrl: "https://christwood.edu.in/admissions/",
      registrationDescription: "Start or manage admissions and athletics enquiries with Christwood School.",
      participationFees: DEFAULT_PARTICIPATION_FEES,
      officialLinks: [
        { label: "Christwood School Website", url: "https://christwood.edu.in/" },
        { label: "Admissions", url: "https://christwood.edu.in/admissions/" },
        { label: "Activities & Sports", url: "https://christwood.edu.in/activities/" },
        { label: "Transport", url: "https://christwood.edu.in/transport/" },
        { label: "Contact the School", url: "https://christwood.edu.in/contact/" }
      ]
    };

    const DEFAULT_TEACHER_MAILING_LIST = ["askus@christwood.edu.in"];

    const DEFAULT_SCHOOL_SETTINGS = {
      conferenceName: "Chennai District",
      divisionName: "Senior School",
      attendanceUnmarkedStatus: "Absent",
      schoolYearStart: "",
      schoolYearEnd: "",
      seasonEndDates: {},
      automationEnabled: false,
      autoArchiveSports: true,
      autoPromoteStudents: true,
      lastPromotionAcademicYear: "",
      archivedSeasonKeys: [],
      lastAutomationRunAt: ""
    };

    const DEFAULT_SEASONS = [
      { id: "season-1", name: "Fall", order: 0 },
      { id: "season-2", name: "Winter", order: 1 },
      { id: "season-3", name: "Spring", order: 2 }
    ];

    const DEFAULT_TEAMS = [
      { id: "fall-fb-b", name: "Boys Football", season: "Fall", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "fall-fb-g", name: "Girls Football", season: "Fall", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "win-bball-b", name: "Boys Basketball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "win-bball-g", name: "Girls Basketball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "win-vb-b", name: "Boys Volleyball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "win-vb-g", name: "Girls Volleyball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "win-arch-b", name: "Boys Archery", season: "Winter", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "win-arch-g", name: "Girls Archery", season: "Winter", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "spr-ath-b", name: "Boys Athletics", season: "Spring", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] },
      { id: "spr-ath-g", name: "Girls Athletics", season: "Spring", coach: "Coach TBD", record: "0-0", email: "askus@christwood.edu.in", roster: [] }
    ];

    let state = {
      teams: JSON.parse(JSON.stringify(DEFAULT_TEAMS)),
      seasons: JSON.parse(JSON.stringify(DEFAULT_SEASONS)),
      // The live portal starts empty. Do not seed demo games, practices, or
      // announcements here: they would reappear whenever the cloud read fails.
      games: [],
      practices: [],
      excusals: [],
      announcements: [],
      familyResources: JSON.parse(JSON.stringify(DEFAULT_FAMILY_RESOURCES)),
      staffUsers: [],
      studentDirectory: [],
      studentTeamIds: [],
      studentRosters: [],
      parentTeamIds: [],
      passwordResetLogs: [],
      notificationLogs: [],
      teacherMailingList: [...DEFAULT_TEACHER_MAILING_LIST],
      urgentAlert: { active: false, message: "", updatedAt: "" },
      teamChatPermissions: {},
      teamChatSettings: {},
      chatGroups: [],
      chatMessages: [],
      chatReactions: [],
      teamPhotos: [],
      teamForms: [],
      archivedSports: [],
      supabaseConfig: { ...SUPABASE_DEFAULT },
      webhookConfig: { ...GAS_DEFAULT },
      lastUpdated: 0
    };

    let currentSession = null;
    let pending2faUser = null;
    let pendingStudentLogin = false;
    let selectedAcademicYear = "CURRENT";
    let generated2faCode = null;
    let currentTeamSeasonTab = "All";
    let alertSignupPreviousFocus = null;
    let alertSignupPreviousOverflow = "";
    let alertSignupPreviousRootOverflow = "";
    let activeChatChannelId = null;
    let supabaseClient = null;
    let activeCloudSaves = 0;
    let cloudSaveHealthy = true;
    let gamesDataLoaded = false;
    let teamProgramSettings = new Map();
    let schoolSettings = { ...DEFAULT_SCHOOL_SETTINGS };
    let customPages = [];
    let pushSyncTimer = null;
    let stateChannel = null;
    let authListenerAttached = false;

    document.addEventListener("submit", event => {
      if (!window.cswIsPreviewMode()) return;
      if (!event.target.closest("#public-view, #sport-detail-view, #big-event-view")) return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof showToast === "function") {
        showToast("This is a preview. Forms can only be submitted on the live page.", "info");
      }
    }, true);
