// Generated from the classic admin tab inventory in js/admin-portal.js.
// Native tabs stay in React; every other classic module is mounted through the
// pane-mode bridge so the new shell covers the full admin surface.

export const NATIVE_FEATURES = [
  {
    "id": "today",
    "label": "Today",
    "icon": "today",
    "kind": "native",
    "hint": "What needs attention",
    "description": "Your daily cockpit for upcoming events, pending paperwork, and decisions."
  },
  {
    "id": "reports",
    "label": "Reports",
    "icon": "reports",
    "kind": "native",
    "hint": "Season and program reports",
    "description": "Season summaries, participation, safety, and downloadable reports.",
    "adOnly": true,
    "roles": [
      "AD"
    ]
  },
  {
    "id": "consent",
    "label": "Consent",
    "icon": "consent",
    "kind": "native",
    "hint": "Medical and media readiness",
    "description": "Medical clearance, media consent, and travel consent gaps.",
    "roles": [
      "AD",
      "COACH"
    ]
  },
  {
    "id": "volunteer",
    "label": "Volunteer proof",
    "icon": "volunteer",
    "kind": "native",
    "hint": "Verified service letters",
    "description": "Verified volunteer hours and printable service letters."
  }
];

export const CLASSIC_GROUPS = [
  {
    "id": "overview",
    "label": "Overview",
    "icon": "today",
    "features": [
      {
        "id": "classic-dashboard",
        "tab": "dashboard",
        "label": "Dashboard",
        "icon": "chart",
        "kind": "classic",
        "hint": "Overview",
        "group": "overview",
        "description": "Open dashboard for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-notifications",
        "tab": "notifications",
        "label": "Notification Center",
        "icon": "bell",
        "kind": "classic",
        "hint": "Overview",
        "group": "overview",
        "description": "Open notification center for Christwood athletics.",
        "adOnly": true,
        "roles": null
      }
    ]
  },
  {
    "id": "people",
    "label": "People",
    "icon": "users",
    "features": [
      {
        "id": "classic-students",
        "tab": "students",
        "label": "Student Directory",
        "icon": "users",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open student directory for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-staff",
        "tab": "staff",
        "label": "Staff Accounts",
        "icon": "users",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open staff accounts for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-staffdirectory",
        "tab": "staffdirectory",
        "label": "Staff Directory",
        "icon": "users",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open staff directory for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-administration",
        "tab": "administration",
        "label": "Administration",
        "icon": "settings",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open administration for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      },
      {
        "id": "classic-parents",
        "tab": "parents",
        "label": "Parents",
        "icon": "users",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open parents for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-progress",
        "tab": "progress",
        "label": "Student Progress",
        "icon": "chart",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open student progress for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-volunteers",
        "tab": "volunteers",
        "label": "Volunteers & Transport",
        "icon": "volunteer",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Post volunteer events, confirm signups, record hours, and manage transport needs.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-safety",
        "tab": "safety",
        "label": "Safety & Eligibility",
        "icon": "shield",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open safety & eligibility for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-nurse",
        "tab": "nurse",
        "label": "Physicals",
        "icon": "heart",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open physicals for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "NURSE"
        ]
      },
      {
        "id": "classic-compliance",
        "tab": "compliance",
        "label": "Compliance Center",
        "icon": "shield",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open compliance center for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH",
          "NURSE"
        ]
      },
      {
        "id": "classic-supervisor",
        "tab": "supervisor",
        "label": "Supervision",
        "icon": "eye",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open supervision for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH",
          "NURSE",
          "SUPERVISOR",
          "PARENT",
          "STUDENT"
        ]
      },
      {
        "id": "classic-certifications",
        "tab": "certifications",
        "label": "Coach Certifications",
        "icon": "award",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open coach certifications for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-alumni",
        "tab": "alumni",
        "label": "Alumni & Boosters",
        "icon": "users",
        "kind": "classic",
        "hint": "People",
        "group": "people",
        "description": "Open alumni & boosters for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      }
    ]
  },
  {
    "id": "programs",
    "label": "Programs & Teams",
    "icon": "trophy",
    "features": [
      {
        "id": "classic-teams",
        "tab": "teams",
        "label": "Programs",
        "icon": "trophy",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open programs for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-sportpages",
        "tab": "sportpages",
        "label": "Sports Pages & Team Ops",
        "icon": "globe",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open sports pages & team ops for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-rosters",
        "tab": "rosters",
        "label": "Roster & Player Info",
        "icon": "clipboard",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open roster & player info for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-bigevents",
        "tab": "bigevents",
        "label": "Events",
        "icon": "calendar",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open events for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-tryouts",
        "tab": "tryouts",
        "label": "Tryouts",
        "icon": "flag",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open tryouts for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-matchprep",
        "tab": "matchprep",
        "label": "Match Prep",
        "icon": "clipboard",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open match prep for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-awards",
        "tab": "awards",
        "label": "Awards & Honors",
        "icon": "award",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open awards & honors for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-recruiting",
        "tab": "recruiting",
        "label": "Recruiting",
        "icon": "star",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open recruiting for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-film",
        "tab": "film",
        "label": "Film Room",
        "icon": "video",
        "kind": "classic",
        "hint": "Programs & Teams",
        "group": "programs",
        "description": "Open film room for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      }
    ]
  },
  {
    "id": "schedule",
    "label": "Schedule & Game Day",
    "icon": "calendar",
    "features": [
      {
        "id": "classic-games",
        "tab": "games",
        "label": "Games & Contests",
        "icon": "calendar",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open games & contests for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-practices",
        "tab": "practices",
        "label": "Practices & Attendance",
        "icon": "calendar",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open practices & attendance for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-attendance",
        "tab": "attendance",
        "label": "Attendance",
        "icon": "check",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open attendance for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-gameday",
        "tab": "gameday",
        "label": "Game Day",
        "icon": "flag",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open game day for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-gamedaylive",
        "tab": "gamedaylive",
        "label": "Game Day Live",
        "icon": "video",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open game day live for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      },
      {
        "id": "classic-excusals",
        "tab": "excusals",
        "label": "Class Excusals",
        "icon": "file",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open class excusals for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-operations",
        "tab": "operations",
        "label": "Bus & Weather",
        "icon": "bus",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open bus & weather for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-safetyops",
        "tab": "safetyops",
        "label": "Safety & Weather",
        "icon": "shield",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open safety & weather for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH",
          "NURSE",
          "SUPERVISOR"
        ]
      },
      {
        "id": "classic-gatepass",
        "tab": "gatepass",
        "label": "Gate Passes",
        "icon": "key",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open gate passes for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH",
          "SUPERVISOR"
        ]
      },
      {
        "id": "classic-officials",
        "tab": "officials",
        "label": "Officials",
        "icon": "whistle",
        "kind": "classic",
        "hint": "Schedule & Game Day",
        "group": "schedule",
        "description": "Open officials for Christwood athletics.",
        "adOnly": false,
        "roles": [
          "AD",
          "COACH"
        ]
      }
    ]
  },
  {
    "id": "content",
    "label": "Content",
    "icon": "file",
    "features": [
      {
        "id": "classic-news",
        "tab": "news",
        "label": "Announcements",
        "icon": "megaphone",
        "kind": "classic",
        "hint": "Content",
        "group": "content",
        "description": "Open announcements for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-pages",
        "tab": "pages",
        "label": "Pages",
        "icon": "file",
        "kind": "classic",
        "hint": "Content",
        "group": "content",
        "description": "Open pages for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-media",
        "tab": "media",
        "label": "Photos & Media",
        "icon": "camera",
        "kind": "classic",
        "hint": "Content",
        "group": "content",
        "description": "Open photos & media for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-photos",
        "tab": "photos",
        "label": "Photos",
        "icon": "camera",
        "kind": "classic",
        "hint": "Content",
        "group": "content",
        "description": "Open photos for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-forms",
        "tab": "forms",
        "label": "Forms",
        "icon": "clipboard",
        "kind": "classic",
        "hint": "Content",
        "group": "content",
        "description": "Open forms for Christwood athletics.",
        "adOnly": false,
        "roles": null
      }
    ]
  },
  {
    "id": "administration",
    "label": "Administration",
    "icon": "settings",
    "features": [
      {
        "id": "classic-opsdesk",
        "tab": "opsdesk",
        "label": "Operations Desk",
        "icon": "briefcase",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open operations desk for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      },
      {
        "id": "classic-facilities",
        "tab": "facilities",
        "label": "Facilities",
        "icon": "building",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open facilities for Christwood athletics.",
        "adOnly": false,
        "roles": null
      },
      {
        "id": "classic-archives",
        "tab": "archives",
        "label": "Archives",
        "icon": "archive",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open archives for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-schoolsettings",
        "tab": "schoolsettings",
        "label": "School Settings",
        "icon": "settings",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open school settings for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      },
      {
        "id": "classic-access",
        "tab": "access",
        "label": "Access & Permissions",
        "icon": "key",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open access & permissions for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-sis",
        "tab": "sis",
        "label": "SIS Sync",
        "icon": "database",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open sis sync for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      },
      {
        "id": "classic-dataquality",
        "tab": "dataquality",
        "label": "Data Quality",
        "icon": "check",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open data quality for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-rollover",
        "tab": "rollover",
        "label": "Season Rollover",
        "icon": "refresh",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open season rollover for Christwood athletics.",
        "adOnly": true,
        "roles": null
      },
      {
        "id": "classic-analytics",
        "tab": "analytics",
        "label": "Engagement",
        "icon": "chart",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open engagement for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      },
      {
        "id": "classic-budget",
        "tab": "budget",
        "label": "Budget & Purchasing",
        "icon": "dollar",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open budget & purchasing for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      },
      {
        "id": "classic-publictools",
        "tab": "publictools",
        "label": "Public Scoreboard",
        "icon": "globe",
        "kind": "classic",
        "hint": "Administration",
        "group": "administration",
        "description": "Open public scoreboard for Christwood athletics.",
        "adOnly": true,
        "roles": [
          "AD"
        ]
      }
    ]
  }
];

