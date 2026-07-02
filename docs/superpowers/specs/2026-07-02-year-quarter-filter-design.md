# Year / Quarter Filter — Design

Date: 2026-07-02

## Problem

The user wants to filter the app's data by year (e.g. ปี 2569) and see quarterly
investment growth within that year. Today there is no way to scope any screen to
a specific period — History shows all transactions ever, Holdings always shows
the live snapshot, and Dashboard totals are lifetime cumulative figures.

## Constraints discovered in the existing codebase

- `Transaction.dt` stores only a pre-formatted Thai display string
  (`"2 ก.ค. 69 · 10:15"`), produced once at save time via `thDate()`. The
  underlying ISO date is discarded, so there is currently no reliable way to
  group transactions by year/quarter.
- There is no historical portfolio-valuation data. `src/data/seed.ts`'s
  `histValue` / `histInvest` / `monthLabels` arrays are static, hand-authored
  demo data for the existing line chart — not derived from real transactions,
  and not extensible to arbitrary past years.
- Holdings (`HoldingsScreen`) always reflects the *current* snapshot
  (shares/avg/price) — there's no per-date snapshot of what was held when.

These constraints were resolved with the user as follows:

1. **"Quarterly growth"** is measured as **net investment cash flow per quarter**
   (buys, sells, dividends, tax, deposits/withdrawals — the same signed `cash`
   figure already computed per transaction), not as portfolio valuation growth,
   since no historical valuation data exists.
2. **Holdings filtered by year** means: show only holdings that had at least one
   transaction within the selected year/quarter, still displaying their
   *current* price/value/P&L (not a historical valuation).
3. The filter applies to three tabs: History (log), Dashboard, and Holdings.
   The Add-transaction and Prices tabs are unaffected.

## Data model changes

### `Transaction` (src/types.ts)

Add a raw ISO date field alongside the existing display string:

```ts
export interface Transaction {
  no: number;
  dt: string;       // unchanged: pre-formatted Thai display string
  dtISO: string;     // NEW: raw "yyyy-mm-dd" date, used for filtering/grouping
  type: TxType;
  sym: string;
  amount: number;
  price: number;
  shares: number;
  cash: number;
  ccy: Currency;
  note: string;
}
```

### `PortfolioState` (src/types.ts)

Add two new persisted filter fields, following the existing `filter` (tx-type
filter) convention:

```ts
export interface PortfolioState {
  // ...existing fields...
  yearFilter: string;     // NEW: 'ทั้งหมด' | a Buddhist-era year string e.g. '2569'
  quarterFilter: string;  // NEW: 'ทั้งปี' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
}
```

### `usePortfolioState.ts`

- `save()`: build `tx` with both `dt: thDate(F.date, F.time)` and
  `dtISO: F.date`.
- Add `setYearFilter(year: string)` and `setQuarterFilter(q: string)` mutators,
  mirroring the existing `setFilter`. Selecting a new year resets
  `quarterFilter` back to `'ทั้งปี'`.

### `seed.ts`

- `makeTx()` gains an ISO-date parameter (or derives it from the existing
  Thai-formatted date at seed-authoring time) so seed transactions carry real
  `dtISO` values.
- Backdate a handful of existing seed transactions into 2568 (2025) so the
  year filter has more than one year to demonstrate. No new transactions need
  to be invented — a few of the existing ones move earlier.
- `seedState()` initializes `yearFilter: 'ทั้งหมด'`, `quarterFilter: 'ทั้งปี'`.

### Storage key version bump

Per the CLAUDE.md persistence gotcha, bump `STORAGE_KEY` in
`usePortfolioState.ts` from `dime-port-dashboard-v2` to `dime-port-dashboard-v3`,
since `Transaction` and `PortfolioState` both change shape. Existing users
fall back to the (updated) seed data, which is the documented, expected
behavior for a breaking shape change.

## Derived data changes (src/utils/derive.ts)

- `TxRowView` gains `beYear: number` and `quarter: 1 | 2 | 3 | 4`, computed
  from `dtISO` (quarter 1 = months 1–3, etc.).
- New pure helper `availableYears(txs: Transaction[]): string[]` — distinct
  Buddhist-era years present in the tx log, sorted descending. Used to
  populate the year filter pills.
- New pure helper `activeSymbolsIn(txs: Transaction[], year: string, quarter: string): Set<string> | null` —
  returns `null` when `year === 'ทั้งหมด'` (meaning "no filtering"), otherwise
  the set of `sym` values with a matching transaction in that year/quarter.
