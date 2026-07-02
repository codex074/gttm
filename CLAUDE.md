# CLAUDE.md

Guidance for AI coding agents working in this repository. `AGENTS.md` is identical to this file.

## What this is

**Dime Port Dashboard** (`dime-port-dashboard`) — a Thai-language single-page web app for tracking a personal investment portfolio ("MY PORT — Investment Tracker"). It tracks holdings across asset classes (หุ้น/stocks, กองทุน/funds, ทองคำ/gold, เงินสด/cash) bought through Thai brokers (Dime!, FINNOMENA, Streaming), with USD/THB currency handling.

The UI is entirely in Thai. Dates use the Buddhist Era calendar (พ.ศ. = year + 543). All persistence is client-side (`localStorage`); there is no backend.

## Stack

- **React 18** + **TypeScript 5.6** (strict mode) + **Vite 5**
- **No runtime dependencies** beyond `react` / `react-dom`. Do not add libraries (state managers, UI kits, date/chart libs) without a strong reason — the app deliberately hand-rolls charts (inline SVG paths), a CSS `conic-gradient` donut, and confetti.
- Styling is **inline `style={{}}` objects** on JSX. The only external CSS is `src/styles/global.css` (keyframes + `:focus`/`:active`/`:hover` pseudo-classes that inline styles can't express).

## Commands

```bash
npm install        # node_modules is not committed; run this first
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build
npm run preview    # preview production build
npm run lint       # eslint . — NOTE: no eslint config file exists yet, so this currently fails
```

There is no test suite.

## Architecture

Data flows one direction: **state hook → derive → presentational screens**.

- `src/hooks/usePortfolioState.ts` — the single source of truth. Holds the entire `PortfolioState`, persists it to `localStorage` (key `dime-port-dashboard-v2`) on every change, and exposes all mutators (`setTab`, `setFormField`, `save`, `setPrice`, etc.). **All business logic lives here**, especially `save()`, which applies a transaction to holdings/cash/realized-P&L. Also owns the toast + confetti celebration side effects.
- `src/utils/derive.ts` — `derivePortfolio(state)` is a **pure** function that turns raw state into fully formatted, view-ready data (`DerivedPortfolio`): pre-formatted strings, colors, SVG path strings, donut gradient, sorted class sections, chart ticks, etc. Screens should receive ready-to-render values from here rather than computing/formatting inline. Memoized in `App.tsx` via `useMemo`.
- `src/utils/format.ts` — number/money/date formatting primitives (`f0`/`f2`/`f4`, `money`, `signedTHB`, `thDate` for Buddhist-era dates, `toTHB` for currency conversion). Reuse these; don't re-implement formatting.
- `src/data/seed.ts` — initial demo state (`seedState()`) plus static reference maps: `appsMeta` (broker names/icons), `clsMeta` (asset-class label/icon/color), `names` (symbol → display name), and hard-coded historical chart series (`histValue`, `histInvest`, `monthLabels`).
- `src/types.ts` — all shared TypeScript types. Add new domain types here.
- `src/App.tsx` — wires the hook to screens; renders `Header`, `TabNav`, the active screen (switched on `state.tab`), plus `Confetti` and `Toast` overlays.
- `src/components/` — small presentational pieces: `Header`, `TabNav`, `Toast`, `Confetti`.
- `src/screens/` — one component per tab: `DashboardScreen`, `HoldingsScreen`, `AddTransactionScreen`, `HistoryScreen`, `PricesScreen`. These are presentational and take `d: DerivedPortfolio` (and callbacks for the interactive ones).

### The five tabs (`TabId`)
`dashboard` (แดชบอร์ด) · `holdings` (พอร์ตของฉัน) · `add` (เพิ่มรายการ) · `log` (ประวัติ) · `prices` (ราคา & FX)

## Conventions

- **Where logic goes**: mutations → `usePortfolioState`; derived/formatted values → `derive.ts`; screens stay dumb. If you find yourself formatting numbers or computing totals inside a screen, move it into `derive.ts`.
- **Currency**: holdings/cash carry a `ccy` (`'USD' | 'THB'`). Convert with `toTHB(value, ccy, fx)`; `fx` defaults to `36.5` when unset. Totals are computed in THB.
- **Thai domain strings are data.** `TxType` values (`'ซื้อ'`, `'ขาย'`, `'ปันผล'`, `'ภาษี'`, `'ฝาก'`, `'ถอน'`, `'อื่นๆ'`), tab labels, and filter keys are Thai literals used in comparisons and `switch`-like logic — keep them exact.
- **Colors** are inline hex literals (brand teal `#2BA8A2`/`#1E8C86`, gold `#FFD23F`, coral `#EF6C4A`, gain green `#27AE60`, loss red `#E74C3C`). Asset-class colors come from `clsMeta`.
- **Fonts**: `Mitr` for headings/numbers, `Noto Sans Thai` for body (loaded via `<link>` in `index.html`).
- Icons live in `public/icons/` and are referenced by `appsMeta` as absolute paths (`/icons/dime.png`).
- TypeScript strict flags are on including `noUnusedLocals` / `noUnusedParameters` — remove dead code or the build fails.

## Design source of truth

This repo was scaffolded from a Claude Design handoff bundle. `README.md`, `chats/`, and `project/*.dc.html` are the **original HTML/CSS design prototypes and conversation transcripts** — reference material for intent and pixel-level detail, not code to import. The React app under `src/` is the real implementation. When reproducing or extending a design, match the prototype's visual output; don't copy its internal HTML structure.

## Persistence gotcha

State shape changes are **not** migrated. If you change `PortfolioState`, users with existing `localStorage` under `dime-port-dashboard-v2` will load stale data (or fall back to seed only if JSON parsing throws). Bump the `STORAGE_KEY` version suffix when making breaking shape changes.
