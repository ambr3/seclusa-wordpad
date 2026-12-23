/*
 * Seclusa WordPad — local storage.
 *
 * One document, one settings bag, one theme key. Storage can be blocked in
 * private modes, so even the existence probe is inside try/catch and a blocked
 * device falls back to an in-memory map for the rest of the session.
 */
(function () {
  "use strict";

  var KEY_DOC = "wordpad.doc";
  var KEY_SETTINGS = "wordpad.settings";
  var KEY_THEME = "wordpad.theme";

  /* Keys used before v0.1.8; moved to the app-slug keys on first load. */
  var LEGACY = { "swp.doc": KEY_DOC, "swp.settings": KEY_SETTINGS, "swp.theme": KEY_THEME };

  var memory = Object.create(null);

  function backing() {
    try {
      var ls = window.localStorage;
      var probe = "__wordpad_probe__";
      ls.setItem(probe, "1");
      ls.removeItem(probe);
      return ls;
    } catch (err) {
      return null;
    }
  }

  var store = backing();
  migrate();

  function migrate() {
    if (!store) return;
    try {
      for (var old in LEGACY) {
        var value = store.getItem(old);
        if (value === null) continue;
        if (store.getItem(LEGACY[old]) === null) store.setItem(LEGACY[old], value);
        store.removeItem(old);
      }
    } catch (err) {
      /* keep the old keys; they are read again next time */
    }
  }

  function readRaw(key) {
    try {
      if (store) return store.getItem(key);
    } catch (err) {
      /* fall through */
    }
    return key in memory ? memory[key] : null;
  }

  function writeRaw(key, value) {
    try {
      if (store) {
        store.setItem(key, String(value));
        return true;
      }
    } catch (err) {
      /* fall through */
    }
    memory[key] = String(value);
    return false;
  }

  function removeRaw(key) {
    try {
      if (store) store.removeItem(key);
    } catch (err) {
      /* nothing */
    }
    delete memory[key];
  }

  function readJSON(key, fallback) {
    var raw = readRaw(key);
    if (raw === null || raw === "") return fallback;
    try {
      var value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (err) {
      removeRaw(key);
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      return writeRaw(key, JSON.stringify(value));
    } catch (err) {
      return false;
    }
  }

  function defaultSettings() {
    return {
      forumFormat: "markdown",
      extendedTags: false
    };
  }

  function getSettings() {
    var value = readJSON(KEY_SETTINGS, {});
    if (!value || typeof value !== "object") value = {};
    var defaults = defaultSettings();
    return {
      forumFormat: ["bbcode", "markdown", "html", "text"].indexOf(value.forumFormat) >= 0
        ? value.forumFormat : defaults.forumFormat,
      extendedTags: !!value.extendedTags
    };
  }

  function setSettings(patch) {
    var value = readJSON(KEY_SETTINGS, {});
    if (!value || typeof value !== "object") value = {};
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) value[key] = patch[key];
    }
    writeJSON(KEY_SETTINGS, value);
    return getSettings();
  }

  function getDocument(defaults) {
    var value = readJSON(KEY_DOC, null);
    if (!value || typeof value !== "object") {
      return defaults || { title: "Untitled document", html: "", updated: 0 };
    }
    return {
      title: typeof value.title === "string" ? value.title : "Untitled document",
      html: typeof value.html === "string" ? value.html : "",
      updated: typeof value.updated === "number" ? value.updated : 0
    };
  }

  function setDocument(doc) {
    return writeJSON(KEY_DOC, {
      title: String(doc.title || "Untitled document"),
      html: String(doc.html || ""),
      updated: Date.now()
    });
  }

  function getTheme() {
    try {
      var value = window.localStorage.getItem(KEY_THEME);
      if (value === "light" || value === "dark") return value;
    } catch (err) {
      /* fall through */
    }
    var memoryValue = readRaw(KEY_THEME);
    return memoryValue === "light" || memoryValue === "dark" ? memoryValue : "system";
  }

  function setTheme(theme) {
    var value = theme === "light" || theme === "dark" ? theme : "system";
    if (value === "system") removeRaw(KEY_THEME);
    else writeRaw(KEY_THEME, value);
    return value;
  }

  function clearAll() {
    removeRaw(KEY_DOC);
    removeRaw(KEY_SETTINGS);
    removeRaw(KEY_THEME);
    for (var old in LEGACY) removeRaw(old);
  }

  window.WordStore = {
    getDocument: getDocument,
    setDocument: setDocument,
    getSettings: getSettings,
    setSettings: setSettings,
    getTheme: getTheme,
    setTheme: setTheme,
    clearAll: clearAll,
    isPersistent: function () { return !!store; }
  };
})();
