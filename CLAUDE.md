# CLAUDE.md

Guidance for AI coding agents working in this repository. `AGENTS.md` is identical to this file.

## What this is

**Dime Port Dashboard** (`dime-port-dashboard`) — a Thai-language single-page app for tracking a personal investment portfolio ("MY PORT — Investment Tracker") across asset classes (หุ้น/stock, กองทุน/fund, ทองคำ/gold, เงินสด/cash) bought through Thai brokers (Dime!, FINNOMENA, Streaming), with USD/THB currency handling.

The UI is entirely Thai; dates use the Buddhist Era (พ.ศ. = ค.ศ. + 543). Each account gets a private portfolio persisted to **Postgres via a self-hosted PostgREST + GoTrue stack**, behind Google Sign-In or email/password. When that stack isn't configured (no `VITE_SUPABASE_*` env vars), the app falls back to in-memory demo seed data — no auth gate, no persistence (see [Persistence](#persistence)).

**Mid-migration note:** this repo is moving off Firebase (Auth + Firestore + Hosting) onto a self-hosted Hostinger VPS stack — see `docs/superpowers/specs/2026-08-04-hostinger-vps-migration-plan.md` and `deploy/` for the target architecture. The client code below already reflects the *target* (Supabase-style) architecture, but as of this writing no backend has actually been deployed — there is currently no `VITE_SUPABASE_URL` anywhere that resolves to a real server, so only the seed-data fallback runs end-to-end today. Meanwhile the **currently live production deployment** (Firebase Hosting, built from an earlier commit) still runs the old Firebase-based code and is unaffected by any of this until Phase 9 of the migration plan explicitly decommissions it. `firebase.json`/`.firebaserc`/`firestore.rules` still describe that live deployment and are kept until then; `firebase-admin` (not `firebase`) is still a dependency because `scripts/*.mjs` still operate against that same live Firestore.

## Stack

- **React 18 + TypeScript 5.6 (strict) + Vite 5**. `@supabase/supabase-js` (talking to self-hosted PostgREST + GoTrue, not Supabase Cloud) is the only client-side runtime dependency beyond React — don't add libraries (state managers, UI kits, date/chart libs) without a strong reason. `firebase-admin` also remains a dependency, used only by `scripts/*.mjs` against the still-live Firestore (see the mid-migration note above). Charts (inline SVG), the donut (CSS `conic-gradient`), and confetti are deliberately hand-rolled.
- Styling is **inline `style={{}}` objects**; `src/styles/global.css` holds only keyframes and `:focus`/`:active`/`:hover` rules that inline styles can't express.
- Installable **PWA**: a custom plugin in `vite.config.ts` generates a cache-first `sw.js` at build time; `src/registerServiceWorker.ts` registers it in production only.

## Commands

```bash
npm install                  # run first; node_modules is not committed
npm run dev                  # Vite dev server
npm run build                # tsc -b && vite build
npm run preview              # preview production build
npm run lint                 # eslint . — currently FAILS: no eslint config file exists yet
npm run import:transactions  # currently FAILS: imports the removed `firebase` client SDK package — see scripts/ below
```

