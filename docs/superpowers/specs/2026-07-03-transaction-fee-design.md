# Record commission & VAT per trade, show cumulative total on Dashboard

## Problem

Trades on Dime! carry a commission + VAT fee that this app currently has no
place to record. The user has been entering "amount" as the total cash that
actually changed hands (all-in cost on a buy, net proceeds on a sell), fee
included — and the app's shares auto-calc (`shares = amount ÷ price`) doesn't
know that, so it computes the wrong share count whenever a fee is present.
This is the same root cause already fixed once this session (see the
transaction-shares-count fix): the fix so far lets the user override the
computed share count by hand, but doesn't correct the auto-calc formula
itself. This spec adds a dedicated fee field and fixes the formula.

## Scope

One combined field — "ค่าธรรมเนียม" (fee) — covering commission + VAT
together, not two separate fields. It only applies to **ซื้อ/ขาย** (buy/sell)
transactions; dividends, tax, deposits/withdrawals, and "อื่นๆ" don't get a
fee input. Historical transactions default to a fee of `0` — nothing is
backfilled automatically; the user will fill in fees by hand over time via
Add/Edit.

## What "amount" means (confirmed with the user)

This is the crux of the whole feature:

- **Buy**: `amount` = total cash paid, **including** the fee (e.g. buy 100
  shares @ $1 with a $1 fee → `amount = 101`).
- **Sell**: `amount` = net cash received, **after** the fee is deducted
  (e.g. sell 100 shares @ $1 with a $1 fee → `amount = 99`).

This is *not* symmetric with how the rest of the app's math already treats
`amount` — cash flow, cost basis, and realized P&L already assume `amount` is
exactly the cash that moved. That turns out to mean **none of those formulas
need to change** — only the derivation of `shares` from `amount` and `price`
does, since `amount` no longer equals `shares × price` when a fee is present.

## The only formula change: shares auto-calculation

- **Buy**: `shares = (amount − fee) ÷ price` — subtract the fee first to
  recover the pure trade value, then divide by price.
- **Sell**: `shares = (amount + fee) ÷ price` — add the fee back to recover
  the gross trade value (since `amount` here is already net), then divide.
- When the user manually types a share count (the override added in the
  earlier shares-count fix), that value is used as-is and this formula is
  skipped entirely, same as today.
- Guard against a degenerate fee larger than the buy amount producing a
  negative share count: clamp the subtraction at `0` (`Math.max(0, amount -
  fee)`) before dividing.

## Everything else stays unchanged, and here's why

- **Cash flow (`tx.cash`)** — `cash = -amount` for a buy, `cash = +amount`
  for a sell. No fee arithmetic needed: `amount` already *is* the real cash
  flow (confirmed above).
- **Average cost basis (`holding.avg`)** — computed from `amount` exactly as
  today: `h.avg = (h.shares*h.avg + amount) / (h.shares + shares)`. Since
  `amount` on a buy already includes the fee, this automatically produces a
  fee-inclusive cost basis (confirmed with the user: buying 100 shares for
  101 total → avg cost 1.01/share, not 1.00).
- **`investedAll`** — accumulates `amount` exactly as today; naturally
  fee-inclusive for the same reason.
- **Realized P&L (`realized`)** — `realized += amount − sold × avg`, exactly
  as today. Since `amount` on a sell is already net-of-fee and `avg` is
  already fee-inclusive-cost, the fee is automatically netted out with no
  separate subtraction: sell 100 shares (avg cost 1.01) for 99 net →
  `realized = 99 − 101 = -2`, which is the correct all-in loss (bought for
  101, received 99). Explicitly **not** doing `amount − fee − sold*avg` (that
  would double-count the fee, since `amount` is already net for a sell).
- **`src/utils/transactions.ts`'s `applyTransaction`** (full-replay reducer
  used by edit/delete) and **`scripts/recompute-portfolio-aggregates.mjs`**
  both recompute `shares` from `amount ÷ price` the same way `save()` does —
  they need the *same shares formula change* (fee-adjusted `amount` before
  dividing by price), but no other changes, since their avg/realized math
  already works purely off `amount` and the (now-correct) `shares` value.
- **`src/utils/derive.ts`** (`realizedInScope`, `buildLiveChart`, and
  `deriveHoldingRows`) — checked, and **none of these recompute shares from
  `amount ÷ price`**. They all read the transaction's already-stored
  `tx.shares` field directly. Since that field is now computed correctly at
  save/update time, these need **no changes at all**.

## Data model

