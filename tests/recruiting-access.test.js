const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const adminSource = fs.readFileSync("js/admin-portal.js", "utf8");
const indexSource = fs.readFileSync("index.html", "utf8");
const departmentSource = fs.readFileSync("js/department-ops.js", "utf8");
const publicSource = fs.readFileSync("js/public-portal.js", "utf8");
const coreSource = fs.readFileSync("js/core.js", "utf8");
const advancedAdminSource = fs.readFileSync("js/advanced-admin.js", "utf8");
const provisionSource = fs.readFileSync("supabase/functions/admin-provision-account/index.ts", "utf8");
const migration = fs.readFileSync("supabase/migrations/20261231220000_recruiting_visibility_and_recruiter_access.sql", "utf8");

function loadAdminPortal(session) {
  const noop = () => {};
  const classList = { add: noop, remove: noop, toggle: noop, contains: () => false };
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    createElement: () => ({
      classList: { ...classList },
      style: {},
      appendChild: noop,
      setAttribute: noop,
      addEventListener: noop
    }),
    body: { appendChild: noop, insertAdjacentHTML: noop, classList: { ...classList } }
  };
  const context = {
    console,
    document,
    window: null,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    currentSession: session,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    escapeHtml: value => String(value ?? ""),
    showToast: noop,
    appConfirm: async () => false,
    supabaseClient: null
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(adminSource, context, { filename: "js/admin-portal.js" });
  return context;
}

test("staff login persists the recruiter flag and renders the recruiting panel", () => {
  assert.match(coreSource, /recruiterAccess: user\.recruiterAccess === true/);
  assert.match(coreSource, /currentSession\.recruiterAccess = profile\.recruiter_access === true/);
  assert.match(advancedAdminSource, /recruiterAllowed = currentSession\?\.recruiterAccess === true && tab === "recruiting"/);
});

test("recruiter accounts only see the recruiting admin tab", () => {
  const recruiter = loadAdminPortal({ id: "recruiter", role: "SUPERVISOR", recruiterAccess: true, supervisorFeatures: [] });
  assert.equal(recruiter.isAdminTabAllowed("recruiting"), true);
  assert.equal(recruiter.isAdminTabAllowed("dashboard"), false);
  assert.equal(recruiter.isAdminTabAllowed("supervisor"), false);
  assert.equal(recruiter.isAdminTabAllowed("students"), false);
});

test("ordinary supervisors keep supervisor access and do not get recruiting", () => {
  const supervisor = loadAdminPortal({ id: "supervisor", role: "SUPERVISOR", recruiterAccess: false, supervisorFeatures: [] });
  assert.equal(supervisor.isAdminTabAllowed("supervisor"), true);
  assert.equal(supervisor.isAdminTabAllowed("recruiting"), false);
});

test("recruiting profile form opts out of autosave and exposes visibility", () => {
  assert.match(departmentSource, /<form data-autosave="off" onsubmit="DepartmentOps\.saveRecruitingProfile/);
  assert.match(departmentSource, /name="visibility"/);
  assert.match(departmentSource, /toggleRecruitingAccess/);
  assert.match(departmentSource, /Recruiter access/);
});

test("staff account creation offers a recruiter role with selected students", () => {
  assert.match(indexSource, /value="RECRUITER"/);
  assert.match(adminSource, /recruiterStudentEmails/);
  assert.match(adminSource, /staff-new-recruiter-student/);
  assert.match(provisionSource, /recruiter_access/);
  assert.match(provisionSource, /csw_recruiting_access/);
});

test("migration adds visibility, default visibility, recruiter flag, and scoped access", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'staff'/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS recruiting_default_visibility/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS recruiter_access boolean/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.csw_recruiting_access/);
  assert.match(migration, /visibility IN \('admins', 'staff', 'student', 'recruiters', 'all'\)/);
  assert.match(migration, /access\.student_email/);
  assert.match(migration, /get_csw_staff_directory/);
  assert.match(migration, /p\.recruiter_access/);
});

test("students can load their shared recruiting profile", () => {
  assert.match(publicSource, /loadStudentRecruitingProfile/);
  assert.match(publicSource, /csw_recruiting_profiles/);
  assert.match(publicSource, /csw_recruiting_checklist/);
});
