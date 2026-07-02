# Ticker Logos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show real company logos on stock rows in the Holdings and Prices tabs, falling back to today's colored-initials tile when a logo isn't available.

**Architecture:** One new presentational component, `src/components/SymbolLogo.tsx`, replaces the inline avatar `<div>` in `HoldingsScreen.tsx` and `PricesScreen.tsx`. It fetches `https://cdn.jsdelivr.net/gh/davidepalazzo/ticker-logos@main/ticker_icons/{SYMBOL}.png` for stock rows and swaps to the caller-supplied fallback tile (identical to current markup) via an `onError` handler if the image 404s or fails to load.

**Tech Stack:** React 18 + TypeScript (existing stack, no new dependencies).

## Global Constraints

- No new npm dependencies (per `CLAUDE.md`: only `firebase`, `react`, `react-dom` beyond devDeps).
- Styling is inline `style={{}}` objects — no CSS files, no Tailwind.
- TypeScript strict mode: no unused locals/params, all props explicitly typed.
- There is no test suite in this repo. "Testable deliverable" for each task means: `npm run build` type-checks clean, and manual verification via `npm run dev` in a browser (per `CLAUDE.md`'s UI-change verification rule).
- Reuse `src/utils/format.ts` primitives if any formatting is needed (not expected here — this is pure presentation).

---

### Task 1: Create the `SymbolLogo` component

**Files:**
- Create: `src/components/SymbolLogo.tsx`

**Interfaces:**
- Produces: `SymbolLogo` React component with props `{ sym: string; isText: boolean; label: string; size: number; radius: number; fontSize: number; fallbackBg: string; fallbackColor: string }`. Later tasks (2, 3) import and render this component in place of their existing avatar `<div>`.

- [ ] **Step 1: Write the component**

Create `src/components/SymbolLogo.tsx`:

```tsx
import { useState } from 'react';

interface SymbolLogoProps {
  sym: string;
  isText: boolean;
  label: string;
  size: number;
  radius: number;
  fontSize: number;
  fallbackBg: string;
  fallbackColor: string;
}

export function SymbolLogo({ sym, isText, label, size, radius, fontSize, fallbackBg, fallbackColor }: SymbolLogoProps) {
  const [failed, setFailed] = useState(false);
  const showLogo = isText && !failed;

  if (!showLogo) {
    return (
      <div style={{
        width: size, height: size, flex: 'none', borderRadius: radius, background: fallbackBg, color: fallbackColor,
        display: 'grid', placeItems: 'center', font: `700 ${fontSize}px Mitr,sans-serif`, textAlign: 'center', padding: 2, overflow: 'hidden',
      }}>{label}</div>
    );
  }

  return (
    <div style={{
      width: size, height: size, flex: 'none', borderRadius: radius, background: '#fff',
      border: '1px solid rgba(30,140,134,.15)', display: 'grid', placeItems: 'center', overflow: 'hidden',
    }}>
      <img
        src={`https://cdn.jsdelivr.net/gh/davidepalazzo/ticker-logos@main/ticker_icons/${sym}.png`}
        alt={sym}
        onError={() => setFailed(true)}
        style={{ width: '100%', height: '100%', objectFit: 'contain', padding: Math.round(size * 0.08) }}
      />
    </div>
  );
}
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: succeeds with no TypeScript errors (this component isn't imported anywhere yet, so it just needs to compile standalone — `tsc -b` will still check it since it's under `src/`).

- [ ] **Step 3: Commit**

```bash
git add src/components/SymbolLogo.tsx
git commit -m "Add SymbolLogo component with CDN logo + initials fallback"
```

---

### Task 2: Wire `SymbolLogo` into `PricesScreen.tsx`

**Files:**
- Modify: `src/screens/PricesScreen.tsx:1-2` (imports), `src/screens/PricesScreen.tsx:111-114` (avatar div)

**Interfaces:**
- Consumes: `SymbolLogo` from Task 1 (`src/components/SymbolLogo.tsx`), props as defined there. Reads `r.sym`, `r.cls`, `r.avatarLabel` from `PriceRowView` (`src/utils/derive.ts`, unchanged — `cls` and `avatarLabel` already exist).

- [ ] **Step 1: Add the import**

In `src/screens/PricesScreen.tsx`, after the existing imports (currently lines 1-3):