No test suite. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` to run against a real backend instead of the seed fallback — as of this writing no such backend is deployed anywhere yet, so in practice this currently has nowhere valid to point (see the mid-migration note above).

## Architecture

Data flows one direction: **auth hook → state hook → derive → presentational screens**.

- `src/hooks/useAuth.ts` — wraps Supabase Auth (self-hosted GoTrue): `user` (a local `AuthUser` shape, not the raw Supabase `User`), `authLoading`, `authError`, `awaitingEmailConfirmation`, `signInWithGoogle` (OAuth redirect, not a popup), `signUpWithEmail` / `signInWithEmail`, `signOut`, `dismissEmailConfirmation`. Inert when Supabase isn't configured.
- `src/services/supabase.ts` — initializes the Supabase client from `VITE_SUPABASE_*`; exports `supabase`, `isSupabaseConfigured`, and the row↔app-model mappers (`portfolioRowFromState`/`portfolioFieldsFromRow`, `transactionRowFromTx`/`transactionFromRow`) that translate between PostgREST's snake_case columns and the app's camelCase fields. Shape *validation* is a separate job, done by normalizers inside `usePortfolioState.ts` that run on these mappers' output.
- `src/services/exchangeRate.ts` — `fetchLatestUsdThb()` (Frankfurter API) for FX auto-refresh.
- `src/hooks/usePortfolioState.ts` — **single source of truth**, keyed by account email (`usePortfolioState(accountEmail)`). Holds the entire `PortfolioState` and exposes all mutators: `save()` (add a transaction), `updateTransaction()` / `deleteTransaction()` (edit/remove one, used by the History tab), `setTab`, `setFormField`, `setPrice`, `setYearFilter`, `refreshFx`, etc. Syncs `fx`/`prices`/`priceHistory` to the `portfolios` table via fetch-on-mount + refetch-on-`window focus` (no live listener — PostgREST has no Firestore-style `onSnapshot`) plus a 400ms-debounced upsert; `txs` go through their own immediate insert/update/delete against the `transactions` table. Two in-flight-tracking refs (`loadInFlight`, `txMutationInFlight`) exist specifically to stop a refetch from racing a still-in-flight write and clobbering local state with a stale snapshot — see [Persistence](#persistence). Form validation, sync/normalization, FX auto-fetch, and toast/confetti side effects live here — the portfolio math itself is delegated to `utils/transactions.ts`.
- `src/utils/transactions.ts` — **pure transaction-replay engine**. `recomputePortfolio(state, txs)` / `deriveAggregatesFromTransactions(txs, fx, prices)` rebuild holdings, cash, realized P&L, and invested totals by replaying the full transaction list in chronological order (`transactionSortKey`); `resolveSell()` matches a sell against a position. Every mutation (add/edit/delete, and every load/refetch from the `transactions` table) triggers a full replay — never patch aggregate fields by hand. Aggregates are never persisted (see [Persistence](#persistence)) — this is the only place they're computed.
- `src/utils/derive.ts` — `derivePortfolio(state)` is **pure**: turns raw state into view-ready `DerivedPortfolio` (pre-formatted strings, colors, SVG paths, donut gradient, year/quarter-scoped totals, fee totals). Standalone helpers: `availableYears`, `activeSymbolsIn`, `deriveQuarterly`. Memoized in `App.tsx`. Screens render values from here instead of computing/formatting inline.
- `src/utils/format.ts` — formatting primitives (`f0`/`f2`/`f4`, `money`, `signedTHB`, `thDate`/`thDateTime` for Buddhist-era dates, `toTHB`). Reuse these; don't re-implement formatting.
- `src/data/seed.ts` — `seedState()` (demo data), `emptyState()` (blank portfolio for a new account), plus reference maps `appsMeta` (brokers), `clsMeta` (asset classes), `names` (symbol → display name), and hard-coded historical chart series.
- `src/types.ts` — all shared TypeScript types. Add new domain types here.
- `src/App.tsx` — wires auth + state to screens; shows `SignInScreen` when Supabase is configured and nobody is signed in.
- `src/components/` — `Header`, `TabNav`, `YearFilterBar`, `Toast`, `Confetti`, `SymbolLogo` (ticker logo with text fallback), `EditTransactionDialog` (edit/delete dialog opened from History).
- `src/screens/` — one component per tab (`DashboardScreen`, `HoldingsScreen`, `AddTransactionScreen`, `HistoryScreen`, `PricesScreen`) plus pre-auth `SignInScreen` (Google button + email/password form + "check your email" confirmation state). Tab screens are presentational: they take `d: DerivedPortfolio` and callbacks.
- `scripts/` — standalone Node scripts targeting the live Firestore (see the mid-migration note above), `node scripts/<file>.mjs`, dry-run by default / `--commit` to write. Three of the four use `firebase-admin` (still a dependency) and still run: `import-fund-transactions.mjs` (one-off XLSX bulk-import, job already done), `recompute-portfolio-aggregates.mjs` (rebuilds aggregates after an import by mirroring the replay logic in `src/utils/transactions.ts` — note this has no Postgres equivalent, since Postgres never stores those aggregate columns at all, see [Persistence](#persistence)), and `fix-price-history-splits.mjs` (a targeted one-off fix for specific corrupted historical prices on one account; per the migration plan it must run, if still needed, before that account's data is ever exported to Postgres, not after). **`import-investment-dashboard.mjs` currently does not run** — it imports the `firebase` client SDK package, which was removed when the app's auth/data layer moved to Supabase; it also predates per-account Google Sign-In and still reads a `VITE_FIREBASE_PORTFOLIO_ID` env var that an earlier design spec already removed from `.env.example`. Its import job is done and nothing currently depends on it running again; treat it as historical reference, not a working script.

### Tabs & year filter

Five tabs (`TabId`): `dashboard` (แดชบอร์ด) · `holdings` (พอร์ตของฉัน) · `add` (เพิ่มรายการ) · `log` (ประวัติ) · `prices` (ราคา & FX). Above them, `YearFilterBar` scopes dashboard/holdings/log to a year (พ.ศ.) and then a quarter — backed by `state.yearFilter`/`state.quarterFilter`, consumed inside `derivePortfolio`.

## Conventions

- **Where logic goes**: mutations → `usePortfolioState`; portfolio math → `utils/transactions.ts`; derived/formatted values → `derive.ts`; screens stay dumb.
- **Currency**: holdings/cash carry `ccy` (`'USD' | 'THB'`). Convert with `toTHB(value, ccy, fx)`; `fx` defaults to `36.5` when unset. Totals are computed in THB.
- **Fees**: trades carry a `fee` (commission + VAT, in the trade's currency). On a buy, the entered `amount` already includes the fee (shares = (amount − fee) / price); on a sell, `amount` is net proceeds and realized P&L already nets the fee out.
- **Thai domain strings are data.** `TxType` values (`'ซื้อ'`, `'ขาย'`, `'ปันผล'`, `'ภาษี'`, `'ฝาก'`, `'ถอน'`, `'อื่นๆ'`), tab labels, and the filter sentinels (`yearFilter: 'ทั้งหมด'` = all years, `quarterFilter: 'ทั้งปี'` = all quarters) are exact literals used in comparisons and switch-like logic — keep them exact.
- **Colors** are inline hex literals (brand teal `#2BA8A2`/`#1E8C86`, gold `#FFD23F`, coral `#EF6C4A`, gain green `#27AE60`, loss red `#E74C3C`); asset-class colors come from `clsMeta`. **Fonts**: `Mitr` for headings/numbers, `Noto Sans Thai` for body. Icons live in `public/icons/`, referenced by `appsMeta` as absolute paths (`/icons/dime.png`).
- TypeScript strict flags include `noUnusedLocals`/`noUnusedParameters` — remove dead code or the build fails.

