# Ticker logos on Holdings & Prices tabs

## Problem

`HoldingsScreen` and `PricesScreen` render each stock as a colored tile with the
ticker's initials (`avatarLabel`). Real company logos would look nicer and make
rows easier to scan at a glance.

## Logo source

`https://cdn.jsdelivr.net/gh/davidepalazzo/ticker-logos@main/ticker_icons/{SYMBOL}.png`

A free, keyless, MIT-licensed GitHub repo of ticker PNGs served through jsdelivr's
CDN (`access-control-allow-origin: *`, edge-cached). Verified `200` for all symbols
currently in the portfolio: AAPL, TSLA, OXY, INTC, RACE, MCD, NVDA, MSFT, GOOG, AMZN.
No API key, no rate limit relevant at this scale.

## Component: `src/components/SymbolLogo.tsx`

New shared presentational component, used by both screens instead of duplicating
`<img>` + fallback logic:

```tsx
<SymbolLogo sym={h.sym} isText={h.avatarIsText} label={h.avatarLabel} size={48} radius={12} fontSize={13} />
```

Props:
- `sym: string` — ticker, used to build the CDN URL.
- `isText: boolean` — `true` only for stock rows (mirrors existing `avatarIsText` /
  `cls === 'stock'` checks). When `false` (fund/gold/cash rows, where `avatarLabel`
  is an emoji from `clsMeta`), no network request is attempted and the current
  emoji tile renders unchanged.
- `label: string` — fallback content, same value already passed as `avatarLabel`.
- `size`, `radius`, `fontSize` — layout knobs so each call site matches its
  existing tile dimensions.

Behavior:
- Stock rows (`isText === true`) render an `<img src={cdnUrl(sym)}>`.
- On `onError` (404, network failure), a `useState` flag flips and the component
  falls back to rendering exactly today's colored-initials tile — no broken-image
  icon, no visible failure state, degrades to current behavior per-symbol.
- While showing a real logo, the tile background switches to a plain light neutral
  (logos are on white/transparent backgrounds) instead of the current solid
  teal/red gain-loss tint. That tint is dropped for stock rows only; the existing
  "ขาดทุน" pill and colored P&L text already carry the gain/loss signal elsewhere.
  Fund/gold/cash tiles are untouched (they never call the image path).

## Call sites

- `PricesScreen.tsx` (~line 111-114): replace the 44×44 avatar div with
  `<SymbolLogo sym={r.sym} isText={r.cls === 'stock'} label={r.avatarLabel} size={44} radius={11} fontSize={11} />`.
- `HoldingsScreen.tsx` (~line 46-50): replace the 48×48 avatar div with
  `<SymbolLogo sym={h.sym} isText={h.avatarIsText} label={h.avatarLabel} size={48} radius={12} fontSize={13} />`.

## Out of scope

- The "หุ้นที่ปิดสถานะแล้ว" (closed positions) list in `PricesScreen` keeps its
  current initials badge. `ClosedRowView` has no `cls` field today and it's a
  secondary, rarely-viewed list — can be extended the same way later if wanted.
- No changes to `derive.ts`: `cls` / `avatarLabel` / `avatarIsText` already exist
  on both `HoldingRow` and `PriceRowView`.
- No new npm dependency.

## Testing

No test suite in this repo. Verify manually via `npm run dev`: confirm real logos
render for portfolio stock symbols on both tabs, confirm fund/gold/cash rows are
visually unchanged, and confirm a made-up/nonexistent symbol still falls back to
the initials tile without a broken-image icon.
