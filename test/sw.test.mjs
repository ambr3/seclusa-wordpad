import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const source = readFileSync(join(root, "sw.js"), "utf8");

test("cache prefix is unique to this app", () => {
  assert.match(source, /CACHE_PREFIX = "seclusa-wordpad-"/);
  assert.doesNotMatch(source, /seclusa-myapp-/);
});

test("the service worker has a version and a real offline fallback", () => {
  assert.match(source, /const VERSION = "[0-9]+\.[0-9]+\.[0-9]+"/);
  assert.match(source, /\.\/offline\.html/);
  assert.match(source, /precache incomplete/);
});

test("cross-origin requests are never intercepted", () => {
  assert.match(source, /url\.origin !== self\.location\.origin\) return/);
});

test("every required shell file exists on disk", () => {
  for (const file of [
    "index.html",
    "offline.html",
    "manifest.json",
    "sw.js",
    "static/css/app.css",
    "static/js/app.js",
    "static/icons/icon-192.png",
    "static/icons/icon-512.png",
    "static/icons/icon-maskable-512.png",
    "static/icons/icon.svg"
  ]) {
    assert.equal(existsSync(join(root, file)), true, file);
  }
});
