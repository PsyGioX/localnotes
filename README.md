# 📝 Local Notes

![Local Notes Screenshot](https://github.com/PsyGioX/localnotes/blob/main/sccc.png?raw=true)

[![Version](https://img.shields.io/badge/Version-1.12.0-brightgreen.svg)](https://github.com/PsyGioX/localnotes/releases)
[![Security](https://img.shields.io/badge/Security-AES--256--GCM%20%2B%20HMAC--SHA--512-green.svg)](https://github.com/PsyGioX/localnotes)
[![DOMPurify](https://img.shields.io/badge/XSS-DOMPurify-red.svg)](https://github.com/cure53/DOMPurify)
[![PWA](https://img.shields.io/badge/PWA-Enabled-purple.svg)](https://github.com/PsyGioX/localnotes)
[![Offline](https://img.shields.io/badge/Offline-Supported-orange.svg)](https://github.com/PsyGioX/localnotes)
[![Languages](https://img.shields.io/badge/Languages-12-yellow.svg)](https://github.com/PsyGioX/localnotes)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](http://makeapullrequest.com)

### 📖 README in other languages
[![README RU](https://img.shields.io/badge/📖_README_Русский-red)](README_RU.md)

### 🌍 Choose App Language

[![EN](https://img.shields.io/badge/🇺🇸_English-green)](https://localnotes-three.vercel.app/)
[![RU](https://img.shields.io/badge/🇷🇺_Русский-red)](https://localnotes-three.vercel.app/ru/)
[![UA](https://img.shields.io/badge/🇺🇦_Українська-yellow)](https://localnotes-three.vercel.app/ua/)
[![PL](https://img.shields.io/badge/🇵🇱_Polski-green)](https://localnotes-three.vercel.app/pl/)
[![CS](https://img.shields.io/badge/🇨🇿_Čeština-orange)](https://localnotes-three.vercel.app/cs/)
[![SK](https://img.shields.io/badge/🇸🇰_Slovenčina-pink)](https://localnotes-three.vercel.app/sk/)
[![BG](https://img.shields.io/badge/🇧🇬_Български-purple)](https://localnotes-three.vercel.app/bg/)
[![HR](https://img.shields.io/badge/🇭🇷_Hrvatski-lightblue)](https://localnotes-three.vercel.app/hr/)
[![SR](https://img.shields.io/badge/🇷🇸_Српски-darkred)](https://localnotes-three.vercel.app/sr/)
[![BS](https://img.shields.io/badge/🇧🇦_Bosanski-teal)](https://localnotes-three.vercel.app/bs/)
[![MK](https://img.shields.io/badge/🇲🇰_Македонски-gold)](https://localnotes-three.vercel.app/mk/)
[![SL](https://img.shields.io/badge/🇸🇮_Slovenščina-lime)](https://localnotes-three.vercel.app/sl/)

[![Live Demo](https://img.shields.io/badge/🌐_Live_Demo-Visit_Site-brightgreen)](https://localnotes-three.vercel.app/)
[![GitHub](https://img.shields.io/badge/GitHub-Repository-black)](https://github.com/PsyGioX/localnotes)

---

## 🎯 About

**Local Notes** is a modern, secure web application for creating and organizing notes directly in your browser. All data stays on your device — no server, no ads, no accounts.

### Mission

Give everyone a **private, fast, multilingual notebook** that works like a native app in the browser: write rich notes, organize them with tags and workspaces, export encrypted backups, and stay productive offline — without signing up or sending data anywhere.

### Project Goals

| Goal | What it means in practice |
|------|---------------------------|
| **Privacy by default** | Notes live in IndexedDB on your device, encrypted at rest (optionally locked behind a password you choose). No backend, no analytics until consent, no cloud sync unless you export files yourself. |
| **Security you can verify** | Open-source client-side encryption (AES-256-GCM, `.note` format v6, hybrid post-quantum sharing), DOMPurify sanitization, strict CSP, domain-bound `.note` files. |
| **Works everywhere** | PWA install, offline Service Worker cache, 12 UI languages, mobile keyboard handling, iOS safe-area support. |
| **Lightweight & fast** | A custom, dependency-free editor (one script, no build step, cached by the Service Worker) instead of a heavy WYSIWYG bundle; crypto runs in a Web Worker so the UI stays responsive. |
| **Organize your way** | Tags, colors, due dates, calendar, pinned notes, workspaces (tabs), grid/list views, instant search with transliteration. |
| **Portable data** | Export/import HTML, Markdown, encrypted `.note` — your notes are never locked to one browser tab. |
| **Accessible & extensible** | Stable `window.*` APIs for integrations, scripts, and future plugins without a build step. |

### Design Principles

1. **Local-first** — the network is optional; offline mode is a first-class feature.
2. **Explicit user control** — encryption passwords, app lock, cookie consent, and network mode are always user-driven.
3. **Minimal dependencies** — vanilla JS, no React/Vue, DOMPurify and icons bundled locally.
4. **Progressive enhancement** — works in a tab; better as an installed PWA.

### Key Features

- **🔒 Max-2026 encryption** — AES-256-GCM + HMAC-SHA-512 + PBKDF2-SHA-512 (600k iterations) + domain binding
- **🔐 Encrypted vault / App Lock** — notes are encrypted at rest with a random AES-256 data key wrapped by your optional password; optional access file and 12-word recovery phrase; configurable idle lock (default 10 min); 5 wrong attempts lock input for 60 s
- **🛡️ DOMPurify XSS protection** — all note content sanitized before rendering
- **🌍 12 languages** — full UI localization including all modals, buttons and error messages
- **📱 PWA** — install as a native app on any device; safe update flow without reload loops
- **⚡ LocalNotesEditor** — custom editor with no external dependencies: tables, code blocks, callouts, formulas, `[[wiki-links]]`, templates, Markdown mode
- **🎨 Drawing pad** — vector sketches inside notes: brushes, 30+ shapes, fill / fill colour, line styles, arrow heads, opacity, resize handles; drawings stay re-editable
- **🗃️ Task Board** — Kanban view of your notes
- **🧭 Onboarding tour** — step-by-step spotlight guide of the main toolbar
- **🗂️ Workspaces** — separate note collections in tabs (see [WORKSPACES_README.md](WORKSPACES_README.md))
- **🏷️ Tags & colors** — organize notes by topic with color labels
- **📅 Built-in calendar** — view notes by date (month / week / agenda)
- **🔄 Offline** — Service Worker caching + manual offline network mode toggle
- **📸 Note screenshots** — export a note card as PNG for sharing
- **✅ Smart checklists** — flat checkbox + input design, per-item customization (color, priority, label)
- **📋 11 editor templates** — meeting, project, report, brainstorm, lecture, flashcard, research, daily planner, weekly review, OKR goals, habit tracker
- **🕸️ Graph View** — interactive force-directed map of your wiki-links; drag, zoom, filter by workspace, highlight by search
- **🌐 Static site export** — package your notes into a self-contained, host-anywhere website (HTML/CSS/JS + search), zipped entirely client-side

---

## 🔌 JavaScript API

Local Notes exposes a **browser-global API** (`window.*`) for scripting, automation, and integrations. All APIs are available after scripts load on the main app page (`index.html` or `/[lang]/index.html`). There is no REST server — everything runs client-side.

> **Tip:** Open DevTools on [localnotes-three.vercel.app](https://localnotes-three.vercel.app/) and call APIs from the console.

### Core — notes & UI (`js/index.js`)

| API | Type | Description |
|-----|------|-------------|
| `window.notesDB` | `NotesDatabase` | IndexedDB access layer |
| `window.loadNotes()` | `async function` | Reload and render all notes from DB |
| `window.openModal(id, content, creationTime)` | `function` | Open editor modal for new/existing note |
| `window.closeModal()` | `function` | Close editor modal |
| `window.filterNotes(query)` | `function` | Filter visible notes by search string |
| `window.exportNote(content, password)` | `async function` | Export single note as encrypted `.note` |
| `window.importNotesWithFormat(files, format)` | `async function` | Import HTML / Markdown / `.note` files |
| `window.showCustomAlert(title, msg, type)` | `function` | Toast-style alert (`success` / `error` / `warning`) |
| `window.showCustomPrompt(title, defaultVal)` | `Promise<string>` | Text prompt dialog |
| `window.showExportOptions(noteContent)` | `function` | Open export format picker |
| `window.toggleQuickEditMode()` | `function` | Toggle inline quick-edit in note list |
| `window.updateButtonTexts()` | `function` | Refresh all UI strings after language change |

#### `NotesDatabase` methods

```javascript
await notesDB.init();
await notesDB.saveNote(note);        // { id, content, creationTime, lastModified, title, tags?, dueDate?, color?, pinned?, workspaceId? }
await notesDB.saveNotePatch(patch);  // partial update on top of the stored note (keeps tags, pinned, colour, …)
await notesDB.getAllNotes();         // content with images inlined
await notesDB.getAllNotes({ light: true });  // no image bytes — use for lists, search, graph
await notesDB.getNote(id);           // also accepts { light: true }
await notesDB.deleteNote(id);

// Version history (last 20 kept per note)
await notesDB.saveVersion(noteId, content, savedAt);
await notesDB.getVersions(noteId);
await notesDB.deleteVersion(versionId);
await notesDB.pruneVersions(noteId, keep);

// Settings
await notesDB.saveSetting(key, value);
await notesDB.getSetting(key);
await notesDB.saveEncryptedSetting(key, value);
await notesDB.getEncryptedSetting(key);

// Encryption vault (see App Lock)
notesDB.vaultReady;                              // true when the data key is unlocked in memory
await notesDB.isVaultSetup();
await notesDB.setVaultCredential(slot, secret);  // slot: 'pin' | 'file' | 'recovery'
await notesDB.unlockVaultWithCredential(slot, secret);
await notesDB.removeVaultCredential(slot);       // the last remaining credential cannot be removed

await notesDB.migrateFromLocalStorage();
```

**IndexedDB schema:** database `LocalNotesDB` **v2** — object stores:

| Store | Key | Indexes | Holds |
|-------|-----|---------|-------|
| `notes` | `id` | `creationTime`, `lastModified`, `title` | Notes (content encrypted when the vault is set up) |
| `settings` | `key` | — | App settings, vault slots / wrapped keys, and image records (`img:<hash>`) |
| `noteVersions` | auto `id` | `noteId`, `savedAt` | Previous versions of a note |

Larger images are stored once, content-addressed, as `img:<hash>` records in `settings`; the note HTML keeps `<img src="cid:ln-<hash>">` (survives DOMPurify, never triggers a network request). `gcImages()` removes unreferenced records.

### Encryption (`window.encryption`)

Instance of `AdvancedEncryption` — Max-2026 pipeline with Web Worker fallback.

```javascript
// Encrypt / decrypt text (returns base64 payload or plaintext)
const encrypted = await encryption.encrypt(plainText, password);
const decrypted = await encryption.decrypt(encrypted, password);
```

- **Formats:** v6 (current, written by `encrypt`); v5, v4, v3 and v2 are still readable (legacy)
- **Domain binding:** `.note` files only decrypt on `localnotes-three.vercel.app` (HKDF `info` includes the origin); `localhost` / `127.0.0.1` are accepted for local development
- **Worker:** heavy KDF/AES runs in `js/crypto-worker.js`; main thread fallback if the worker fails

### Editor (`window.localNotesEditorAPI`)

Wrapper around `LocalNotesEditor` (`localnoteseditor/core.js`).

```javascript
localNotesEditorAPI.getContent();     // HTML string
localNotesEditorAPI.setContent(html);
localNotesEditorAPI.getText();        // plain text
localNotesEditorAPI.clear();
localNotesEditorAPI.focus();
localNotesEditorAPI.undo();
localNotesEditorAPI.redo();
localNotesEditorAPI.isInitialized();
localNotesEditorAPI.getInstance();    // raw LocalNotesEditor instance
```

The editor class itself (`insertImage()`, `insertVideo()`, `destroy()`, options such as `onWikiLinkSearch`, the drawing pad, …) is documented in [`localnoteseditor/README.md`](localnoteseditor/README.md).

### App Lock / encryption vault (`window.AppLock`)

`js/app-lock.js` is the unlock screen of the **encryption vault** — entering the right credential *is* how notes get decrypted, not a second check on top of them.

- A password is **optional**. The first-run screen offers *Start without a password* next to PIN / access file; `AppLock.ensureUnlocked()` is awaited by the boot sequence before notes load. Without a password the vault runs in **device mode** (slot `device`): notes are still encrypted at rest, but the data key is kept next to them in IndexedDB (`vaultDeviceKey`) and loaded automatically — this protects against copied files and backups, not against someone using your browser profile. A password can be added later (the same data key is wrapped by it, nothing is re-encrypted) or removed again (*No password* tab, confirmed with the current PIN / file / recovery phrase) from the lock settings. If the device key record goes missing, the app refuses to start rather than silently creating a new vault over existing notes.
- Notes are encrypted at rest with a random AES-256 **data key**. The key is never stored as-is; it is wrapped once per unlock credential ("slot", each with its own PBKDF2-SHA-512 key, 600k iterations): `pin` (the password / PIN), `file` (optional access file) and `recovery` (optional 12-word phrase). Any enrolled slot unlocks the same notes.
- The master password **cannot be reset**. The recovery phrase is shown once when generated and never stored; generating a new one invalidates the old one.
- Idle timeout: configurable (1 / 5 / 10 / 30 / 60 minutes or never; default 10; stored in `localStorage`). Not applicable in device mode. After 5 wrong attempts input is locked for 60 seconds (the counters are kept in `localStorage`, so a page reload does not reset them).

```javascript
AppLock.ensureUnlocked();  // shows setup / unlock screen if needed; resolves when the vault is open
AppLock.isUnlocked();      // true when the data key is in memory (same as notesDB.vaultReady)
AppLock.isEnabled();       // alias of isUnlocked()
AppLock.lockNow();         // lock immediately (alias: AppLock.lock())
AppLock.openSettings();    // open lock settings (add / change / remove unlock methods)
```

| Where | Key | Purpose |
|-------|-----|---------|
| IndexedDB `settings` | `vaultSlots`, `vaultSalt_<slot>`, `vaultWrapped_<slot>` | Enrolled slots, their salts and the wrapped data key |
| `localStorage` | `ln_lock_last_activity` | Idle timer anchor |
| `localStorage` | `ln_lock_failed_attempts`, `ln_lock_locked_until` | Rate limiting |

> Older versions of this document listed `ln_lock_pin_hash`, `ln_lock_file_hash`, `ln_lock_enabled` and `ln_lock_session`. The app no longer uses them.

### Graph View (`window.GraphView`)

```javascript
GraphView.open();     // open the graph
GraphView.close();    // close it
GraphView.toggle();   // open/close
```

### Static Site Export (`window.SiteExport`)

```javascript
await SiteExport.open();   // open the export dialog
```

### Tags & Calendar (`window.TagsCalendar`)

```javascript
TagsCalendar.getTags();
TagsCalendar.saveTags(tags);
TagsCalendar.createTag(name, color);
TagsCalendar.deleteTag(id);
TagsCalendar.addTagToNote(noteId, tagId);
TagsCalendar.removeTagFromNote(noteId, tagId);
TagsCalendar.applyTagFilter(tagId);
TagsCalendar.openCalendar();
TagsCalendar.getNoteMetaFromModal();  // { tags, dueDate, color, pinned }
TagsCalendar.TAG_COLORS;              // preset palette
window.showTagsPanel();               // open tag manager sidebar
```

### i18n (`window.t`, `window.translations`)

```javascript
window.t('addNoteButton');           // translated string for current language
window.t('decryptOriginError', { allowed, current });  // with placeholders
window.translations['ru']['lockTitle'];
window.changeLanguage('ru');         // switch UI language
window.currentLang;                  // active language code
window.tn('oxCommentsCount', 3);     // plural-aware (CLDR categories per language)
window.LNLang.detect();              // detected language (see locales/README.md)
```

Sources: `/locales/<lang>.json` (in-app strings, loaded by `js/i18n.js`) and `/locales/site/<lang>.json` (static landing-page strings) — see [`locales/README.md`](locales/README.md).

### Word import/export & Office-style editor (`window.LNDocx`)

```javascript
await LNDocx.exportDocx(html, { meta });   // real .docx (OOXML): styles, lists, tables, images, footnotes, TOC, header/footer
await LNDocx.exportDoc(html, { meta });    // Word 97–2003 compatible .doc (Word-HTML/MHTML)
await LNDocx.importFile(file);             // .docx, binary .doc (text/tables/links), RTF, HTML → { html, meta, partial? }
```

The editor ribbon has extra File / Layout / References / Review tabs (page setup, margins, columns, TOC,
footnotes, comments, bookmarks, header/footer, accessibility check, read aloud, format painter, change case…) in
`localnoteseditor/office-ext.js`. Limitations: no track changes; binary `.doc` import keeps limited formatting.

### Themes (`window.themeManager`)

```javascript
themeManager.applyTheme('dark' | 'light' | 'auto');
themeManager.getStoredTheme();
themeManager.getSystemTheme();
```

Persists to `localStorage` key `theme`; sets `data-theme` on `<html>`.

### Screenshots (`window.takeNoteScreenshot`)

```javascript
await takeNoteScreenshot(noteObject);  // renders note card → PNG preview modal
```

Requires a note object with `content`, `title`, etc. (same shape as IndexedDB record).

### Sharing (`window.shareNoteContent`, Web Share Target)

```javascript
await shareNoteContent(noteObject);  // navigator.share() with clipboard fallback
```

Two-way: the note-card Share button sends a note's title + text out via the OS share sheet (`navigator.share`, falls back to clipboard copy where unsupported); `manifest.json`'s `share_target` + `js/share-target.js` receive shares (or shortcut actions) coming in from other apps and pre-fill a new note.

### Security (`window.SecurityManager`)

```javascript
const sm = new SecurityManager();
sm.getSecurityReport();  // { https, csp, frameBusting, userAgent, timestamp }
```

Also includes **SecureStorage** (encrypted localStorage wrapper) — used internally for sensitive prefs.

### Performance (`window.PerformanceMonitor`)

Core Web Vitals monitoring and lazy-loading helpers (`js/performance.js`):

```javascript
PerformanceMonitor.getMetrics();
LazyLoader.observe(element, callback);
```

### Markdown import

```javascript
await importNotesMarkdownAdvanced(files);  // extended MD import with images
```

### Network mode

Footer toggle (`js/network-mode.js`) — forces Service Worker into cache-only mode:

```javascript
localStorage.getItem('ln_network_mode');  // 'online' | 'auto' | 'offline'
window.lnNetworkModeRefreshLabels();      // refresh toggle labels after language change
```

SW message: `{ type: 'SET_NETWORK_MODE', mode: 'online' | 'offline' }`.

### Service Worker messages (`sw.js`)

Send via `navigator.serviceWorker.controller.postMessage(...)`:

| Message | Description |
|---------|-------------|
| `{ type: 'SKIP_WAITING' }` | Activate waiting SW (PWA update) |
| `{ type: 'GET_VERSION' }` | Returns `{ version: 'static-vX.Y.Z' }` via MessagePort |
| `{ type: 'SET_NETWORK_MODE', mode }` | Switch online/offline fetch strategy |
| `{ type: 'PRECACHE_ALL' }` | Re-cache all static assets; responds with `{ type: 'PRECACHE_DONE' }` to clients |

### Note object schema

```javascript
{
  id: 'note_<timestamp>_<random>',  // string, IndexedDB key
  content: '<p>HTML from editor</p>',
  title: 'Extracted title',
  creationTime: 1710000000000,       // ms epoch
  lastModified: 1710000000000,
  tags: ['tagId1'],                  // optional
  dueDate: '2026-05-20',             // optional ISO date string
  color: '#aefc6e',                  // optional accent
  pinned: false,
  workspaceId: 'ws_...'              // optional, see WORKSPACES_README.md
}
```

### Temporary editor state

```javascript
window._noteMeta;  // { tags, dueDate, color, pinned } while Note Settings modal is open
```

---

## 🔐 Encryption (v6, post-quantum ready)

**What is and isn't quantum-vulnerable.** Symmetric primitives (AES-256, SHA-512, HMAC-SHA-512) are already considered quantum-resistant: Grover's algorithm only halves the effective key strength (256 → ~128 bits). The part that Shor's algorithm breaks is *asymmetric* crypto (RSA, ECDH, ECDSA), which is exposed to "harvest now, decrypt later". So notes at rest and `.note` files were already safe; post-quantum algorithms were added where public-key crypto is actually needed — **sharing and signatures**.

### Vault and `.note` files — format NV6

```
PASSWORD → PBKDF2-SHA-512 (600 000 it., 32-byte salt) → 512 bits
        → HKDF-SHA-512 (info = origin binding ‖ header) → K_aes, K_mac
ENCRYPT: AES-256-GCM (AAD = header) + HMAC-SHA-512 key commitment over header ‖ ciphertext
```

`NV6\0 | ver | alg | iterations(4) | salt(32) | iv(12) | hmac(64) | ciphertext`, base64. The header (incl. iteration count) is authenticated; on decrypt the iteration count is clamped to 100 000–5 000 000. v5, v4, v3 and v2 files remain readable. Code: `js/note-crypto-core.js` (shared by the Web Worker and the main-thread fallback). The vault key wrapping in App Lock is unchanged on purpose — it was already AES-256 based and re-wrapping live user data was judged riskier than the benefit.

### Quantum-safe sharing — `js/pq-crypto.js`, `js/pq-ui.js`

Open **Quantum-safe** in the action bar (or the command palette): create a key pair, share the public key (`LNPK1.…` + a 10-group fingerprint to compare out of band), then **Send** (encrypt to someone's public key, optionally signed) or **Receive** (decrypt, verify the signature, save as a note).

| Purpose | Algorithm |
|---|---|
| Key exchange | **Hybrid** X25519 + **ML-KEM-1024** (FIPS 203), secrets combined with HKDF-SHA-512 — secure if *either* holds |
| Signature | **ML-DSA-87** (FIPS 204), inside the encrypted payload |
| Payload | AES-256-GCM, header as AAD |

Format `LNS1`: suite | X25519 ephemeral pk | ML-KEM ciphertext | iv | AES-GCM(flags, [sender pk, signature], text). The identity is stored encrypted in the vault. The primitives are `@noble/post-quantum` and `@noble/curves` (MIT, audited), bundled in `js/vendor/pqc-prims.js`. This is a new, independently-unreviewed composition — treat it accordingly. Tests: `node tests/crypto.test.js`.

---

## 🛡️ Security Model

### XSS Protection
- **DOMPurify** (served locally, no CDN) sanitizes all note content before `innerHTML` assignment
- Applied at render time, import time, and all internal HTML parsing functions
- `sanitizeImportedHTML()` uses DOMPurify — strips `<script>`, event handlers (`on*`), `javascript:` URLs

### Content Security Policy
- `unsafe-eval` removed — no dynamic code execution
- Twitch `assets.twitch.tv` / `api.twitch.tv` removed from `script-src` / `connect-src`
- Twitch embeds work via `frame-src` only (player.twitch.tv, clips.twitch.tv)
- GA Consent Mode v2 — `analytics_storage: 'denied'` by default until user consents

### Clickjacking Protection
- Real frame-busting: `window.top.location = window.self.location`
- Cross-origin frame fallback: `document.documentElement.style.display = 'none'`

### Encryption at rest
- Notes are stored encrypted (AES-256-GCM) once the vault is set up; the data key only lives in memory while the app is unlocked
- Static-site exports and HTML/Markdown exports are **plaintext** by design

### Cryptographic IDs
- Note IDs generated with `crypto.getRandomValues()` — not `Math.random()`
- Worker message IDs use CSPRNG
- Timing jitter uses CSPRNG (anti-timing attacks)

### Service Worker
- `message` event validates source origin against allowlist before processing

---

## ✨ Features

### 📝 Editor (LocalNotesEditor)
- One dependency-free script (`localnoteseditor/core.js`, no build step) — replaced TinyMCE; see [`localnoteseditor/README.md`](localnoteseditor/README.md)
- Rich formatting: headings, lists, tables, links, blockquotes, code blocks with syntax highlighting, callout boxes
- Media: images (drag & drop), videos (YouTube, Vimeo, Twitch, Rutube, VK, TikTok)
- Interactive checklists, emoji picker, special characters, date/time
- **Formulas** — native MathML, editable in place
- **Drawing pad** — brush types (pen, marker, pencil, calligraphy, spray, dotted), eraser, 30+ shapes; per-object fill and fill colour, line style (solid / dashed / dotted), arrow heads, opacity, *Keep proportions*, resize handles and a Move tool that edits the selected object; drawings are stored as vector data and reopen with a double-click
- Find & Replace, word/character statistics, show blocks, HTML source view
- Text color & highlight with live caret color sync
- Fullscreen (F11) and focus mode (F12), Undo/Redo (Ctrl+Z / Ctrl+Y), keyboard shortcuts reference (Ctrl+/), Quick Insert menu (`/`)
- Markdown mode, Markdown/HTML import and export
- Quick Edit mode directly in the notes list
- **Custom templates** — save any note as a reusable template with icon/category, `{{date}}`/`{{time}}`/`{{weekday}}` variables, JSON export/import

### ✅ Task Board 2.0

Board and List layouts; custom columns (rename, colour, WIP limit, "done" flag, collapse, reorder); touch- and mouse drag & drop; smart quick-add (`Title !high #tag @tomorrow`); priorities, due dates, tags, pinning; filters, search, sorting, swimlanes by priority; progress ring; undo for every move/delete; full keyboard control (`N`, `/`, Space, Del, `P`, Alt+arrows).

### ⌨️ Command Palette
- `Ctrl+K` / `⌘K` — new note, calendar, task board, view toggle, theme, lock now, graph view, publish as static site
- Instant search across note titles and content
- Respects App Lock — disabled while the app is locked

### 🕸️ Graph View
- **Toolbar button** next to Toggle View / Tasks / Lock, plus a Command Palette entry — reachable without knowing any shortcut, on the root page and every localized `/xx/` page (mounted by JS at load time, so the 12 duplicated locale HTML files didn't each need editing)
- Force-directed layout of every wiki-link (`[[...]]`) connection between notes — built from the same chip markup that already powers Backlinks, no separate index to maintain
- Drag nodes to pin them, scroll to zoom, click a node to open that note
- Filter to the current workspace or all notes; toggle unlinked ("orphan") notes on/off; type to highlight a note by title
- Zero new dependencies — the simulation is a compact vanilla-JS force layout, rendered on `<canvas>`

### 🌐 Static Site Export
- **Toolbar button** (same placement/visibility as above) plus a Command Palette entry
- Turns your notes into a portable, self-contained website — `index.html` + `style.css` + `app.js` + `notes.json`, with built-in transliteration search
- Packaged as a real `.zip`, written entirely client-side: no library added, the same zero-dependency approach as the Notion/Keep import, mirrored for writing (`CompressionStream('deflate-raw')` + a hand-rolled Local File Header / Central Directory / EOCD writer)
- Filter by workspace, exclude specific tags, or export pinned-only, before generating
- Host it anywhere static (GitHub Pages, Vercel, Netlify) or just open `index.html` locally
- The output is **plaintext** HTML, even though notes are encrypted at rest inside the app — the dialog warns about this; exclude anything sensitive before sharing

### 🔗 Wiki-links & Backlinks
- Type `[[` in the editor to link to another note, autocomplete included
- Backlinks panel in Note Settings — see what links to the note you're editing

### 🏷️ Tags & Organization
- Color tags — create, edit, delete with color picker
- Filter notes by tag
- Due date with overdue / today / soon visual indicators
- Note Settings modal — tags, due date, color, pin — fully translated

### 📅 Calendar
- Three views: Month, Week, Agenda
- Navigation with Today button
- Notes linked to creation date and due date
- Full i18n: month names, weekday abbreviations, all labels

### 🔍 Search
- Instant search through note content
- Advanced operators: `#tag`, `is:pinned|overdue|today|soon`, `has:image|video|table|checklist|link`, `before:`/`after:YYYY-MM-DD` — combinable in one query
- Transliteration support (Cyrillic ↔ Latin)
- Grid and list view modes

### 📜 Version History
- Every save of an existing note snapshots its previous content (only when it actually changed)
- Browse, restore, or delete past versions from Note Settings — last 20 kept per note

### 📤 Sharing
- Share button on each note card — `navigator.share()` to the OS share sheet, clipboard-copy fallback
- Web Share Target — share text/links into Local Notes from other apps, pre-fills a new note
- Home Screen shortcuts (`New Note` / `Search` / `Import`) are wired up too

### 💾 Export & Import
- Encrypted `.note` files (AES-256-GCM v4 pipeline)
- HTML and Markdown export/import
- Decrypt modal with live password validation — fully translated
- Clear error messages: wrong password vs. wrong domain

---

## 🌐 Translation System

All 12 languages (EN, RU, UA, PL, CS, SK, BG, HR, SR, BS, MK, SL) have complete translations — 864 in-app keys and 223 static-site keys per language, checked by `node scripts/verify-locales.js`. Covered areas include:

- Main UI (buttons, titles, messages)
- Vault / App Lock screens, Decrypt Note modal and import errors
- Calendar, Note Settings, Task Board, Graph View, Command Palette
- Editor toolbar, dialogs, templates and the drawing pad
- All policy pages

Strings live in `/locales/<lang>.json` (in-app) and `/locales/site/<lang>.json` (static pages). `js/i18n.js` loads only English (fallback) plus the current language; text is read with `window.t(key)`. Full details: [`locales/README.md`](locales/README.md).

---

## 🏗️ Architecture

### File Structure

```
localnotes/
├── index.html / beta.html          # Main page (EN) and beta page
├── manifest.json                   # PWA manifest (share_target, shortcuts)
├── sw.js                           # Service Worker (precache, network modes, origin validation)
├── vercel.json / robots.txt / sitemap*.xml
├── privacy_policy.html / usage_policy.html / cookie_policy.html / cookie.html
├── README.md / README_RU.md
│
├── css/                            # index, adaptive, apple, page, highlight, modal-system,
│                                   # editor-modal, app-lock, action-bar, sidebar, tags-calendar,
│                                   # task-board, workspaces, onboarding-tour, screenshot, scroll-top, img
│
├── js/
│   ├── index.js                    # App logic, NotesDatabase (IndexedDB + vault), encryption v6 (core in note-crypto-core.js), import/export
│   ├── app-lock.js                 # Encryption vault unlock UI, recovery phrase, idle lock
│   ├── crypto-worker.js            # PBKDF2 / AES work off the main thread
│   ├── security.js                 # SecurityManager (clickjacking) + SecureStorage
│   ├── purify.min.js               # DOMPurify — XSS sanitization (local, no CDN)
│   ├── i18n.js                     # window.t() — loads /locales/<lang>.json
│   ├── translate.js                # Language detection & switching (window.changeLanguage)
│   ├── editor-integration.js       # Creates LocalNotesEditor, wiki-link hooks, mobile keyboard layout
│   ├── markdown.js                 # Markdown <-> HTML, live Markdown mode, smart paste
│   ├── import-formats.js           # Import from Notion / Evernote / Google Keep
│   ├── tags-calendar.js            # Tags system + calendar
│   ├── task-board.js               # Kanban task board
│   ├── sidebar.js                  # Collapsible notes sidebar
│   ├── action-bar.js               # Collapsible toolbar segment (view / tasks / lock / graph / publish)
│   ├── command-palette.js          # Ctrl+K palette
│   ├── graph-view.js               # Graph View (wiki-link force-directed map)
│   ├── site-export.js              # Static site export (client-side zip writer)
│   ├── screenshot.js               # Note card → PNG
│   ├── share-target.js             # Web Share Target / shortcut entry points
│   ├── workspaces.js / workspaces-integration.js   # Workspaces manager + hooks
│   ├── onboarding-tour.js          # Step-by-step toolbar tour
│   ├── network-mode.js             # Online / Auto / Offline toggle → Service Worker
│   ├── pwa.js                      # SW registration + update toast
│   ├── themes.js / utils.js / selectors.js / date-utils.js / img.js / scroll-top.js
│   ├── performance.js / preloader.js
│   ├── script-loader.js / page-init.js / lang-redirect.js / ga-init.js   # CSP-safe bootstrap scripts
│   └── highlight.min.js            # Code highlighting
│
├── locales/                        # <lang>.json (in-app) and site/<lang>.json (static pages); README.md
├── scripts/verify-locales.js       # Checks every language has the same keys
│
├── localnoteseditor/               # Editor: core.js, styles.css, bootstrap-icons/
├── cookies_banner_universal/       # GDPR cookie banner (Consent Mode v2)
├── landing/                        # Static multilingual landing pages
├── fonts/ favicon/ resources/
│
└── [lang]/                         # ru, ua, pl, cs, sk, bg, hr, sr, bs, mk, sl
    ├── index.html / beta.html
    └── privacy_policy.html / usage_policy.html / cookie_policy.html
```

### Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Vanilla JS ES6+, HTML5, CSS3 |
| Editor | LocalNotesEditor (custom, no deps) |
| Storage | IndexedDB (`LocalNotesDB` v2), encrypted at rest |
| Encryption | Web Crypto API — AES-256-GCM + HMAC-SHA-512 + PBKDF2-SHA-512 |
| XSS Sanitization | DOMPurify (local) |
| PWA | Service Worker + Web App Manifest |
| Analytics | Google Analytics with Consent Mode v2 |
| Icons | Bootstrap Icons |

### Data Flow

1. **Init** → language detection → theme → editor init
2. **Create note** → LocalNotesEditor → IndexedDB
3. **Render note** → `DOMPurify.sanitize(content)` → `innerHTML`
4. **Export** → PBKDF2 → HKDF → AES-256-GCM + HMAC-SHA-512 (v6) → `.note` file download
5. **Import** → `DOMPurify.sanitize()` → Decrypt modal → validation → IndexedDB
6. **Language switch** → `updateButtonTexts()` → all UI elements updated

---

## 🚀 Quick Start

### Online
Visit [localnotes-three.vercel.app](https://localnotes-three.vercel.app/) — ready instantly, no install needed.

### Local

```bash
git clone https://github.com/PsyGioX/localnotes.git
cd localnotes
python -m http.server 8000
# or: npx serve .
```

Open `http://localhost:8000`.

> **Note:** encrypted `.note` files are domain-bound to `localnotes-three.vercel.app`: they cannot be decrypted on other (clone) domains. `localhost` / `127.0.0.1` are accepted for development and use the same binding, so a `.note` file from the production site opens locally and vice versa.

### Install as PWA
Click the install icon in Chrome/Edge address bar and confirm.

---

## 🆕 Changelog

### v1.29.1 — Messenger layout
- Fixed stuck-together fields in the relay server settings; the confirm button on the reply screen now sits under "Back"
- Messages appear at the top and no longer cover buttons or each other

### v1.29.0 — Messenger: connecting over the internet
- Fixed: the accepting side gave up about 18 seconds after showing the reply code and reported "same network"
- Over the internet without a relay, the accepting side presses "My contact has pasted the code" so both devices start at the same moment
- Optional TURN relay server (your own account), relay-only mode that hides your IP from the contact, and a network check
- External and relay addresses are no longer pushed out of the code by local IPv6 addresses

### v1.28.0 — Messenger on phones
- A closed chat now says so and offers to connect again, instead of silently disabled input, picture and microphone buttons
- A short network drop no longer closes the chat (20 s to recover)
- Faster: libraries preload, STUN server is chosen in advance, no waiting once the external address is known
- Microphone permission is requested when the chat is first opened; the window stays above the on-screen keyboard

### v1.27.0 — Messenger: automatic STUN server selection
- Internet mode tries STUN servers until one answers and remembers it; 253 servers in the list (up to 30 per attempt), no .ru domains
- If none answers, the app says so and connects on the local network only
- Privacy policy and in-app hint updated

### v1.26.0 — Messenger: history, pictures, voice and calls
- Chat history is kept encrypted on the device after closing or restarting the browser, until you press "End chat"
- Sending pictures (compressed, metadata removed), voice messages and voice calls (call audio uses standard browser encryption, not post-quantum)
- Google Analytics is loaded only after consent; analytics wording updated on the landing pages
- Privacy, cookie and usage policies updated in all 12 languages; new contact e-mail
- Fixed: clicking a table-of-contents item scrolled the whole page

### v1.25.1

- Landing page in 12 languages: a section about the messenger, spell check and accessibility check.

### v1.25.0

- New: quantum-safe messenger. A direct device-to-device chat with no server: invitation and reply as QR codes, ML-KEM-1024 + X25519, ML-DSA-87, safety number, a draggable window with a full-page mode, saving messages to notes. 12 languages.

### v1.24.5

- Fixed: collapsing the view bar hides all its buttons again.

### v1.24.4

- Phones: modal windows now sit at the bottom of the screen with square bottom corners; dialog buttons no longer stick together; the calendar shows all seven days.

### v1.24.3

- Fixed: Read aloud now starts right on the tap, prefers voices installed on the device, asks before using an online voice and explains why when it cannot start.

### v1.24.2

- Fixed: the note picked in the side menu is highlighted again; the selected item is clearer.
- Fixed: the "Reset" button and toolbar labels no longer get cut off or split.

### v1.24.1
- **🔤 Spelling:** suggestions are ranked by how likely the typo is, so the obvious word comes first and far-fetched forms are dropped.

### v1.24.0
- **🔤 Spelling:** own offline spell checker with dictionaries for all 12 languages: underlines, suggestions, "Ignore" and "Add to dictionary". Text never leaves the device.
- **♿ Accessibility:** 17 checks instead of 4, with one-click fixes and a summary of what was checked.

### v1.23.2
- **🔒 App lock:** "Remove this method" also works for the only method: it opens the confirmation on the "No password" tab.

### v1.23.1
- **🔒 App lock:** "Remove this method" no longer shows when nothing is set up; the settings window closes after changes are saved.

### v1.23.0
- **💻 Code blocks:** Enter adds a line instead of a new block, Ctrl+Enter leaves the block; already broken notes are repaired when opened.
- **🎙 Voice input:** the site no longer blocks its own microphone and asks for permission before dictation.
- **🔒 Lock screen:** the key file can be dragged and dropped.
- **🎨 Fixes:** white drawing paper, board column colours, task menu labels, calendar hover, messages above dialogs, one button style in all dialogs.

### v1.22.0
- **🗂 Task board:** the dragged card follows the cursor or finger again; neighbouring cards slide apart and the dropped card settles.
- **📱 Phones:** space between search and menu button, add button raised above the bottom bar, quantum-safe exchange window no longer goes off the top.
- **📝 Editor:** the same gap under the tabs on every ribbon tab.
- **🔘 Dialogs:** new buttons with hover and press animations.

### v1.21.9
- **📄 Note cards:** restored the body height that shrank in v1.21.8.

### v1.21.8
- **🏷 Tags on cards:** the separate background strip is gone; rounded chips with a colour dot, readable in both themes.

### v1.21.7
- **📱 Editor tabs:** extra space above them on phones and tablets so the browser bar does not cover their names.
- **📱 Editor toolbar:** full width on phones; removed the solid block at its right edge.
- **🎨 Leftover tints:** removed solid washes over some buttons and over the landing page.

### v1.21.6
- **⏳ Preloader:** opaque background, the unfinished interface no longer shows through.
- **📋 Menus:** one look for all dropdown menus; a second press on an editor button closes its menu.
- **✍️ Editor:** one-row ribbon on desktop with mouse-wheel scrolling, clearer active tab and buttons, wider font lists on phones.

### v1.21.5
- **📄 Policy pages:** with a connection they always load from the server; no more "Offline" notice until a hard reload.
- **📶 Network mode:** the chosen mode now reaches the service worker after a hard reload too.

### v1.21.4
- **🔗 Links:** addresses typed without `https://` open the real site; `#section` links scroll inside the note; policy links on the landing pages point to existing pages.
- **📴 Offline:** an uncached page shows an offline notice instead of the app.

### v1.21.3
- **✏️ Hover:** icons on note card buttons stay visible under the cursor.
- **🗑 Delete-all dialog:** no empty strip, red delete button, compact list.
- **📄 Note cards:** long previews fade out instead of cutting a line in half.

### v1.21.2
- **🟢 Readable buttons:** every green button now has dark text, including the access-file and screenshot dialogs.
- **✅ Selected settings:** status, priority, pin and color choices are clearly marked.
- **⬆️ Back to top:** restored the button styles.
- **🗂 Task list:** removed the box inside the search and new-task fields.

### v1.21.1
- **🟢 Green buttons:** text on accent buttons is dark in both themes.
- **🍪 Cookie banner:** the app and landing banners follow the light and dark themes; landing previews use solid themed surfaces.

### v1.21.0
- **🎨 Redesign:** the "Mint Vault" theme: a calm mint-green interface in light and dark. All old CSS files and `<style>` blocks were removed; styles now live in `css/localnotes_stylesheet*.css`.
- **📱 Phones and tablets:** bottom navigation and a single "+" button on phones, navigation rail on tablets, 48px touch targets; extra actions moved to the "⋯" menu.
- **🔘 Icon buttons:** note card actions and "Add a note" are icons on every screen, with names in tooltips and for screen readers.
- **🐞 Fixes:** the logo is visible in the light theme; the "+" glyph is visible in the dark theme; selected dropdown items are readable.

### v1.20.4
- **🎨 Polish:** "All notes" panel and its tab (attached edge tab on desktop, round button on phones, search icon inside the field), checklist progress meter, calendar (only today gets the filled day badge), rounded "⋯" button; assets `?v=1.20.4`.

### v1.20.3
- **🎨 Remaining surfaces on the new skin:** sidebar, calendar, graph, command palette, site export, board chips and due badges, language/theme selects, editor shell and the legacy colour tokens (`--modal-bg`, `--bg-secondary`, `--button-bg`, `--border-color`…) now resolve to the skin palette; note footer date has balanced padding; assets `?v=1.20.3`.

### v1.20.2
- **🧹 Welcome panel** is centred and spans the whole grid at any window size (it was squeezed into the first column); lock setup: spacing under the acknowledgement box and a placeholder that fits; assets moved to `?v=1.20.2`.

### v1.20.1
- **🧹 Style fixes:** delete/confirm dialogs (inline name instead of a boxed chip, clean action row, real danger button, stacked buttons on small phones); workspace tabs no longer clip the colour bar; assets moved to `?v=1.20.1`.

### v1.20.0
- **🎨 One skin everywhere:** dialogs (confirm/error, Note settings, calendar, themes, workspaces), the Quantum-safe window and the Task Board now share the same tokens, radii, buttons, inputs and focus ring in light and dark.
- **✍️ Editor:** pill ribbon tabs that scroll on phones, paper sheet on a tinted canvas, neutral status bar, accent Save button, safe-area bottom bar, 40px touch targets.
- **📱 Action bar:** stays on a single scrolling row at 681-760px (no wrapped or touching buttons).
- **🔖 Version:** all assets, loaders, worker and service worker moved to `?v=1.20.0` / cache `v1.20.0`.

### v1.19.0
- **🎨 New skin — "index cards in a sealed drawer":** notes are index cards with a coloured spine (own colour, red when overdue, amber corner when pinned), ruled lines on hover, one shared token set for light/dark, floating action dock, pill workspace tabs, calmer header, AA contrast, visible focus, reduced-motion support.
- **🧩 Fixed:** Task status / Priority blocks in Note settings lost their styles when the board CSS was replaced — rebuilt as segmented controls.
- **🔗 PWA:** pages now link the full `manifest.json` (they used a minimal `site.webmanifest`); installed app no longer captures every link (`handle_links`), so policy pages open normally.
- **📱 Layout:** note buttons keep text clear of the edges; legacy mobile rules removed; dock never squeezes its buttons.

### v1.18.0
- **🔐 Post-quantum:** `.note` format NV6 (header authenticated, key commitment, KDF-iteration clamp); hybrid X25519 + ML-KEM-1024 sharing with optional ML-DSA-87 signatures. Older formats still open. Crypto lives in one shared module (`js/note-crypto-core.js`); ~220 lines of duplicated legacy code removed from `index.js`.
- **✅ Task Board 2.0:** custom columns, WIP limits, smart quick-add, touch/keyboard drag, filters, swimlanes, undo.
- **🎨 UI:** redesigned note cards and action bar (`css/ui-refresh.css`); landing page updated in all 12 languages.
- **🛡️ Hardening:** HTML/PDF export now sanitised with DOMPurify; HSTS, nosniff, COOP/CORP and Permissions-Policy headers; console filtering removed so CSP errors stay visible.
- **🔎 SEO:** fixed `beta.html` hreflang/og:url (wrong domain, `ua` → `uk`), `robots.txt` no longer blocks `/landing/`, refreshed sitemaps, `og:locale` on landing pages, manifest icons split into `any` and `maskable`.
- **🧹 Cleanup:** one asset version (`?v=1.20.0`) everywhere, deprecated `X-XSS-Protection` meta removed, 89 new strings × 12 languages.

### v1.12.0 (current)
- **🔓 Optional lock** — the first-run screen now has **Start without a password**: notes stay encrypted at rest and open automatically (vault *device mode*). A PIN / access file can be added later from the lock settings, and removed again (confirmed with the current PIN, file or recovery phrase). The toolbar button reads **Protect** while no password is set.
- **⏱️ Configurable auto-lock** — choose 1 / 5 / 10 / 30 / 60 minutes or *never* (default stays 10 minutes).
- **🛡️ Safety** — a missing device key never triggers a new empty vault; `verifyVaultCredential()` checks a credential without touching the live session.
- **🧭 Calmer interface** — slim one-row header; the secondary actions (Import, Calendar, Quick Edit) now sit in the "⋯" menu on desktop too, with **Clear all notes** last, in red and set apart; Calendar joins Grid/List and Tasks in the view switcher; the empty state is a compact card with *Add a note / Import notes / Show instructions* and a collapsible "About" instead of a full-page wall of text.
- **🐛 Onboarding tour** — the tour now actually opens the "⋯" menu for its Import / Calendar / Quick Edit steps (the Next button re-rendered the tooltip and the outside-click handler closed the menu immediately; this also affected phones).
- **🌍 12 languages** — 16 new strings (883 keys per language)

### v1.11.1
- **🎨 Drawing pad — parameters for finished shapes.** With the **Move** tool, the option panel now edits the *selected* object (colour, size, fill, fill colour, line style, arrow heads, opacity); one undo step per edit
- **✨ New drawing parameters** — separate **fill colour**, **line style** (solid / dashed / dotted), **arrow heads** (end / both ends), **opacity** (10–100 %, translucent objects are composited as a whole)
- **✨ Resize handles** on the selected object; **Keep proportions** (or Shift) preserves the aspect ratio while resizing; lines and arrows snap to 45°, and *Keep proportions* now also applies to them while drawing
- **🌍 12 languages** — 10 new strings for the above (864 keys per language)
- **📚 Documentation refreshed** — encryption section now describes format v5 and the vault / App Lock (recovery phrase, slots, rate limit); IndexedDB v2 schema (`noteVersions`, image records); locales moved to `/locales`; editor docs rewritten to match the real API and current file sizes; removed references to deleted files (`js/translations.js`, `json/lang.json`, `js/workspaces-translations.js`, `js/magicurl.js`)

### v1.11.0
- **🗑️ Sync Nearby removed** — the WebRTC-based device-to-device sync feature (and its QR-code pairing path, `js/lan-sync.js` + `js/qrcode.js`) has been removed, along with its toolbar button and Command Palette entry

### v1.10.1
- **🐛 Graph View** — a single click now opens a note (matching the on-screen hint), instead of an undocumented double-click that could open the wrong note (or a blank new one) if the simulation moved nodes between the two clicks. Click-vs-drag is now disambiguated by movement/time thresholds on the exact node the pointer went down on
- **🎨 Toolbar buttons** — Graph View / Publish as static site now join the existing Toggle View / Tasks / Lock segmented control (`css/action-bar.css`) instead of keeping a separate pill-button look, and collapse along with it when the bar is minimized
- **✏️ Renamed** "Export as static site" → **"Publish as static site"**, since the app already has a per-note "Export" button — the two were easy to confuse
- **🔗 Static site export** — the generated site's footer now links "Local Notes" back to the live app
- **🎨 Checkboxes** — App Lock's acknowledgement checkboxes now use the same custom checkbox as the rest of the app (`.tbl-cb`-style), instead of the bare native control
- **⚠️ Sync Nearby** — shows a clear in-app notice (instead of only a console error) when a direct connection can't be opened, or when the app's encryption module isn't available to secure pairing

### v1.10.0
- **✨ Graph View** — new command-palette action opens an interactive force-directed graph of every wiki-link connection between notes. Reuses the existing `data-note-id` chip markup (same one `findBacklinks()` already scans), so there's nothing new to migrate. Drag to pin nodes, scroll to zoom, filter by workspace, toggle orphan notes, highlight by title — rendered on `<canvas>` with a small hand-written force layout, no charting library added
- **✨ Sync Nearby** — direct device-to-device note sync, paired via a one-time copy-paste code instead of a sync server or account. Diffs by `lastModified` and transfers only what the other side needs; every message is additionally encrypted with the app's existing AES-256-GCM pipeline, keyed on a random secret carried inside the pairing code itself
- **✨ Static site export** — package the current workspace (or all notes) into a portable static website with built-in search, download it as a real `.zip` built entirely client-side (own CRC32 + `CompressionStream('deflate-raw')` + Local File Header/Central Directory/EOCD writer — same zero-dependency approach already used for zip *reading* on Notion/Keep import, now mirrored for writing). Options to scope by workspace, exclude tags, or export pinned-only; the dialog is upfront that the output is plaintext HTML, since App Lock doesn't encrypt note content at rest

### v1.9.9
- **✨ Network mode expanded** — new **Auto** option alongside the existing Online/Offline toggle, following real connectivity (`navigator.onLine` + online/offline events) and switching the service worker to cache-only the instant the device actually loses connection, no manual flipping needed
- **🎨 Toggle redesigned** — 3-way segmented control with a sliding highlight, plus a live connectivity status dot independent of the selected mode (so "Online" mode with no actual signal is visibly distinguishable from "Online" mode that's actually connected)
- **✨ Import from Notion, Evernote, Google Keep** — new source options in the import dialog:
  - **Notion** — Markdown/HTML export `.zip` (or loose `.md`/`.html` files), strips Notion's page-id suffixes from titles
  - **Evernote** — `.enex` files, parses every note in the export with original created/modified timestamps preserved
  - **Google Keep** — Google Takeout `.zip` (or loose `Keep/*.json`), checklists convert to the app's native checklist format, pinned notes stay pinned
  - No external ZIP library added — a minimal ZIP reader (End of Central Directory + Central Directory + Local File Headers) built on the native `DecompressionStream('deflate-raw')` API keeps this in line with the app's zero-dependency approach
  

### v1.9.8
- **✨ Advanced search operators** — `is:pinned|overdue|today|soon`, `has:image|video|table|checklist|link`, `before:YYYY-MM-DD`, `after:YYYY-MM-DD`, combinable with `#tag` and free text
- **✨ Version history** — every save of an existing note snapshots its previous content (only when it actually changed); browse, restore, or delete past versions from Note Settings — last 20 kept per note
- **✨ Web Share Target wired up** — manifest already declared `share_target` and shortcut actions, but nothing read them; sharing text/links to Local Notes from other apps (or using the Home Screen shortcuts) now actually opens a pre-filled new note / focuses search / opens import, instead of silently doing nothing
- **✨ Share button** — the note-card toolbar (Edit/Delete/Export/Screenshot) now has a Share button too, using `navigator.share()` to hand the note's title + text off to the OS share sheet, with a clipboard-copy fallback where the Web Share API isn't available. The natural counterpart to Share Target above — the app can now send as well as receive
- **🐛 Fixed missing/inconsistent delete confirmation** — the main notes list deleted a note immediately with no confirmation at all; the task board fell back to the browser's unstyled native `confirm()` because `showConfirmModal` was never exported to `window`. Both now use the same styled confirmation modal as the rest of the app
- **➖ Reminders removed** — the Notification-API due-date reminders shipped earlier in this cycle were removed after reconsideration; the app doesn't have a server, so they could only ever be foreground-only reminders (checked while the tab was open), and that scope didn't earn its complexity. May return in a different shape later

### v1.9.7
- **🐛 Fixed calendar month/weekday names** — translation lookup for array values (`months`, `weekdaysShort`, `weekdays`) was returning the translation *key* instead of the array itself, corrupting calendar labels; core `t()` bug, fixed at the source
- **🐛 Fixed note duplication on reload** — `loadNotes()` could run concurrently from multiple init paths (main app + `workspaces-integration.js` patch), racing on the same DOM clear/append cycle; now serialized through a promise queue
- **🐛 Fixed checklists not rendering after template insert** — `_insertHTML()` only re-initialized checklist/code-block/context-toolbar behaviour on the iframe/video insertion path; plain `execCommand` inserts (e.g. any checklist template) stayed inert until the note was reopened. Now always re-initialized after insert
- **✨ Custom templates** — save any note as a reusable template via the editor's modal system; insert with one click, delete with confirm-to-undo safety
  - **Template variables** — `{{date}}`, `{{time}}`, `{{weekday}}`, `{{datetime}}` auto-expand at insertion time via `Intl`, respecting the app's current language
  - **Categories & icons** — Business / Study / Planning / Personal / Other, with a whitelisted icon picker (10 Bootstrap Icons)
  - **Export/Import as JSON** — back up or share a template set; imports are sanitized through the app's standard DOMPurify profile, size-capped (2 MB file / 300 templates / 300k chars per template), and never trust incoming `id`s
- **✨ Command Palette (Ctrl+K / ⌘K)** — quick actions (new note, calendar, task board, view toggle, theme, lock now) plus instant note search by title/content, all client-side, no new dependencies
- **✨ Wiki-links between notes** — type `[[` in the editor for an autocomplete popup over existing notes; selecting inserts an atomic link chip that jumps straight to that note on click
  - **Backlinks panel** — Note Settings now shows which other notes link to the one you're editing, computed on demand (no separate index/migration)
  - Ctrl+K conflict avoided — the palette yields to the editor's existing "Insert link" shortcut while focus is inside the editor

### v1.9.6
- **🔐 App Lock** — PIN and/or access file, idle lock (10 min), lock screen with mobile-friendly layout
- **🔌 API documentation** — full `window.*` API reference in README (notesDB, encryption, AppLock, TagsCalendar, SW messages)
- **🔔 PWA update flow fixed** — no infinite “Update available” toast; `SKIP_WAITING` before reload
- **🎨 Lock screen UI** — green top accent clipped to panel border-radius; removed redundant “App locked” toast

### v1.9.4
- **🛡️ CSP hardened** — `unsafe-inline` removed from `script-src`; all inline scripts extracted to external files (`ga-init.js`, `script-loader.js`, `lang-redirect.js`, `page-init.js`)
- **🔒 DOMPurify hard-fail** — `index.js` throws on startup if DOMPurify is missing; all unsafe fallbacks removed
- **✅ Checklist redesigned** — flat `checkbox + input` layout, no wrapper blocks; customization panel per item: color (7 swatches), priority (low/mid/high), text label; Enter/Backspace keyboard navigation
- **📋 11 editor templates** — Business (meeting, project, report, brainstorm), Study (lecture, flashcard, research), Planning (daily, weekly, goals, habits); all translated into 12 languages
- **🎨 Note priority styles** — color accent now shows gradient background tint + top bar; overdue/today/soon states override user color with `!important`; due date badges larger and bolder
- **🔔 PWA update toast fixed** — detects already-waiting SW; `controllerchange` auto-reload; toast text translated in all 12 languages
- **🌍 Full i18n** — checklist customization, template labels and content — all 12 languages
- **🐛 Redirect loop fixed** — `lang-redirect.js` only runs on root `/`; English version clears stale `preferredLanguage` from localStorage

### v1.2.1
- **�🔐 Encryption v4 (Max-2026)** — PBKDF2-SHA-512 (600k iter) + HKDF → 5 keys + XOR-stream + block shuffle + HMAC-SHA-512 + canary bytes + zeroize
- **🔗 Domain binding** — `.note` files cryptographically tied to `localnotes-three.vercel.app`
- **🔒 SecureStorage** — localStorage now encrypted with AES-256-GCM + HMAC (session key via HKDF)
- **🌍 Full i18n for all error modals** — import errors, origin error, integrity errors — all 12 languages
- **🛡️ Anti-timing protection** — jitter delays, constant-time comparisons, zeroize buffers

### v1.1.0
- **LocalNotesEditor** — replaced TinyMCE: 97% smaller, 50× faster init
- **Tags system** — color tags, filtering, due dates
- **Calendar** — month/week/agenda views, full i18n
- **Full i18n** — Calendar, Decrypt modal, Note Settings — all 12 languages

### v1.0.3
- Full Markdown import with images
- Performance monitoring (Core Web Vitals)
- Enhanced security (CSP, XSS)
- Added UA, BS, MK, SR languages

---

## ❓ FAQ

**Where are notes stored?**
Locally in IndexedDB. Nothing is ever sent to a server.

**How secure is the encryption?**
AES-256-GCM with PBKDF2-SHA-512 (600,000 iterations) + HMAC-SHA-512 integrity check + domain binding. Industry-leading protection as of 2026.

**Why can't I decrypt a `.note` file on another website?**
`.note` files are cryptographically bound to `localnotes-three.vercel.app` via HKDF domain binding. This is intentional — it prevents decryption on clone domains. (`localhost` / `127.0.0.1` are allowed for local development.)

**How to move notes to another browser?**
Export to `.note` file, then import at [localnotes-three.vercel.app](https://localnotes-three.vercel.app/).

**How to add a new language?**
Add `locales/<lang>.json` and `locales/site/<lang>.json` with exactly the same keys as `en.json` (run `node scripts/verify-locales.js`), create a `[lang]/` folder with the HTML pages, and add the code to `supportedLanguages` in `js/translate.js` and to the list in `sw.js`.

**How does App Lock work?**
It is the unlock screen of the encryption vault. On first run you can start without a password (notes are still encrypted, but open automatically) or set a PIN; a password can be added or removed later in the lock settings. You can add an access file and a 12-word recovery phrase as extra ways in. The app locks on a new browser session and after 10 minutes idle; 5 wrong attempts block input for 60 seconds.

**I forgot my master password — can my notes be recovered?**
Only with the recovery phrase (if you generated and saved one) or another enrolled unlock method such as the access file. Otherwise they are permanently unreadable — there is no server to reset from.

**Is there a public API?**
Yes — see [JavaScript API](#-javascript-api). All major features expose `window.*` globals for scripting and integrations.

**Does it work offline?**
Yes — Service Worker caches all resources after first load.

**Is DOMPurify loaded from a CDN?**
No — `js/purify.min.js` is served locally. This keeps the CSP `script-src 'self'` effective and avoids third-party dependencies.

---

## 🤝 Contributing

1. Fork the repository
2. Create a branch: `git checkout -b feature/my-feature`
3. Make changes and test
4. Open a Pull Request

Especially welcome: new language translations and accessibility improvements.

---

## 📄 License

MIT — see [LICENSE](LICENSE).

---

## 👨‍💻 Author

**PsyGioX** — [GitHub](https://github.com/PsyGioX) | [Website](https://psygiox-dev.vercel.app/)

---
