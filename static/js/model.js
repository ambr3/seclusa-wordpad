/*
 * Seclusa WordPad — document model.
 *
 * Pure JavaScript, no DOM and no dependencies. The editor's HTML is parsed into
 * a small allow-listed tree, then serialised back to a canonical form. Every
 * export, save, print and undo snapshot goes through this file, so nothing the
 * browser put in contenteditable can reach a file or another panel uncleaned.
 *
 * There is deliberately no innerHTML here: input is tokenised as text.
 */
(function () {
  "use strict";

  var VOID = { br: true };

  /* Tags whose children are dropped completely. */
  var DROP = {
    script: 1, style: 1, iframe: 1, object: 1, embed: 1, svg: 1, math: 1,
    form: 1, input: 1, button: 1, select: 1, textarea: 1, img: 1, video: 1,
    audio: 1, source: 1, track: 1, canvas: 1, link: 1, meta: 1, base: 1,
    title: 1, head: 1, noscript: 1, template: 1
  };

  /* data-size index -> px; index 0 is unused so the values stay 1-based. */
  var SIZE_PX = [0, 10, 12, 14, 16, 18, 24, 32, 40, 48, 60, 72, 96, 120, 144];

  var INLINE = {
    strong: 1, em: 1, u: 1, s: 1, mark: 1, code: 1, a: 1, span: 1, br: 1
  };

  var BLOCK = {
    p: 1, h1: 1, h2: 1, h3: 1, blockquote: 1, pre: 1, ul: 1, ol: 1, li: 1
  };

  var DROP_BREAK = {
    p: 1, div: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    blockquote: 1, pre: 1, ul: 1, ol: 1, li: 1
  };

  var FONTS = { sans: 1, serif: 1, mono: 1, system: 1 };
  var ALIGNS = { left: 1, center: 1, right: 1, justify: 1 };

  /*
   * Colours are tokens, not raw CSS. A data-fg="red" can be styled without an
   * inline style attribute, so the strict CSP stays intact. Imported hex values
   * are snapped to the nearest token.
   */
  var COLOURS = {
    ink: { hex: "#111827" },
    slate: { hex: "#64748b" },
    red: { hex: "#dc2626" },
    orange: { hex: "#ea580c" },
    green: { hex: "#16a34a" },
    blue: { hex: "#2563eb" },
    violet: { hex: "#7c3aed" }
  };

  var TONES = { yellow: 1, green: 1, blue: 1, pink: 1, none: 1 };

  /* <font size="1".."7"> in px, as browsers render them. */
  var LEGACY_PX = [0, 10, 13, 16, 18, 24, 32, 48];
  var MAX_DEPTH = 200;

  var NAMED = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
    lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
    ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", bull: "\u2022", middot: "\u00b7",
    copy: "\u00a9", reg: "\u00ae", trade: "\u2122", deg: "\u00b0",
    pound: "\u00a3", euro: "\u20ac", cent: "\u00a2", times: "\u00d7", divide: "\u00f7"
  };

  function has(map, key) {
    return typeof key === "string" && Object.prototype.hasOwnProperty.call(map, key);
  }

  // ------------------------------------------------------------------ helpers

  function escapeText(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function decodeEntities(value) {
    return String(value)
      .replace(/&([a-z]+);/gi, function (all, name) {
        var key = name.toLowerCase();
        return has(NAMED, key) ? NAMED[key] : all;
      })
      .replace(/&#x([0-9a-f]+);/gi, function (all, hex) {
        var code = parseInt(hex, 16);
        return isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : "";
      })
      .replace(/&#([0-9]+);/g, function (all, dec) {
        var code = parseInt(dec, 10);
        return isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : "";
      });
  }

  function normalizeColour(value) {
    if (typeof value !== "string") return null;
    var key = value.trim().toLowerCase();
    if (has(COLOURS, key)) return key;

    var match = /^#([0-9a-f]{6})$/i.exec(key);
    if (!match) return null;
    var r = parseInt(match[1].slice(0, 2), 16);
    var g = parseInt(match[1].slice(2, 4), 16);
    var b = parseInt(match[1].slice(4, 6), 16);
    var best = null;
    var bestDistance = Infinity;
    for (var name in COLOURS) {
      if (!Object.prototype.hasOwnProperty.call(COLOURS, name)) continue;
      var hex = COLOURS[name].hex.slice(1);
      var dr = r - parseInt(hex.slice(0, 2), 16);
      var dg = g - parseInt(hex.slice(2, 4), 16);
      var db = b - parseInt(hex.slice(4, 6), 16);
      var distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = name;
      }
    }
    return best;
  }

  function normalizeHex(value) {
    var token = normalizeColour(value);
    return token ? COLOURS[token].hex : null;
  }

  function safeUrl(value) {
    if (typeof value !== "string") return null;
    var url = value.trim().replace(/[\u0000-\u001f\u007f]/g, "");
    if (!/^(https?:\/\/|mailto:)/i.test(url)) return null;
    return url;
  }

  function parseAttrs(raw) {
    var attrs = Object.create(null);
    var re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    var match;
    while ((match = re.exec(raw)) !== null) {
      var name = match[1].toLowerCase();
      var value = match[2] !== undefined
        ? match[2]
        : match[3] !== undefined ? match[3] : match[4] || "";
      attrs[name] = decodeEntities(value);
    }
    return attrs;
  }

  function sizeFromStyle(value) {
    if (!value) return null;
    var px = /(\d+(?:\.\d+)?)\s*px/i.exec(value);
    if (px) {
      var n = parseFloat(px[1]);
      var best = 1;
      for (var i = 1; i < SIZE_PX.length; i++) {
        if (Math.abs(SIZE_PX[i] - n) < Math.abs(SIZE_PX[best] - n)) best = i;
      }
      return String(best);
    }
    var pt = /(\d+(?:\.\d+)?)\s*pt/i.exec(value);
    if (pt) return sizeFromStyle(parseFloat(pt[1]) * 1.333 + "px");
    var plain = /^([1-7])$/.exec(value.trim());
    return plain ? sizeFromStyle(LEGACY_PX[plain[1]] + "px") : null;
  }

  function fontFromStyle(value) {
    if (!value) return null;
    var lower = value.toLowerCase();
    if (/mono|courier|consolas|menlo/.test(lower)) return "mono";
    if (/serif|georgia|times/.test(lower)) return "serif";
    if (/system|-apple|segoe|inter|arial|helvetica|sans/.test(lower)) return "sans";
    return null;
  }

  function readDataAttrs(attrs) {
    var out = Object.create(null);
    var fg = normalizeColour(attrs["data-fg"] || attrs["data-color"]);
    if (fg) out["data-fg"] = fg;
    var font = has(FONTS, attrs["data-font"]) ? attrs["data-font"] : null;
    if (font) out["data-font"] = font;
    var size = SIZE_PX[attrs["data-size"]] && /^\d+$/.test(attrs["data-size"]) ? attrs["data-size"] : null;
    if (size) out["data-size"] = size;
    return out;
  }

  function readFontAttrs(attrs) {
    var out = Object.create(null);
    var fg = normalizeColour(attrs.color);
    if (fg) out["data-fg"] = fg;
    var font = fontFromStyle(attrs.face);
    if (font) out["data-font"] = font;
    var size = sizeFromStyle(attrs.size);
    if (size) out["data-size"] = size;
    return out;
  }

  function readAlign(attrs) {
    var value = (attrs["data-align"] || "").toLowerCase();
    return has(ALIGNS, value) ? { "data-align": value } : Object.create(null);
  }

  function readTone(attrs) {
    var value = (attrs["data-tone"] || "").toLowerCase();
    return has(TONES, value) ? { "data-tone": value } : Object.create(null);
  }

  // ---------------------------------------------------------------- tokenizer

  function tagEnd(source, from) {
    var quote = "";
    for (var i = from; i < source.length; i++) {
      var ch = source.charAt(i);
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        return i;
      }
    }
    return -1;
  }

  function tokenize(html) {
    var tokens = [];
    var source = String(html == null ? "" : html);
    var i = 0;
    var length = source.length;

    while (i < length) {
      if (source.charAt(i) !== "<") {
        var next = source.indexOf("<", i);
        if (next < 0) next = length;
        if (next > i) tokens.push({ type: "text", text: source.slice(i, next) });
        i = next;
        continue;
      }

      if (source.substr(i, 4) === "<!--") {
        var endComment = source.indexOf("-->", i + 4);
        i = endComment < 0 ? length : endComment + 3;
        continue;
      }

      var isClose = source.charAt(i + 1) === "/";
      var start = i + (isClose ? 2 : 1);
      var cursor = start;
      while (cursor < length && /[^\s/>]/.test(source.charAt(cursor))) cursor++;
      var name = source.slice(start, cursor).toLowerCase();

      if (!name) {
        tokens.push({ type: "text", text: "<" });
        i++;
        continue;
      }

      if (!isClose && (source.charAt(i + 1) === "!" || source.charAt(i + 1) === "?")) {
        var endBang = tagEnd(source, cursor);
        i = endBang < 0 ? length : endBang + 1;
        continue;
      }

      var end = tagEnd(source, cursor);
      if (end < 0) {
        tokens.push({ type: "text", text: source.slice(i) });
        break;
      }

      var inner = source.slice(cursor, end);
      var selfClose = !isClose && /\/\s*$/.test(inner);
      if (selfClose) inner = inner.replace(/\/\s*$/, "");

      tokens.push({
        type: isClose ? "close" : "open",
        name: name,
        attrs: isClose ? Object.create(null) : parseAttrs(inner),
        selfClose: selfClose
      });
      i = end + 1;
    }

    return tokens;
  }

  function mapTag(name, attrs) {
    var base;
    switch (name) {
      case "b": case "strong": return { tag: "strong", attrs: Object.create(null) };
      case "i": case "em": return { tag: "em", attrs: Object.create(null) };
      case "u": case "underline": return { tag: "u", attrs: Object.create(null) };
      case "s": case "strike": case "del": return { tag: "s", attrs: Object.create(null) };
      case "mark": return { tag: "mark", attrs: readTone(attrs) };
      case "code": return { tag: "code", attrs: Object.create(null) };
      case "br": return { tag: "br", attrs: Object.create(null) };
      case "a":
        base = Object.create(null);
        base.href = safeUrl(attrs.href);
        if (!base.href) return null;
        base.rel = "noopener noreferrer";
        return { tag: "a", attrs: base };
      case "span":
        return { tag: "span", attrs: readDataAttrs(attrs) };
      case "font":
        return { tag: "span", attrs: readFontAttrs(attrs) };
      case "p": case "div":
        return { tag: "p", attrs: readAlign(attrs) };
      case "h1": case "h2": case "h3":
        return { tag: name, attrs: readAlign(attrs) };
      case "h4": case "h5": case "h6":
        return { tag: "h3", attrs: readAlign(attrs) };
      case "blockquote":
        return { tag: "blockquote", attrs: readAlign(attrs) };
      case "pre": return { tag: "pre", attrs: Object.create(null) };
      case "ul": return { tag: "ul", attrs: Object.create(null) };
      case "ol": return { tag: "ol", attrs: Object.create(null) };
      case "li": return { tag: "li", attrs: readAlign(attrs) };
      default: return null;
    }
  }

  function build(tokens) {
    var root = { type: "root", children: [] };
    var stack = [{ node: root, closeName: "#root", mode: "keep" }];
    var openCount = Object.create(null);
    var remainingClose = Object.create(null);
    for (var c = 0; c < tokens.length; c++) {
      if (tokens[c].type === "close" && DROP[tokens[c].name]) {
        remainingClose[tokens[c].name] = (remainingClose[tokens[c].name] || 0) + 1;
      }
    }

    function current() {
      return stack[stack.length - 1].node;
    }

    function push(frame) {
      stack.push(frame);
      openCount[frame.closeName] = (openCount[frame.closeName] || 0) + 1;
    }

    function pop() {
      openCount[stack.pop().closeName]--;
    }

    /* openCount keeps a close tag with no matching open from scanning the whole stack. */
    function popTo(name) {
      if (!openCount[name]) return false;
      while (stack.length > 1) {
        var frame = stack[stack.length - 1];
        pop();
        if (frame.closeName === name) return true;
      }
      return false;
    }

    for (var i = 0; i < tokens.length; i++) {
      var token = tokens[i];

      if (token.type === "text") {
        var text = decodeEntities(token.text.replace(/\u200b/g, ""));
        if (text) {
          var node = current();
          if (node) node.children.push({ type: "text", text: text });
        }
        continue;
      }

      if (token.type === "open" && DROP_BREAK[token.name]) {
        while (stack.length > 1 && stack[stack.length - 1].mode === "drop-until-block") pop();
      }

      if (token.type === "close") {
        if (DROP[token.name] && remainingClose[token.name] > 0) remainingClose[token.name]--;
        popTo(token.name);
        continue;
      }

      if (VOID[token.name]) {
        if (token.name === "br" && current()) current().children.push({ type: "br" });
        continue;
      }

      if (DROP[token.name]) {
        if (token.selfClose) continue;
        /* With no matching close, drop up to the next block, not the whole file. */
        var mode = remainingClose[token.name] > 0 ? "drop" : "drop-until-block";
        push({ node: null, closeName: token.name, mode: mode });
        continue;
      }

      if (stack.length > MAX_DEPTH || token.selfClose && !mapTag(token.name, token.attrs)) continue;
      var mapped = mapTag(token.name, token.attrs);
      if (!mapped) {
        push({ node: current(), closeName: token.name, mode: "unwrap" });
        continue;
      }

      var element = {
        type: "element",
        tag: mapped.tag,
        attrs: mapped.attrs,
        children: []
      };
      if (current()) current().children.push(element);
      if (!token.selfClose) push({ node: element, closeName: token.name, mode: "keep" });
    }

    return root;
  }

  function isInline(node) {
    if (node.type === "text" || node.type === "br") return true;
    return node.type === "element" && !!INLINE[node.tag];
  }

  function isBlock(node) {
    return node.type === "element" && !!BLOCK[node.tag];
  }

  function hasAttrs(node) {
    if (!node || node.type !== "element") return false;
    for (var key in node.attrs) {
      if (Object.prototype.hasOwnProperty.call(node.attrs, key) && node.attrs[key]) return true;
    }
    return false;
  }

  function compact(nodes) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.type === "text" && node.text === "") continue;
      if (node.type === "element" && node.tag === "span" && !hasAttrs(node)) {
        out = out.concat(compact(node.children));
        continue;
      }
      if (node.type === "element" && node.tag === "a" && !node.attrs.href) {
        out = out.concat(compact(node.children));
        continue;
      }
      if (node.type === "element" && node.children) {
        node.children = compact(node.children);
        if (INLINE[node.tag] && !node.children.length) continue;
      }
      if (out.length && node.type === "text" && out[out.length - 1].type === "text") {
        out[out.length - 1].text += node.text;
        continue;
      }
      out.push(node);
    }
    return out;
  }

  function cloneAttrs(attrs) {
    var out = Object.create(null);
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key)) out[key] = attrs[key];
    }
    return out;
  }

  function hasBlockChild(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (isBlock(n)) return true;
      if (n.type === "element" && n.children && hasBlockChild(n.children)) return true;
    }
    return false;
  }

  function liftBlocks(nodes) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.type === "element" && isInline(node) && node.children && hasBlockChild(node.children)) {
        var lifted = liftBlocks(node.children);
        var buf = [];
        for (var j = 0; j < lifted.length; j++) {
          var child = lifted[j];
          if (isBlock(child)) {
            if (buf.length) {
              out.push({ type: "element", tag: node.tag, attrs: cloneAttrs(node.attrs), children: buf });
              buf = [];
            }
            if (child.tag === "ul" || child.tag === "ol") {
              for (var k = 0; k < child.children.length; k++) {
                var li = child.children[k];
                if (li.type === "element" && li.tag === "li" && li.children.length) {
                  li.children = [{ type: "element", tag: node.tag, attrs: cloneAttrs(node.attrs), children: li.children }];
                }
              }
            } else if (child.tag !== "pre" && child.children && child.children.length) {
              child.children = [{ type: "element", tag: node.tag, attrs: cloneAttrs(node.attrs), children: child.children }];
            }
            out.push(child);
          } else {
            buf.push(child);
          }
        }
        if (buf.length) {
          out.push({ type: "element", tag: node.tag, attrs: cloneAttrs(node.attrs), children: buf });
        }
        continue;
      }
      if (node.type === "element" && node.children) {
        node.children = liftBlocks(node.children);
      }
      out.push(node);
    }
    return out;
  }

  function normalize(root) {
    root.children = compact(liftBlocks(compact(root.children)));

    var wrapped = [];
    var pending = [];
    function flush() {
      var blank = pending.every(function (n) { return n.type === "text" && !n.text.trim(); });
      if (blank) {
        pending = [];
        return;
      }
      wrapped.push({ type: "element", tag: "p", attrs: Object.create(null), children: pending });
      pending = [];
    }

    for (var i = 0; i < root.children.length; i++) {
      var node = root.children[i];
      if (isBlock(node)) {
        flush();
        /* Empty shells left behind by wrapping across lines; blank lines keep a <br>. */
        if (node.tag === "p" && !node.children.length) continue;
        if (node.tag === "pre" && node.children.length === 1 && node.children[0].type === "text") {
          node.children = [{
            type: "element",
            tag: "code",
            attrs: Object.create(null),
            children: node.children
          }];
        }
        wrapped.push(node);
      } else if (isInline(node)) {
        pending.push(node);
      }
    }
    flush();
    root.children = wrapped;
    return root;
  }

  function serializeNode(node) {
    if (node.type === "text") return escapeText(node.text);
    if (node.type === "br") return "<br>";
    var attrs = "";
    for (var key in node.attrs) {
      if (Object.prototype.hasOwnProperty.call(node.attrs, key) && node.attrs[key]) {
        attrs += " " + key + '="' + escapeText(node.attrs[key]) + '"';
      }
    }
    var children = node.children.map(serializeNode).join("");
    return "<" + node.tag + attrs + ">" + children + "</" + node.tag + ">";
  }

  function serialize(tree) {
    return tree.children.map(serializeNode).join("");
  }

  // -------------------------------------------------------------- public API

  function parse(html) {
    return normalize(build(tokenize(html)));
  }

  function sanitize(html) {
    return serialize(parse(html));
  }

  function inlineText(node) {
    if (node.type === "text") return node.text;
    if (node.type === "br") return "\n";
    return node.children.map(inlineText).join("");
  }

  function blockText(node) {
    if (node.type !== "element") return inlineText(node);
    if (node.tag === "pre") return inlineText(node);
    if (node.tag === "ul" || node.tag === "ol") {
      var lines = [];
      for (var j = 0; j < node.children.length; j++) {
        var li = node.children[j];
        var marker = node.tag === "ol" ? (j + 1) + ". " : "- ";
        lines.push(marker + (li.children ? li.children.map(inlineText).join("") : ""));
      }
      return lines.join("\n");
    }
    return inlineText(node);
  }

  function toText(tree) {
    var pieces = [];
    for (var i = 0; i < tree.children.length; i++) {
      var text = blockText(tree.children[i]).trim();
      if (text) pieces.push(text);
    }
    return pieces.join("\n\n");
  }

  function fromText(text) {
    var source = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
    var groups = source.split(/\n\s*\n/);
    var children = [];
    for (var i = 0; i < groups.length; i++) {
      var lines = groups[i].split("\n");
      var content = [];
      for (var j = 0; j < lines.length; j++) {
        if (j) content.push({ type: "br" });
        content.push({ type: "text", text: lines[j] });
      }
      children.push({ type: "element", tag: "p", attrs: Object.create(null), children: content });
    }
    return { type: "root", children: children };
  }

  function titleFromHtml(html) {
    var match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || "").slice(0, 65536));
    return match ? decodeEntities(match[1]).trim() : "";
  }

  function stats(tree) {
    var text = toText(tree).replace(/\s+/g, " ").trim();
    var words = text ? text.split(" ").length : 0;
    return { words: words, characters: text.length, minutes: Math.max(1, Math.ceil(words / 220)) };
  }

  window.WordModel = {
    parse: parse,
    sanitize: sanitize,
    serialize: serialize,
    toText: toText,
    fromText: fromText,
    titleFromHtml: titleFromHtml,
    stats: stats,
    escapeText: escapeText,
    SizePx: SIZE_PX,
    Colours: COLOURS
  };
})();