`Transaction` (`types.ts`) gains `fee: number` (same currency as the
transaction's own `ccy`). `TxForm` gains `fee: string`, following the same
string-input convention as `amount`/`price`/`shares`.

`normalizeTransaction` (`usePortfolioState.ts`) defaults `fee` to `0` for any
stored transaction missing the field — required so existing Firestore
documents (including bulk-imported ones, whose source Excel has no fee
column) keep loading normally.

## Where it changes

- **`types.ts`**: `Transaction.fee: number`, `TxForm.fee: string`.
- **`src/data/seed.ts`**: both `form:` literals get `fee: ''`.
- **`src/hooks/usePortfolioState.ts`**:
  - `normalizeTransaction`: default `fee` to `0`.
  - `save()`: parse `F.fee`; when `F.type` is ซื้อ, use `shares =
    Math.max(0, amount - fee) / price`; when ขาย, use `shares = (amount +
    fee) / price`; store `fee` on the new `Transaction`; reset `fee: ''` in
    the post-save form clear (same spot `shares` was reset). Cash and
    realized math untouched.
  - `updateTransaction()`: same shares-formula change, same fee parsing and
    storage. Cash math untouched (it already only uses `amount`).
  - `clearForm()`: reset `fee: ''` alongside the other fields.
- **`src/utils/transactions.ts`**: `applyTransaction`'s shares computation
  gets the same fee-adjusted formula (ซื้อ and ขาย branches). Avg/realized
  math untouched.
- **`scripts/recompute-portfolio-aggregates.mjs`**: its `applyTransaction`
  (a hand-mirrored copy) gets the identical shares-formula change.
- **`src/utils/derive.ts`**: no changes to `realizedInScope`/`buildLiveChart`/
  `deriveHoldingRows` — confirmed they all read `tx.shares` directly rather
  than recomputing it. Only addition: new cumulative fee totals in
  `DerivedPortfolio`, computed once across all `state.txs` (all-time, not
  year/quarter-scoped, mirroring `investedAllF`) and split by native
  currency the same way the total-value/invested cards already are:
  - `feeAllTHB: number` / `feeAllTHBF: string` — sum of `tx.fee` for
    ซื้อ/ขาย transactions where `tx.ccy === 'THB'`.
  - `feeAllUSD: number` / `feeAllUSDF: string` — same, `ccy === 'USD'`,
    native dollars (no FX conversion), following the existing
    `totalUSD`/`investedAllUSD` pattern.
- **`src/screens/AddTransactionScreen.tsx`**: new optional "ค่าธรรมเนียม
  (คอมมิชชั่น+VAT)" input, rendered only when `F.type` is ซื้อ or ขาย. Hint
  text updated to clarify `amount` means "all-in cost (buy)" / "net proceeds
  (sell)". Preview strip's shares line now reflects the fee-adjusted formula.
- **`src/components/EditTransactionDialog.tsx`**: same input, prefilled from
  `transaction.fee` (blank when `0`), shown only when `form.type` is
  ซื้อ/ขาย.
- **`src/screens/DashboardScreen.tsx`**: new summary card "ค่าธรรมเนียม
  สะสมทั้งหมด" alongside the existing four, ฿ line always shown, $ line only
  when `d.feeAllUSD > 0` — same two-line, non-double-counted layout as the
  total-value card.

## Edge cases

- Fee left blank → `0`, shares formula reduces to today's plain `amount ÷
  price`, no behavior change.
- Fee ≥ amount on a buy (degenerate/typo) → shares clamped to `0` rather than
  going negative; doesn't corrupt the holdings array.
- Manually-entered share count (existing override) → always wins; the fee
  formula is only the fallback auto-calc.
- Editing an old transaction with `fee: 0` → shares recompute to the exact
  same value as before (formula reduces to the unfee'd case).

## Out of scope

- Not editing `scripts/import-investment-dashboard.mjs` — the source Excel
  has no fee column; bulk-imported transactions keep `fee: 0`. Backfilling
  historical fees is a manual, per-transaction edit via the app.
- Not adding a fee column to `HistoryScreen`'s transaction table — the ask
  was Dashboard visibility, not a new table column.

## Testing

No test suite in this repo. Verify manually via `npm run dev`:
- Buy 100 shares @ $1 with `amount = 101`, `fee = 1` → preview/saved shares
  should be exactly 100 (not 101), avg cost 1.01/share.
- Sell those 100 shares with `amount = 99`, `fee = 1` → preview/saved shares
  should be exactly 100, realized P&L should show -2 (99 − 101), not -1 or -3.
- Edit either transaction via the dialog and re-save unchanged → shares and
  realized stay exactly the same (no drift from the rebuild reducer).
- Confirm the new Dashboard fee card shows `฿0` (no $ line) before any fees
  are recorded, then updates once a fee is entered.