```tsx
import { SymbolLogo } from '../components/SymbolLogo';
```

- [ ] **Step 2: Replace the avatar div**

Find this block (currently lines 111-114):

```tsx
                <div style={{
                  width: 44, height: 44, flex: 'none', borderRadius: 11, background: '#1E8C86', color: '#fff',
                  display: 'grid', placeItems: 'center', font: '700 11px Mitr,sans-serif', textAlign: 'center', padding: 2, overflow: 'hidden',
                }}>{r.avatarLabel}</div>
```

Replace with:

```tsx
                <SymbolLogo
                  sym={r.sym}
                  isText={r.cls === 'stock'}
                  label={r.avatarLabel}
                  size={44}
                  radius={11}
                  fontSize={11}
                  fallbackBg="#1E8C86"
                  fallbackColor="#fff"
                />
```

- [ ] **Step 3: Type-check**

Run: `npm run build`
Expected: succeeds with no TypeScript errors.

- [ ] **Step 4: Manual verification**

Run: `npm run dev`, open the app in a browser, sign in (or use demo seed data if Firebase isn't configured), go to the "ราคา & FX" tab.
Expected:
- Rows under "หุ้นสหรัฐฯ" (e.g. AAPL, TSLA, OXY, INTC, RACE, MCD) show real company logos instead of colored initials.
- Rows under "กองทุนรวม (NAV)" and "ทองคำ" are visually unchanged (still show the `clsMeta` emoji icon on the teal tile).
- No layout shift, broken-image icon, or console error.

- [ ] **Step 5: Commit**

```bash
git add src/screens/PricesScreen.tsx
git commit -m "Show ticker logos on the Prices tab"
```

---

### Task 3: Wire `SymbolLogo` into `HoldingsScreen.tsx`

**Files:**
- Modify: `src/screens/HoldingsScreen.tsx:1-2` (imports), `src/screens/HoldingsScreen.tsx:46-50` (avatar div)

**Interfaces:**
- Consumes: `SymbolLogo` from Task 1, same props shape. Reads `h.sym`, `h.avatarIsText`, `h.avatarLabel` from `HoldingRow` (`src/utils/derive.ts`, unchanged). Reads `v.avatarBg` from the existing local `rowVisual(h)` helper (`src/screens/HoldingsScreen.tsx:8-33`, unchanged) to preserve today's gain/loss/gold tint as the fallback-tile color.

- [ ] **Step 1: Add the import**

In `src/screens/HoldingsScreen.tsx`, after the existing imports (currently lines 1-2):

```tsx
import { SymbolLogo } from '../components/SymbolLogo';
```

- [ ] **Step 2: Replace the avatar div**

Find this block (currently lines 46-50):

```tsx
      <div style={{
        width: 48, height: 48, flex: 'none', borderRadius: 12, display: 'grid', placeItems: 'center', color: '#fff',
        background: v.avatarBg,
        ...(h.avatarIsText ? { font: '700 13px Mitr,sans-serif' } : { fontSize: 24 }),
      }}>{h.avatarLabel}</div>
```

Replace with:

```tsx
      <SymbolLogo
        sym={h.sym}
        isText={h.avatarIsText}
        label={h.avatarLabel}
        size={48}
        radius={12}
        fontSize={h.avatarIsText ? 13 : 24}
        fallbackBg={v.avatarBg}
        fallbackColor="#fff"
      />
```

- [ ] **Step 3: Type-check**

Run: `npm run build`
Expected: succeeds with no TypeScript errors.

- [ ] **Step 4: Manual verification**

Run: `npm run dev`, open the app in a browser, go to the "พอร์ตของฉัน" tab.
Expected:
- Stock holdings show real company logos instead of colored initials.
- A holding currently shown with a loss tint (`h.isLoss`) still shows a red-tinted fallback tile if its logo fails to load (e.g. temporarily block the CDN request in devtools to confirm), and shows a plain white/neutral tile with the real logo when it succeeds.
- Fund/gold/cash holding rows are visually unchanged (still emoji on `v.avatarBg`, including the gold gradient).
- No layout shift, broken-image icon, or console error.

- [ ] **Step 5: Commit**

```bash
git add src/screens/HoldingsScreen.tsx
git commit -m "Show ticker logos on the Holdings tab"
```
