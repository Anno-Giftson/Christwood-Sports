const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadCore(overrides = {}) {
  const listeners = new Map();
  const scrollCalls = [];
  const document = {
    title: "",
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };
  const context = {
    console,
    document,
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    location: { pathname: "/", search: "", hash: "", href: "http://localhost/" },
    history: { replaceState: () => {}, pushState: () => {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: callback => setTimeout(() => callback(Date.now()), 0),
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false }),
    URL,
    Blob,
    FormData,
    fetch: async () => {},
    crypto: { randomUUID: () => "test-id" },
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: type => listeners.delete(type),
    scrollTo: (_x, y) => scrollCalls.push(y),
    scrollY: 0,
    ...overrides
  };
  context.document = { ...document, ...(overrides.document || {}) };
  context.window = context;
  context.globalThis = context;
  const vmContext = vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/app-state.js"), "utf8"), vmContext);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/core.js"), "utf8"), vmContext);
  return { context, scrollCalls, listeners };
}

function fakeElement() {
  const classes = new Set();
  return {
    classes,
    classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      remove: name => classes.delete(name)
    },
    get offsetWidth() { return 1; }
  };
}

function loadAppInit() {
  const visible = fakeElement();
  visible.classList.add("visible-section");
  const hidden = fakeElement();
  hidden.classList.add("hidden");
  const sections = [visible, hidden];
  const observed = [];
  let observerCallback = null;
  class FakeIntersectionObserver {
    constructor(callback) {
      observerCallback = callback;
    }
    observe(element) {
      observed.push(element);
    }
    unobserve() {}
  }
  const context = {
    console,
    document: {
      title: "",
      querySelectorAll: selector => selector === "#public-view > section" ? sections : [],
      addEventListener: () => {}
    },
    navigator: {},
    IntersectionObserver: FakeIntersectionObserver,
    matchMedia: () => ({ matches: false }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  context.window = context;
  context.globalThis = context;
  const vmContext = vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/app-init.js"), "utf8"), vmContext);
  return {
    context,
    sections,
    observed,
    trigger: entries => observerCallback(entries)
  };
}

test("view enter animation is added and then removed", async () => {
  const { context } = loadCore();
  const element = fakeElement();
  context.animateViewIn(element);
  assert.ok(element.classes.has("csw-view-enter"));
  await new Promise(resolve => setTimeout(resolve, 450));
  assert.ok(!element.classes.has("csw-view-enter"));
});

test("view fade uses opacity without moving the page background", () => {
  const { context } = loadCore();
  const element = fakeElement();
  context.animateViewIn(element, { rise: false });
  assert.ok(element.classes.has("csw-view-fade"));
  assert.ok(!element.classes.has("csw-view-enter"));
});

test("view enter animation is skipped for reduced motion", () => {
  const { context } = loadCore({ matchMedia: () => ({ matches: true }) });
  const element = fakeElement();
  context.animateViewIn(element);
  assert.ok(!element.classes.has("csw-view-enter"));
});

test("section scrolling eases to the header-adjusted target", async () => {
  const target = { getBoundingClientRect: () => ({ top: 500, height: 100 }) };
  const header = { getBoundingClientRect: () => ({ height: 80 }) };
  const { context, scrollCalls, listeners } = loadCore({
    scrollY: 1000,
    document: {
      getElementById: id => id === "target" ? target : null,
      querySelector: selector => selector === "header.sticky" ? header : null
    }
  });

  context.scrollToSection("target");
  await new Promise(resolve => setTimeout(resolve, 900));

  assert.ok(scrollCalls.length > 2);
  assert.equal(scrollCalls.at(-1), 1404);
  assert.equal(listeners.size, 0);
});

test("section scrolling jumps directly when reduced motion is requested", async () => {
  const target = { getBoundingClientRect: () => ({ top: 500, height: 100 }) };
  const header = { getBoundingClientRect: () => ({ height: 80 }) };
  const { context, scrollCalls } = loadCore({
    scrollY: 1000,
    matchMedia: () => ({ matches: true }),
    document: {
      getElementById: id => id === "target" ? target : null,
      querySelector: selector => selector === "header.sticky" ? header : null
    }
  });

  context.scrollToSection("target");
  await new Promise(resolve => setTimeout(resolve, 50));

  assert.deepEqual(scrollCalls, [1404]);
});

test("the logo scrolls home instead of jumping through the anchor", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.match(html, /event\.preventDefault\(\);\s*goToPortalHome\(\)/);
});

test("the main page links to volunteer and family photo sections", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.match(html, /scrollToSection\('volunteer-section'\)/);
  assert.match(html, /scrollToSection\('photo-submissions-section'\)/);
});

test("scroll reveal observes visible sections and skips hidden ones", () => {
  const { context, sections, observed, trigger } = loadAppInit();
  context.initScrollReveal();

  assert.ok(sections[0].classes.has("csw-reveal"));
  assert.ok(observed.includes(sections[0]));
  assert.ok(!sections[1].classes.has("csw-reveal"));
  assert.ok(!observed.includes(sections[1]));

  trigger([{ isIntersecting: true, target: sections[0] }]);
  assert.ok(sections[0].classes.has("is-visible"));
});

test("scroll reveal is skipped for reduced motion", () => {
  const { context, sections } = loadAppInit();
  context.matchMedia = () => ({ matches: true });
  context.initScrollReveal();
  assert.ok(!sections[0].classes.has("csw-reveal"));
});
