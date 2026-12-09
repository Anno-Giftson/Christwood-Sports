(function () {
  const PREFIX = "csw-editor-draft:";
  const ACTIVE_KEY = "csw-active-editor";
  const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

  function userId() {
    return currentSession?.id || "anon";
  }

  function key(type, id) {
    return `${PREFIX}${userId()}:${type}:${id || "new"}`;
  }

  function save(type, id, data) {
    try {
      const entry = { type, id: id || "new", userId: userId(), data, updatedAt: Date.now() };
      localStorage.setItem(key(type, id), JSON.stringify(entry));
      activate(type, id);
      return entry;
    } catch (error) {
      console.warn("Could not save editor draft:", error);
      return null;
    }
  }

  function load(type, id) {
    try {
      const entry = JSON.parse(localStorage.getItem(key(type, id)) || "null");
      if (!entry || !entry.data) return null;
      if (Date.now() - Number(entry.updatedAt || 0) > MAX_AGE_MS) {
        localStorage.removeItem(key(type, id));
        return null;
      }
      return entry;
    } catch (error) {
      console.warn("Could not read editor draft:", error);
      return null;
    }
  }

  function clear(type, id) {
    try {
      localStorage.removeItem(key(type, id));
    } catch (error) {
      console.warn("Could not clear editor draft:", error);
    }
    clearActive(type, id);
  }

  function activate(type, id) {
    try {
      sessionStorage.setItem(ACTIVE_KEY, JSON.stringify({ type, id: id || "new", userId: userId(), at: Date.now() }));
    } catch (error) {
      console.warn("Could not mark editor draft active:", error);
    }
  }

  function active() {
    try {
      const entry = JSON.parse(sessionStorage.getItem(ACTIVE_KEY) || "null");
      if (!entry || !entry.type) return null;
      if (entry.userId !== userId()) return null;
      if (Date.now() - Number(entry.at || 0) > MAX_AGE_MS) {
        sessionStorage.removeItem(ACTIVE_KEY);
        return null;
      }
      return entry;
    } catch (error) {
      return null;
    }
  }

  function clearActive(type, id) {
    try {
      const entry = active();
      if (!entry || entry.type !== type || String(entry.id) !== String(id || "new")) return;
      sessionStorage.removeItem(ACTIVE_KEY);
    } catch (error) {
      console.warn("Could not clear active editor draft:", error);
    }
  }

  window.CswDrafts = { save, load, clear, activate, active, clearActive, key };
})();