export function allFeatures() {
  return [...NATIVE_FEATURES, ...CLASSIC_GROUPS.flatMap((group) => group.features)];
}

export function featureById(id) {
  return allFeatures().find((feature) => feature.id === id) || null;
}

export function featureByTab(tab) {
  const aliases = { privacy: "consent", teamops: "sportpages", honors: "awards" };
  const wanted = aliases[String(tab || "").toLowerCase()] || String(tab || "").toLowerCase();
  return allFeatures().find((feature) =>
    String(feature.tab || "").toLowerCase() === wanted || String(feature.id || "").toLowerCase() === wanted
  ) || null;
}

export function groupById(id) {
  return CLASSIC_GROUPS.find((group) => group.id === id) || null;
}

export function featuresForRole(role) {
  const normalized = String(role || "").toUpperCase();
  return allFeatures().filter((feature) => {
    if (normalized === "AD") return true;
    if (feature.adOnly) return false;
    return !feature.roles || feature.roles.includes(normalized);
  });
}

export function visibleGroupsForRole(role) {
  const visible = new Set(featuresForRole(role).map((feature) => feature.id));
  return CLASSIC_GROUPS.map((group) => ({
    ...group,
    features: group.features.filter((feature) => visible.has(feature.id)),
  })).filter((group) => group.features.length);
}
