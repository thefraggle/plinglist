# Architecture of Plinglist

Plinglist is a fast, local-first, 22-language to-do list application designed as a lightweight successor to Wunderlist and Microsoft To Do. This document describes the architectural principles, component layout, conflict-free delta synchronization, and open-core boundaries.

---

## 1. Architectural Philosophy: Local-First & Strict YAGNI

- **Instant Local Execution:** Every read and mutation (`addTask`, `toggleTaskCompleted`, `addTaskStep`, `updateTask`) executes synchronously against local memory and `localStorage` (`< 16 ms` UI latency, `< 200 ms` cold start). Network synchronization runs strictly asynchronously in the background.
- **Offline-First Resilience:** Tasks can be created, checked off, starred, and edited without network connectivity. All mutations carry Hybrid Logical Clock (HLC) timestamps for deterministic merging upon reconnect.
- **Strict YAGNI Scope:** Eight focused views (*My Day* with midnight reset + auto-collapsing smart suggestions, `summarizeMyDaySuggestions` overdue/due-today counts & 1-click bulk add, and `.task-remove-myday-btn` quick-remove, *Starred*, *Planned* with time-window filter counts, grouped time sections, overdue badges & recurrences (including custom `N`-day/week/month/year intervals via `parseRecurrencePattern` / `formatRecurrencePattern` and MS To Do / Wunderlist interval import, preserving assignees, unchecked steps & shifted reminders with deterministic IDs), *All* grouped by list, *Tasks*, *Assigned to me*, *Custom / Shared Lists* with persistent collapsible 1-level folders, bulk folder rename, local folder overrides for joined lists, per-device folder focus via `filterTasksByFolderFocus`, 15-minute in-place recently-completed window via `splitVisibleTasksForList`, 1-click Markdown checklist copy via `formatTasksAsMarkdownChecklist`, `<optgroup>` folder-grouped list picker, sorting, duplication & Unicode `#hashtags`, and *7-Day Trash*) plus a responsive 3-pane desktop detail inspector (`#taskDetailDialog.is-docked` via non-modal `dialog.show()` inside `.app-shell.has-detail-pane` at `>= 1080px` with live `autoCommitDockedDetail` and `.is-inspector-active`, falling back to `showModal()` below `1080px`), `#detailCompleteBtn`, `#detailStepsCount`, global accent-tolerant multi-token search (`normalizeSearchText`, `filterTasksByQuery`, `findTaskSearchMatchContext`), quick-add repeat suggestions with per-list permanent dismissal (`dismissQuickAddSuggestion` / `dismissedTitles` in `getQuickAddSuggestions`), duplicate guard & 1-tap reactivation (`completionHistory`, `reactivateTask`, `undoTaskCompletion` with safe missing/read-only task guards), URL state (`?view=&list=&q=&legal=&action=`), Home-screen/PWA quick actions (`?action=new|search`), reminder snooze (`computeSnoozedReminderIso`), inline step renaming (`updateTaskStepTitle`), multi-line checklist & subtask paste (`parseMultilineTaskLines` on `#newTaskTitle` and `#detailNewStepInput`), CSP-safe mobile task swipe gestures (right for My Day/Tomorrow, left to Trash with undo and monochrome SVG `.task-swipe-badge` via `createTaskSwipeIcon`), touch long-press multi-select, inline short-date & reminder-time quick-add (`extractInlineSchedule`), inline `@name` assignment (`extractInlineAssignee`), and desktop keyboard shortcuts (`n`, `1`–`5`, `?`). No Kanban boards, no AI bloat.
- **Zero External Runtime Dependencies:** Built directly on Node.js 22 LTS (`node:http`, `node:sqlite`, `node:module.stripTypeScriptTypes`, `node:test`) and standard browser primitives (`<dialog closedby="any">`, `details::details-content`, `HTMLInputElement.showPicker()`, Web Audio API, Service Worker, `color-scheme: light dark`, `light-dark()`).
- **Strict CSP Compatibility:** No inline `<script>` tags, no inline `style=""` attributes, and no external font/CDN dependencies.

