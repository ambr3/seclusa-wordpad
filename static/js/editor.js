/*
 * Seclusa WordPad — the contenteditable surface.
 *
 * Browser commands do the selection work; our own snapshots do the undo work.
 * The DOM inside the editable is never trusted: getHtml() always runs it
 * through the allow-listing model before it goes anywhere.
 */
(function () {
  "use strict";

  var Model = window.WordModel;
  var editor = null;
  var notify = function () {};
  var history = [];
  var index = -1;
  var inputTimer = null;
  var carets = [];
  var composing = false;
  var scratch = null;
  var savedRange = null;
  var blockTags = { p: 1, h1: 1, h2: 1, h3: 1, blockquote: 1, li: 1 };
  var blockNodes = { P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, PRE: 1, UL: 1, OL: 1, LI: 1 };
  var MAX_PASTE_CHARS = 200000;
  /* Set when a \u200b caret marker may be in the document, so caret moves skip the scan. */
  var markers = false;

  function hasMarkers() {
    if (markers && editor.textContent.indexOf("\u200b") < 0) markers = false;
    return markers;
  }

  function limitPaste(text) {
    if (text.length <= MAX_PASTE_CHARS) return text;
    editor.dispatchEvent(new CustomEvent("wordpad:truncated", { bubbles: true }));
    return text.slice(0, MAX_PASTE_CHARS);
  }

  function clean(html) {
    return Model.sanitize(html).replace(/\u200b/g, "");
  }

  function getHtml() {
    return editor ? clean(editor.innerHTML) : "";
  }

  /*
   * Caret positions are stored as a count of characters plus one per block and
   * line break, so they survive the editor being rebuilt from clean HTML. A run
   * of bare inline content at the top level counts as one block, because the
   * model wraps it in a paragraph.
   */
  function isBlockNode(node) {
    return node.nodeType === 1 && !!blockNodes[node.nodeName];
  }

  function walk(root, visit) {
    var run = false;
    function step(node, inBlock) {
      var block = isBlockNode(node);
      if (!inBlock && !block && !run && (node.nodeType === 3 || node.nodeName === "BR")) {
        run = true;
        if (visit("start", node)) return true;
      }
      if (node.nodeType === 3) return visit("text", node);
      if (node.nodeType !== 1) return false;
      if (block) {
        /* The model drops empty paragraphs; a trailing one in a fragment holds the caret. */
        if (!inBlock && node.nodeName === "P" && node.nextSibling && !node.textContent && !node.querySelector("br")) return false;
        run = false;
        if (visit("block", node)) return true;
      }
      if (node.nodeName === "BR") return visit("br", node);
      for (var child = node.firstChild; child; child = child.nextSibling) {
        if (step(child, inBlock || block)) return true;
      }
      if (block) run = false;
      return false;
    }
    for (var node = root.firstChild; node; node = node.nextSibling) {
      if (step(node, false)) return;
    }
  }

  function measure(container, offset) {
    var range = document.createRange();
    range.setStart(editor, 0);
    range.setEnd(container, offset);
    var count = 0;
    walk(range.cloneContents(), function (kind, node) {
      count += kind === "text" ? node.length : 1;
      return false;
    });
    return count;
  }

  function childIndex(node) {
    var i = 0;
    while ((node = node.previousSibling)) i++;
    return i;
  }

  function locate(target) {
    var count = 0;
    var pos = null;
    var start = null;
    walk(editor, function (kind, node) {
      if (start) {
        pos = kind === "text" ? [node, 0] : start;
        return true;
      }
      if (kind === "text") {
        if (count + node.length >= target) {
          pos = [node, target - count];
          return true;
        }
        count += node.length;
        return false;
      }
      count += 1;
      if (count < target) return false;
      if (kind === "br") {
        pos = [node.parentNode, childIndex(node) + 1];
        return true;
      }
      /* Prefer the first text inside a block so the caret keeps its formatting. */
      start = kind === "block" ? [node, 0] : [node.parentNode, childIndex(node)];
      return false;
    });
    return pos || start || [editor, editor.childNodes.length];
  }

  function saveCaret() {
    var sel = selection();
    if (!sel || !sel.rangeCount || !inside(sel.anchorNode)) return null;
    var range = sel.getRangeAt(0);
    return [measure(range.startContainer, range.startOffset), measure(range.endContainer, range.endOffset)];
  }

  function restoreCaret(marks) {
    if (!marks) return;
    var sel = selection();
    if (!sel) return;
    var start = locate(marks[0]);
    var end = marks[1] === marks[0] ? start : locate(marks[1]);
    var range = document.createRange();
    range.setStart(start[0], start[1]);
    range.setEnd(end[0], end[1]);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function setHtml(html, silent) {
    editor.innerHTML = clean(html);
    if (!silent) notify();
  }

  function sameMarkup(html) {
    scratch = scratch || document.createElement("template");
    scratch.innerHTML = html;
    return scratch.innerHTML === editor.innerHTML;
  }

  /* Make the live editor show exactly what undo will later restore. */
  function canonicalize(html) {
    if (composing || hasMarkers() || sameMarkup(html)) return;
    var marks = saveCaret();
    editor.innerHTML = html;
    restoreCaret(marks);
  }

  function push() {
    var html = getHtml();
    canonicalize(html);
    if (index >= 0 && history[index] === html) return;
    history = history.slice(0, index + 1);
    carets = carets.slice(0, index + 1);
    history.push(html);
    carets.push(saveCaret());
    if (history.length > 120) {
      history.shift();
      carets.shift();
    }
    index = history.length - 1;
  }

  function commit() {
    push();
    notify();
  }

  function selection() {
    return window.getSelection && window.getSelection();
  }

  function inside(node) {
    return !!node && (node === editor || editor.contains(node));
  }

  function closest(node, test) {
    while (node && node !== editor) {
      if (node.nodeType === 1 && test(node)) return node;
      node = node.parentNode;
    }
    return null;
  }

  /* Put one text node inside a wrapper, reusing a lone same-tag parent instead of nesting. */
  function wrapText(node, element, keys, want) {
    var parent = node.parentNode;
    if (parent !== editor && parent.tagName.toLowerCase() === element.tagName.toLowerCase() &&
        parent.childNodes.length === 1) {
      for (var i = 0; i < keys.length; i++) parent.setAttribute(keys[i], want[keys[i]]);
      return;
    }
    var box = element.cloneNode(false);
    parent.insertBefore(box, node);
    box.appendChild(node);
  }

  function wrap(tag, attrs) {
    ensureSelection();
    var sel = selection();
    if (!sel || !sel.rangeCount || !inside(sel.anchorNode)) return;

    attrs = attrs || {};
    var want = {};
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key) && attrs[key]) want[key] = String(attrs[key]);
    }
    var keys = Object.keys(want);
    var element = document.createElement(tag);
    for (var k = 0; k < keys.length; k++) element.setAttribute(keys[k], want[keys[k]]);

    var range = sel.getRangeAt(0);
    if (range.collapsed) {
      var marker = document.createTextNode("\u200b");
      markers = true;
      element.appendChild(marker);
      range.insertNode(element);
      var caret = document.createRange();
      /* Type before the marker so the next character lands inside the wrapper. */
      caret.setStart(marker, 0);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
      commit();
      return;
    }

    /*
     * Wrap the selected text inside each line separately. Wrapping the whole
     * range would put paragraphs inside a span inside a paragraph.
     */
    var sc = range.startContainer;
    var so = range.startOffset;
    var ec = range.endContainer;
    var eo = range.endOffset;
    if (ec.nodeType === 3 && eo < ec.length) ec.splitText(eo);
    if (sc.nodeType === 3 && so > 0) {
      var tail = sc.splitText(so);
      if (ec === sc) ec = tail;
      sc = tail;
      so = 0;
    }
    var span = document.createRange();
    span.setStart(sc, so);
    span.setEnd(ec, ec.nodeType === 3 ? ec.length : eo);

    var texts = [];
    var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      if (node.length && node.data !== "\u200b" && span.intersectsNode(node)) texts.push(node);
    }
    for (var t = 0; t < texts.length; t++) wrapText(texts[t], element, keys, want);

    if (texts.length) {
      var last = texts[texts.length - 1];
      var picked = document.createRange();
      picked.setStart(texts[0], 0);
      picked.setEnd(last, last.length);
      sel.removeAllRanges();
      sel.addRange(picked);
    }
    commit();
  }

  function exec(command, value) {
    ensureSelection();
    try {
      document.execCommand("styleWithCSS", false, false);
      document.execCommand(command, false, value === undefined ? null : value);
    } catch (err) {
      /* A browser without execCommand still keeps typing working. */
    }
    commit();
  }

  function setAlign(value) {
    var align = value === "center" || value === "right" || value === "justify" ? value : "left";
    ensureSelection();
    var sel = selection();
    if (!sel || !sel.rangeCount || !inside(sel.anchorNode)) return;

    function blocksInSelection() {
      var range = sel.getRangeAt(0);
      return Array.prototype.filter.call(editor.querySelectorAll(Object.keys(blockTags).join(",")), function (block) {
        return range.intersectsNode(block);
      });
    }

    var blocks = blocksInSelection();
    if (!blocks.length) {
      try { document.execCommand("formatBlock", false, "p"); } catch (err) { /* leave as is */ }
      blocks = blocksInSelection();
    }
    for (var i = 0; i < blocks.length; i++) {
      if (align === "left") blocks[i].removeAttribute("data-align");
      else blocks[i].setAttribute("data-align", align);
    }
    commit();
  }

  function reset(html) {
    history = [];
    carets = [];
    index = -1;
    setHtml(html, true);
    push();
  }

  function flushInput() {
    if (!inputTimer) return;
    window.clearTimeout(inputTimer);
    inputTimer = null;
    push();
  }

  function restore(step) {
    flushInput();
    var target = index + step;
    if (target < 0 || target >= history.length) return false;
    var marks = saveCaret();
    index = target;
    setHtml(history[index], true);
    restoreCaret(carets[index] || marks);
    notify();
    return true;
  }

  /* Remove wrap() markers once real text has been typed next to them. */
  function dropMarkers() {
    if (composing || !hasMarkers()) return;
    var sel = selection();
    var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var at = node.data.indexOf("\u200b");
      if (at < 0 || node.data === "\u200b") continue;
      var caret = sel && sel.rangeCount && sel.anchorNode === node && sel.isCollapsed ? sel.anchorOffset : -1;
      node.deleteData(at, 1);
      if (caret >= 0) {
        var range = document.createRange();
        range.setStart(node, Math.min(caret > at ? caret - 1 : caret, node.length));
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  }

  /* A marker the caret has left will never be typed into; remove it and its empty wrapper. */
  function sweepMarkers(sel) {
    if (composing || !hasMarkers()) return;
    var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null);
    var stale = [];
    var node;
    while ((node = walker.nextNode())) {
      if (node.data === "\u200b" && sel.anchorNode !== node && sel.anchorNode !== node.parentNode) stale.push(node);
    }
    for (var i = 0; i < stale.length; i++) {
      var parent = stale[i].parentNode;
      parent.removeChild(stale[i]);
      if (parent !== editor && !parent.firstChild) parent.parentNode.removeChild(parent);
    }
  }

  function insertPlain(text) {
    var ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch (err) {
      ok = false;
    }
    if (ok) return;
    var sel = selection();
    if (sel && sel.rangeCount) {
      var range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  /* Popovers and selects on iPad take focus; put the editor selection back. */
  function ensureSelection() {
    var sel = selection();
    if (!sel) return;
    if (sel.rangeCount && inside(sel.anchorNode)) return;
    if (!savedRange || !inside(savedRange.startContainer)) return;
    editor.focus({ preventScroll: true });
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }

  function formatAt() {
    var sel = selection();
    var node = sel && sel.rangeCount && inside(sel.anchorNode) ? sel.anchorNode : null;
    if (!node) return null;
    function attr(name) {
      var found = closest(node, function (element) { return element.hasAttribute(name); });
      return found ? found.getAttribute(name) : "";
    }
    return { size: attr("data-size"), font: attr("data-font"), colour: attr("data-fg") };
  }

  function init(element, onChange, onHistory) {
    editor = element;
    notify = typeof onChange === "function" ? onChange : function () {};
    var historyChanged = typeof onHistory === "function" ? onHistory : function () {};
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch (err) {
      /* canonicalize() still turns other line wrappers into paragraphs */
    }
    editor.addEventListener("compositionstart", function () { composing = true; });
    editor.addEventListener("compositionend", function () {
      composing = false;
      dropMarkers();
    });
    document.addEventListener("selectionchange", function () {
      var sel = selection();
      if (!sel || !sel.rangeCount || !inside(sel.anchorNode)) return;
      savedRange = sel.getRangeAt(0).cloneRange();
      sweepMarkers(sel);
    });
    editor.addEventListener("beforeinput", function (event) {
      if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return;
      event.preventDefault();
      restore(event.inputType === "historyUndo" ? -1 : 1);
      historyChanged();
    });
    editor.addEventListener("input", function () {
      dropMarkers();
      notify();
      window.clearTimeout(inputTimer);
      inputTimer = window.setTimeout(function () {
        inputTimer = null;
        push();
        historyChanged();
      }, 600);
    });

    editor.addEventListener("paste", function (event) {
      if (!event.clipboardData) return;
      event.preventDefault();
      insertPlain(limitPaste(event.clipboardData.getData("text/plain")));
      commit();
    });

    /* Drops insert plain text like paste, and never move text by accident. */
    editor.addEventListener("dragover", function (event) { event.preventDefault(); });
    editor.addEventListener("drop", function (event) {
      event.preventDefault();
      var text = event.dataTransfer ? limitPaste(event.dataTransfer.getData("text/plain")) : "";
      if (!text) return;
      var point = null;
      if (document.caretRangeFromPoint) {
        point = document.caretRangeFromPoint(event.clientX, event.clientY);
      } else if (document.caretPositionFromPoint) {
        var pos = document.caretPositionFromPoint(event.clientX, event.clientY);
        if (pos) {
          point = document.createRange();
          point.setStart(pos.offsetNode, pos.offset);
        }
      }
      var sel = selection();
      if (point && sel && inside(point.startContainer)) {
        sel.removeAllRanges();
        sel.addRange(point);
      }
      insertPlain(text);
      commit();
    });

    return editor;
  }

  window.WordEditor = {
    init: init,
    getHtml: getHtml,
    reset: reset,
    exec: exec,
    wrap: wrap,
    setAlign: setAlign,
    undo: function () { return restore(-1); },
    redo: function () { return restore(1); },
    formatAt: formatAt,
    canUndo: function () { return index > 0; },
    canRedo: function () { return index < history.length - 1; }
  };
})();