- New pure helper `deriveQuarterly(txs: Transaction[], year: string, fx: number): QuarterBar[]` —
  for a specific year, groups transactions into Q1–Q4 and sums signed cash
  flow (converted to THB), returning ready-to-render bars: `{ label, netF,
  netColor, widthPct, buyF, sellF, divF }`.
- `derivePortfolio(state)` takes the new filters into account:
  - `txRows` are pre-filtered by `yearFilter`/`quarterFilter` (year/quarter is
    a "scope" filter applied before History's existing tx-type filter).
  - When `activeSymbolsIn(...)` is non-null, `classSections[].rows` are
    filtered to matching symbols, and each section's aggregate fields
    (`count`, `valF`, `pctF`, `plF`, `plPctF`) are recomputed from just the
    filtered rows, so the numbers stay internally consistent with what's
    shown. The bottom Holdings summary strip (`totalTHB`, `totalCostF`, `plF`,
    `cashTotalF`) is likewise recomputed from the filtered rows (cash rows
    stay unfiltered — they have no `sym`/transaction link).
  - Two new scoped totals are added to `DerivedPortfolio`:
    `investedScopedF` (sum of buys within the filtered scope) and
    `realizedScopedF` (dividends + realized sale P&L within the filtered
    scope). When `yearFilter === 'ทั้งหมด'` these equal the existing
    lifetime `investedAllF`/`realizedTotalF`.
  - `quarterly: QuarterBar[]` is added, populated only when a specific year is
    selected (empty array otherwise).

## UI changes

### Shared filter bar (new, rendered in `App.tsx`)

A new small component, `YearFilterBar`, rendered below `TabNav` and above
`<main>`, visible only when `state.tab` is `'dashboard' | 'holdings' | 'log'`:

- Row 1: pill buttons — "ทั้งหมด" + each year from `availableYears(state.txs)`,
  newest first. Same pill visual style already used by `HistoryScreen`'s
  type-filter row (reuse that styling, not a new visual language).
- Row 2 (only rendered when a specific year is active): "ทั้งปี" · Q1 · Q2 ·
  Q3 · Q4 pills for `quarterFilter`.

### History (`HistoryScreen.tsx`)

No structural change. `d.txRows` arrives already scoped to the selected
year/quarter; the existing tx-type filter (`FILTER_KEYS`) continues to filter
on top of that, unchanged.

### Holdings (`HoldingsScreen.tsx`)

No structural change — it already renders whatever `d.classSections` /
`d.cashRows` / summary totals it's given. Since filtering + recomputation
happens in `derive.ts`, this screen needs no new logic, only receives
already-scoped data.

### Dashboard (`DashboardScreen.tsx`)

- Top 2 cards (มูลค่าพอร์ตรวมทุกสินทรัพย์, กำไร/ขาดทุนยังไม่รับรู้) —
  unchanged, always show the live current snapshot.
- Bottom 2 cards swap their bound values/labels based on `state.yearFilter`:
  - "เงินลงทุนสะสมทั้งหมด" → "เงินลงทุนในปีนี้" bound to `d.investedScopedF`
    when a year is selected.
  - "รายได้รับรู้แล้ว (ปันผล+ขาย)" → "รายได้ในปีนี้" bound to
    `d.realizedScopedF` when a year is selected.
- Existing line chart: unchanged, untouched.
- New card below the line chart: "📊 การเติบโตรายไตรมาส" — a simple bar row
  (reusing the same bar-list visual pattern as the existing
  "กำไร/ขาดทุนรายตัว" panel) rendering `d.quarterly`, one bar per quarter,
  colored green/red by sign, with the quarter's net cash flow labeled. When
  `state.yearFilter === 'ทั้งหมด'`, this card shows a prompt instead:
  "เลือกปีเพื่อดูการเติบโตรายไตรมาส".

## Testing

There is no test suite in this repo (per CLAUDE.md). Verification is manual:
run `npm run dev`, exercise the filter bar on all three affected tabs, add a
new transaction and confirm it's correctly bucketed into its year/quarter,
and confirm `npm run build` (`tsc -b && vite build`) passes with the new
fields wired through strict TypeScript.

## Out of scope

- Historical portfolio valuation / a "what was my portfolio worth on date X"
  feature — would require snapshotting, which doesn't exist today and wasn't
  requested.
- Changing or extending the existing static demo line chart data.
- A quarter filter that applies without a year also selected (quarters only
  make sense within a chosen year).
