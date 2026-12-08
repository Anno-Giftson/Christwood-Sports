const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadTools(session) {
  const context = vm.createContext({
    console,
    currentSession: session,
    showToast() {},
    switchMainView() {},
    localStorage: {
      getItem() { return null; },
      setItem() {}
    },
    document: {
      getElementById() { return null; },
      addEventListener() {}
    }
  });
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "role-guides.js"), "utf8");
  vm.runInContext(source, context, { filename: "js/role-guides.js" });
  return context.FeatureGuideTools;
}

test("guide visibility is role-scoped", () => {
  const ad = loadTools({ id: "ad", role: "AD" });
  assert.equal(ad.canViewGuide("AD"), true);
  assert.equal(ad.canViewGuide("COACH"), true);
  assert.equal(ad.canViewGuide("STUDENT"), true);
  assert.deepEqual(Array.from(ad.visibleGuideRoles()), ["AD", "COACH", "STUDENT"]);

  const coach = loadTools({ id: "coach", role: "COACH" });
  assert.equal(coach.canViewGuide("AD"), false);
  assert.equal(coach.canViewGuide("COACH"), true);
  assert.equal(coach.canViewGuide("STUDENT"), false);
  assert.deepEqual(Array.from(coach.visibleGuideRoles()), ["COACH"]);

  const student = loadTools({ id: "student", role: "STUDENT" });
  assert.equal(student.canViewGuide("AD"), false);
  assert.equal(student.canViewGuide("COACH"), false);
  assert.equal(student.canViewGuide("STUDENT"), true);
  assert.deepEqual(Array.from(student.visibleGuideRoles()), ["STUDENT"]);
});

test("each guide documents named features with a location and description", () => {
  const tools = loadTools({ id: "ad", role: "AD" });
  for (const role of ["AD", "COACH", "STUDENT"]) {
    const guide = tools.GUIDES[role];
    assert.ok(guide, `${role} guide exists`);
    assert.ok(guide.sections.length >= 3, `${role} guide has sections`);
    for (const section of guide.sections) {
      assert.ok(section.title, `${role} section title`);
      assert.ok(section.features.length > 0, `${role} section has features`);
      for (const feature of section.features) {
        assert.ok(feature.name, `${role} feature name`);
        assert.ok(feature.where, `${role} feature location`);
        assert.ok(feature.body, `${role} feature description`);
      }
    }
  }
});

test("each tutorial has a short skippable flow", () => {
  const tools = loadTools({ id: "ad", role: "AD" });
  for (const role of ["AD", "COACH", "STUDENT"]) {
    const tutorial = tools.TUTORIALS[role];
    assert.ok(tutorial);
    assert.equal(tutorial.steps.length, 3);
    tutorial.steps.forEach(step => {
      assert.ok(step.title);
      assert.ok(step.body);
    });
  }
});

test("guide renders sections and feature descriptions into the page", () => {
  const elements = new Map();
  const element = id => ({
    id,
    textContent: "",
    innerHTML: "",
    onclick: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  });
  const context = vm.createContext({
    console,
    currentSession: { id: "ad", role: "AD" },
    showToast() {},
    switchMainView() {},
    localStorage: { getItem() { return null; }, setItem() {} },
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, element(id));
        return elements.get(id);
      },
      addEventListener() {}
    }
  });
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "role-guides.js"), "utf8");
  vm.runInContext(source, context, { filename: "js/role-guides.js" });
  context.FeatureGuideTools.renderGuide("AD");
  assert.match(elements.get("feature-guide-content").innerHTML, /Schedules &amp; Scores|Schedules & Scores/);
  assert.match(elements.get("feature-guide-content").innerHTML, /Access Control/);
  assert.equal(elements.get("feature-guide-title").textContent, "AD Feature Guide");
});

test("unauthorized guide opens do not navigate", () => {
  let navigated = false;
  let message = "";
  const context = vm.createContext({
    console,
    currentSession: { id: "coach", role: "COACH" },
    showToast(value) { message = value; },
    switchMainView() { navigated = true; },
    localStorage: { getItem() { return null; }, setItem() {} },
    document: { getElementById() { return null; }, addEventListener() {} }
  });
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "role-guides.js"), "utf8");
  vm.runInContext(source, context, { filename: "js/role-guides.js" });
  context.openFeatureGuide("AD");
  assert.equal(navigated, false);
  assert.match(message, /Only an Athletic Director/);
});
