    const SUPABASE_DEFAULT = {
  url: "https://abzaisrkoqexyxupxbzm.supabase.co",
  anonKey: "sb_publishable_Vn4tP1mwXCJz5H-FA56j5Q_CJid6AEz",
  tableName: "csw_forces_state"
};

    const GAS_DEFAULT = {
      url: "https://script.google.com/macros/s/AKfycbwPjRbE3tdCPa5kdWveIK0itvOnwdp0vDTwggBxedSSOw98-wTfZqu5fLPRrg4iLkSV8g/exec"
    };

    const LOCAL_CACHE_KEY = "csw_forces_portal_cache_v3";
    const SESSION_KEY = "csw_forces_session_v3";
    const CHAT_READ_KEY = "csw_forces_chat_read_v1";
    const CHAT_PREFS_KEY = "csw_forces_chat_prefs_v1";
    const ORIGINAL_PAGE_TITLE = document.title;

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
      { id: "spr-vb-b", name: "Boys Volleyball", season: "Spring", coach: "Coach TBD", record: "0-0", email: "athletics@charterschool.org", roster: [] }
    ];

    let state = {
      teams: JSON.parse(JSON.stringify(DEFAULT_TEAMS)),
      games: [
        { id: "g-101", teamId: "fall-soc-b", opponent: "Salesianum School", date: "2026-10-14", time: "3:45 PM", homeAway: "Home", location: "Forces Stadium Turf", status: "Final", cswScore: 2, oppScore: 1, busTime: "", busNum: "" },
        { id: "g-102", teamId: "fall-vb-g", opponent: "Padua Academy", date: "2026-10-16", time: "5:15 PM", homeAway: "Away", location: "Padua Gymnasium", status: "Final", cswScore: 3, oppScore: 1, busTime: "3:45 PM", busNum: "Bus #12" },
        { id: "g-103", teamId: "win-bball-b", opponent: "Newark Charter", date: "2026-12-08", time: "6:15 PM", homeAway: "Home", location: "CSW Main Gymnasium", status: "Upcoming", cswScore: null, oppScore: null, busTime: "", busNum: "" },
        { id: "g-104", teamId: "win-swim-g", opponent: "Conrad Schools of Science", date: "2026-12-11", time: "4:00 PM", homeAway: "Home", location: "CSW Natatorium", status: "Upcoming", cswScore: null, oppScore: null, busTime: "", busNum: "" }
      ],
      practices: [
        { id: "p-101", teamId: "win-bball-b", date: "2026-11-18", time: "3:15 PM - 5:15 PM", location: "CSW Main Gymnasium", attendance: {} }
      ],
      excusals: [],
      announcements: [
        {
          id: "n-1",
          title: "Coaching Vacancies: Winter & Spring Programs",
          tag: "Hiring / Vacancies",
          date: "Nov 30, 2026",
          body: "The Athletics Department is seeking a Girls Lacrosse Varsity Assistant / JV Coach and a Girls Softball Varsity Head Coach. Please contact the Athletic Director for details."
        },
        {
          id: "n-3",
          title: "2026–27 Athletics Registration",
          tag: "Registration / Eligibility",
          date: "Nov 30, 2026",
          body: "Use the official ArbiterSports portal to register and review current deadlines and approval status.",
          linkUrl: "https://students.arbitersports.com/the-charter-school-of-wilmington/draft-athletics-registration-2026-2027",
          linkText: "Open Athletics Registration"
        }
      ],
      familyResources: {
        registrationUrl: "https://students.arbitersports.com/the-charter-school-of-wilmington/draft-athletics-registration-2026-2027",
        registrationDescription: "Start or manage your athletics registration and check current eligibility and deadlines.",
        participationFees: "Contact the Athletics Office for current participation fees and sibling discounts."
      },
      staffUsers: [],
      studentDirectory: [],
      studentTeamIds: [],
      passwordResetLogs: [],
      alertSubscribers: [],
      teacherMailingList: ["faculty@charterschool.org"],
      urgentAlert: { active: false, message: "", updatedAt: "" },
      teamChatPermissions: {},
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
    let pushSyncTimer = null;
    let stateChannel = null;
    let authListenerAttached = false;
