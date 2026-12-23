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

test("install fails unless every precached file arrived", () => {
  assert.match(source, /for \(const url of PRECACHE\) \{\s*if \(!\(await cache\.match\(url\)\)\)/);
});

test("requests outside this app's scope are never cached", () => {
  assert.match(source, /request\.url\.startsWith\(self\.registration\.scope\)\) return/);
});

test("a successful navigation is not replaced by the offline page", () => {
  assert.doesNotMatch(source, /if \(request\.mode === "navigate"\) \{\s*return cachedShell/);
  assert.match(source, /const offline = async \(\) => \{\s*if \(request\.mode === "navigate"\) return cachedShell/);
  assert.match(source, /\(response\) => response,\s*\(error\) => \(error === TIMEOUT \? slow\(\) : offline\(\)\)/);
});

test("a stalled network falls back to the cache after a timeout", () => {
  assert.match(source, /const NETWORK_TIMEOUT_MS = \d+;/);
  assert.match(source, /return hit \|\| network\.catch\(offline\)/);
});

test("version is identical in the service worker, manifest and footer", () => {
  const version = /const VERSION = "([0-9]+\.[0-9]+\.[0-9]+)"/.exec(source)[1];
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const html = readFileSync(join(root, "index.html"), "utf8");
  assert.equal(manifest.version, version);
  assert.ok(html.includes("v" + version));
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
