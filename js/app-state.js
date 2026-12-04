    const SUPABASE_DEFAULT = {
  url: "https://abzaisrkoqexyxupxbzm.supabase.co",
  anonKey: "sb_publishable_Vn4tP1mwXCJz5H-FA56j5Q_CJid6AEz",
  tableName: "csw_forces_state"
};

    const PUSH_PUBLIC_KEY = "BOu56ISIxbyQcZ3rg1wmLWJ9fGBCmhY1CIOhfaPBH3g9K_5XN3UpTherD_CT0Dq6I4WM4X3-n9VWX1y8CxifPxI";

    const GAS_DEFAULT = {
      url: "https://script.google.com/macros/s/AKfycbwPjRbE3tdCPa5kdWveIK0itvOnwdp0vDTwggBxedSSOw98-wTfZqu5fLPRrg4iLkSV8g/exec"
    };

    // Staff and student sign-in use a password plus a Supabase Auth email code.
    // "required" fails closed, "fallback" completes sign-in with the verified
    // password when Supabase cannot send the email, and "disabled" skips the
    // code. Configure custom SMTP before choosing "required". See README.
    const AUTH_EMAIL_OTP_MODE =
      (typeof window !== "undefined" && window.FORCES_AUTH_EMAIL_OTP_MODE) || "fallback";

    const LOCAL_CACHE_KEY = "csw_forces_portal_cache_v3";
    const SESSION_KEY = "csw_forces_session_v3";
    const CHAT_READ_KEY = "csw_forces_chat_read_v1";
    const CHAT_PREFS_KEY = "csw_forces_chat_prefs_v1";
    const ORIGINAL_PAGE_TITLE = document.title;
    const DEFAULT_PARTICIPATION_FEES = "$125 per sport, per season (Football is $175). $25 discount for each additional sibling playing in the same season. Fees apply regardless of level (varsity, JV, or freshman).";
    const LEGACY_PARTICIPATION_FEES_PLACEHOLDER = "Contact the Athletics Office for current participation fees and sibling discounts.";

    const DEFAULT_TEAMS = [
      { id: "fall-xc-b", name: "Boys Cross Country", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-xc-g", name: "Girls Cross Country", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-fh", name: "Field Hockey", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-fb", name: "Football", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-soc-b", name: "Boys Soccer", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-vb-g", name: "Girls Volleyball", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-cheer", name: "Fall Varsity Cheerleading", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-uff", name: "Unified Flag Football", season: "Fall", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "fall-flag-g", name: "Girls Flag Football", season: "Fall", coach: "Coach TBD", record: "0-0", email: "", roster: [] },
      { id: "fall-band", name: "Marching Band", season: "Fall", coach: "Coach TBD", record: "0-0", email: "", roster: [] },
      { id: "fall-crew", name: "Fall Crew", season: "Fall", coach: "Coach TBD", record: "0-0", email: "", roster: [] },
      { id: "win-bball-b", name: "Boys Basketball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-bball-g", name: "Girls Basketball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-bball-unified", name: "Unified Basketball", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-dance", name: "Dance Team", season: "Winter", coach: "Coach TBD", record: "0-0", email: "", roster: [] },
      { id: "win-itf-b", name: "Boys Indoor Track & Field", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-itf-g", name: "Girls Indoor Track & Field", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-swim-b", name: "Boys Swimming & Diving", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-swim-g", name: "Girls Swimming & Diving", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-wrest", name: "Wrestling", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "win-wrest-g", name: "Girls Wrestling", season: "Winter", coach: "Coach TBD", record: "0-0", email: "", roster: [] },
      { id: "win-cheer", name: "Winter Varsity Cheerleading", season: "Winter", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-base", name: "Baseball", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-crew", name: "Spring Crew", season: "Spring", coach: "Coach TBD", record: "0-0", email: "", roster: [] },
      { id: "spr-golf", name: "Varsity Golf", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-lax-b", name: "Boys Lacrosse", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-lax-g", name: "Girls Lacrosse", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-soc-g", name: "Girls Soccer", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-soft", name: "Softball", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-ten-b", name: "Boys Tennis", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-ten-g", name: "Girls Tennis", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-otf-b", name: "Boys Outdoor Track & Field", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-otf-g", name: "Girls Outdoor Track & Field", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-otf-unified", name: "Unified Track & Field", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] },
      { id: "spr-vb-b", name: "Boys Volleyball", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] }
    ];

    let state = {
      teams: JSON.parse(JSON.stringify(DEFAULT_TEAMS)),
      // The live portal starts empty. Do not seed demo games, practices, or
      // announcements here: they would reappear whenever the cloud read fails.
      games: [],
      practices: [],
      excusals: [],
      announcements: [],
      familyResources: {
        registrationUrl: "https://students.arbitersports.com/the-charter-school-of-wilmington/draft-athletics-registration-2026-2027",
        registrationDescription: "Start or manage your athletics registration and check current eligibility and deadlines.",
        participationFees: DEFAULT_PARTICIPATION_FEES,
        officialLinks: [
          { label: "Spirit Wear & Team Store", url: "https://bsnteamsports.com/shop/Y1LNNyupzX" },
          { label: "Blue & White Club", url: "https://www.facebook.com/CSWBlueWhiteClub/timeline/" },
          { label: "Letter Jackets (Jostens)", url: "https://www.jostens.com/apps/store/productBrowse/1032704/CHARTER-SCHOOL-OF-WILMINGTON/Letter-Jackets/1304768299/CATALOG_REPOSITORY" },
          { label: "NFHS Learn", url: "https://www.nfhslearn.com/" },
          { label: "Charter School of Wilmington", url: "https://www.charterschool.org/" }
        ]
      },
      staffUsers: [],
      studentDirectory: [],
      studentTeamIds: [],
      passwordResetLogs: [],
      notificationLogs: [],
      teacherMailingList: ["faculty@charterschool.org"],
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
    let currentTeamSeasonTab = "Fall";
    let alertSignupPreviousFocus = null;
    let alertSignupPreviousOverflow = "";
    let alertSignupPreviousRootOverflow = "";
    let activeChatChannelId = null;
    let supabaseClient = null;
    let activeCloudSaves = 0;
    let cloudSaveHealthy = true;
    let gamesDataLoaded = false;
    let teamProgramSettings = new Map();
    let schoolSettings = {
      conferenceName: "Diamond State Conference",
      divisionName: "Division I"
    };
    let customPages = [];
    let pushSyncTimer = null;
    let stateChannel = null;
    let authListenerAttached = false;
