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
  var blockTags = { p: 1, h1: 1, h2: 1, h3: 1, blockquote: 1, li: 1 };
  var MAX_PASTE_CHARS = 200000;

  function clean(html) {
    return Model.sanitize(html).replace(/\u200b/g, "");
  }

  function getHtml() {
    return editor ? clean(editor.innerHTML) : "";
  }

  function setHtml(html, silent) {
    editor.innerHTML = clean(html);
    if (!silent) notify();
  }

  function push() {
    var html = getHtml();
    if (index >= 0 && history[index] === html) return;
    history = history.slice(0, index + 1);
    history.push(html);
    if (history.length > 120) history.shift();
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

  function attrsMatch(element, attrs) {
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key)) {
        var expected = String(attrs[key] || "");
        if ((element.getAttribute(key) || "") !== expected) return false;
      }
    }
    return true;
  }

  function unwrap(element) {
    var parent = element.parentNode;
    if (!parent) return;
    while (element.firstChild) parent.insertBefore(element.firstChild, element);
    parent.removeChild(element);
  }

  function selectNodeContents(node) {
    var sel = selection();
    if (!sel || !node) return;
    var range = document.createRange();
    range.selectNodeContents(node);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function wrap(tag, attrs, toggle) {
    var sel = selection();
    if (!sel || !sel.rangeCount || !inside(sel.anchorNode)) return;

    attrs = attrs || {};
    var want = {};
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key) && attrs[key]) want[key] = String(attrs[key]);
    }
    var found = toggle ? closest(sel.anchorNode, function (node) {
      return node.tagName.toLowerCase() === tag && attrsMatch(node, want);
    }) : null;

    if (found) {
      var inner = Array.prototype.slice.call(found.childNodes);
      unwrap(found);
      if (inner.length) {
        var range = document.createRange();
        range.setStartBefore(inner[0]);
        range.setEndAfter(inner[inner.length - 1]);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      commit();
      return;
    }

    var element = document.createElement(tag);
    for (var attr in want) {
      if (Object.prototype.hasOwnProperty.call(want, attr)) element.setAttribute(attr, want[attr]);
    }

    var range = sel.getRangeAt(0);
    if (range.collapsed) {
      var marker = document.createTextNode("\u200b");
      element.appendChild(marker);
      range.insertNode(element);
      var caret = document.createRange();
      /* Type before the marker so the next character lands inside the wrapper. */
      caret.setStart(marker, 0);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
    } else {
      var fragment = range.extractContents();
      element.appendChild(fragment);
      range.insertNode(element);
      selectNodeContents(element);
    }
    commit();
  }

  function exec(command, value) {
    try {
      document.execCommand("styleWithCSS", false, false);
      document.execCommand(command, false, value === undefined ? null : value);
    } catch (err) {
      /* A browser without execCommand still keeps typing working. */
    }
    commit();
  }

  function setLink(url) {
    var safe = Model.safeUrl(url);
    if (!safe) return false;
    var sel = selection();
    if (!sel || !sel.rangeCount || !inside(sel.anchorNode)) return false;

    if (sel.isCollapsed) {
      var range = sel.getRangeAt(0);
      var text = document.createTextNode(safe);
      range.insertNode(text);
      var next = document.createRange();
      next.selectNodeContents(text);
      sel.removeAllRanges();
      sel.addRange(next);
    }

    try {
      document.execCommand("createLink", false, safe);
    } catch (err) {
      /* Sanitised output still drops anything unsafe. */
    }
    commit();
    return true;
  }

  function setAlign(value) {
    var align = value === "center" || value === "right" || value === "justify" ? value : "left";
    var sel = selection();
    if (!sel || !inside(sel.anchorNode)) return;

    var node = closest(sel.anchorNode, function (element) {
      return !!blockTags[element.tagName.toLowerCase()];
    });

    if (!node) {
      document.execCommand("formatBlock", false, "p");
      node = closest(sel.anchorNode, function (element) {
        return !!blockTags[element.tagName.toLowerCase()];
      });
    }

    if (node) {
      if (align === "left") node.removeAttribute("data-align");
      else node.setAttribute("data-align", align);
    }
    commit();
  }

  function clearFormat() {
    try {
      document.execCommand("removeFormat", false, null);
    } catch (err) {
      /* nothing */
    }
    var sel = selection();
    var nodes = editor.querySelectorAll("[data-fg],[data-font],[data-size],[data-align]");
    for (var i = 0; i < nodes.length; i++) {
      if (sel && sel.containsNode && sel.containsNode(nodes[i], true)) {
        nodes[i].removeAttribute("data-fg");
        nodes[i].removeAttribute("data-font");
        nodes[i].removeAttribute("data-size");
        nodes[i].removeAttribute("data-align");
      }
    }
    commit();
  }

  function reset(html) {
    history = [];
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
    index = target;
    setHtml(history[index], true);
    notify();
    return true;
  }

  function init(element, onChange, onHistory) {
    editor = element;
    notify = typeof onChange === "function" ? onChange : function () {};
    var historyChanged = typeof onHistory === "function" ? onHistory : function () {};
    editor.addEventListener("input", function () {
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
      var text = event.clipboardData.getData("text/plain").slice(0, MAX_PASTE_CHARS);
      try {
        document.execCommand("insertText", false, text);
      } catch (err) {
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
      commit();
    });

    window.clearTimeout(inputTimer);
    inputTimer = null;
    push();
    return editor;
  }

  window.WordEditor = {
    init: init,
    getHtml: getHtml,
    setHtml: setHtml,
    reset: reset,
    exec: exec,
    wrap: wrap,
    setLink: setLink,
    setAlign: setAlign,
    clearFormat: clearFormat,
    undo: function () { return restore(-1); },
    redo: function () { return restore(1); },
    canUndo: function () { return index > 0; },
    canRedo: function () { return index < history.length - 1; }
  };
})();
