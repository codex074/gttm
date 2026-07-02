# AGENTS.md

Guidance for AI coding agents working in this repository. `CLAUDE.md` is identical to this file.

## What this is

**Dime Port Dashboard** (`dime-port-dashboard`) — a Thai-language single-page web app for tracking a personal investment portfolio ("MY PORT — Investment Tracker"). It tracks holdings across asset classes (หุ้น/stocks, กองทุน/funds, ทองคำ/gold, เงินสด/cash) bought through Thai brokers (Dime!, FINNOMENA, Streaming), with USD/THB currency handling.

The UI is entirely in Thai. Dates use the Buddhist Era calendar (พ.ศ. = year + 543). Each Google account gets its own private portfolio persisted to **Firestore**, gated behind Google Sign-In (`src/hooks/useAuth.ts`). When Firebase isn't configured (no `VITE_FIREBASE_*` env vars), the app falls back to in-memory demo seed data with no auth gate and no persistence — see [Persistence](#persistence).

## Stack

- **React 18** + **TypeScript 5.6** (strict mode) + **Vite 5**
- **Firebase** (`firebase` package): Auth (Google Sign-In) + Firestore (per-account persistence). This is the only runtime dependency beyond `react` / `react-dom` — do not add further libraries (state managers, UI kits, date/chart libs) without a strong reason. The app deliberately hand-rolls charts (inline SVG paths), a CSS `conic-gradient` donut, and confetti.
- Styling is **inline `style={{}}` objects** on JSX. The only external CSS is `src/styles/global.css` (keyframes + `:focus`/`:active`/`:hover` pseudo-classes that inline styles can't express).
- Installable **PWA**: a custom Vite plugin (`vite.config.ts`) generates `sw.js` (cache-first service worker) at build time; `src/registerServiceWorker.ts` registers it in production only.

## Commands

```bash
npm install                  # node_modules is not committed; run this first
npm run dev                  # Vite dev server
npm run build                # tsc -b && vite build
npm run preview              # preview production build
npm run lint                 # eslint . — NOTE: no eslint config file exists yet, so this currently fails
npm run import:transactions  # one-off: bulk-import public/Dime_Investment_Dashboard.xlsx into Firestore (scripts/import-investment-dashboard.mjs)
```

There is no test suite. Copy `.env.example` to `.env.local` and fill in `VITE_FIREBASE_*` to run against real Firebase Auth/Firestore instead of the local seed fallback.

## Architecture

Data flows one direction: **auth hook → state hook → derive → presentational screens**.

- `src/hooks/useAuth.ts` — wraps Firebase Auth: exposes `user`, `authLoading`, `authError`, `signIn` (Google popup), `signOut`. If Firebase isn't configured, `auth` is `null` and this hook is inert (`authLoading` resolves `false` immediately, no user).
- `src/services/firebase.ts` — initializes the Firebase app from `VITE_FIREBASE_*` env vars; exports `auth`, `googleProvider`, `isFirebaseConfigured` (true only if apiKey/projectId/appId are all set), and Firestore doc/collection getters (`getPortfolioDoc(email)`, `getPortfolioTransactionsCollection(email)`).
- `src/services/exchangeRate.ts` — `fetchLatestUsdThb()` pulls the latest USD/THB rate from the Frankfurter API for FX auto-refresh.
- `src/hooks/usePortfolioState.ts` — the single source of truth, keyed by the signed-in account's email (`usePortfolioState(accountEmail)`). Holds the entire `PortfolioState`, syncs it to Firestore (`portfolios/{email}` doc + `transactions` subcollection, via `onSnapshot` + debounced `setDoc`) when Firebase is configured and an account is signed in, and exposes all mutators (`setTab`, `setFormField`, `save`, `setPrice`, `setYearFilter`, `refreshFx`, etc.). With no account (or Firebase unconfigured), state starts from `seedState()` and lives only in memory — nothing persists. **All business logic lives here**, especially `save()`, which applies a transaction to holdings/cash/realized-P&L and writes it to Firestore. Also owns FX auto-fetch and the toast + confetti celebration side effects.
- `src/utils/derive.ts` — `derivePortfolio(state)` is a **pure** function that turns raw state into fully formatted, view-ready data (`DerivedPortfolio`): pre-formatted strings, colors, SVG path strings, donut gradient, sorted class sections, chart ticks, year/quarter-scoped totals, etc. Also exports standalone pure helpers used outside the main derive pass: `availableYears(txs)`, `activeSymbolsIn(txs, year, quarter)`, `deriveQuarterly(txs, year, fx)`. Screens should receive ready-to-render values from here rather than computing/formatting inline. Memoized in `App.tsx` via `useMemo`.
- `src/utils/format.ts` — number/money/date formatting primitives (`f0`/`f2`/`f4`, `money`, `signedTHB`, `thDate`/`thDateTime` for Buddhist-era dates, `toTHB` for currency conversion). Reuse these; don't re-implement formatting.
- `src/data/seed.ts` — `seedState()` (demo data for the no-Firebase / not-signed-in case) and `emptyState()` (blank portfolio a freshly signed-in account starts from) plus static reference maps: `appsMeta` (broker names/icons), `clsMeta` (asset-class label/icon/color), `names` (symbol → display name), and hard-coded historical chart series (`histValue`, `histInvest`, `monthLabels`).
- `src/types.ts` — all shared TypeScript types. Add new domain types here.
- `src/App.tsx` — wires the auth hook and the state hook to screens; shows `SignInScreen` when Firebase is configured and no user is signed in, otherwise renders `Header`, `TabNav`, `YearFilterBar`, the active screen (switched on `state.tab`), plus `Confetti` and `Toast` overlays.
- `src/components/` — small presentational pieces: `Header`, `TabNav`, `YearFilterBar`, `Toast`, `Confetti`.
- `src/screens/` — one component per tab: `DashboardScreen`, `HoldingsScreen`, `AddTransactionScreen`, `HistoryScreen`, `PricesScreen`, plus `SignInScreen` (shown pre-auth, not part of the tab set). Tab screens are presentational and take `d: DerivedPortfolio` (and callbacks for the interactive ones).
- `scripts/` — standalone Node scripts (not part of the app bundle) for one-off Firestore data operations, run via `node scripts/<file>.mjs`. Default to a dry run; require `--commit` to actually write. `import-investment-dashboard.mjs` bulk-imports transactions from an XLSX export; `recompute-portfolio-aggregates.mjs` replays a portfolio's transactions through the same reducer logic as `usePortfolioState.ts`'s `save()` to rebuild aggregate fields after a bulk import.

### The five tabs (`TabId`)
`dashboard` (แดชบอร์ด) · `holdings` (พอร์ตของฉัน) · `add` (เพิ่มรายการ) · `log` (ประวัติ) · `prices` (ราคา & FX)

Above the tabs, `YearFilterBar` scopes `dashboard`/`holdings`/`log` to a year (พ.ศ.) and, once a year is picked, a quarter — backed by `state.yearFilter`/`state.quarterFilter` and consumed inside `derivePortfolio`.

## Conventions

- **Where logic goes**: mutations → `usePortfolioState`; derived/formatted values → `derive.ts`; screens stay dumb. If you find yourself formatting numbers or computing totals inside a screen, move it into `derive.ts`.
- **Currency**: holdings/cash carry a `ccy` (`'USD' | 'THB'`). Convert with `toTHB(value, ccy, fx)`; `fx` defaults to `36.5` when unset. Totals are computed in THB.
- **Thai domain strings are data.** `TxType` values (`'ซื้อ'`, `'ขาย'`, `'ปันผล'`, `'ภาษี'`, `'ฝาก'`, `'ถอน'`, `'อื่นๆ'`), tab labels, and filter keys are Thai literals used in comparisons and `switch`-like logic — keep them exact. Same for the filter sentinels: `yearFilter: 'ทั้งหมด'` means "all years" and `quarterFilter: 'ทั้งปี'` means "all quarters"; `derive.ts`'s `inScope()`/`activeSymbolsIn()` branch on these exact strings.
- **Colors** are inline hex literals (brand teal `#2BA8A2`/`#1E8C86`, gold `#FFD23F`, coral `#EF6C4A`, gain green `#27AE60`, loss red `#E74C3C`). Asset-class colors come from `clsMeta`.
- **Fonts**: `Mitr` for headings/numbers, `Noto Sans Thai` for body (loaded via `<link>` in `index.html`).
- Icons live in `public/icons/` and are referenced by `appsMeta` as absolute paths (`/icons/dime.png`).
- TypeScript strict flags are on including `noUnusedLocals` / `noUnusedParameters` — remove dead code or the build fails.

## Design source of truth

This repo was scaffolded from a Claude Design handoff bundle. `chats/` and `project/*.dc.html` are the **original HTML/CSS design prototypes and conversation transcripts** — reference material for intent and pixel-level detail, not code to import. The React app under `src/` is the real implementation. When reproducing or extending a design, match the prototype's visual output; don't copy its internal HTML structure. Feature-level design specs (auth, filters, etc.) live in `docs/superpowers/specs/`.

## Persistence

Each account's data is a Firestore doc at `portfolios/{email}` holding the **full** `PortfolioState` (including a `txs` array), written via debounced `setDoc({ ...state, ... })`, plus a `transactions` subcollection (one doc per transaction, ordered by `occurredAt`) written on every `save()`. On read, the `transactions` subcollection is the source of truth for `txs` — its `onSnapshot` listener overwrites the doc's `txs` field once it fires; the doc's own `txs` only matters as a fallback for the brief window before that subcollection snapshot arrives. `firestore.rules` restricts all reads/writes on `portfolios/{email}` and its subcollections to the signed-in user whose `request.auth.token.email` matches `{email}` — there is no shared/public document. `usePortfolioState` normalizes (`normalizePortfolioState`/`normalizeTransaction`) whatever Firestore returns, so malformed remote data degrades to a persistence-error banner rather than crashing.

**Not migrated:** `PortfolioState` shape changes aren't migrated for existing Firestore docs — `normalizePortfolioState` will reject a doc that's missing a newly-required field and surface a persistence error rather than silently coercing it. When adding a required field, give it a safe default inside `normalizePortfolioState` (the way `yearFilter`/`quarterFilter` do) instead of assuming existing docs already have it.

When Firebase isn't configured or no account is signed in, state is seeded from `seedState()`/`emptyState()` and lives only in memory for that session — closing the tab discards it.
