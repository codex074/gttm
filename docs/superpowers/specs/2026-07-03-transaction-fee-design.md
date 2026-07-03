# Record commission & VAT per trade, show cumulative total on Dashboard

## Problem

Trades on Dime! carry a commission + VAT fee that this app currently has no
place to record. That fee is folded into whatever number the user enters as
"amount" today (or omitted entirely), which is part of why past data doesn't
cleanly reconcile — the same class of problem just fixed in the shares-count
bug (`docs/superpowers/specs/` — see the transaction-shares fix in this
session). The user wants a dedicated field for it (to be backfilled by hand
later, starting blank/zero) and a running total shown on the Dashboard.

## Scope

One combined field — "ค่าธรรมเนียม" (fee) — covering commission + VAT
together, not two separate fields. It only applies to **ซื้อ/ขาย** (buy/sell)
transactions; dividends, tax, deposits/withdrawals, and "อื่นๆ" don't get a
fee input. Historical transactions default to a fee of `0` — nothing is
backfilled automatically.

## Data model

`Transaction` (`types.ts`) gains `fee: number` (THB or USD, matching the
transaction's own `ccy` — no separate currency). `TxForm` gains `fee: string`,
following the same string-input convention as `amount`/`price`/`shares`.

`normalizePortfolioState`'s `normalizeTransaction` (`usePortfolioState.ts`)
defaults `fee` to `0` for any stored transaction missing the field, the same
way it already defaults other fields — required so existing Firestore
documents (and the bulk-imported ones, whose source Excel has no fee column)
keep loading normally.

## What the fee affects

Revised after further discussion — realized P&L on a sell now nets out the
fee, so it matches cash actually received:

- **Cash flow (`tx.cash`)** — yes. Buying debits `amount + fee`; selling
  credits `amount − fee`:
  - ซื้อ: `cash = -(Math.abs(amount) + fee)`
  - ขาย: `cash = Math.abs(amount) - fee`
  - All other transaction types unchanged (fee is always `0` there).
- **Average cost basis (`holding.avg`) and `investedAll`** — no. Both stay
  computed from `amount` alone, exactly as today. A stock's cost basis is the
  price paid for the shares, not the brokerage's cut. This only applies on
  the buy side, so it's unaffected by the realized-P&L change below.
- **Realized P&L (`realized`)** — **yes, now net of fee.** Selling nets the
  fee out of the recognized gain/loss: `realized += (amount − fee) − sold ×
  avg` (previously this session's plan had `amount − sold × avg` with no fee
  deduction — the user corrected that). For the fallback case where no
  matching holding is found (selling a position not tracked as a holding),
  the same netting applies: `realized += (amount − fee)` instead of just
  `amount`. Example: sell for 100, cost basis 90, fee 1 → realized = 9, not
  10 — matches the fee-adjusted cash of 99 actually received.
- **`src/utils/transactions.ts` (the full-replay reducer used by edit/delete)**
  and **`scripts/recompute-portfolio-aggregates.mjs`** (the standalone
  aggregate-rebuild script) both independently recompute `realized` from
  transaction history the same way `save()` does, so both need the identical
  fee-netting change to stay consistent with live entries. Neither touches
  `tx.cash` itself (that's set once at save/update time), so no change is
  needed there.
- **`src/utils/derive.ts`'s `realizedInScope`** (used for year/quarter-scoped
  realized totals on the Dashboard) also recomputes P&L from transaction
  history independently and needs the same fee-netting change, or a
  year/quarter-scoped sell would show a different (unadjusted) number than
  the all-time total.

## Where it changes

- **`types.ts`**: `Transaction.fee: number`, `TxForm.fee: string`.
- **`src/data/seed.ts`**: both `form:` literals get `fee: ''`.
- **`src/hooks/usePortfolioState.ts`**:
  - `normalizeTransaction`: default `fee` to `0`.
  - `save()`: parse `F.fee`, apply the cash formula above (only when
    `F.type` is ซื้อ/ขาย), apply the fee-netted realized formula on the ขาย
    branch (both the matched-holding and no-holding-found cases), store `fee`
    on the new `Transaction`, reset `fee: ''` in the post-save form clear
    (same spot `shares` was reset).
  - `updateTransaction()`: same cash and realized-recognition note — but
    note `updateTransaction` itself doesn't recompute `realized` directly;
    it delegates to `rebuildPortfolioAfterTransactionChange` (see below), so
    the fee only needs parsing + storing on the updated `Transaction` here.
  - `clearForm()`: reset `fee: ''` alongside the other fields.
- **`src/utils/transactions.ts`**: `applyTransaction`'s ขาย branch gets the
  same fee-netted realized formula as `save()`, in both the matched-holding
  and no-holding-found cases.
- **`scripts/recompute-portfolio-aggregates.mjs`**: its `applyTransaction`
  (a hand-mirrored copy of the same reducer) gets the identical change.
- **`src/screens/AddTransactionScreen.tsx`**: new optional "ค่าธรรมเนียม
  (คอมมิชชั่น+VAT)" input, rendered only when `F.type` is ซื้อ or ขาย
  (alongside the existing price/shares inputs), blank = 0. Preview strip
  gains a "หักค่าธรรมเนียม" line showing the fee-adjusted cash figure so the
  effect on cash flow is visible before saving.
- **`src/components/EditTransactionDialog.tsx`**: same input, prefilled from
  `transaction.fee` (or blank when `0`), shown only when `form.type` is
  ซื้อ/ขาย.
- **`src/utils/derive.ts`**: `realizedInScope`'s ขาย branch gets the same
  fee-netted formula (both matched-holding and no-holding-found cases), so
  scoped realized totals match the all-time figure's method. Also, new
  cumulative fee totals in `DerivedPortfolio`,
  computed once across all `state.txs` (not year/quarter-scoped, mirroring
  "สะสมทั้งหมด" totals like `investedAllF`) and split by native currency the
  same way the total-value/invested cards already are:
  - `feeAllTHB: number` / `feeAllTHBF: string` — sum of `tx.fee` for
    ซื้อ/ขาย transactions where `tx.ccy === 'THB'`.
  - `feeAllUSD: number` / `feeAllUSDF: string` — same, `ccy === 'USD'`,
    native dollars (no FX conversion), following the existing
    `totalUSD`/`investedAllUSD` pattern.
- **`src/screens/DashboardScreen.tsx`**: new summary card "ค่าธรรมเนียม
  สะสมทั้งหมด" alongside the existing four, showing the ฿ line always and
  the $ line only when `d.feeAllUSD > 0` — same two-line, non-double-counted
  layout as the total-value card.

## Edge cases

- Fee left blank on a buy/sell → treated as `0`, cash flow unchanged from
  today's behavior.
- Fee on a fully-closed position (sell that closes a holding) → still only
  affects that transaction's own `cash`; no interaction with the "≥99% sell
  closes position" dust-rounding logic, which only looks at shares.
- Editing an old transaction that has no fee (defaulted to `0`) → editing
  and saving leaves `cash` exactly as it was, since `fee` is `0` either way.

## Out of scope

- Not editing `scripts/import-investment-dashboard.mjs` — the source Excel
  has no fee column, so bulk-imported transactions keep `fee: 0`. Backfilling
  historical fees is a manual, per-transaction edit via the app, per the
  user's stated plan.
- Not adding a fee column to `HistoryScreen`'s transaction table — the ask
  was for Dashboard visibility, not a new table column. Can be added later
  if wanted.
- Not touching cost-basis math (`holding.avg`, `investedAll`) — only cash
  flow and realized P&L are fee-aware, per the explicit decision above.

## Testing

No test suite in this repo. Verify manually via `npm run dev`: add a buy
with a fee and confirm the preview's cash figure and the saved transaction's
`cashF` in History both reflect `amount + fee`; add a sell with a fee and
confirm `cash = amount - fee` *and* that the realized-P&L figure (both the
all-time Dashboard card and a year/quarter-scoped view) is `amount - fee -
sold*avg`, not `amount - sold*avg`; edit that same sell transaction via the
dialog and confirm the rebuilt realized total (via
`rebuildPortfolioAfterTransactionChange`) still matches; confirm the new
Dashboard fee card shows `฿0` (no $ line) before any fees are recorded, then
updates once a fee is entered.
