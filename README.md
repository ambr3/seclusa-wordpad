# Seclusa WordPad

A private, offline-first writing pad. Everything stays on your device.

## What it does

- **Write & format** — fonts, sizes, text and highlight colours, headings, lists, quotes, code, links, alignment, undo/redo.
- **Export** — copy or download as Markdown, HTML, plain text or BBCode.
- **Save & open** — `.txt`, `.md`, `.html`, `.json`, or encrypted `.enc` (AES-256-GCM, passphrase never stored, no recovery).
- **Print / PDF** — print or save as PDF through your browser's print dialog.
- **Offline PWA** — installs to your home screen and works without a connection.

## Privacy

No accounts, no tracking, no analytics, no network calls, no third-party scripts.
Your document is saved only in this browser until you export it or clear local data.

## Run locally

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`.

## Tests

```sh
node --test test/*.test.mjs
```

## Licence

GPL-3.0 — see `LICENSE`. Made with ❤️ 🇬🇧.
