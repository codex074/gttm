# Import fund transaction history, track annual tax-saving fund contributions

## Problem

`public/Dime_Fund_Transactions.xlsx` holds fund trade history exported as
Dime app screenshots, across two sheets: **"CO(dex)toTheMoon"** (ordinary
funds) and **"Tax Saving Fund"** (SSF/ThaiESG funds, which carry an annual
personal-income-tax deduction limit in Thailand). None of this is in
Firestore yet. The user also wants a running total of money put into
tax-saving funds per year, to track headroom against that limit.

## Scope

- One-off bulk import of both sheets (94 transactions total: 74 regular +
  20 tax-saving) into `portfolios/trd.a.titans@gmail.com/transactions`.
- A new Dashboard stat card showing cumulative tax-saving fund purchases,
  scoped to the existing year/quarter filter.
- No schema change, no form change — see "Tag model" below for why.

## Source data

Both sheets share one column layout (row 4 = header, data starts row 5):

| Col | Meaning | Notes |
|---|---|---|
| A | ลำดับ (sequence) | used as `no`, and as a sort tie-breaker |
| B | วันที่ | Excel date serial, Bangkok wall-clock (same decoding as the existing importer) |
| C | ประเภทรายการ | `ซื้อ` / `ขาย` / `ปันผล` / `สับเปลี่ยน (ออก)` / `สับเปลี่ยน (เข้า)` |
| D | ชื่อกองทุน | fund ticker → `sym` |
| E | จำนวนเงิน (บาท) | → `amount` |
| F | จำนวนหน่วย | → `shares` |
| G | ราคาต่อหน่วย (บาท) | → `price` |
| H | หมายเหตุ | → `note` |

No fee or cash-flow column (unlike the stock workbook) — every imported row
gets `fee: 0`, `cash: 0`. Every row is `cls: 'fund'`, `ccy: 'THB'`.

**Switch handling**: sheet 1 has one switch pair (row 13/14, 2021-06-14):
`สับเปลี่ยน (ออก)` of `K-EUSMALL` and `สับเปลี่ยน (เข้า)` into
`K-CHANGE-A(A)`, same THB amount both legs. These aren't valid `TxType`
literals, so the importer maps them to `ขาย` / `ซื้อ` respectively —
economically a switch is a sell-then-buy at NAV. The original Thai note
(e.g. "สับเปลี่ยนไป K-CHANGE-A(A)") is preserved as-is so History stays
legible about what happened. Sheet 2 has no switches.

## Document ID collision — the reason for a new ID scheme

The existing importer (`import-investment-dashboard.mjs`) IDs each
transaction document as bare `YYYYMMDD-NNN` (date + per-date sequence,
scoped only to the sheet being imported in that run). Checked both
workbooks' date ranges:

- Existing stock import (`Dime_Investment_Dashboard.xlsx`): 2024-04-22 → 2026-07-01
- This fund workbook: 2021-03-10 → 2026-05-07

**These overlap.** If a fund transaction and an already-imported stock
transaction land on the same calendar date, both importers would
independently compute the same `YYYYMMDD-001`-style ID, and the fund
import's `batch.set()` would silently overwrite the stock transaction (or
vice versa on a re-run).

Fix: the fund importer uses a distinct ID prefix, `fund-YYYYMMDD-NNN`,
making collision with the existing (or any future) bare-`YYYYMMDD-NNN`
importer structurally impossible, while still being deterministic
(re-running the script produces the same IDs, so it stays idempotent).

## Tag model: per-symbol, not per-transaction

Whether a fund is tax-saving is a property of the **ticker**, not the
individual trade — `K-USA-SSF` is always an SSF-class fund, never
sometimes-regular. This means classification can live as a static lookup
in `seed.ts` instead of a stored field on every transaction:

- **No `Transaction`/`TxForm` schema change.**
- **No form checkbox, no edit-dialog toggle** — future DCA buys into these
  same tickers are automatically counted with zero chance of forgetting to
  tag one.
- Decouples the import from the feature: the import just writes plain
  `cls: 'fund'` transactions; the classification set is a separate,
  independently-editable list.

Trade-off (accepted): a brand-new tax-saving fund ticker isn't counted
until someone adds it to the set — a rare, cheap manual edit for a
solo-user app.

