import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const jsDir = join(here, "..", "static", "js");

function load(file) {
  const win = {};
  new Function("window", readFileSync(join(jsDir, file), "utf8"))(win);
  return win;
}

const { WordModel: M } = load("model.js");

test("scripts, event handlers and style attributes are removed", () => {
  const html = '<p onclick="steal()">Hello <script>evil()</script><span style="color:red">world</span></p>';
  const clean = M.sanitize(html);
  assert.equal(clean, "<p>Hello world</p>");
  assert.ok(!clean.includes("script"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("style"));
});

test("legacy font tags become styled data attributes", () => {
  const clean = M.sanitize('<font color="#dc2626" face="Arial" size="4">Hi</font>');
  assert.equal(clean, '<p><span data-fg="red" data-font="sans" data-size="4">Hi</span></p>');
});

test("unsafe links are unwrapped, safe links gain rel", () => {
  assert.equal(M.sanitize('<a href="javascript:alert(1)">x</a>'), "<p>x</p>");
  assert.equal(
    M.sanitize('<a href="https://example.com">x</a>'),
    '<p><a href="https://example.com" rel="noopener noreferrer">x</a></p>'
  );
});

test("bare text at the root is wrapped into a paragraph", () => {
  assert.equal(M.sanitize("hello"), "<p>hello</p>");
});

test("plain text import and export keep paragraph breaks", () => {
  const tree = M.fromText("first line\nsecond line\n\nnew paragraph");
  assert.equal(M.toText(tree), "first line\nsecond line\n\nnew paragraph");
});

test("stats count words from the visible text", () => {
  const stats = M.stats(M.parse("<h1>Hello</h1><p>One two three.</p>"));
  assert.equal(stats.words, 4);
  assert.equal(stats.minutes, 1);
});

test("title extraction decodes entities", () => {
  assert.equal(M.titleFromHtml("<html><head><title>A &amp; B</title></head></html>"), "A & B");
});
