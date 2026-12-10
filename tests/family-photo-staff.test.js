const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");

test("staff can add approved family photos through the admin photos panel", () => {
  const admin = fs.readFileSync(path.join(root, "js/advanced-admin.js"), "utf8");
  assert.match(admin, /handleStaffPhotoUpload/);
  assert.match(admin, /status: "approved"/);
  assert.match(admin, /photos_review", team\.id\) === "full"/);
});

test("staff uploads from the public family photo form publish immediately", () => {
  const core = fs.readFileSync(path.join(root, "js/advanced-core.js"), "utf8");
  assert.match(core, /const publishNow = isStaff\(\) && canManage\(teamId\)/);
  assert.match(core, /status: publishNow \? "approved" : "pending"/);
});

test("the database allows staff to insert approved family photos", () => {
  const migration = fs.readFileSync(
    path.join(root, "supabase/migrations/20261215150000_staff_add_family_photos.sql"),
    "utf8"
  );
  assert.match(migration, /CREATE POLICY "Staff add approved family photos"/);
  assert.match(migration, /status = 'approved'/);
  assert.match(migration, /public\.can_manage_csw_team\(team_id\)/);
  assert.match(migration, /public\.csw_has_feature_access\('photos_review', team_id\) <> 'limited'/);
});
