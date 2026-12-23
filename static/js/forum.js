/*
 * Seclusa WordPad — exporters.
 *
 * Every renderer takes the canonical document HTML, parses it through the
 * allow-listing model, and emits one format. No renderer trusts raw input.
 */
(function () {
  "use strict";

  var Model = window.WordModel;

  var FONT_NAMES = {
    sans: "Arial, sans-serif",
    serif: "Georgia, serif",
    mono: "Courier New, monospace",
    system: "system-ui, sans-serif"
  };

  var SIZE_PX = Model.SizePx;
  var TONE_HEX = { yellow: "#fde68a", green: "#bbf7d0", blue: "#bfdbfe", pink: "#fbcfe8" };

  function colourHex(token) {
    return Model.Colours[token] ? Model.Colours[token].hex : "#111827";
  }

  function exportUrl(value) {
    return String(value || "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/[[\]()\s]/g, function (ch) {
        if (ch === "[") return "%5B";
        if (ch === "]") return "%5D";
        if (ch === "(") return "%28";
        if (ch === ")") return "%29";
        return "%20";
      });
  }

  function children(node) {
    return node && node.children ? node.children : [];
  }

  function textOf(node) {
    if (node.type === "text") return node.text;
    if (node.type === "br") return "\n";
    return children(node).map(textOf).join("");
  }

  function listItems(node) {
    return children(node).filter(function (child) {
      return child.type === "element" && child.tag === "li";
    });
  }

  function nonListChildren(node) {
    return children(node).filter(function (child) {
      return !(child.type === "element" && (child.tag === "ul" || child.tag === "ol"));
    });
  }

  function nestedLists(node) {
    return children(node).filter(function (child) {
      return child.type === "element" && (child.tag === "ul" || child.tag === "ol");
    });
  }

  function codeSpan(value) {
    var runs = value.match(/`+/g) || [];
    var longest = 0;
    for (var i = 0; i < runs.length; i++) longest = Math.max(longest, runs[i].length);
    var fence = new Array(longest + 2).join("`");
    return fence + value + fence;
  }

  // ------------------------------------------------------------------ BBCode

  function bbInline(node, extended) {
    if (node.type === "text") return node.text;
    if (node.type === "br") return "\n";
    var inner = children(node).map(function (child) { return bbInline(child, extended); }).join("");

    switch (node.tag) {
      case "strong": return "[b]" + inner + "[/b]";
      case "em": return "[i]" + inner + "[/i]";
      case "u": return "[u]" + inner + "[/u]";
      case "s": return "[s]" + inner + "[/s]";
      case "mark": return extended ? "[highlight]" + inner + "[/highlight]" : inner;
      case "code": return "[code]" + inner + "[/code]";
      case "a": return "[url=" + exportUrl(node.attrs.href) + "]" + inner + "[/url]";
      case "span":
        if (!extended) return inner;
        var out = inner;
        if (node.attrs["data-font"]) {
          var font = FONT_NAMES[node.attrs["data-font"]] || node.attrs["data-font"];
          out = "[font=" + font + "]" + out + "[/font]";
        }
        if (node.attrs["data-size"]) out = "[size=" + Math.min(7, Number(node.attrs["data-size"])) + "]" + out + "[/size]";
        if (node.attrs["data-fg"]) out = "[color=" + colourHex(node.attrs["data-fg"]) + "]" + out + "[/color]";
        return out;
      default: return inner;
    }
  }

  function bbList(node, extended) {
    var ordered = node.tag === "ol";
    var open = ordered ? "[list=1]" : "[list]";
    var lines = listItems(node).map(function (li) {
      var inner = nonListChildren(li).map(function (child) { return bbInline(child, extended); }).join("");
      var nested = nestedLists(li).map(function (child) { return bbList(child, extended); }).join("\n");
      return "[*]" + inner + (nested ? "\n" + nested : "");
    });
    return open + lines.join("\n") + "[/list]";
  }

  function bbBlock(node, extended) {
    if (node.type !== "element") return "";
    var inner = children(node).map(function (child) { return bbInline(child, extended); }).join("");

    if (node.tag === "ul" || node.tag === "ol") return bbList(node, extended);
    if (node.tag === "pre") return "[code]" + textOf(node) + "[/code]";

    if (node.tag === "h1" || node.tag === "h2" || node.tag === "h3") {
      inner = extended ? "[" + node.tag + "]" + inner + "[/" + node.tag + "]" : "[b]" + inner + "[/b]";
    }

    var align = extended && node.attrs["data-align"] ? node.attrs["data-align"] : null;
    if (node.tag === "blockquote") inner = "[quote]" + inner + "[/quote]";
    if (align) inner = "[align=" + align + "]" + inner + "[/align]";
    return inner;
  }

  function toBBCode(tree, extended) {
    return tree.children.map(function (node) { return bbBlock(node, extended); })
      .filter(function (part) { return part.trim(); })
      .join("\n\n");
  }

  // ----------------------------------------------------------------- Markdown

  function mdText(value) {
    return value
      .replace(/([\\`*_[\]])/g, "\\$1")
      .replace(/&(?=#?\w+;)/g, "&amp;")
      .replace(/<(?=[A-Za-z\/!?])/g, "&lt;");
  }

  function mdInline(node) {
    if (node.type === "text") return mdText(node.text);
    if (node.type === "br") return "  \n";
    var inner = children(node).map(mdInline).join("");

    switch (node.tag) {
      case "strong": return "**" + inner + "**";
      case "em": return "*" + inner + "*";
      case "u": return "<u>" + inner + "</u>";
      case "s": return "~~" + inner + "~~";
      case "mark":
        var tone = node.attrs["data-tone"] && TONE_HEX[node.attrs["data-tone"]];
        return tone ? '<mark style="background:' + tone + '">' + inner + "</mark>" : "<mark>" + inner + "</mark>";
      case "code": return codeSpan(textOf(node));
      case "a": return "[" + inner + "](" + exportUrl(node.attrs.href) + ")";
      case "span":
        var css = [];
        if (node.attrs["data-fg"]) css.push("color:" + colourHex(node.attrs["data-fg"]));
        if (node.attrs["data-size"]) css.push("font-size:" + (SIZE_PX[node.attrs["data-size"]] || 14) + "px");
        if (node.attrs["data-font"]) css.push("font-family:" + (FONT_NAMES[node.attrs["data-font"]] || "sans-serif"));
        return css.length ? '<span style="' + css.join(";") + '">' + inner + "</span>" : inner;
      default: return inner;
    }
  }

  function mdList(node, depth) {
    var lines = listItems(node).map(function (li, index) {
      var marker = node.tag === "ol" ? (index + 1) + ". " : "- ";
      var indent = new Array(depth + 1).join("  ");
      var inner = nonListChildren(li).map(mdInline).join("");
      var nested = nestedLists(li).map(function (child) { return mdList(child, depth + 1); }).join("\n");
      return indent + marker + inner + (nested ? "\n" + nested : "");
    });
    return lines.join("\n");
  }

  function mdBlock(node) {
    if (node.type !== "element") return "";
    var inner = children(node).map(mdInline).join("");

    if (node.tag === "ul" || node.tag === "ol") return mdList(node, 0);
    if (node.tag === "pre") {
      var fence = "```";
      var body = textOf(node);
      while (body.indexOf(fence) >= 0) fence += "`";
      return fence + "\n" + body + "\n" + fence;
    }
    if (node.tag === "h1") inner = "# " + inner;
    if (node.tag === "h2") inner = "## " + inner;
    if (node.tag === "h3") inner = "### " + inner;
    if (node.tag === "blockquote") {
      inner = inner.split("\n").map(function (line) { return "> " + line; }).join("\n");
    }
    var align = node.attrs["data-align"];
    if (align && align !== "left") {
      inner = '<div align="' + align + '">' + inner + "</div>";
    }
    return inner;
  }

  function toMarkdown(tree) {
    return tree.children.map(mdBlock).filter(function (part) { return part.trim(); }).join("\n\n");
  }

  // ------------------------------------------------------------------- HTML

  var EXPORT_CSS = [
    ":root{color-scheme:light dark}",
    "body{max-width:52rem;margin:3rem auto;padding:0 1.5rem;font:16px/1.7 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111827;background:#fff}",
    "h1,h2,h3{line-height:1.25;letter-spacing:-.02em;margin:1.6em 0 .5em}",
    "h1{font-size:2rem}h2{font-size:1.5rem}h3{font-size:1.2rem}",
    "p{margin:0}",
    "blockquote{margin:1em 0;padding:.2em 1em;border-left:3px solid #c45e12;color:#4b5563}",
    "pre{background:#f3f4f6;border:1px solid #e5e7eb;border-radius:10px;padding:1em;overflow:auto}",
    "code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em}",
    "mark{background:#fde68a;padding:0 .15em;color:#1f2937}",
    'mark[data-tone="green"]{background:#bbf7d0;color:#14532d}mark[data-tone="blue"]{background:#bfdbfe;color:#1e3a8a}mark[data-tone="pink"]{background:#fbcfe8;color:#831843}',
    '[data-fg="ink"]{color:#111827}[data-fg="slate"]{color:#64748b}[data-fg="red"]{color:#dc2626}[data-fg="orange"]{color:#ea580c}[data-fg="green"]{color:#16a34a}[data-fg="blue"]{color:#2563eb}[data-fg="violet"]{color:#7c3aed}',
    "a{color:#9a4a0c}",
    "[data-align=center]{text-align:center}[data-align=right]{text-align:right}[data-align=justify]{text-align:justify}",
    '[data-font="sans"]{font-family:Arial,sans-serif}[data-font="serif"]{font-family:Georgia,serif}[data-font="mono"]{font-family:"Courier New",monospace}[data-font="system"]{font-family:system-ui,sans-serif}',
    '[data-size="1"]{font-size:10px}[data-size="2"]{font-size:12px}[data-size="3"]{font-size:14px}[data-size="4"]{font-size:16px}[data-size="5"]{font-size:18px}[data-size="6"]{font-size:24px}[data-size="7"]{font-size:32px}[data-size="8"]{font-size:40px}[data-size="9"]{font-size:48px}[data-size="10"]{font-size:60px}[data-size="11"]{font-size:72px}[data-size="12"]{font-size:96px}[data-size="13"]{font-size:120px}[data-size="14"]{font-size:144px}',
    '@media(prefers-color-scheme:dark){body{background:#0a0a0a;color:#f5f5f5}[data-fg="ink"]{color:#e6edf3}pre{background:#111820;border-color:#1f2a37}a{color:#f0a35f}blockquote{color:#94a3b8}mark{background:#8a6d1f;color:#fff7d6}}',
    "@media print{body{margin:0;max-width:none;color:#000;background:#fff}a{color:#000;text-decoration:none}}"
  ].join("\n");

  function standaloneHtml(title, html) {
    var safeTitle = Model.escapeText(title || "Untitled document");
    var clean = Model.sanitize(html);
    return "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n" +
      '<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
      '<meta name="referrer" content="no-referrer">\n' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'\">\n" +
      "<title>" + safeTitle + "</title>\n" +
      "<style>\n" + EXPORT_CSS + "\n</style>\n" +
      "</head>\n<body>\n" + clean + "\n</body>\n</html>\n";
  }

  // ------------------------------------------------------------------ public

  function render(html, format, options) {
    var tree = Model.parse(html);
    var extended = !!(options && options.extended);
    switch (format) {
      case "markdown": return toMarkdown(tree);
      case "html": return Model.serialize(tree);
      case "text": return Model.toText(tree);
      case "bbcode":
      default: return toBBCode(tree, extended);
    }
  }

  function extension(format) {
    if (format === "markdown") return "md";
    if (format === "html") return "html";
    if (format === "text") return "txt";
    return "txt";
  }

  window.WordForum = {
    render: render,
    standaloneHtml: standaloneHtml,
    extension: extension
  };
})();