**Known limitation**: the derived total counts every `ซื้อ`-typed
transaction on a listed symbol, including a future switch-*in* (which this
importer also maps to `ซื้อ`). A switch-in isn't new contributed cash, so
it would slightly overstate the annual total in that specific future
scenario. Not fixed here — no switch has ever targeted a tax-saving fund in
the historical data, and distinguishing "switch" from "fresh buy" cheaply
would require a schema change this spec deliberately avoids. Flagged for
whoever hits it.

## Where it changes

- **New file `scripts/import-fund-transactions.mjs`** — modeled on
  `import-investment-dashboard.mjs`'s zero-dependency approach (raw XLSX
  XML via `unzip`, no `xlsx` npm package):
  - Reads `xl/worksheets/sheet1.xml` and `sheet2.xml` (both map to the
    column layout above; the sheet split doesn't matter for storage, only
    the tax-saving symbol list downstream cares about which tickers are
    which).
  - Same `VALID_TRANSACTION_TYPES` set as the existing importer, plus the
    switch-type remap described above happening before validation.
  - Document IDs: `fund-${date}-${seq3}`, `seq3` a 3-digit zero-padded
    per-date sequence — same padding convention as the existing importer,
    just with the `fund-` prefix added (see collision section).
  - Same dry-run-by-default / `--commit` flag, `--portfolio-id` argument
    (used as `trd.a.titans@gmail.com` — Firestore doc path is keyed by
    account email, not a literal `default`), `imports/{IMPORT_ID}` marker
    doc, and post-commit read-back verification as the existing script.
- **`src/data/seed.ts`**:
  - Add Thai display names to the `names` map for any fund tickers not
    already present (from both sheets).
  - New exported `taxSavingFundSymbols: ReadonlySet<string>` containing the
    7 tickers from the "Tax Saving Fund" sheet (`KFGGSSF`, `K-USA-SSF`,
    `K-CHINA-SSF`, `K-CHANGE-SSF`, `KTAG-ThaiESG`, `TDSThaiESG-A`,
    `KTAG70/30-ThaiESG`).
- **`src/utils/derive.ts`**: new `DerivedPortfolio` field
  `taxSavingFundTotal` (+ `taxSavingFundTotalF`), computed from the
  already-existing `scopeTxs` (transactions filtered by `yearFilter`/
  `quarterFilter` — `inScope` already returns `true` for every transaction
  when `yearFilter === 'ทั้งหมด'`, so no special-casing needed):
  ```
  scopeTxs
    .filter(tx => tx.type === 'ซื้อ' && taxSavingFundSymbols.has(tx.sym))
    .reduce((sum, tx) => sum + toTHB(tx.amount, tx.ccy, fx), 0)
  ```
- **`src/screens/DashboardScreen.tsx`**: one new stat card, Thai-labeled
  along the lines of "ยอดซื้อกองทุนลดหย่อนภาษี" with the existing
  `scopeCaption`/`hasYear` pattern the invested/realized cards already use,
  styled consistently (same card shell, teal/gold palette).

## Post-import step

After `--commit`, run the existing
`scripts/recompute-portfolio-aggregates.mjs --commit` to rebuild
holdings/prices/`investedAll` from the now-larger transaction list — same
two-step flow the original stock import already used.

## Out of scope

- No changes to `Transaction`/`TxForm`/`normalizeTransaction` — confirmed
  unnecessary by the per-symbol tag model.
- No SSF-vs-ThaiESG sub-split of the total (user confirmed one combined
  number is enough — Thai tax law gives them separate limits, but that's
  not being modeled here).
- No badge/marker on History or Holdings rows for tax-saving funds — the
  ask was a Dashboard total, not per-row UI.
- Not backfilling a `fee` for these transactions — the source workbook has
  no fee column, consistent with how the stock importer already handles
  fee-less bulk data.

## Testing

No test suite in this repo. Verify manually:
- Dry-run the importer first (`node scripts/import-fund-transactions.mjs`)
  and check the printed summary: 94 transactions, type counts matching the
  sheet contents (ซื้อ/ขาย/ปันผล with the switch pair remapped), date range
  2021-03-10 → 2026-05-07.
- `--commit`, confirm the read-back verification passes (all docs found by
  `importId`).
- Run `recompute-portfolio-aggregates.mjs --commit`, confirm no warnings
  (e.g. an unmatched sell) print for the fund transactions.
- `npm run dev`, sign in, open Dashboard: new tax-saving card shows a
  nonzero ฿ total; switching `yearFilter` changes the number; Holdings tab
  shows all imported fund positions with correct share counts.