---

## 2. System Overview

```mermaid
flowchart TB
    subgraph Clients["Client Layer (app/, Capacitor 7 iOS/macOS/Android & Tauri v2 Windows)"]
        WebUI["Web-App / PWA / Native WebView\n(index.html, styles.css, web-app.ts)"]
        Store["PlinglistStore\n(localStorage + Background Sync)"]
        Audio["Web Audio API Chime\n(Pure-Sine Pling / Brand Overlay)"]
        WebUI --> Store
        WebUI --> Audio
    end

    subgraph Core["Shared Core Engine (packages/core/)"]
        HLC["HlcClock + LWW Merge\n(mergeTaskLww, mergeListLww)"]
        Views["View & Search Selectors\n(My Day Reset, Suggestions, Recurrence, filterTasksByQuery)"]
        Importers["1-Click Importers & Backup\n(Wunderlist / MS To Do Import + JSON/CSV Backup Export)"]
        Store --> HLC
        Store --> Views
        Store --> Importers
    end

    subgraph Server["Self-Hosted Sync Server (server/)"]
        HTTP["Node 22 HTTP Server\n(/api/health, /api/v1/sync, /api/v1/events, /api/v1/snapshots, /api/v1/invites, /robots.txt, 404)"]
        Repo["SqliteSyncRepository\n(node:sqlite WAL Mode)"]
        HTTP --> Repo
        Repo --> HLC
    end

    subgraph Cloud["Optional Cloud Overlay (./cloud/, gitignored)"]
        Guard["CloudEntitlementGuard\n(Optional Entitlement Hook)"]
        Push["Push Relay\n(Optional Push Payloads)"]
        Assets["Brand Overlay\n(Optional Release Assets)"]
    end

    Store <-->|POST/DELETE /api/v1/sync + GET /api/v1/events SSE| HTTP
    Guard -.->|Optional Pro Hook| Repo
    Assets -.->|Release Build Overlay| WebUI
```

---

## 3. Conflict-Free Offline Delta Sync (HLC + Field-Level LWW)

Plinglist uses **Hybrid Logical Clocks** (`packages/core/src/hlc.ts`) formatted as zero-padded lexicographical strings:

```text
<15-digit-wallMs>:<5-digit-counter>:<nodeId>
```

