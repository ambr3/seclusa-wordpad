/*
 * Runs synchronously in <head>, before any stylesheet, so the first paint is
 * already the right colour. No inline script: CSP has no 'unsafe-inline'.
 */
(function () {
  "use strict";

  var mode = "system";
  try {
    var value = window.localStorage.getItem("wordpad.theme") || window.localStorage.getItem("swp.theme");
    if (value === "light" || value === "dark") mode = value;
  } catch (err) {
    /* blocked storage: system mode is the safe default */
  }

  var dark = mode === "dark";
  if (mode === "system") {
    try {
      dark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    } catch (err) {
      dark = false;
    }
  }

  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0a0a0a" : "#ffffff");
})();
