# Plinglist

> *"Pling. Done. – The simple to-do list that stays."*

[![License: AGPLv3](https://img.shields.io/badge/License-AGPLv3-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node.js-22%20LTS-339933.svg?logo=node.js&logoColor=white)](Dockerfile)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED.svg?logo=docker&logoColor=white)](docker-compose.yml)
[![i18n](https://img.shields.io/badge/i18n-22%20Languages-0d6b58.svg)](app/src/i18n.ts)

Plinglist is a fast, local-first, 22-language successor to **Wunderlist** and **Microsoft To Do** (ahead of the June 30, 2027 Microsoft To Do shutdown).

**Live:** [Web / PWA (`plinglist.app`)](https://plinglist.app) · [Website & Guide (`plinglist.com`)](https://plinglist.com) · [Google Play](https://play.google.com/store/apps/details?id=de.goork.plinglist) · [Apple App Store (iOS, iPadOS & macOS)](https://apps.apple.com/us/app/plinglist-to-do-checklist/id6839056838) · [Microsoft Store (Windows)](https://apps.microsoft.com/store/detail/9PMXSLWXSQ8J?cid=DevShareMCLPCS)

- **Local-First & Real-Time Sync:** Instant startup (`< 200 ms`), synchronous local writes, deterministic field-level Last-Write-Wins (HLC) delta sync (including large workspaces with `> 1,000` lists), `< 1s` SSE live wakeup (`GET /api/v1/events` with SHA-256 topic hashing), and offline Service Worker support.
- **Focused Views & Fast Task Entry (Strict YAGNI):**
  - *8 Views:* **My Day** (midnight reset, smart overdue/due-today suggestions with 1-click bulk add), **Starred**, **Planned** (grouped time sections & custom recurrence intervals), **All**, **Tasks**, **Assigned to me** (`@name`), **Custom & Shared Lists** (`?join=` editor/read-only links, 1-level folders, per-device folder focus, Markdown checklist copy), and **7-Day Trash**.
  - *Ergonomics:* Responsive 3-pane desktop detail inspector (`>= 1080px`) with auto-save, multi-line checklist/subtask paste, inline quick-add parsing (`#tags`, `/list`, `@assignee`, short dates & reminder times like `tomorrow 09:00` / `15.01.`), mobile swipe gestures & touch multi-select, reminder snooze, accent-tolerant live search, and keyboard shortcuts (`n`, `1`–`5`, `/`, `Cmd/Ctrl+K`, `?`).
- **Zero-Auth Pairing & GDPR Privacy:** Pair devices via 96-bit Sync-Key (`?pair=`), optional `Local-Only` mode, 7-day trash before automatic client & server content scrubbing, 90-day tombstone purge, 30-day compressed workspace snapshots, and 1-click workspace erasure (`DELETE /api/v1/sync`).
- **1-Click Migration & Zero Lock-In:** Built-in importers for **Wunderlist (JSON, incl. folders)** and **Microsoft To Do (JSON & CSV)**, plus lossless **JSON & CSV backup export/re-import**.
- **Open Core Across Web & Native Shells:** Self-hostable Node 22 + SQLite WAL server (`docker compose`), Capacitor 7 packaging for iOS, iPadOS, macOS (Mac Catalyst) & Android, and Tauri v2 desktop packaging for Windows (`src-tauri/`).

---

## Repository Layout

```text
plinglist/
├── .github/workflows/   # CI (ci.yml) plus automated Apple (build-ios-macos.yml), Android (build-android.yml) & Windows (build-windows.yml) release workflows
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

## Native Mobile & Desktop Builds (iOS, iPadOS, macOS, Android & Windows)

To keep the public open-core repository lightweight and dependency-free (`npm test` / Docker builds never require Xcode or Android SDK), the native `ios/` and `android/` Capacitor shells are generated on demand from [capacitor.config.json](capacitor.config.json) and `app/dist/` via `.github/workflows/build-ios-macos.yml` and `.github/workflows/build-android.yml`:

```bash
npm run build
npm install --save-dev @capacitor/core@7 @capacitor/cli@7 @capacitor/ios@7 @capacitor/android@7 @capacitor/app@7 @capacitor/local-notifications@7
npx cap add ios && npx cap sync ios
npx cap add android && npx cap sync android
```

All native WebView bridges — deep links, stepped Android back navigation, local reminder notifications, and OS detection — live directly in `app/`.

For **Windows (Tauri v2)** (`src-tauri/`, requires Rust stable and WebView2 on Windows):

```bash
npm run build
npx -y @tauri-apps/cli@2 build --bundles msi,nsis
```

For public forks or redistributed binaries, follow [TRADEMARK.md](TRADEMARK.md) and choose your own app ID, icons, and branding.

---

## Quick Start (Development & Tests)

Requires **Node.js 22+**.

```bash
# Run the test suite across core, server, and app (125 tests)
npm test

# Typecheck core and app
npm run typecheck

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

See [server/.env.example](server/.env.example) for optional native Universal/App Links configuration (`APPLE_TEAM_ID`, `APP_BUNDLE_ID`, `ANDROID_CERT_SHA256_FINGERPRINTS`).

### Syncing Away from Home (No Public Port Forwarding Needed)

- **Home Wi-Fi / LAN only (0 open ports):** Plinglist is local-first with field-level HLC merge: add and check off tasks offline on the go, and changes merge automatically once your device reconnects to home Wi-Fi.
- **Tailscale / WireGuard (0 open ports):** Run `tailscale serve` for automatic `https://<node>.<tailnet>.ts.net` TLS (satisfying iOS App Transport Security & browser HTTPS rules) and enter that URL under *Settings → Sync & Import → Server URL* for live sync anywhere.
- **Reverse proxy / tunnel (external guests only):** Expose via Caddy, Traefik, or Cloudflare Tunnel only if you share `?join=` invite links with people outside your private VPN/Tailnet.

---

## Documentation & Governance

- [ARCHITECTURE.md](ARCHITECTURE.md) · System diagram, HLC conflict resolution, SQLite WAL schema, and API contract
- [CHANGELOG.md](CHANGELOG.md) · Release history (`v0.1.0` to `v0.2.6`)
- [CONTRIBUTING.md](CONTRIBUTING.md) · Coding, TDD, and i18n guidelines
- [SECURITY.md](SECURITY.md) · Vulnerability disclosure policy
- [TRADEMARK.md](TRADEMARK.md) · Mandatory rebranding policy for forks and public deployments

---

## License & Trademark

- **Source Code:** Licensed under the [GNU Affero General Public License v3.0 (AGPLv3)](LICENSE) with Section 7 digital distribution exceptions.
- **Trademarks & Brand Assets:** The name **"Plinglist"**, slogan **"Pling. Done."**, official icons/logos, `de.goork.plinglist` identifiers, and the original "Pling" sound effect are **excluded** from the open-source license. See [TRADEMARK.md](TRADEMARK.md) for details.