- **Monotonicity:** `HlcClock.now(wallMs)` and `HlcClock.receive(remoteHlc, wallMs)` advance monotonically even when a device's system clock drifts backwards.
- **Field-Level LWW (`mergeTaskLww`):** Each task stores `fieldHlcs` across 14 mergeable fields (`listId`, `title`, `completed`, `completedAt`, `starred`, `myDayDate`, `dueDate`, `reminderAt`, `recurrence`, `note`, `steps`, `assignee`, `position`, `deletedAt`). `PlinglistStore.updateTask()` diffs each field before bumping `fieldHlcs` or calling `persist()`, so editing only a due date on Device A never overwrites a concurrent note edit on Device B.
- **List-Level LWW (`mergeListLww`):** Merges `title`, `folder`, `position`, `shared`, `inviteToken`, `readonlyInviteToken`, and soft-delete `deletedAt` by comparing record HLCs while retaining earliest `createdAt` and latest `updatedAt`.
- **Delta-Push Optimization (`lastPushedHlc`), Large-Workspace Chunking & Real-Time SSE Wakeup (`GET /api/v1/events`):** After initial workspace sync, `PlinglistStore.syncWithServer()` pushes only lists and tasks whose HLC exceeds `lastPushedHlc`. Payloads are chunked (`<= 500` lists, `<= 1,500` tasks, `<= 1,000` distinct `listIds` & scoped `inviteTokens`, `<= 500` `leaveListIds` per batch) with trailing pull batches for `> 1,000` local lists; batch responses are merged (`serverLists`, `serverTasks`, `revokedListIds`, and `cursorHlc` without adopting the intermediate `'999999999999999:99999:zzzz'` sentinel), while the server implicitly unions `clientLists.id` and `clientTasks.listId` into `requestedSet` to protect older clients. Active foreground clients subscribe via `RealtimeSyncBridge` to `GET /api/v1/events` using 128-bit domain-separated SHA-256 topic hashes (`deriveSyncTopic`, so raw `syncKey` and `inviteToken` secrets never appear in URLs) and an in-memory `clientId` to suppress self-echoes. When a mutation commits, `RealtimeEventHub` sends a zero-payload `event: sync` poke (`< 1s` latency) that triggers an immediate delta pull, reducing the idle safety-net timer to `60 s` while connected (`15 s` fallback when disconnected) and pausing SSE streams in background/offline states (except unfocused Mac Catalyst desktop windows).
- **Multi-Tab & Storage Resilience:** `PlinglistStore` derives a persistent per-device `HlcClock` `nodeId` from `userId`, backs up unparseable `localStorage` payloads to `plinglist.local.corrupt_backup`, and merges cross-tab `storage` events via `reloadFromStorage()`.
- **7-Day Trash, 90-Day Tombstone GC, Snapshots & GDPR Erasure:** Soft-deletions (`deleteTask`, `deleteList`) keep contents recoverable for 7 days (`FREE_TRASH_RETENTION_DAYS`) before `purgeExpiredTrash()` or `emptyTrash()` clears personal fields (`title`, `note`, `steps`, `dueDate`, `reminderAt`, `myDayDate`, `starred`, `assignee`), and removes synced/local-only scrubbed tombstones older than `SCRUBBED_TOMBSTONE_MAX_AGE_DAYS` (90 days). On the server, `SqliteSyncRepository.cleanupExpiredData()` runs on startup and every 24h, pruning `> 30d` snapshots, purging `> 90d` scrubbed tombstones, and scrubbing `> 7d` trash tasks via `serverClock.receive(maxTaskHlc, nowMs)` lifted above the workspace/list watermark, `task.hlc`, and all `task.fieldHlcs` entries so incremental `hlc > cursorHlc` delta pulls and `mergeTaskLww` apply scrubbed fields reliably even across `+24h` `MAX_HLC_DRIFT_MS` client clock drift and cold server restarts. `SqliteSyncRepository` also stores daily gzipped `workspace_snapshots` (30-day retention), `workspace_devices` (2-device free cap with reinstall slot replacement), and `workspace_memberships`. Users can erase all local and server-stored workspace data anytime via `DELETE /api/v1/sync` or switch to local-only mode (`syncEnabled = false`).

---

## 4. Data Model & SQLite WAL Schema

