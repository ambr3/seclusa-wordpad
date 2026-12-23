/*
 * Seclusa WordPad — theme control. Three choices, one attribute on <html>.
 */
(function () {
  "use strict";

  var Store = window.WordStore;
  var media = null;
  var mode = "system";

  function resolve(value) {
    if (value === "light" || value === "dark") return value;
    try {
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    } catch (err) {
      /* fall through */
    }
    return "light";
  }

  function apply(value) {
    var resolved = resolve(value);
    document.documentElement.setAttribute("data-theme", resolved);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#0a0a0a" : "#ffffff");
  }

  function set(value) {
    mode = value === "light" || value === "dark" ? value : "system";
    Store.setTheme(mode);
    apply(mode);
    return mode;
  }

  function init() {
    mode = Store.getTheme();
    apply(mode);
    try {
      if (window.matchMedia) {
        media = window.matchMedia("(prefers-color-scheme: dark)");
        if (media.addEventListener) {
          media.addEventListener("change", function () {
            if (mode === "system") apply("system");
          });
        }
      }
    } catch (err) {
      /* no live system changes on this browser */
    }
    return mode;
  }

  window.WordTheme = {
    set: set,
    init: init
  };
})();
