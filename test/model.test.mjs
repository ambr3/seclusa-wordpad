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

test("text entities survive a save/reload round trip exactly once", () => {
  const first = M.sanitize('<p>A &amp; B &lt; C &gt; D "E"</p>');
  assert.equal(first, '<p>A &amp; B &lt; C &gt; D &quot;E&quot;</p>');
  assert.equal(M.sanitize(first), first);
});

test("script-looking text stays text", () => {
  const clean = M.sanitize('<p>&lt;script&gt;evil()&lt;/script&gt;</p>');
  assert.equal(clean, '<p>&lt;script&gt;evil()&lt;/script&gt;</p>');
  assert.ok(!clean.includes("<script"));
});

test("an unclosed style tag does not discard the rest of the document", () => {
  assert.equal(M.sanitize('<p>A</p><style>x{color:red}<p>B</p>'), '<p>A</p><p>B</p>');
  const closed = M.sanitize('<p>A</p><style>x{color:red}</style><p>B</p>');
  assert.equal(closed, '<p>A</p><p>B</p>');
});

test("a greater-than sign inside a quoted attribute is not a tag end", () => {
  const clean = M.sanitize('<a href="https://example.com/?a>b">Link</a>');
  assert.equal(
    clean,
    '<p><a href="https://example.com/?a&gt;b" rel="noopener noreferrer">Link</a></p>'
  );
});

test("inline colour or highlight spanning multiple paragraphs stays valid HTML", () => {
  const clean = M.sanitize('<span data-fg="red"><p>First</p><p>Second</p></span>');
  assert.equal(
    clean,
    '<p><span data-fg="red">First</span></p><p><span data-fg="red">Second</span></p>'
  );
  assert.equal(M.sanitize(clean), clean);
});