`SqliteSyncRepository` (`server/src/sqlite-repo.ts`) uses Node 22's built-in `node:sqlite` (`DatabaseSync`) with:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
```

- **`lists` table:** `(id TEXT PRIMARY KEY, owner_sync_key TEXT, invite_token TEXT, readonly_invite_token TEXT, hlc TEXT NOT NULL, payload_json TEXT NOT NULL)` with indexes `idx_lists_invite`, `idx_lists_readonly_invite`, and `idx_lists_owner`.
- **`tasks` table:** `(id TEXT PRIMARY KEY, list_id TEXT NOT NULL, hlc TEXT NOT NULL, payload_json TEXT NOT NULL)` with index `idx_tasks_list_hlc`.
- **`workspace_devices`, `workspace_memberships` & `workspace_snapshots` tables:** Enforce 2-device free slots (with reinstall replacement), restore joined shared lists on `?pair=`, and store daily gzipped 30-day workspace snapshots.
- **`entitlements` table:** `(user_key TEXT PRIMARY KEY, plan TEXT NOT NULL, expires_at_ms INTEGER, source TEXT NOT NULL, updated_at TEXT NOT NULL)` storing normalized Stripe/RevenueCat Pro states.
- **Atomic Sync Transactions, 900-ID Chunking & HLC Index Pulls:** `applyAndPullDeltas` wraps incoming list and task merges in `BEGIN IMMEDIATE ... COMMIT` (with `ROLLBACK` on error), chunks SQLite `IN (...)` queries via `chunkIds(..., 900)` across `applyAndPullDeltas`, `recordDailySnapshotInTransaction`, and `deleteWorkspace`, and uses indexed `hlc > ?` SQL queries on `lists` (`idx_lists_hlc`) and `tasks` (`idx_tasks_hlc`) so delta pulls avoid full-table JSON parsing. `validateSyncRequest` enforces the `+24h` `MAX_HLC_DRIFT_MS` client HLC drift guard, and watermark advancement (`preRequestMaxHlc` and `cleanupExpiredData`) stays strictly workspace-local.

---

## 5. HTTP API Contract

| Method & Path | Purpose | Notes |
| :--- | :--- | :--- |
| `GET /api/health` | Liveness & healthcheck | Returns `{ status: "ok", service: "plinglist-app", cloudExtensionEnabled }` |
| `POST /api/v1/sync` | Idempotent HLC delta push & pull | Validates payload schema/bounds, enforces source/target list ownership on task moves, rate-limited (240 req/min/IP), returns `403 PRO_ENTITLEMENT_REQUIRED` when `CLOUD_ENFORCE_ENTITLEMENTS=true` without active entitlement |
| `GET /api/v1/events` | Real-time SSE wakeup stream | Subscribes to 1..64 128-bit SHA-256 topic hashes (`ws` / `inv`) + optional `client` ID for self-echo suppression; streams zero task data (`event: sync` pokes + `25 s` `: ping` keepalive), `X-Accel-Buffering: no`, and 24 concurrent streams/IP cap |
| `GET` / `POST /api/v1/snapshots` | List workspace snapshots | Reads `syncKey` from `Authorization: Bearer`, `POST` JSON body `{ syncKey }`, or query param; returns 30-day compressed snapshot metadata |
| `POST /api/v1/snapshots/:id/restore` | Restore workspace snapshot | Restores a snapshot and resets all 14 `MERGEABLE_FIELDS` `fieldHlcs` entries cleanly |
| `GET /robots.txt` | Crawler policy | Returns `User-agent: *` / `Allow: /` |
| `DELETE /api/v1/sync` | GDPR workspace erasure | Deletes all lists owned by `syncKey` / `userId`, their tasks, and entitlements, returning `{ ok: true, deletedLists }` |
| `POST /api/v1/invites/:token/join` | Resolve shared list invite | Rate-limited (60 req/min/IP); returns `{ list }` or `404 INVITE_NOT_FOUND` |
| `GET /join/:token` | Browser invite entry | `302` redirect to `${PUBLIC_BASE_URL}/?join=<token>` |
| `POST /api/v1/cloud/webhooks/stripe` | Cloud billing webhook (`CLOUD_EXTENSION_ENABLED=true`) | Verifies `Stripe-Signature` HMAC-SHA256 (`t.<rawBody>`, 300 s) or required `Bearer ${CLOUD_WEBHOOK_SECRET}` via `crypto.timingSafeEqual` (fail-closed), persists Stripe `pro_yearly` / `pro_lifetime` / `free` into `entitlements` |
| `POST /api/v1/cloud/webhooks/revenuecat` | Cloud billing webhook (`CLOUD_EXTENSION_ENABLED=true`) | Verifies required `Bearer ${CLOUD_WEBHOOK_SECRET}` via `crypto.timingSafeEqual` (fail-closed), persists RevenueCat `pro_yearly` / `pro_lifetime` / `free` into `entitlements` |
| `GET /.well-known/apple-app-site-association` | Apple Universal Links manifest | Serves `applinks` for `${APPLE_TEAM_ID}.${APPLE_BUNDLE_ID}` across `/` and `/join/*` |
| `GET /.well-known/assetlinks.json` | Android App Links manifest | Serves `delegate_permission/common.handle_all_urls` for `de.goork.plinglist` with configured Google Play & upload SHA-256 fingerprints |
| `GET /` & static assets | App shell & static delivery | Sets `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy`, `Cache-Control: no-cache` on mutable entries (`.html`, `.js`, `.css`, `sw.js`, `.webmanifest`), dynamic Open Graph tags + `X-Robots-Tag: noindex, nofollow` for `?join=` / `?pair=` (keeping browser `<title>` intact), and real `404` responses |
| `OPTIONS /api/*` | CORS preflight | Returns `204` with `Access-Control-Allow-Origin: *` (`GET, POST, DELETE, OPTIONS`) |

---

## 6. Open-Core & Brand Separation

- **Public Repo (`plinglist`, AGPLv3):** Contains the complete local-first app (with `getDefaultServerUrl()` same-origin resolution, `isNativeShellOrigin()` / `getShareBaseOrigin()` for Capacitor 7 iOS, Mac Catalyst & Android `https://localhost`, `includePlugins: ["@capacitor/app", "@capacitor/local-notifications"]`, `MainActivity.java` Edge-to-Edge/DayNight `AppTheme.NoActionBar`, overflow guards, `onTrimMemory()` `webView.clearCache(false)` memory trimming & Deep-Link bridges, Android R8 full-mode shrinking `minifyEnabled true` / `shrinkResources true` / `proguard-android-optimize.txt` + `res/xml/keep.xml`, `AppDelegate.swift` brand-tinted native pickers & Deep-Link bridges, `LSHasLocalizedDisplayName` / `InfoPlist.strings` macOS bundle display name, `html.is-mac-native` typography scaling, `minmax(0, 1fr)` grid overflow hardening, `⋮⋮` drag/touch-drag handles for tasks & lists, collapsible search with 1-click task creation, unified `<select>` chevron/focus styling, Android `backButton` stepped navigation (`dialog -> drawer -> search -> My Day -> double-back exit`), `getStoreRateUrl()` & About Share/Rate/Feedback actions, Home-screen/PWA quick actions (`?action=new`, `?action=search`), `<optgroup>` folder-grouped list picker, 1-click Markdown checklist copy (`formatTasksAsMarkdownChecklist`), reminder snooze (`computeSnoozedReminderIso`), `export { initApp }` runtime DOM test coverage, Network-First `sw.js`, Service-Worker + persisted reminder notifications, `?join=`/`?pair=` live URL extraction, `plinglist://` deep links, and a 22-language lazy-loaded i18n engine via `app/src/i18n.ts` + 20 on-demand ES module chunks under `app/src/locales/` with automatic re-localization of untouched default lists & starter tasks via `localizeDefaultWorkspaceContent`, `Intl.RelativeTimeFormat`, 23 Apple `InfoPlist.strings`/`knownRegions`, and Android `xml/locales_config.xml`), core HLC engine, importers + 1-click local `plinglist-backup-v1` JSON & CSV backup export (`exportPlinglistBackupJson`, `importPlinglistBackupJson`, `exportPlinglistCsv`) with lossless idempotent re-import, CI/CD Capacitor & Tauri wrapper workflows (`.github/workflows/build-ios-macos.yml`, `.github/workflows/build-android.yml`, `.github/workflows/build-windows.yml`), and self-hosted SQLite WAL sync server. Uses a clean pure-sine Web Audio chime and no paywall enforcement by default.
- **Optional Private Cloud Overlay (`./cloud/`, gitignored):** Separates commercial billing/entitlement guards (`CloudEntitlementGuard`), optional push delivery, store metadata automation, and protected brand audio/icon assets (`TRADEMARK.md`) from the AGPLv3 open-core codebase. Release builds apply any present `./cloud/` overlay assets into `app/public/` and native wrapper resource directories before `scripts/build-app.mjs` compiles `app/dist/` and stamps `CACHE_NAME` from `package.json`.
