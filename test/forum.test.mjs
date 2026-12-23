import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const jsDir = join(here, "..", "static", "js");

const win = {};
new Function("window", readFileSync(join(jsDir, "model.js"), "utf8"))(win);
new Function("window", readFileSync(join(jsDir, "forum.js"), "utf8"))(win);
const { WordForum: Forum } = win;

const DOC = "<p>Hello <strong>world</strong></p><ul><li>One</li><li>Two</li></ul>";

test("basic BBCode uses only standard tags", () => {
  assert.equal(
    Forum.render(DOC, "bbcode", { extended: false }),
    "Hello [b]world[/b]\n\n[list][*]One\n[*]Two[/list]"
  );
});

test("extended BBCode emits colour and size tags", () => {
  const out = Forum.render('<p>A <span data-fg="red" data-size="4">B</span></p>', "bbcode", {
    extended: true
  });
  assert.equal(out, "A [color=#dc2626][size=4]B[/size][/color]");
});

test("Markdown maps emphasis and lists", () => {
  assert.equal(Forum.render(DOC, "markdown"), "Hello **world**\n\n- One\n- Two");
});

test("HTML output is canonical and safe", () => {
  assert.equal(
    Forum.render('<p onclick="x">Hi <script>bad()</script></p>', "html"),
    "<p>Hi </p>"
  );
});

test("standalone HTML escapes the document title", () => {
  const out = Forum.standaloneHtml('A & "B"', "<p>Hi</p>");
  assert.ok(out.includes("<title>A &amp; &quot;B&quot;</title>"));
  assert.ok(out.includes("<p>Hi</p>"));
});

test("link destinations cannot break BBCode or Markdown syntax", () => {
  const doc = '<p><a href="https://example.com/?a]b)c d">Link</a></p>';
  const url = "https://example.com/?a%5Db%29c%20d";
  assert.equal(Forum.render(doc, "bbcode"), "[url=" + url + "]Link[/url]");
  assert.equal(Forum.render(doc, "markdown"), "[Link](" + url + ")");
});

test("Markdown text cannot smuggle raw HTML, but code keeps it literal", () => {
  const doc = "<p>&lt;script&gt;x&lt;/script&gt; a &lt; b &amp;copy; <code>&lt;b&gt;</code></p>";
  assert.equal(
    Forum.render(doc, "markdown"),
    "&lt;script>x&lt;/script> a < b &amp;copy; `<b>`"
  );
});

test("extension mapping is stable", () => {
  assert.equal(Forum.extension("bbcode"), "txt");
  assert.equal(Forum.extension("markdown"), "md");
  assert.equal(Forum.extension("html"), "html");
});

test("Markdown escapes the user's own * _ [ ] ` characters", () => {
  const md = Forum.render("<p>2*3 = a_b [x] `y`</p>", "markdown", {});
  assert.equal(md.trim(), "2\\*3 = a\\_b \\[x\\] \\`y\\`");
});
