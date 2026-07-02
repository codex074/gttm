# Dime Port Dashboard

**MY PORT — Investment Tracker** — a Thai-language single-page web app for tracking a personal
investment portfolio across stocks (หุ้น), funds (กองทุน), gold (ทองคำ), and cash (เงินสด) held
through Thai brokers (Dime!, FINNOMENA, Streaming), with USD/THB currency handling and
Buddhist-era (พ.ศ.) dates.

Each Google account gets its own private portfolio, synced live via Firestore. Without Firebase
configured, the app falls back to local, in-memory seed data — no backend required to try it out.

## Stack

- React 18 + TypeScript 5.6 (strict) + Vite 5
- Firebase Auth (Google Sign-In) + Firestore (per-account persistence)
- No UI/state/chart libraries — charts, the donut, and confetti are hand-rolled with inline SVG,
  `conic-gradient`, and inline `style={{}}` objects. The only external CSS is
  `src/styles/global.css`.
- Installable PWA (custom Vite plugin generates the service worker at build time; see
  `vite.config.ts`)

## Getting started

```bash
npm install
```

### Run without Firebase (local seed data only)

```bash
npm run dev
```

Sign-in and persistence are skipped automatically when no Firebase config is present — the app
loads with demo seed data (`src/data/seed.ts`) held in memory only.

### Run with Firebase (Google Sign-In + Firestore persistence)

1. Create a Firebase project with **Authentication → Google** and **Firestore** enabled.
2. Copy `.env.example` to `.env.local` and fill in the `VITE_FIREBASE_*` values from your
   Firebase project settings.
3. Deploy `firestore.rules` (or paste them into the Firebase console) so each signed-in account
   can only read/write its own `portfolios/{email}` document and `transactions` subcollection.
4. `npm run dev`

## Commands

```bash
npm run dev                  # Vite dev server
npm run build                # tsc -b && vite build
npm run preview              # preview production build
npm run lint                 # eslint . — NOTE: no eslint config file exists yet, so this currently fails
npm run import:transactions  # one-off: import public/Dime_Investment_Dashboard.xlsx into Firestore (see scripts/)
```

There is no test suite.

## Deploy

Hosting and Firestore are configured via `firebase.json` / `.firebaserc` (Firebase project id:
see `.firebaserc`). Build first, then deploy:

```bash
npm run build
firebase deploy
```

## Data model & scripts

Portfolio data lives in Firestore at `portfolios/{email}` (aggregates: holdings, cash, prices, FX,
running totals) with a `transactions` subcollection (one doc per transaction) and an `imports`
subcollection (import run metadata). `scripts/import-investment-dashboard.mjs` bulk-imports
transactions from an XLSX export; `scripts/recompute-portfolio-aggregates.mjs` replays a
portfolio's transactions through the same reducer `usePortfolioState.ts` uses to rebuild the
aggregate fields (holdings/realized/investedAll/etc.) after a bulk import. Both scripts default to
dry-run and require `--commit` to write.

## Project docs

- **`CLAUDE.md`** (identical to `AGENTS.md`) — architecture, conventions, and gotchas for AI
  coding agents (and a solid orientation doc for humans too).
- **`docs/superpowers/specs/`** — design specs for individual features (Google auth per-account,
  year/quarter filter).

## Design history

This app was originally scaffolded from a Claude Design (claude.ai/design) handoff bundle.
`chats/` and `project/*.dc.html` are the original HTML/CSS/JS design prototypes and the
conversation transcripts behind them — kept as historical reference for visual intent, not as
code to import. The React app under `src/` is the real, current implementation.