## Design source of truth

`chats/` and `project/*.dc.html` are the original Claude Design prototypes and transcripts — reference material for visual intent and pixel detail, not code to import. The React app under `src/` is the real implementation; match the prototype's visual output, don't copy its HTML structure. Feature-level design specs live in `docs/superpowers/specs/`.

## Persistence

Each account has one row in the `portfolios` table (PK `email`, columns `fx`/`prices`/`price_history` only) and any number of rows in `transactions` (FK `email` → `portfolios.email`), reached via PostgREST from `src/services/supabase.ts`. Row-level security scopes both tables to `email = auth.jwt() ->> 'email'` — see `deploy/schema/zzz-portfolios-transactions.sql`. Schema and RLS are the source of truth for what's actually persisted; keep this doc in sync if that file changes.

**Deliberately not persisted, by design:** `holdings`, `cash`, `closed`, `realized`, `divClosed`, `investedAll` are never written anywhere — `deriveAggregatesFromTransactions()` fully re-derives all of them from `transactions` on every load, so there's nothing for the server to store or for a doc-vs-subcollection lag to exist between (the Firestore-era version of this file used to warn about exactly that lag; it's structurally impossible now). `tab`/`filter`/`yearFilter`/`quarterFilter`/`form` are UI-only and also never persisted — unlike the Firestore version, which wrote them incidentally as part of the same full-document write, they now reset to defaults every session. This was a deliberate simplification, not an oversight.

**No live listener:** PostgREST has no Firestore-style `onSnapshot`. `usePortfolioState.ts`'s `loadPortfolio()` fetches both tables on mount and again on every `window focus` event, then merges the result into local state. Two races this creates, and how they're handled — read this before touching the load/write effects:
- A refetch landing mid-edit (before the 400ms debounced `fx`/`prices`/`priceHistory` write has fired) must not stomp the in-progress edit — guarded by comparing the local fingerprint against `remoteStateFingerprint.current` (only meaningful once `portfolioReady.current` is true, i.e. not on the very first load).
- A refetch racing one of `save()`/`updateTransaction()`/`deleteTransaction()`'s fire-and-forget writes to `transactions` could return a snapshot that doesn't include the just-written row yet, making it appear to vanish/revert — guarded by `txMutationInFlight.current` (incremented around each write, checked before applying a refetch's `transactions`).
- `loadInFlight.current` additionally prevents two overlapping `loadPortfolio()` calls (e.g. rapid focus events) from racing each other's ref writes.

A brand-new account's first load finds no `portfolios` row; `loadPortfolio()` `upsert`s one (not `insert` — two tabs both hitting "no row yet" on the same new account must not unique-violation each other) before anything can insert a `transactions` row that FKs to it. `save()`/`updateTransaction()`/`deleteTransaction()` are all gated on `portfolioReady.current` for this reason — a write attempted before that bootstrap lands is skipped with a clear persistence-error message rather than firing a doomed insert.

**No migrations:** `normalizePortfolioFields`/`normalizeTransaction` (in `usePortfolioState.ts`) sanitize whatever PostgREST returns — malformed data degrades to a persistence-error banner rather than crashing, and a row missing a required field is rejected. When adding a required field, give it a safe default inside the normalizer instead of assuming existing rows have it — same principle as the Firestore-era version of this file, just re-aimed at Postgres rows.

Without Supabase configured or a signed-in account, state comes from `seedState()`/`emptyState()` and lives only in memory for that session — closing the tab discards it.
