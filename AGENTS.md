# AGENTS.md

Guidance for AI coding agents working in this repository. `CLAUDE.md` is identical to this file.

## What this is

**Dime Port Dashboard** (`dime-port-dashboard`) — a Thai-language single-page app for tracking a personal investment portfolio ("MY PORT — Investment Tracker") across asset classes (หุ้น/stock, กองทุน/fund, ทองคำ/gold, เงินสด/cash) bought through Thai brokers (Dime!, FINNOMENA, Streaming), with USD/THB currency handling.

The UI is entirely Thai; dates use the Buddhist Era (พ.ศ. = ค.ศ. + 543). Each Google account gets a private portfolio persisted to **Firestore** behind Google Sign-In. When Firebase isn't configured (no `VITE_FIREBASE_*` env vars), the app falls back to in-memory demo seed data — no auth gate, no persistence (see [Persistence](#persistence)).

## Stack

- **React 18 + TypeScript 5.6 (strict) + Vite 5**. `firebase` (Auth + Firestore) is the only runtime dependency beyond React — don't add libraries (state managers, UI kits, date/chart libs) without a strong reason. Charts (inline SVG), the donut (CSS `conic-gradient`), and confetti are deliberately hand-rolled.
- Styling is **inline `style={{}}` objects**; `src/styles/global.css` holds only keyframes and `:focus`/`:active`/`:hover` rules that inline styles can't express.
- Installable **PWA**: a custom plugin in `vite.config.ts` generates a cache-first `sw.js` at build time; `src/registerServiceWorker.ts` registers it in production only.

## Commands

```bash
npm install                  # run first; node_modules is not committed
npm run dev                  # Vite dev server
npm run build                # tsc -b && vite build
npm run preview              # preview production build
npm run lint                 # eslint . — currently FAILS: no eslint config file exists yet
npm run import:transactions  # one-off bulk import of public/Dime_Investment_Dashboard.xlsx into Firestore
```

No test suite. Copy `.env.example` to `.env.local` and fill in `VITE_FIREBASE_*` to run against real Firebase instead of the seed fallback.

## Architecture

Data flows one direction: **auth hook → state hook → derive → presentational screens**.

- `src/hooks/useAuth.ts` — wraps Firebase Auth: `user`, `authLoading`, `authError`, `signIn` (Google popup), `signOut`. Inert when Firebase isn't configured.
- `src/services/firebase.ts` — initializes Firebase from `VITE_FIREBASE_*`; exports `auth`, `googleProvider`, `isFirebaseConfigured`, and Firestore getters `getPortfolioDoc(email)` / `getPortfolioTransactionsCollection(email)`.
- `src/services/exchangeRate.ts` — `fetchLatestUsdThb()` (Frankfurter API) for FX auto-refresh.
- `src/hooks/usePortfolioState.ts` — **single source of truth**, keyed by account email (`usePortfolioState(accountEmail)`). Holds the entire `PortfolioState`, syncs it to Firestore (`onSnapshot` + debounced `setDoc`), and exposes all mutators: `save()` (add a transaction), `updateTransaction()` / `deleteTransaction()` (edit/remove one, used by the History tab), `setTab`, `setFormField`, `setPrice`, `setYearFilter`, `refreshFx`, etc. Form validation, Firestore sync/normalization, FX auto-fetch, and toast/confetti side effects live here — the portfolio math itself is delegated to `utils/transactions.ts`.
- `src/utils/transactions.ts` — **pure transaction-replay engine**. `recomputePortfolio(state, txs)` / `deriveAggregatesFromTransactions(txs, fx, prices)` rebuild holdings, cash, realized P&L, and invested totals by replaying the full transaction list in chronological order (`transactionSortKey`); `resolveSell()` matches a sell against a position. Every mutation (add/edit/delete, and incoming Firestore snapshots) triggers a full replay — never patch aggregate fields by hand.
- `src/utils/derive.ts` — `derivePortfolio(state)` is **pure**: turns raw state into view-ready `DerivedPortfolio` (pre-formatted strings, colors, SVG paths, donut gradient, year/quarter-scoped totals, fee totals). Standalone helpers: `availableYears`, `activeSymbolsIn`, `deriveQuarterly`. Memoized in `App.tsx`. Screens render values from here instead of computing/formatting inline.
- `src/utils/format.ts` — formatting primitives (`f0`/`f2`/`f4`, `money`, `signedTHB`, `thDate`/`thDateTime` for Buddhist-era dates, `toTHB`). Reuse these; don't re-implement formatting.
- `src/data/seed.ts` — `seedState()` (demo data), `emptyState()` (blank portfolio for a new account), plus reference maps `appsMeta` (brokers), `clsMeta` (asset classes), `names` (symbol → display name), and hard-coded historical chart series.
- `src/types.ts` — all shared TypeScript types. Add new domain types here.
- `src/App.tsx` — wires auth + state to screens; shows `SignInScreen` when Firebase is configured and nobody is signed in.
- `src/components/` — `Header`, `TabNav`, `YearFilterBar`, `Toast`, `Confetti`, `SymbolLogo` (ticker logo with text fallback), `EditTransactionDialog` (edit/delete dialog opened from History).
- `src/screens/` — one component per tab (`DashboardScreen`, `HoldingsScreen`, `AddTransactionScreen`, `HistoryScreen`, `PricesScreen`) plus pre-auth `SignInScreen`. Tab screens are presentational: they take `d: DerivedPortfolio` and callbacks.
- `scripts/` — standalone Node scripts for one-off Firestore operations (`node scripts/<file>.mjs`; dry-run by default, `--commit` to write). `import-investment-dashboard.mjs` bulk-imports an XLSX export; `recompute-portfolio-aggregates.mjs` rebuilds aggregates after an import by mirroring the replay logic in `src/utils/transactions.ts`.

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

Each account is one Firestore doc at `portfolios/{email}` holding the full `PortfolioState` (written via debounced `setDoc`), plus a `transactions` subcollection (one doc per transaction, ordered by `occurredAt`). On read, the subcollection is the source of truth for `txs` — once its `onSnapshot` fires, it overwrites the doc's `txs` and aggregates are rebuilt from it via `deriveAggregatesFromTransactions`; the doc's own `txs` only covers the brief window before that. `firestore.rules` restricts all access on `portfolios/{email}` to the signed-in user whose `request.auth.token.email` matches `{email}`.

**No migrations:** `normalizePortfolioState`/`normalizeTransaction` sanitize whatever Firestore returns — malformed data degrades to a persistence-error banner rather than crashing, and a doc missing a newly-required field is rejected. When adding a required field, give it a safe default inside the normalizer (the way `yearFilter`/`quarterFilter`/`fee` do) instead of assuming existing docs have it.

Without Firebase or a signed-in account, state comes from `seedState()`/`emptyState()` and lives only in memory for that session — closing the tab discards it.
