/*
 * Seclusa WordPad — UI wiring.
 *
 * No network calls, no analytics, no third-party code. Every action either
 * touches local storage or hands the user a file they chose to make.
 */
(function () {
  "use strict";

  var Model = window.WordModel;
  var Forum = window.WordForum;
  var Crypto = window.WordCrypto;
  var Store = window.WordStore;
  var Theme = window.WordTheme;
  var Editor = window.WordEditor;

  var MAX_IMPORT_CHARS = 2000000;
  var MAX_TITLE_CHARS = 120;

  var saveTimer = null;
  var toastTimer = null;
  var storageWarned = false;
  var settings = null;
  var pendingFile = null;
  var confirmAction = null;
  var installEvent = null;
  var swatchGroups = [];

  function $(id) { return document.getElementById(id); }

  function toast(message) {
    var node = $("toast");
    /* An open modal dialog covers the page, so the toast has to live inside it. */
    var host = document.querySelector("dialog[open]") || document.body;
    if (node.parentNode !== host) host.appendChild(node);
    node.textContent = message;
    node.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { node.hidden = true; }, 2800);
  }

  function saveState(pending, failed) {
    $("saveDot").classList.toggle("pending", !!pending && !failed);
    $("saveDot").classList.toggle("failed", !!failed);
    $("saveState").textContent = failed ? "Not saved locally" : pending ? "Saving…" : "Saved locally";
  }

  function saveResult(ok) {
    saveState(false, !ok);
    if (!ok && !storageWarned) {
      storageWarned = true;
      toast("Could not save on this device — export a copy.");
    } else if (ok) {
      storageWarned = false;
    }
  }

  function filename(title, extension) {
    var base = String(title || "Untitled document")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "Untitled document";
    return base + "." + extension;
  }

  function download(name, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function currentHtml() {
    return Editor.getHtml();
  }

  function documentTitle() {
    return $("docTitle").value.trim() || "Untitled document";
  }

  function payload() {
    return {
      app: "seclusa-wordpad",
      version: 1,
      title: documentTitle(),
      html: currentHtml(),
      updated: Date.now()
    };
  }

  function autosave() {
    saveState(true);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () {
      saveTimer = null;
      var ok = Store.setDocument({
        title: documentTitle(),
        html: currentHtml(),
        updated: Date.now()
      });
      saveResult(ok);
    }, 450);
  }

  function flushSave() {
    if (!saveTimer) return;
    window.clearTimeout(saveTimer);
    saveTimer = null;
    saveResult(Store.setDocument({ title: documentTitle(), html: currentHtml(), updated: Date.now() }));
  }

  function forumHint() {
    if (settings.forumFormat === "html") return "Canonical HTML, with only the tags WordPad supports.";
    if (settings.forumFormat === "markdown") return "Markdown uses raw HTML for underline, colours, sizes and fonts.";
    if (settings.forumFormat === "text") return "Plain text keeps the words and drops all formatting.";
    return settings.extendedTags
      ? "BBCode for forums. Extended tags add font, size, colour and alignment; many forums strip them."
      : "BBCode for forums: bold, italic, underline and lists.";
  }

  function renderForum() {
    $("forumCode").value = Forum.render(currentHtml(), settings.forumFormat, {
      extended: settings.extendedTags
    });
    $("forumHint").textContent = forumHint();
    $("extendedTagsField").hidden = settings.forumFormat !== "bbcode";
  }

  function panelOpen() {
    return $("sidePanel").classList.contains("open");
  }

  function syncHistoryButtons() {
    $("btnUndo").disabled = !Editor.canUndo();
    $("btnRedo").disabled = !Editor.canRedo();
  }

  function onEditorChange() {
    var stats = Model.stats(Model.parse($("editor").innerHTML));
    $("statWords").textContent = stats.words + (stats.words === 1 ? " word" : " words");
    $("statChars").textContent = stats.characters + (stats.characters === 1 ? " character" : " characters");
    $("statRead").textContent = stats.minutes + " min read";
    $("editor").classList.toggle("is-empty", !stats.characters && !$("editor").querySelector("li, h1, h2, h3, blockquote, pre"));
    syncHistoryButtons();
    if (panelOpen()) renderForum();
    autosave();
  }

  function openDialog(id) {
    var dialog = $(id);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  function closeDialog(id) {
    var dialog = $(id);
    if (dialog.close) dialog.close();
    else dialog.removeAttribute("open");
  }

  function askConfirm(title, message, action) {
    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = message;
    confirmAction = action;
    openDialog("confirmDialog");
  }

  function copyText(text) {
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { /* nothing else to try */ }
      area.remove();
      return ok;
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
    }
    return Promise.resolve(fallback());
  }

  function applyPayload(object, label) {
    if (!object || typeof object !== "object" || object.app !== "seclusa-wordpad" || typeof object.html !== "string") {
      throw new Error("not-a-wordpad-file");
    }
    if (object.html.length > MAX_IMPORT_CHARS) throw new Error("import-too-large");
    var title = typeof object.title === "string"
      ? object.title.slice(0, MAX_TITLE_CHARS) : "Untitled document";
    $("docTitle").value = title;
    Editor.reset(object.html);
    onEditorChange();
    saveState(true);
    var ok = Store.setDocument({
      title: documentTitle(),
      html: currentHtml(),
      updated: Date.now()
    });
    saveResult(ok);
    toast(ok ? label + " opened" : label + " opened — but not saved locally");
  }

  function savePlain(format) {
    var html = currentHtml();
    var title = documentTitle();
    var data;

    if (format === "html") {
      data = Forum.standaloneHtml(title, html);
    } else if (format === "json") {
      data = JSON.stringify(payload(), null, 2);
    } else {
      data = Forum.render(html, format === "txt" ? "text" : "markdown", {
        extended: settings.extendedTags
      });
    }

    var extension = format === "json" || format === "html" ? format : format === "txt" ? "txt" : "md";
    download(filename(title, extension), data, format === "html" ? "text/html" : "text/plain");
    toast("Saved " + extension.toUpperCase());
  }

  function strength(value) {
    if (value.length < 10) return "Too short — use at least 10 characters.";
    var variety = 0;
    if (/[a-z]/.test(value)) variety++;
    if (/[A-Z]/.test(value)) variety++;
    if (/[0-9]/.test(value)) variety++;
    if (/[^A-Za-z0-9]/.test(value)) variety++;
    if (value.length >= 16 && variety >= 3) return "Strong passphrase.";
    if (value.length >= 12 && variety >= 2) return "Good passphrase.";
    return "Fair passphrase — longer is better.";
  }

  /* The encrypted file's name must not reveal the (encrypted) title. */
  function neutralName() {
    var now = new Date();
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return "wordpad-" + now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
  }

  function encryptSave() {
    if (!Crypto.isAvailable()) {
      toast("Encryption needs a secure browser context (HTTPS or localhost).");
      return;
    }
    var pass = $("passInput").value;
    if (pass.length < 10) {
      toast("Use a passphrase of at least 10 characters.");
      return;
    }
    if (pass !== $("passConfirm").value) {
      toast("The passphrases do not match.");
      return;
    }

    $("btnConfirmEncrypt").disabled = true;
    Crypto.encrypt(payload(), pass).then(function (bytes) {
      download(filename(neutralName(), "enc"), bytes, "application/octet-stream");
      $("passInput").value = "";
      $("passConfirm").value = "";
      $("passStrength").textContent = "Use at least 10 characters.";
      closeDialog("encryptDialog");
      toast("Encrypted file saved — keep the passphrase safe.");
    }).catch(function () {
      toast("Encryption failed on this device.");
    }).then(function () {
      $("btnConfirmEncrypt").disabled = false;
    });
  }

  function importText(name, text) {
    var lower = name.toLowerCase();
    var extension = lower.slice(lower.lastIndexOf(".") + 1);

    if (extension === "json") {
      applyPayload(JSON.parse(text), "Document");
      return;
    }
    if (extension === "html" || extension === "htm") {
      var title = Model.titleFromHtml(text) || name.replace(/\.[^.]+$/, "");
      applyPayload({ app: "seclusa-wordpad", version: 1, title: title, html: text }, "Document");
      return;
    }
    if (extension === "md" || extension === "txt") {
      var html = Model.serialize(Model.fromText(text));
      applyPayload({
        app: "seclusa-wordpad",
        version: 1,
        title: name.replace(/\.[^.]+$/, ""),
        html: html
      }, "Document");
      return;
    }
    throw new Error("unsupported-file");
  }

  function handleFile(file) {
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) {
      toast("That file is too large to open.");
      return;
    }
    var lower = file.name.toLowerCase();

    file.arrayBuffer().then(function (buffer) {
      if (lower.endsWith(".enc")) {
        if (!Crypto.isAvailable()) {
          toast("Decryption needs a secure browser context (HTTPS or localhost).");
          return;
        }
        pendingFile = { name: file.name, buffer: buffer };
        $("decryptName").textContent = "Enter the passphrase for " + file.name + ".";
        $("decryptPass").value = "";
        openDialog("decryptDialog");
        return;
      }
      importText(file.name, new TextDecoder().decode(buffer));
    }).catch(function () {
      toast("That file could not be opened.");
    });
  }

  function decryptPending() {
    if (!pendingFile) return;
    var pass = $("decryptPass").value;
    $("btnConfirmDecrypt").disabled = true;

    Crypto.decrypt(pendingFile.buffer, pass).then(function (object) {
      closeDialog("decryptDialog");
      applyPayload(object, "Encrypted document");
    }).catch(function (error) {
      if (error && error.code === "bad-passphrase") toast("Wrong passphrase.");
      else if (error && error.code === "unsupported-version") toast("This file uses a newer format.");
      else if (error && error.message === "import-too-large") toast("That file is too large to open.");
      else toast("That is not a valid encrypted WordPad file.");
    }).then(function () {
      $("btnConfirmDecrypt").disabled = false;
    });
  }

  function clearLocalData() {
    Store.clearAll();
    Theme.set("system");
    syncThemeOptions();
    settings = Store.getSettings();
    $("forumFormat").value = settings.forumFormat;
    $("extendedTags").checked = settings.extendedTags;
    syncFormat();
    $("docTitle").value = "Untitled document";
    Editor.reset("");
    onEditorChange();
    window.clearTimeout(saveTimer);
    saveTimer = null;
    saveState(false);
    toast("Local data cleared.");
  }

  function toggleMenu(menuId, buttonId, force) {
    var menu = $(menuId);
    var open = typeof force === "boolean" ? force : menu.hidden;
    menu.hidden = !open;
    $(buttonId).setAttribute("aria-expanded", open ? "true" : "false");
  }

  function toggleThemeMenu(force) { toggleMenu("themeMenu", "btnTheme", force); }

  function syncThemeOptions() {
    var mode = Store.getTheme();
    var options = document.querySelectorAll("[data-theme-opt]");
    for (var i = 0; i < options.length; i++) {
      options[i].setAttribute("aria-pressed", options[i].getAttribute("data-theme-opt") === mode ? "true" : "false");
    }
  }
  function toggleFileMenu(force) { toggleMenu("fileMenu", "btnFile", force); }

  function togglePanel(force) {
    var panel = $("sidePanel");
    var button = $("btnPanel");
    var open = typeof force === "boolean" ? force : !panel.classList.contains("open");
    panel.classList.toggle("open", open);
    panel.setAttribute("aria-hidden", open ? "false" : "true");
    button.setAttribute("aria-expanded", open ? "true" : "false");
    $("panelBackdrop").hidden = !open;
    if (open) renderForum();
    (open ? $("btnPanelClose") : button).focus();
  }

  function setColourMenu(menuId, buttonId, open) {
    $(menuId).hidden = !open;
    $(buttonId).setAttribute("aria-expanded", open ? "true" : "false");
  }

  function closeColourMenus() {
    setColourMenu("textColourMenu", "btnTextColour", false);
  }

  function toggleColourMenu(menuId, buttonId) {
    var open = $(menuId).hidden;
    closeColourMenus();
    setColourMenu(menuId, buttonId, open);
  }

  function hideStartup() {
    var screen = $("startupScreen");
    if (!screen || screen.hidden) return;
    var reduced = false;
    try {
      reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (err) {
      reduced = false;
    }
    if (reduced) {
      screen.hidden = true;
      return;
    }
    var elapsed = window.performance && window.performance.now ? window.performance.now() : 0;
    var wait = Math.max(0, 1800 - elapsed);
    window.setTimeout(function () {
      screen.classList.add("is-leaving");
      window.setTimeout(function () { screen.hidden = true; }, 340);
    }, wait);
  }

  function initInstall() {
    window.addEventListener("beforeinstallprompt", function (event) {
      event.preventDefault();
      installEvent = event;
      $("btnInstall").hidden = false;
    });
    $("btnInstall").addEventListener("click", function () {
      if (!installEvent) return;
      installEvent.prompt();
      installEvent = null;
      $("btnInstall").hidden = true;
    });
    window.addEventListener("appinstalled", function () {
      installEvent = null;
      $("btnInstall").hidden = true;
      toast("Installed — find WordPad on your home screen.");
    });
  }

  function buildSwatches(selectId, holderId, key) {
    var select = $(selectId);
    var holder = $(holderId);
    var buttons = [];

    for (var i = 0; i < select.options.length; i++) {
      var option = select.options[i];
      var button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.setAttribute("data-" + key, option.value);
      button.title = option.text;
      button.setAttribute("aria-label", option.text);
      button.addEventListener("click", function () {
        select.value = this.getAttribute("data-" + key);
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      holder.appendChild(button);
      buttons.push(button);
    }
    swatchGroups.push({ select: select, buttons: buttons, key: key });
  }

  function syncSwatches() {
    for (var i = 0; i < swatchGroups.length; i++) {
      var group = swatchGroups[i];
      for (var j = 0; j < group.buttons.length; j++) {
        var button = group.buttons[j];
        button.setAttribute("aria-pressed", button.getAttribute("data-" + group.key) === group.select.value ? "true" : "false");
      }
    }
  }

  /* Font, size and colour controls show the formatting under the caret. */
  function syncFormat(event) {
    var format = Editor.formatAt();
    if (!format) {
      if (event) return;
      format = {};
    }
    $("fontSelect").value = format.font || "system";
    $("sizeSelect").value = format.size || "4";
    $("colourSelect").value = format.colour || "ink";
    syncSwatches();
  }

  function initSwatches() {
    buildSwatches("colourSelect", "textSwatches", "colour");
    syncSwatches();
  }

  function init() {
    if ("serviceWorker" in navigator && /^https?:$/.test(window.location.protocol)) {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    }

    Theme.init();
    settings = Store.getSettings();

    $("forumFormat").value = settings.forumFormat;
    $("extendedTags").checked = settings.extendedTags;
    initSwatches();

    var doc = Store.getDocument();
    $("docTitle").value = doc.title && doc.updated ? doc.title : "Untitled document";

    Editor.init($("editor"), onEditorChange, syncHistoryButtons);
    Editor.reset(doc.html && doc.updated ? doc.html : "");
    onEditorChange();
    syncFormat();
    document.addEventListener("selectionchange", syncFormat);
    saveState(false);

    var commands = document.querySelectorAll("[data-cmd]");
    for (var i = 0; i < commands.length; i++) {
      commands[i].addEventListener("click", function () {
        Editor.exec(this.getAttribute("data-cmd"));
        $("editor").focus();
      });
    }

    /* Tapping a tool must not take focus away from the selected text. */
    var tools = document.querySelectorAll(".toolbar .tool, .toolbar .swatch");
    for (var t = 0; t < tools.length; t++) {
      tools[t].addEventListener("mousedown", function (event) { event.preventDefault(); });
    }

    $("fontSelect").addEventListener("change", function () {
      Editor.wrap("span", { "data-font": this.value });
    });
    $("sizeSelect").addEventListener("change", function () {
      Editor.wrap("span", { "data-size": this.value });
    });
    $("colourSelect").addEventListener("change", function () {
      Editor.wrap("span", { "data-fg": this.value });
      syncSwatches();
    });


    var aligns = document.querySelectorAll("[data-align]");
    for (var j = 0; j < aligns.length; j++) {
      aligns[j].addEventListener("click", function () {
        Editor.setAlign(this.getAttribute("data-align"));
      });
    }

    $("btnUndo").addEventListener("click", function () { Editor.undo(); });
    $("btnRedo").addEventListener("click", function () { Editor.redo(); });


    $("btnTheme").addEventListener("click", function () {
      toggleFileMenu(false);
      toggleThemeMenu();
    });
    $("btnFile").addEventListener("click", function () {
      toggleThemeMenu(false);
      toggleFileMenu();
    });
    var fileItems = $("fileMenu").querySelectorAll("button");
    for (var f = 0; f < fileItems.length; f++) {
      fileItems[f].addEventListener("click", function () { toggleFileMenu(false); });
    }
    $("menuPrint").addEventListener("click", function () { $("btnPrint").click(); });
    $("menuPdf").addEventListener("click", function () { $("btnPdf").click(); });
    $("menuClearData").addEventListener("click", function () { $("btnClearData").click(); });
    var options = document.querySelectorAll("[data-theme-opt]");
    for (var k = 0; k < options.length; k++) {
      options[k].addEventListener("click", function () {
        Theme.set(this.getAttribute("data-theme-opt"));
        syncThemeOptions();
        toggleThemeMenu(false);
      });
    }
    document.addEventListener("click", function (event) {
      if (!$("themeMenu").contains(event.target) && !$("btnTheme").contains(event.target)) toggleThemeMenu(false);
      if (!$("fileMenu").contains(event.target) && !$("btnFile").contains(event.target)) toggleFileMenu(false);
      if (!$("textColourMenu").contains(event.target) && !$("btnTextColour").contains(event.target)) closeColourMenus();
    });

    $("btnTextColour").addEventListener("click", function () { toggleColourMenu("textColourMenu", "btnTextColour"); });

    $("btnPanel").addEventListener("click", function () { togglePanel(); });
    $("btnPanelClose").addEventListener("click", function () { togglePanel(false); });
    $("panelBackdrop").addEventListener("click", function () { togglePanel(false); });

    $("docTitle").addEventListener("input", autosave);
    $("editor").addEventListener("wordpad:truncated", function () {
      toast("Only the first 200,000 characters were pasted.");
    });

    $("forumFormat").addEventListener("change", function () {
      settings = Store.setSettings({ forumFormat: this.value });
      renderForum();
    });
    $("extendedTags").addEventListener("change", function () {
      settings = Store.setSettings({ extendedTags: this.checked });
      renderForum();
    });

    $("btnCopyForum").addEventListener("click", function () {
      copyText($("forumCode").value).then(function (ok) { toast(ok ? "Output copied." : "Could not copy — select the text and copy it."); });
    });
    $("btnDownloadForum").addEventListener("click", function () {
      var ext = Forum.extension(settings.forumFormat);
      download(filename(documentTitle(), ext), $("forumCode").value, "text/plain");
    });

    $("btnPrint").addEventListener("click", function () { window.print(); });
    $("btnPdf").addEventListener("click", function () {
      toast("Choose “Save as PDF” in the print dialog.");
      window.print();
    });

    $("btnSave").addEventListener("click", function () { openDialog("saveDialog"); });
    $("btnConfirmSave").addEventListener("click", function () {
      closeDialog("saveDialog");
      savePlain($("saveFormat").value);
    });

    $("btnEncrypt").addEventListener("click", function () {
      if (!Crypto.isAvailable()) {
        toast("Encryption needs a secure browser context (HTTPS or localhost).");
        return;
      }
      openDialog("encryptDialog");
      $("passInput").focus();
    });
    $("passInput").addEventListener("input", function () {
      $("passStrength").textContent = strength(this.value);
    });
    $("passReveal").addEventListener("change", function () {
      var type = this.checked ? "text" : "password";
      $("passInput").type = type;
      $("passConfirm").type = type;
    });
    $("btnConfirmEncrypt").addEventListener("click", encryptSave);
    $("encryptDialog").addEventListener("close", function () {
      $("passInput").value = "";
      $("passConfirm").value = "";
      $("passReveal").checked = false;
      $("passInput").type = "password";
      $("passConfirm").type = "password";
      $("passStrength").textContent = "Use at least 10 characters.";
    });
    $("decryptDialog").addEventListener("close", function () {
      pendingFile = null;
      $("decryptPass").value = "";
      $("decryptReveal").checked = false;
      $("decryptPass").type = "password";
    });

    $("btnOpen").addEventListener("click", function () {
      if (!Model.toText(Model.parse(currentHtml()))) {
        $("fileInput").click();
        return;
      }
      askConfirm(
        "Open another file?",
        "The file you open replaces the current document on this device. Save a copy first if you want to keep it.",
        function () { $("fileInput").click(); }
      );
    });
    $("fileInput").addEventListener("change", function () {
      handleFile(this.files && this.files[0]);
      this.value = "";
    });
    $("decryptReveal").addEventListener("change", function () {
      $("decryptPass").type = this.checked ? "text" : "password";
    });
    $("btnConfirmDecrypt").addEventListener("click", decryptPending);

    $("btnClearData").addEventListener("click", function () {
      askConfirm(
        "Clear all local data?",
        "This removes the saved document, settings and theme from this device. Export anything you want to keep first.",
        clearLocalData
      );
    });

    var closers = document.querySelectorAll("[data-close]");
    for (var m = 0; m < closers.length; m++) {
      closers[m].addEventListener("click", function () {
        closeDialog(this.getAttribute("data-close"));
      });
    }
    $("btnConfirm").addEventListener("click", function () {
      closeDialog("confirmDialog");
      if (typeof confirmAction === "function") {
        var action = confirmAction;
        confirmAction = null;
        action();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (document.querySelector("dialog[open]")) return;
        closeColourMenus();
        if (!$("themeMenu").hidden) {
          toggleThemeMenu(false);
          $("btnTheme").focus();
        } else if (!$("fileMenu").hidden) {
          toggleFileMenu(false);
          $("btnFile").focus();
        } else if (panelOpen()) {
          togglePanel(false);
        }
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      var mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      var key = event.key.toLowerCase();
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);

      if (key === "s") {
        event.preventDefault();
        openDialog("saveDialog");
      } else if (!typing && key === "b") {
        event.preventDefault();
        Editor.exec("bold");
      } else if (!typing && key === "i") {
        event.preventDefault();
        Editor.exec("italic");
      } else if (!typing && key === "u") {
        event.preventDefault();
        Editor.exec("underline");
      } else if (!typing && key === "z") {
        event.preventDefault();
        if (event.shiftKey) Editor.redo(); else Editor.undo();
      } else if (!typing && key === "y") {
        event.preventDefault();
        Editor.redo();
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") flushSave();
    });
    window.addEventListener("pagehide", flushSave);

    initInstall();
    syncThemeOptions();
  }

  /* The start-up screen covers everything, so it must go even if setup fails. */
  function boot() {
    try {
      init();
    } finally {
      hideStartup();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
