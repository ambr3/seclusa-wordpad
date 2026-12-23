import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const jsDir = join(here, "..", "static", "js");

function storage(seed = {}) {
  return {
    values: { ...seed },
    getItem(key) { return key in this.values ? this.values[key] : null; },
    setItem(key, value) { this.values[key] = String(value); },
    removeItem(key) { delete this.values[key]; }
  };
}

function load(localStorage, WordModel) {
  const win = { localStorage, WordModel };
  new Function("window", readFileSync(join(jsDir, "store.js"), "utf8"))(win);
  return win.WordStore;
}

const WordModel = {
  Fonts: { sans: 1, serif: 1, mono: 1, system: 1 },
  Colours: { ink: 1, red: 1 }
};

test("a document survives a write and read", () => {
  const local = storage();
  const store = load(local, WordModel);
  store.setDocument({ title: "Notes", html: "<p>Hi</p>", updated: 1 });
  assert.equal(store.getDocument().title, "Notes");
  assert.equal(store.getDocument().html, "<p>Hi</p>");
});

test("corrupt JSON is dropped instead of throwing", () => {
  const local = storage({ "wordpad.doc": "{not json" });
  const store = load(local, WordModel);
  assert.equal(store.getDocument().html, "");
});

test("blocked storage still works in memory for the session", () => {
  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); }
  };
  const store = load(blocked, WordModel);
  assert.equal(store.isPersistent(), false);
  store.setDocument({ title: "In memory", html: "<p>Still here</p>" });
  assert.equal(store.getDocument().title, "In memory");
});

test("a write failure is reported so the UI can warn", () => {
  let probe = true;
  const flaky = {
    getItem() { return null; },
    setItem() { if (probe) { probe = false; return; } throw new Error("quota"); },
    removeItem() { /* nothing */ }
  };
  const store = load(flaky, WordModel);
  assert.equal(store.isPersistent(), true);
  assert.equal(store.setDocument({ title: "Notes", html: "<p>Hi</p>" }), false);
});

test("clear all removes only this app's keys", () => {
  const local = storage({
    "swp.doc": "{}",
    "swp.settings": "{}",
    "swp.theme": "dark",
    "somebody.elses.key": "keep me"
  });
  const store = load(local, WordModel);
  store.clearAll();
  assert.equal(local.getItem("swp.doc"), null);
  assert.equal(local.getItem("swp.settings"), null);
  assert.equal(local.getItem("swp.theme"), null);
  assert.equal(local.getItem("wordpad.doc"), null);
  assert.equal(local.getItem("wordpad.settings"), null);
  assert.equal(local.getItem("wordpad.theme"), null);
  assert.equal(local.getItem("somebody.elses.key"), "keep me");
});

test("old swp.* keys move to wordpad.* without touching sibling keys", () => {
  const local = storage({
    "swp.doc": JSON.stringify({ title: "Old", html: "<p>Old</p>", updated: 5 }),
    "swp.theme": "dark",
    "seclusa.settings": "{}"
  });
  const store = load(local, WordModel);
  assert.equal(store.getDocument().title, "Old");
  assert.equal(store.getTheme(), "dark");
  assert.equal(local.getItem("swp.doc"), null);
  assert.equal(local.getItem("seclusa.settings"), "{}");
});
