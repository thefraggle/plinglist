# Contributing to Plinglist

Thank you for your interest in contributing to Plinglist!

## Core Principles
- **Strict YAGNI:** Keep the app focused on fast, reliable to-do lists (no AI bloat, no Kanban boards).
- **Local-First & Offline-Safe:** All mutations must succeed locally first and merge deterministically via HLC.
- **TDD & Immutable Tests:** Write failing tests first when fixing bugs or adding features. Do not weaken assertions to pass tests.
- **22-Language i18n Parity:** Keep all 22 locales (`app/src/i18n.ts` and `app/src/locales/*.ts`) strictly in sync with 100% key and placeholder parity (enforced by `npm test`).
- **Brand Assets:** Do not submit proprietary assets or trademarked brand graphics; see [TRADEMARK.md](TRADEMARK.md).

## Running Tests

```bash
npm test
npm run typecheck
```

## Commit Style
Use Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
