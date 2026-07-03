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

Decided explicitly to avoid the ambiguity that caused the shares bug:

- **Cash flow (`tx.cash`)** — yes. Buying now debits `amount + fee`; selling
  credits `amount − fee`. This is the only formula change:
  - ซื้อ: `cash = -(Math.abs(amount) + fee)`
  - ขาย: `cash = Math.abs(amount) - fee`
  - All other transaction types unchanged (fee is always `0` there).
- **Average cost basis (`holding.avg`) and `investedAll`** — no. Both stay
  computed from `amount` alone, exactly as today. A stock's cost basis is the
  price paid for the shares, not the brokerage's cut.
- **Realized P&L (`realized`)** — no. Sell P&L stays `amount − sold × avg`,
  unchanged. (This means realized P&L and the cash actually received now
  diverge by the fee amount on a sell — an explicit, accepted trade-off, not
  an oversight.)
- **`src/utils/transactions.ts` (the full-replay reducer used by edit/delete)**
  — no changes needed. It never reads or recomputes `tx.cash`; that field is
  set once at save/update time and stored as-is on the transaction record.

## Where it changes

- **`types.ts`**: `Transaction.fee: number`, `TxForm.fee: string`.
- **`src/data/seed.ts`**: both `form:` literals get `fee: ''`.
- **`src/hooks/usePortfolioState.ts`**:
  - `normalizeTransaction`: default `fee` to `0`.
  - `save()`: parse `F.fee`, apply the cash formula above (only when
    `F.type` is ซื้อ/ขาย), store `fee` on the new `Transaction`, reset
    `fee: ''` in the post-save form clear (same spot `shares` was reset).
  - `updateTransaction()`: same formula change, same parsing.
  - `clearForm()`: reset `fee: ''` alongside the other fields.
- **`src/screens/AddTransactionScreen.tsx`**: new optional "ค่าธรรมเนียม
  (คอมมิชชั่น+VAT)" input, rendered only when `F.type` is ซื้อ or ขาย
  (alongside the existing price/shares inputs), blank = 0. Preview strip
  gains a "หักค่าธรรมเนียม" line showing the fee-adjusted cash figure so the
  effect on cash flow is visible before saving.
- **`src/components/EditTransactionDialog.tsx`**: same input, prefilled from
  `transaction.fee` (or blank when `0`), shown only when `form.type` is
  ซื้อ/ขาย.
- **`src/utils/derive.ts`**: new cumulative fee totals in `DerivedPortfolio`,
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
- Not touching realized P&L or cost-basis math, per the explicit decision
  above.

## Testing

No test suite in this repo. Verify manually via `npm run dev`: add a buy
with a fee and confirm the preview's cash figure and the saved transaction's
`cashF` in History both reflect `amount + fee`; add a sell with a fee and
confirm `cash = amount - fee` while the realized P&L card is unaffected;
confirm the new Dashboard fee card shows `฿0` (no $ line) before any fees are
recorded, then updates once a fee is entered.
