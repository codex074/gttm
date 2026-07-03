# Split real USD amounts on Dashboard summary cards

## Problem

Two cards on `DashboardScreen` — "มูลค่าพอร์ตรวมทุกสินทรัพย์" (total portfolio
value) and, in the all-time view, "เงินลงทุนสะสมทั้งหมด" (total invested) —
show a ฿ headline plus a small "≈ $..." caption. That $ figure is just the
whole blended THB total (THB stocks + funds + gold + cash, USD stocks
included via FX) divided by the current FX rate. It is not a real USD amount
— it doesn't correspond to anything the user actually holds or spent in
dollars, and it drifts every time the FX rate changes even though nothing in
the portfolio moved.

The user wants stocks (and any other holdings) actually traded/held in USD
broken out and shown as real dollar figures, separate from the THB total,
instead of folded into one FX-converted number.

## Scope

Only these two Dashboard cards change. Everything else that already shows
per-holding native currency (`HoldingsScreen` rows, `HistoryScreen` rows,
`PricesScreen` groups) is untouched — those already display each
holding/transaction in its own `ccy`. The donut chart, P&L card, cash %, and
the underlying `totalTHB` blended figure used internally for those (allocation
%, chart, etc.) are untouched — this is a display-only change to how these
two cards format the numbers already available.

"USD" means any holding or cash account with `ccy === 'USD'` — in practice
today that's USD stocks (funds and gold are THB-only per `priceGroupDefs`),
plus USD cash accounts if the user ever adds one.

## Behavior change

### Total portfolio value card

Currently:
```
฿1,250,000
≈ $34,246
```
(both derived from the single blended `totalTHB`)

New:
```
฿1,241,580  (สินทรัพย์บาท)
$8,420      (หุ้น USD)
```
- ฿ line = sum of holdings valued in THB (`valTHB` for `ccy === 'THB'` rows)
  + cash accounts with `ccy === 'THB'`. No USD value is folded in — no
  double counting against the $ line.
- $ line = sum of holdings' native value (`val`, unconverted) for
  `ccy === 'USD'` rows + cash accounts with `ccy === 'USD'`. Formatted with
  `f2` (2 decimals), same as existing `money`/`moneyP` USD formatting
  elsewhere in the app.
- The $ line renders only when its value is `> 0`. Users with no USD
  holdings see the card unchanged in effect (just the ฿ line, as before
  minus the now-removed "≈ $..." caption).

### Total invested card (all-time branch only)

Same treatment, computed from transactions instead of holdings:
- ฿ line = sum of `tx.amount` for `tx.type === 'ซื้อ'` where `tx.ccy === 'THB'`.
- $ line = sum of `tx.amount` for `tx.type === 'ซื้อ'` where `tx.ccy === 'USD'`
  (native, no FX conversion). Renders only when `> 0`.
- The year/quarter-scoped branch (`investedScopedF`, shown when a year filter
  is active) is unchanged — it already shows a period caption, not a $
  conversion, so it's out of scope.

This replaces the *meaning* of `investedAllF`/`investedAllUSDF`, not their
storage: `state.investedAll` (the running FX-blended scalar used internally
for other bookkeeping) is untouched. The card's numbers are recomputed
straight from `state.txs` in `derivePortfolio`, independent of that scalar.

## Implementation

### `src/utils/derive.ts`

In `derivePortfolio`, replace:
```ts
totalTHBF: f0(totalTHB),
totalUSDF: f2(totalTHB / fx),
...
investedAllF: f0(state.investedAll),
investedAllUSDF: f2(state.investedAll / fx),
```
with values computed from `rows`/`state.cash` and `state.txs` respectively,
per the formulas above. `totalTHBF`/`totalUSDF`/`investedAllF`/
`investedAllUSDF` are only consumed by `DashboardScreen`, so no other call
site is affected by the semantic change.

Two new plain-number fields are added alongside the existing formatted
strings, following the file's existing convention (e.g. `plTHB: number` sits
next to `plF: string`): `totalUSD: number` and `investedAllUSD: number` — the
raw, unconverted USD sums that `totalUSDF`/`investedAllUSDF` format. The
screen uses these to decide whether to render the $ line, instead of parsing
a formatted string.

### `src/screens/DashboardScreen.tsx`

- Total value card (~line 36-40): drop the "≈ $..." caption `<div>`. Add a
  conditional second amount line (rendered when `d.totalUSDF` corresponds to
  a non-zero USD total) styled as a second, smaller-than-headline but still
  bold amount with a "(หุ้น USD)" caption, mirroring the "(สินทรัพย์บาท)"
  caption added next to the ฿ headline.
- Invested card (~line 46-50): same treatment for the `!hasYear` branch only;
  the `hasYear` branch (`scopeCaption`) is untouched.
- Because `totalUSDF`/`investedAllUSDF` are formatted strings, the
  visibility check needs the underlying numeric value — `derivePortfolio`
  will expose these as plain numbers before formatting (existing pattern:
  e.g. `plTHB` is exposed as a number alongside `plF`), so the screen can
  check `> 0` without parsing the formatted string.

## Edge cases

- No USD holdings/transactions at all: both $ lines are omitted; ฿ lines are
  numerically identical to what the cards show today (nothing to subtract).
- USD cash account with no USD stocks: $ line still appears, sourced purely
  from cash.
- A USD stock fully sold off (`ccy` info only lives on the holding, which is
  removed on full sell): already-realized USD amounts don't appear in either
  card — this matches current behavior, since neither card includes realized
  P&L.

## Testing

No test suite in this repo. Verify manually via `npm run dev`: the seed data
(`src/data/seed.ts`) includes at least one USD stock (Dime! app), so both
cards should show a $ line by default. Confirm the ฿ + $ lines don't overlap
in value with the donut chart's total (still blended), and confirm removing
all USD holdings (or checking a THB-only test account) hides the $ line
cleanly.
