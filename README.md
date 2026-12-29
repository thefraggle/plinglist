# Plinglist

> *"Pling. Done. – The simple to-do list that stays."*

[![License: AGPLv3](https://img.shields.io/badge/License-AGPLv3-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node.js-22%20LTS-339933.svg?logo=node.js&logoColor=white)](Dockerfile)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED.svg?logo=docker&logoColor=white)](docker-compose.yml)
[![i18n](https://img.shields.io/badge/i18n-22%20Languages-0d6b58.svg)](app/src/i18n.ts)

Plinglist is a fast, local-first, 22-language successor to **Wunderlist** and **Microsoft To Do** (ahead of the June 30, 2027 Microsoft To Do shutdown).

- **Local-First & Real-Time Sync:** Instant startup (`< 200 ms`), synchronous local writes (`localStorage`), deterministic field-level Last-Write-Wins (HLC) delta sync (`lastPushedHlc`) with multi-batch chunking for `> 1,000` lists (`listIds <= 1,000` and scoped `inviteTokens` per batch), `< 1s` SSE live wakeup (`GET /api/v1/events` with SHA-256 capability topic hashing and self-echo suppression), and Network-First `Service Worker` offline support (`sw.js`).
- **8 Smart & Custom Views (Strict YAGNI):** *My Day / Mein Tag* (midnight reset + auto-collapsing smart suggestions with overdue & due-today counts, 1-click bulk add, and 1-click row remove-from-My-Day), *Starred / Wichtig*, *Planned / Geplant* (grouped Overdue/Today/Tomorrow/Week/Later sections with count badges & recurrences including custom intervals like every `N` days/weeks/months/years), *All / Alle* (grouped by list), *Tasks / Aufgaben*, *Assigned to me / Mir zugewiesen* (incl. inline `@name` quick-add), *Custom & Shared Lists* (`?join=`, grouped in folders with per-device Work/Personal folder focus in smart views, 1-click Markdown checklist copy, 15-minute in-place recently-completed visibility on shared lists, newest-first completed sorting with relative timestamps, sortable & duplicable), and *7-Day Trash / Papierkorb*, plus a responsive 3-pane desktop task detail inspector (`>= 1080px`) with live auto-save and direct completion toggle, dismissable quick-add repeat suggestions (`×` chip dismiss), inline step editing with progress counter & multi-line subtask paste, reminder snooze (`+1h`, `Tomorrow 09:00`), mobile task swipe gestures with live icon indicators (right for My Day/Tomorrow, left to Trash with undo) & touch long-press multi-select, `#hashtags`, `/list` inline list targeting + quick-add list picker, trailing inline due dates & reminder times (`today`/`heute`, `tomorrow 09:00`/`morgen 09:00`, `15.01.`, `jan 15`, `YYYY-MM-DD`), debounced live search (`?q=`), Home-screen/PWA & native quick actions (`?action=new&title=...&due=...&starred=1`, `plinglist://new?...`, `?action=search`), desktop shortcuts (`n`, `1`–`5`, `?`, `/`, `Cmd/Ctrl+K`), and URL state (`?view=`).
- **Zero-Auth Device Pairing & GDPR Privacy:** Pair devices via Sync-Key (`?pair=`), toggleable Cloud Sync (optional `Local-Only` mode), 7-day trash before automatic client & server GDPR tombstone content scrubbing (or immediate empty/delete), 90-day tombstone purge, 30-day workspace snapshot pruning, and 1-click workspace erasure (`DELETE /api/v1/sync`).
- **1-Click Migration & Zero Lock-In Backup:** Built-in importers for **Wunderlist (JSON, incl. folders)** and **Microsoft To Do (JSON & CSV)**, plus **1-click local JSON & CSV backup export** with lossless re-import.
- **Open Core, Web/PWA & Native Apple / Android / Windows Ready:** Defaults to same-origin sync (`getDefaultServerUrl()`) or a configurable custom `Server URL` via `docker compose` (SQLite WAL), plus Capacitor 7 packaging (`de.goork.plinglist`), Tauri v2 Windows desktop shell (`src-tauri/`), local background reminder notifications, Universal Links / Android App Links / `plinglist://` deep links (`/.well-known/`), and automated `v*` tag workflows for iOS, iPadOS, macOS (Mac Catalyst), Android, and Windows. Live on [Google Play for Android](https://play.google.com/store/apps/details?id=de.goork.plinglist), the [Apple App Store for iOS, iPadOS & macOS](https://apps.apple.com/us/app/plinglist-to-do-checklist/id6839056838), and the [Microsoft Store for Windows](https://apps.microsoft.com/store/detail/9PMXSLWXSQ8J?cid=DevShareMCLPCS).

---

## Repository Layout

```text
plinglist/
├── .github/workflows/   # Automated v* & manual Apple (build-ios-macos.yml), Android (build-android.yml) & Windows (build-windows.yml) workflows
├── packages/core/       # HLC clock, field-level LWW merge, view/search selectors & JSON/CSV importers
├── server/              # Node 22 HTTP static + SQLite WAL sync server, .well-known & invite endpoints
│   └── src/
│       ├── config.ts
│       ├── index.ts     # HTTP server (/api/health, /api/v1/sync [POST/DELETE], /api/v1/events [SSE], /api/v1/snapshots, /api/v1/invites, /join/:token, /.well-known/*, /robots.txt, 404)
│       ├── sqlite-repo.ts
│       └── sync-engine.ts
├── app/                 # 22-language local-first Web-App & PWA (index.html, styles.css, store.ts, web-app.ts, i18n.ts, locales/, sw.js)
├── scripts/             # Zero-dependency TypeScript-stripping & SW cache-stamping build script (build-app.mjs)
├── capacitor.config.json # Capacitor 7 native iOS, macOS & Android configuration (app/dist -> de.goork.plinglist)
├── src-tauri/           # Tauri v2 Windows desktop shell (WebView2, system tray, plinglist:// deep links)
├── ARCHITECTURE.md      # Technical architecture, HLC sync & SQLite WAL schema
├── CHANGELOG.md
├── Dockerfile
└── docker-compose.yml
```

*(Note: Optional managed-cloud extensions and protected brand assets reside in a separate private overlay under `./cloud/`, which is gitignored here; see [TRADEMARK.md](TRADEMARK.md).)*

---

## Native Mobile & Desktop Builds (iOS, iPadOS, macOS & Android)

To keep the public open-core repository lightweight and dependency-free (`npm test` / Docker builds never require Xcode or Android SDK), the native `ios/` and `android/` Capacitor shells are generated on demand from [capacitor.config.json](capacitor.config.json) and `app/dist/` via `.github/workflows/build-ios-macos.yml` and `.github/workflows/build-android.yml`:

```bash
npm run build
npm install --save-dev @capacitor/core@7 @capacitor/cli@7 @capacitor/ios@7 @capacitor/android@7 @capacitor/app@7 @capacitor/local-notifications@7
npx cap add ios && npx cap sync ios
npx cap add android && npx cap sync android
```

All native WebView integration code (`isNativeShellOrigin()`, `getShareBaseOrigin()`, `getStoreRateUrl()`, `extractSyncKeyFromInput()`, `extractInviteTokenFromInput()`, `detectNativeOsInfo()`, `@capacitor/app` deep-link & stepped back-gesture navigation `dialog -> drawer -> search -> My Day -> double-back exit`, `@capacitor/local-notifications` reminder scheduling, and `plinglist://` deep-link handling) is part of the public `app/` codebase. For public forks or redistributed binaries, follow [TRADEMARK.md](TRADEMARK.md) and choose your own app ID, icons, and branding.

---

## Quick Start (Development & Tests)

Requires **Node.js 22+**.

```bash
# Run the test suite across core, server, and app (123 tests)
npm test

# Build the browser bundle into app/dist/
npm run build

# Build and preview locally on http://localhost:8080
npm run preview
```

## Self-Hosting with Docker

```bash
cp server/.env.example .env
mkdir -p data && chown -R 1000:1000 data
docker compose up -d --build
```

Or directly via `docker build` / `docker run`:

```bash
docker build -t plinglist-app .
docker run -d -p 3001:3001 -v $(pwd)/data:/app/data --name plinglist-app plinglist-app
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP listen port inside container |
| `SQLITE_PATH` | `/app/data/plinglist.db` | SQLite WAL database path |
| `PUBLIC_BASE_URL` | `http://localhost:3001` | Public origin for `/join/:token` redirects and Open Graph URLs |
| `TRUST_PROXY` | `false` | Set `true` behind a reverse proxy (Caddy/Traefik/Nginx) to trust `X-Real-IP` for rate limiting |

### Syncing Away from Home (No Public Port Forwarding Needed)

- **Home Wi-Fi / LAN only (0 open ports):** Plinglist is local-first with field-level HLC merge: add and check off tasks offline on the go, and changes merge automatically once your device reconnects to home Wi-Fi.
- **Tailscale / WireGuard (0 open ports):** Run `tailscale serve` for automatic `https://<node>.<tailnet>.ts.net` TLS (satisfying iOS App Transport Security & browser HTTPS rules) and enter that URL under *Settings → Sync & Import → Server URL* for live sync anywhere.
- **Reverse proxy / tunnel (external guests only):** Expose via Caddy, Traefik, or Cloudflare Tunnel only if you share `?join=` invite links with people outside your private VPN/Tailnet.

---

## Documentation & Governance

- [ARCHITECTURE.md](ARCHITECTURE.md) · System diagram, HLC conflict resolution, SQLite WAL schema, and API contract
- [CHANGELOG.md](CHANGELOG.md) · Release history (`v0.1.0` to `v0.2.5`)
- [CONTRIBUTING.md](CONTRIBUTING.md) · Coding, TDD, and i18n guidelines
- [SECURITY.md](SECURITY.md) · Vulnerability disclosure policy
- [TRADEMARK.md](TRADEMARK.md) · Mandatory rebranding policy for forks and public deployments

---

## License & Trademark

- **Source Code:** Licensed under the [GNU Affero General Public License v3.0 (AGPLv3)](LICENSE) with Section 7 digital distribution exceptions.
- **Trademarks & Brand Assets:** The name **"Plinglist"**, slogan **"Pling. Done."**, official icons/logos, `de.goork.plinglist` identifiers, and the original "Pling" sound effect are **excluded** from the open-source license. See [TRADEMARK.md](TRADEMARK.md) for details.
