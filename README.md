# Seclusa WordPad

A private, static, offline-first writing pad. Write in a clean WYSIWYG surface,
save or print the result, and keep everything on this device. BBCode export is
there for people who post to forums; it is one option, not the point of the app.
No accounts, no network calls, no analytics, no third-party scripts.

This app does **not** use the shared Seclusa theme. It has its own light/dark
visual system with System / Light / Dark control.

## What it does

- **Editor** — font family, text size, compact text and highlight colour
  dropdowns with swatches, bold,
  italic, underline, strikethrough, H1–H3, bullet and numbered lists, quote,
  inline code, code block, link, alignment, undo/redo, clear formatting.
  Paste is always plain text. Keyboard shortcuts: Ctrl/Cmd+B, I, U, Z, Y, S.
- **Tools drawer** — a slide-out panel on the right for Export, Document,
  Instructions and About. Toggle it with the panel button in the top bar;
  Escape closes it.
- **Export** — live conversion to Markdown, HTML, plain text or BBCode, with
  Copy and Download. BBCode is the forum option. Extended BBCode adds font,
  size, colour, highlight and alignment tags; many forums strip those, so the
  drawer says so.
- **Print / PDF** — a print stylesheet hides the app chrome. Both buttons open
  the browser print dialog; choose “Save as PDF” as the destination. A static
  page cannot write a PDF file directly without adding a dependency.
- **Save plain** — `.txt`, `.md`, `.html` (sanitised standalone file) or `.json`
  (full document, re-importable).
- **Save encrypted** — AES-256-GCM with PBKDF2-HMAC-SHA256, random salt and IV,
  600,000 iterations, versioned file header. The passphrase is never stored.
  There is no recovery: losing the passphrase loses the file.
- **Open** — re-imports every format above, including encrypted files. `.json`,
  `.enc` and `.html` keep formatting; `.md` and `.txt` open as plain paragraphs
  (Markdown syntax is not turned back into formatting). Imported HTML is
  allow-listed before it reaches the editor; unsafe links are removed.
- **Single scratchpad** — one document, debounced autosave, local storage with
  an in-memory fallback when storage is blocked. Failed writes are shown in the
  status area instead of being reported as saved. Oversized imports and pastes
  are rejected before they reach the document. “Clear all local data” removes
  only this app's keys.
- **Installable** — the Install button appears when the browser offers the
  install prompt. The app also works offline from the home screen.

## Layout

```
index.html                  app shell, toolbar, dialogs, CSP meta
offline.html                real offline fallback
manifest.json               PWA manifest
sw.js                       offline-first service worker
static/css/app.css          the whole visual system
static/js/theme-boot.js     pre-paint theme, no inline script
static/js/model.js          allow-listing parser, canonical HTML, text model
static/js/forum.js          BBCode / Markdown / HTML exporters
static/js/crypto.js         encrypted file format
static/js/store.js          local storage with blocked-storage fallback
static/js/theme.js          System / Light / Dark
static/js/editor.js         contenteditable commands and undo history
static/js/app.js            UI wiring
static/icons/               local icons only
tools/make_icons.py         regenerates the icons (needs Pillow)
test/                       node --test tests for the pure logic
```

## Run locally

From this folder:

```
python3 -m http.server 8000
```

Open `http://localhost:8000`. Localhost is a secure context, so encryption and
the service worker both work. Opening `index.html` from `file://` still lets you
write and export, but Web Crypto may be unavailable.

## Tests

```
node --test test/*.test.mjs
```

No dependencies, no build step. The tests load the real browser scripts against
a stub `window`.

## Icons

```
python3 tools/make_icons.py
```

## Privacy and security notes

- CSP is enforced in `index.html`: `connect-src 'none'`, no inline scripts,
  no inline styles, no remote fonts, no third-party origins. `frame-ancestors`
  is a header-only directive, so it is intentionally absent from the meta tag.
- The service worker caches the shell under an app-unique prefix, ignores
  cross-origin requests, and refuses to activate if a required file is missing.
- User content never reaches a file or the export panel unfiltered. Everything
  goes through `static/js/model.js`, which drops script/style/event handlers and
  only emits an allow-listed set of tags and data attributes.
- There is no header file in this folder. If hosting headers are wanted later,
  that is a publishing decision, not part of the app source. GitHub Pages does
  not support custom headers; where the host does, use:

  ```
  /*
    Content-Security-Policy: default-src 'self' blob:; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests
    X-Content-Type-Options: nosniff
    X-Frame-Options: DENY
    Referrer-Policy: no-referrer
    Cross-Origin-Opener-Policy: same-origin
    Cross-Origin-Resource-Policy: same-origin
  ```

## Version bumps

A shell change needs both `VERSION` in `sw.js` and `version` in `manifest.json`
bumped together. The service worker cache is named after that version; it is
the only cache-eviction mechanism.

## Licence

GPL-3.0 — see `LICENSE`. Made with ❤️ 🇬🇧.
