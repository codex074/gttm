# Transaction Fee (Commission + VAT) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a per-trade "ค่าธรรมเนียม" (commission+VAT) field to buy/sell transactions that corrects the shares auto-calculation formula, and show a cumulative fee total on the Dashboard.

**Architecture:** `Transaction`/`TxForm` gain one new `fee` number/string field. The only formula that changes anywhere is shares auto-calculation (buy: subtract fee from amount before dividing by price; sell: add fee back before dividing) — cash flow, cost basis, `investedAll`, and realized P&L all already work correctly using `amount` as-is, because `amount` itself already means "total paid including fee" (buy) or "net received after fee" (sell). `derive.ts` gains two new cumulative fee totals (฿ and native $) for a new Dashboard card.

**Tech Stack:** React 18 + TypeScript 5.6 (strict), Vite 5, Firebase (Auth+Firestore). No test framework exists in this repo — verification is `tsc -b --noEmit` / `npm run build` plus manual checks via `npm run dev`, per this repo's established convention (see CLAUDE.md: "There is no test suite").

## Global Constraints

- Every step must keep `npx tsc -b --noEmit` (run from the repo root) clean — this repo's `noUnusedLocals`/`noUnusedParameters` strict flags will fail the build on dead code.
- Thai domain strings (`'ซื้อ'`, `'ขาย'`, etc.) are used in exact-match comparisons — copy them verbatim, don't retype.
- Follow the existing convention: mutations live in `usePortfolioState.ts`, derived/formatted values live in `derive.ts`, screens stay presentational.
- `fee` only ever applies to `ซื้อ`/`ขาย` transactions. It defaults to `0` for every other type and for any legacy transaction that doesn't have the field.
- No new npm dependency, no new test framework — this repo deliberately has neither (see CLAUDE.md's dependency and test-suite notes).

---

## Task 1: Data model — `fee` field on `Transaction` and `TxForm`

**Files:**
- Modify: `src/types.ts:25-52` (`Transaction`, `TxForm` interfaces)
- Modify: `src/data/seed.ts` (two `form:` literals)

**Interfaces:**
- Produces: `Transaction.fee: number`, `TxForm.fee: string` — every later task reads/writes these two fields by exactly these names.

- [ ] **Step 1: Add `fee` to `Transaction`**

In `src/types.ts`, the `Transaction` interface currently reads:

```ts
export interface Transaction {
  id: string;
  no: number;
  dt: string;
  dtISO: string;
  time: string;
  cls: AssetClass;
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

Change it to:

```ts
export interface Transaction {
  id: string;
  no: number;
  dt: string;
  dtISO: string;
  time: string;
  cls: AssetClass;
  type: TxType;
  sym: string;
  amount: number;
  price: number;
  shares: number;
  fee: number;
  cash: number;
  ccy: Currency;
  note: string;
}
```

- [ ] **Step 2: Add `fee` to `TxForm`**

In the same file, `TxForm` currently reads:

```ts
export interface TxForm {
  date: string;
  time: string;
  cls: AssetClass;
  ccy: Currency;
  type: TxType;
  sym: string;
  amount: string;
  price: string;
  shares: string;
  note: string;
}
```

Change it to:

```ts
export interface TxForm {
  date: string;
  time: string;
  cls: AssetClass;
  ccy: Currency;
  type: TxType;
  sym: string;
  amount: string;
  price: string;
  shares: string;
  fee: string;
  note: string;
}
```

- [ ] **Step 3: Update the two form defaults in `seed.ts`**

`src/data/seed.ts` has two identical `form:` literals (one in `seedState()`, one in `emptyState()`), currently:

```ts
form: { date: todayISO(), time: nowHHMM(), cls: 'stock', ccy: 'USD', type: 'ซื้อ', sym: '', amount: '', price: '', shares: '', note: '' },
```

Replace **both** occurrences with:

```ts
form: { date: todayISO(), time: nowHHMM(), cls: 'stock', ccy: 'USD', type: 'ซื้อ', sym: '', amount: '', price: '', shares: '', fee: '', note: '' },
```

- [ ] **Step 4: Verify the build catches every missing-field site**

Run: `npx tsc -b --noEmit`

Expected: **FAILS** — TypeScript will report every object literal typed as `Transaction` or `TxForm` that's now missing `fee` (this is how you find every call site that needs Task 3/4's changes; don't fix them here, just confirm the compiler lists them).

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/data/seed.ts
git commit -m "Add fee field to Transaction and TxForm types"
```

(This commit will not build cleanly on its own — that's expected and fixed by Tasks 3–4. If your workflow requires each commit to build, squash Tasks 1–4 together instead of committing here.)

---

## Task 2: Verify the fee-aware shares formula in isolation

**Files:**
- Create (temporary, delete at end of task): `verify-fee-formula.mjs` in the repo root

**Interfaces:**
- Consumes: nothing (pure arithmetic, no imports)
- Produces: confidence that the formula in Tasks 3–5 is correct, checked against the exact worked examples from `docs/superpowers/specs/2026-07-03-transaction-fee-design.md`

This task has no permanent test file because this repo has no test framework (see CLAUDE.md). Instead, prove the arithmetic once, standalone, before wiring it into four separate call sites.

- [ ] **Step 1: Write the verification script**

Create `verify-fee-formula.mjs`:

```js
import assert from 'node:assert/strict';

function sharesFromAmount(type, amount, fee, price) {
  if (price <= 0) return 0;
  const gross = type === 'ซื้อ'
    ? Math.max(0, amount - fee)
    : type === 'ขาย'
      ? amount + fee
      : amount;
  return gross / price;
}

// Buy 100 shares @ $1, $1 fee → amount paid = 101 (all-in cost)
assert.equal(sharesFromAmount('ซื้อ', 101, 1, 1), 100);

// Sell those 100 shares @ $1, $1 fee → amount received = 99 (net proceeds)
assert.equal(sharesFromAmount('ขาย', 99, 1, 1), 100);

// No fee → reduces to plain amount/price (today's behavior, unchanged)
assert.equal(sharesFromAmount('ซื้อ', 100, 0, 1), 100);
assert.equal(sharesFromAmount('ขาย', 100, 0, 1), 100);

// Degenerate: fee bigger than the buy amount clamps to 0, not negative
assert.equal(sharesFromAmount('ซื้อ', 1, 5, 1), 0);

// Non-buy/sell types are untouched by fee (fee is always 0 there anyway)
assert.equal(sharesFromAmount('ปันผล', 50, 0, 1), 50);

console.log('All fee-formula checks passed.');
```

- [ ] **Step 2: Run it and confirm it passes**

Run: `node verify-fee-formula.mjs`

Expected output: `All fee-formula checks passed.`

If any `assert.equal` throws, the formula is wrong — stop and re-derive it from the spec's worked examples before continuing to Task 3.

- [ ] **Step 3: Delete the scratch file**

```bash
rm verify-fee-formula.mjs
```

Nothing to commit for this task — it's a proof step, not a code change. Proceed to Task 3 using the now-verified `sharesFromAmount` logic (inlined at each call site per Global Constraints — this repo doesn't share this kind of small formula across `usePortfolioState.ts`/`transactions.ts`/the standalone `.mjs` script; each already independently mirrors the others with a comment, and Task 3–5 follow that existing convention).

---

## Task 3: `usePortfolioState.ts` — `normalizeTransaction` and `save()`

**Files:**
- Modify: `src/hooks/usePortfolioState.ts:64-102` (`normalizeTransaction`)
- Modify: `src/hooks/usePortfolioState.ts:448-554` (`save`)

**Interfaces:**
- Consumes: `Transaction.fee`, `TxForm.fee` (Task 1)
- Produces: every saved `Transaction` has a correct `fee` and a correctly fee-adjusted `shares`; the form's `fee` field resets after save

- [ ] **Step 1: Default `fee` in `normalizeTransaction`**

In `src/hooks/usePortfolioState.ts`, the `normalizeTransaction` return currently includes:

```ts
    shares: typeof transaction.shares === 'number' ? transaction.shares : 0,
    cash: typeof transaction.cash === 'number' ? transaction.cash : 0,
```

Insert a `fee` line between them so it reads:

```ts
    shares: typeof transaction.shares === 'number' ? transaction.shares : 0,
    fee: typeof transaction.fee === 'number' ? transaction.fee : 0,
    cash: typeof transaction.cash === 'number' ? transaction.cash : 0,
```

- [ ] **Step 2: Apply the fee-aware shares formula in `save()`**

`save()` currently computes shares as:

```ts
      const manualShares = parseFloat(F.shares || '');
      const shares = manualShares > 0 ? manualShares : (price > 0 ? amount / price : 0);
```

Replace with:

```ts
      const fee = parseFloat(F.fee || '') || 0;
      const manualShares = parseFloat(F.shares || '');
      const grossForShares = F.type === 'ซื้อ'
        ? Math.max(0, amount - fee)
        : F.type === 'ขาย'
          ? amount + fee
          : amount;
      const shares = manualShares > 0 ? manualShares : (price > 0 ? grossForShares / price : 0);
```

Do **not** change anything else in `save()` — the cash calculation, `investedAll` accumulation, `h.avg` cost-basis math, and both `realized` branches all already use `amount` directly and are correct as-is (see the spec's "Everything else stays unchanged" section).

- [ ] **Step 3: Store `fee` on the new `Transaction`**

The `tx: Transaction = { ... }` literal in `save()` currently reads:

```ts
      const tx: Transaction = {
        id: transactionId,
        no: nextNo, dt: thDate(F.date, transactionTime), dtISO: F.date, time: transactionTime, cls: F.cls,
        type: F.type, sym: needSym ? sym : '',
        amount, price: price || 0, shares: isCash ? 0 : shares, cash, ccy: F.ccy, note: F.note,
      };
```

Change the last line to include `fee`:

```ts
        amount, price: price || 0, shares: isCash ? 0 : shares, fee: isCash ? 0 : fee, cash, ccy: F.ccy, note: F.note,
```

- [ ] **Step 4: Reset `fee` after a successful save**

`save()`'s post-save form reset currently reads:

```ts
        form: { ...s.form, sym: '', amount: '', price: '', shares: '', note: '' },
```

Change to:

```ts
        form: { ...s.form, sym: '', amount: '', price: '', shares: '', fee: '', note: '' },
```

- [ ] **Step 5: Type-check**

Run: `npx tsc -b --noEmit`

Expected: still reports missing `fee` in `updateTransaction()`, `clearForm()`, `AddTransactionScreen.tsx`, and `EditTransactionDialog.tsx` (fixed in later tasks) — but no longer complains about `normalizeTransaction` or `save()`.

- [ ] **Step 6: Manual verification**

Run: `npm run dev`, open the app, go to **เพิ่มรายการ (Add Transaction)**, select ซื้อ, currency USD, symbol e.g. `TESTFEE`, amount `101`, price `1`. Without a fee field yet (added in Task 7) you can't enter `1` for fee through the UI — skip full manual verification until Task 7 is done, but confirm the page still loads and existing add-transaction flows (no fee) work exactly as before.

- [ ] **Step 7: Commit**

```bash
git add src/hooks/usePortfolioState.ts
git commit -m "Store transaction fee and use it in the shares auto-calc (save)"
```

---

## Task 4: `usePortfolioState.ts` — `updateTransaction()` and `clearForm()`

**Files:**
- Modify: `src/hooks/usePortfolioState.ts:557-630` (`updateTransaction`)
- Modify: `src/hooks/usePortfolioState.ts:409-411` (`clearForm`)

**Interfaces:**
- Consumes: same `sharesFromAmount`-equivalent inline formula as Task 3 (kept consistent, not shared — see Global Constraints)
- Produces: editing a transaction recomputes `shares` the same fee-aware way; `fee` is preserved on `updated`

- [ ] **Step 1: Apply the fee-aware shares formula in `updateTransaction()`**

`updateTransaction()` currently computes:

```ts
    const transactionTime = form.time || '00:00';
    const manualShares = parseFloat(form.shares || '');
    const shares = manualShares > 0 ? manualShares : (!isCash && price > 0 ? amount / price : 0);
```

Replace with:

```ts
    const transactionTime = form.time || '00:00';
    const fee = parseFloat(form.fee || '') || 0;
    const manualShares = parseFloat(form.shares || '');
    const grossForShares = form.type === 'ซื้อ'
      ? Math.max(0, amount - fee)
      : form.type === 'ขาย'
        ? amount + fee
        : amount;
    const shares = manualShares > 0 ? manualShares : (!isCash && price > 0 ? grossForShares / price : 0);
```

Do not change the `cash` calculation immediately below it — it's already correct (uses `amount` directly).

- [ ] **Step 2: Store `fee` on the updated `Transaction`**

The `updated: Transaction = { ... }` literal currently reads:

```ts
    const updated: Transaction = {
      ...existing,
      dt: thDate(form.date, transactionTime),
      dtISO: form.date,
      time: transactionTime,
      cls: form.cls,
      type: form.type,
      sym: needSym ? sym : '',
      amount,
      price: price || 0,
      shares,
      cash,
      ccy: form.ccy,
      note: form.note,
    };
```

Add a `fee` line:

```ts
    const updated: Transaction = {
      ...existing,
      dt: thDate(form.date, transactionTime),
      dtISO: form.date,
      time: transactionTime,
      cls: form.cls,
      type: form.type,
      sym: needSym ? sym : '',
      amount,
      price: price || 0,
      shares,
      fee: isCash ? 0 : fee,
      cash,
      ccy: form.ccy,
      note: form.note,
    };
```

- [ ] **Step 3: Reset `fee` in `clearForm()`**

`clearForm()` currently reads:

```ts
  const clearForm = useCallback(() => {
    setState((s) => ({ ...s, form: { ...s.form, sym: '', amount: '', price: '', shares: '', note: '' } }));
  }, []);
```

Change to:

```ts
  const clearForm = useCallback(() => {
    setState((s) => ({ ...s, form: { ...s.form, sym: '', amount: '', price: '', shares: '', fee: '', note: '' } }));
  }, []);
```

- [ ] **Step 4: Type-check**

Run: `npx tsc -b --noEmit`

Expected: no more errors from `usePortfolioState.ts`; remaining errors (if any) point only at `AddTransactionScreen.tsx` and `EditTransactionDialog.tsx`, fixed in Tasks 7–8.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/usePortfolioState.ts
git commit -m "Apply fee-aware shares formula and reset in updateTransaction/clearForm"
```

---

## Task 5: Defensive consistency in the fallback-only reducers

**Files:**
- Modify: `src/utils/transactions.ts:25-29` (`applyTransaction`)
- Modify: `scripts/recompute-portfolio-aggregates.mjs:60-66` (`applyTransaction`)

**Interfaces:**
- Consumes: `tx.fee` (now always present after Task 1/3, defaulting to `0`)
- Produces: no behavior change for any transaction that already has a correct `shares` value (the normal case) — only affects the rare fallback where `tx.shares` is `0`/missing

Both of these functions already prefer the transaction's own stored `shares` field over recomputing it from `amount ÷ price` — that fix shipped earlier this session. They only fall back to `amount ÷ price` when `tx.shares` is `0` or missing (e.g. corrupted legacy data). This task makes that fallback fee-aware too, for consistency, even though it will rarely execute now that `save()`/`updateTransaction()` always store a correct `shares`.

- [ ] **Step 1: Update the fallback in `src/utils/transactions.ts`**

Currently:

```ts
function applyTransaction(acc: ReplayAccumulator, tx: Transaction, fx: number): void {
  // Prefer the transaction's own recorded share count over amount÷price,
  // which is only correct when amount is a clean shares×price with no
  // tax/fees folded in.
  const shares = tx.shares > 0 ? tx.shares : (tx.price > 0 ? tx.amount / tx.price : 0);
```

Change to:

```ts
function applyTransaction(acc: ReplayAccumulator, tx: Transaction, fx: number): void {
  // Prefer the transaction's own recorded share count over amount÷price.
  // The fallback below only fires for legacy/corrupted data with no stored
  // shares — it mirrors save()'s fee-aware formula (amount already includes
  // the fee on a buy, already excludes it on a sell).
  const grossForShares = tx.type === 'ซื้อ'
    ? Math.max(0, tx.amount - tx.fee)
    : tx.type === 'ขาย'
      ? tx.amount + tx.fee
      : tx.amount;
  const shares = tx.shares > 0 ? tx.shares : (tx.price > 0 ? grossForShares / tx.price : 0);
```

- [ ] **Step 2: Update the fallback in `scripts/recompute-portfolio-aggregates.mjs`**

Currently:

```js
function applyTransaction(acc, tx, fx) {
  // Prefer the transaction's own recorded share count (e.g. read straight from
  // the broker export's own units column during import) over amount÷price,
  // which is only correct when amount is a clean shares×price with no
  // tax/fees folded in.
  const shares = tx.shares > 0 ? tx.shares : (tx.price > 0 ? tx.amount / tx.price : 0);
```

Change to:

```js
function applyTransaction(acc, tx, fx) {
  // Prefer the transaction's own recorded share count (e.g. read straight from
  // the broker export's own units column during import). The fallback below
  // only fires when no shares were recorded — it mirrors save()'s fee-aware
  // formula (amount already includes the fee on a buy, excludes it on a sell).
  const grossForShares = tx.type === 'ซื้อ'
    ? Math.max(0, tx.amount - (tx.fee || 0))
    : tx.type === 'ขาย'
      ? tx.amount + (tx.fee || 0)
      : tx.amount;
  const shares = tx.shares > 0 ? tx.shares : (tx.price > 0 ? grossForShares / tx.price : 0);
```

(This script reads raw Firestore documents with no TypeScript guarantee that `fee` exists, hence `tx.fee || 0` instead of the bare `tx.fee` used in the `.ts` file.)

- [ ] **Step 3: Type-check the TS side**

Run: `npx tsc -b --noEmit`

Expected: no errors from `src/utils/transactions.ts`.

- [ ] **Step 4: Commit**

```bash
git add src/utils/transactions.ts scripts/recompute-portfolio-aggregates.mjs
git commit -m "Make the shares fallback formula fee-aware for consistency"
```

---

## Task 6: `derive.ts` — cumulative fee totals

**Files:**
- Modify: `src/utils/derive.ts:163-204` (`DerivedPortfolio` interface)
- Modify: `src/utils/derive.ts` (inside `derivePortfolio`, near the existing `investedAllTHB`/`investedAllUSD` computation)
- Modify: `src/utils/derive.ts` (the `derivePortfolio` return object)

**Interfaces:**
- Consumes: `Transaction.fee` (Task 1)
- Produces: `DerivedPortfolio.feeAllTHB: number`, `feeAllTHBF: string`, `feeAllUSD: number`, `feeAllUSDF: string` — consumed by Task 9's Dashboard card

- [ ] **Step 1: Add the four new fields to `DerivedPortfolio`**

`DerivedPortfolio` currently has, among others:

```ts
  investedAllF: string;
  investedAllUSD: number;
  investedAllUSDF: string;
```

Add the fee fields directly after them:

```ts
  investedAllF: string;
  investedAllUSD: number;
  investedAllUSDF: string;
  feeAllTHB: number;
  feeAllTHBF: string;
  feeAllUSD: number;
  feeAllUSDF: string;
```

- [ ] **Step 2: Compute the totals in `derivePortfolio`**

Find the existing `investedAllTHB`/`investedAllUSD` computation:

```ts
  const investedAllTHB = state.txs
    .filter((tx) => tx.type === 'ซื้อ' && tx.ccy === 'THB')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const investedAllUSD = state.txs
    .filter((tx) => tx.type === 'ซื้อ' && tx.ccy === 'USD')
    .reduce((sum, tx) => sum + tx.amount, 0);
```

Add the fee totals right after (note: fees apply to **both** ซื้อ and ขาย, unlike `investedAllTHB`/`investedAllUSD` which is buy-only):

```ts
  const feeAllTHB = state.txs
    .filter((tx) => (tx.type === 'ซื้อ' || tx.type === 'ขาย') && tx.ccy === 'THB')
    .reduce((sum, tx) => sum + tx.fee, 0);
  const feeAllUSD = state.txs
    .filter((tx) => (tx.type === 'ซื้อ' || tx.type === 'ขาย') && tx.ccy === 'USD')
    .reduce((sum, tx) => sum + tx.fee, 0);
```

- [ ] **Step 3: Return the formatted fields**

Find this part of the `derivePortfolio` return object:

```ts
    investedAllF: f0(investedAllTHB),
    investedAllUSD,
    investedAllUSDF: f2(investedAllUSD),
```

Add the fee fields directly after:

```ts
    investedAllF: f0(investedAllTHB),
    investedAllUSD,
    investedAllUSDF: f2(investedAllUSD),
    feeAllTHB,
    feeAllTHBF: f0(feeAllTHB),
    feeAllUSD,
    feeAllUSDF: f2(feeAllUSD),
```

- [ ] **Step 4: Type-check**

Run: `npx tsc -b --noEmit`

Expected: clean (Tasks 1–6 are all TypeScript files and should now compile with no errors related to `fee`).

- [ ] **Step 5: Commit**

```bash
git add src/utils/derive.ts
git commit -m "Compute cumulative all-time fee totals split by native currency"
```

---

## Task 7: `AddTransactionScreen.tsx` — fee input and preview

**Files:**
- Modify: `src/screens/AddTransactionScreen.tsx`

**Interfaces:**
- Consumes: `PortfolioState['form'].fee` (Task 1), `setFormField` (existing prop, unchanged signature)
- Produces: a visible "ค่าธรรมเนียม" input the user can fill in when adding a ซื้อ/ขาย transaction

- [ ] **Step 1: Compute the fee-aware preview**

The preview computation currently reads:

```ts
  const amt = parseFloat(F.amount) || 0;
  const prc = parseFloat(F.price) || 0;
  const manualShares = parseFloat(F.shares) || 0;
  const pShares = manualShares > 0 ? manualShares : (!isCashCls && prc > 0 ? amt / prc : 0);
```

Change to:

```ts
  const amt = parseFloat(F.amount) || 0;
  const prc = parseFloat(F.price) || 0;
  const fee = parseFloat(F.fee) || 0;
  const manualShares = parseFloat(F.shares) || 0;
  const grossForShares = F.type === 'ซื้อ'
    ? Math.max(0, amt - fee)
    : F.type === 'ขาย'
      ? amt + fee
      : amt;
  const pShares = manualShares > 0 ? manualShares : (!isCashCls && prc > 0 ? grossForShares / prc : 0);
```

- [ ] **Step 2: Update the hint banner text**

Currently:

```tsx
          <span>💡 เลือก<b>ประเภทสินทรัพย์</b>และ<b>สกุลเงิน</b>ก่อน — ระบบคำนวณ<b>จำนวนหน่วย</b>ให้อัตโนมัติจากจำนวนเงิน÷ราคา แต่ถ้ามีภาษี/ค่าธรรมเนียมรวมอยู่ในจำนวนเงิน กรอก<b>จำนวนหน่วยจริง</b>เองได้</span>
```

Change to:

```tsx
          <span>💡 <b>จำนวนเงิน</b> = ยอดที่จ่าย/ได้รับจริงทั้งหมด (รวมค่าธรรมเนียมตอนซื้อ, หักค่าธรรมเนียมแล้วตอนขาย) — กรอก<b>ค่าธรรมเนียม</b>แยกไว้ ระบบจะคำนวณ<b>จำนวนหน่วย</b>ให้ถูกต้องอัตโนมัติ หรือจะกรอก<b>จำนวนหน่วยจริง</b>เองก็ได้</span>
```

- [ ] **Step 3: Add the fee input, shown only for ซื้อ/ขาย**

The units input currently reads:

```tsx
          {!isCashCls && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>{unitsLabel} (ไม่บังคับ — เว้นว่างให้คำนวณอัตโนมัติ)</div>
              <input type="number" step="0.0001" className="input-focus" value={F.shares} onChange={onText('shares')} placeholder="เว้นว่าง = คำนวณจากจำนวนเงิน÷ราคา" style={inputStyle} />
            </div>
          )}
```

Add a new fee input directly after it:

```tsx
          {!isCashCls && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>{unitsLabel} (ไม่บังคับ — เว้นว่างให้คำนวณอัตโนมัติ)</div>
              <input type="number" step="0.0001" className="input-focus" value={F.shares} onChange={onText('shares')} placeholder="เว้นว่าง = คำนวณจากจำนวนเงิน÷ราคา" style={inputStyle} />
            </div>
          )}
          {!isCashCls && (F.type === 'ซื้อ' || F.type === 'ขาย') && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#1E8C86', marginBottom: 6 }}>ค่าธรรมเนียม (คอมมิชชั่น+VAT, ไม่บังคับ)</div>
              <input type="number" step="0.01" className="input-focus" value={F.fee} onChange={onText('fee')} placeholder="0.00" style={inputStyle} />
            </div>
          )}
```

- [ ] **Step 4: Type-check**

Run: `npx tsc -b --noEmit`

Expected: clean.

- [ ] **Step 5: Manual verification**

Run: `npm run dev`, open **เพิ่มรายการ**, select ซื้อ, USD, symbol `TESTFEE`, amount `101`, price `1`, fee `1`.

Expected in the preview strip: "จำนวนหน่วย 100.0000" (not 101). Change type to ขาย, amount `99`, price `1`, fee `1` → preview shows "จำนวนหน่วย 100.0000" again (not 98 or 99).

Switch class to `กองทุน` (fund) — the fee input should not show for ปันผล/ภาษี/อื่นๆ types even for stock/fund classes; only ซื้อ/ขาย should show it.

- [ ] **Step 6: Commit**

```bash
git add src/screens/AddTransactionScreen.tsx
git commit -m "Add fee input to Add Transaction form with fee-aware shares preview"
```

---

## Task 8: `EditTransactionDialog.tsx` — fee input and prefill

**Files:**
- Modify: `src/components/EditTransactionDialog.tsx`

**Interfaces:**
- Consumes: `Transaction.fee` (Task 1)
- Produces: editing an existing transaction shows and lets you change its fee

- [ ] **Step 1: Prefill `fee` in the dialog's initial form state**

The `useState<TxForm>` initializer currently reads:

```tsx
  const [form, setForm] = useState<TxForm>({
    date: transaction.dtISO,
    time: transaction.time,
    cls: transaction.cls,
    ccy: transaction.ccy,
    type: transaction.type,
    sym: transaction.sym,
    amount: String(transaction.amount),
    price: transaction.price > 0 ? String(transaction.price) : '',
    shares: transaction.shares > 0 ? String(transaction.shares) : '',
    note: transaction.note,
  });
```

Add a `fee` line:

```tsx
  const [form, setForm] = useState<TxForm>({
    date: transaction.dtISO,
    time: transaction.time,
    cls: transaction.cls,
    ccy: transaction.ccy,
    type: transaction.type,
    sym: transaction.sym,
    amount: String(transaction.amount),
    price: transaction.price > 0 ? String(transaction.price) : '',
    shares: transaction.shares > 0 ? String(transaction.shares) : '',
    fee: transaction.fee > 0 ? String(transaction.fee) : '',
    note: transaction.note,
  });
```

- [ ] **Step 2: Add the fee input, shown only for ซื้อ/ขาย**

The units input currently reads:

```tsx
          {form.cls !== 'cash' && (
            <label>จำนวนหน่วย (เว้นว่าง = คำนวณจากจำนวนเงิน÷ราคา)
              <input type="number" step="0.0001" className="input-focus" value={form.shares} onChange={onText('shares')} style={fieldStyle} />
            </label>
          )}
```

Add a fee input directly after it:

```tsx
          {form.cls !== 'cash' && (
            <label>จำนวนหน่วย (เว้นว่าง = คำนวณจากจำนวนเงิน÷ราคา)
              <input type="number" step="0.0001" className="input-focus" value={form.shares} onChange={onText('shares')} style={fieldStyle} />
            </label>
          )}
          {form.cls !== 'cash' && (form.type === 'ซื้อ' || form.type === 'ขาย') && (
            <label>ค่าธรรมเนียม (คอมมิชชั่น+VAT)
              <input type="number" step="0.01" className="input-focus" value={form.fee} onChange={onText('fee')} style={fieldStyle} />
            </label>
          )}
```

- [ ] **Step 3: Type-check**

Run: `npx tsc -b --noEmit`

Expected: clean — this was the last file with a `TxForm`/`Transaction` literal missing `fee`.

- [ ] **Step 4: Manual verification**

Run: `npm run dev`, open **ประวัติ (History)**, edit the ซื้อ transaction created in Task 7's manual check (or any existing ซื้อ transaction), confirm the "ค่าธรรมเนียม" field appears and is editable, save, and confirm the transaction's shares/avg cost update as expected. Switch the transaction's type to ปันผล in the dialog and confirm the fee input disappears.

- [ ] **Step 5: Commit**

```bash
git add src/components/EditTransactionDialog.tsx
git commit -m "Add fee input to Edit Transaction dialog with correct prefill"
```

---

## Task 9: `DashboardScreen.tsx` — cumulative fee card

**Files:**
- Modify: `src/screens/DashboardScreen.tsx`

**Interfaces:**
- Consumes: `DerivedPortfolio.feeAllTHB`, `feeAllTHBF`, `feeAllUSD`, `feeAllUSDF` (Task 6)
- Produces: a fifth Dashboard summary card, "ค่าธรรมเนียมสะสมทั้งหมด"

- [ ] **Step 1: Add the fee card to the summary grid**

The four-card grid currently ends with the "realized" card and its closing tags:

```tsx
        <div style={{ background: '#fff', borderRadius: 16, borderLeft: `6px solid ${realizedBorder}`, boxShadow: `0 4px 16px ${realizedShadow}`, padding: '16px 18px' }}>
          <div style={{ fontSize: 13, color: '#5A7D7A', fontWeight: 600 }}>🪙 {hasYear ? `รายได้ใน${scopeName}` : 'รายได้รับรู้แล้ว (ปันผล+ขาย)'}</div>
          <div style={{ font: '700 28px Mitr,sans-serif', color: realizedColor, marginTop: 4 }}>฿{hasYear ? d.realizedScopedF : d.realizedTotalF}</div>
          <div style={{ fontSize: 13, color: '#5A7D7A', marginTop: 2 }}>{hasYear ? `ปันผลและกำไรขาย · ${scopeCaption}` : `ปันผลสุทธิ ฿${d.divTotalF} · กำไรขาย ฿${d.realizedF}`}</div>
        </div>
      </div>
```

Insert a new card between the realized card's closing `</div>` and the grid's closing `</div>`:

```tsx
        <div style={{ background: '#fff', borderRadius: 16, borderLeft: `6px solid ${realizedBorder}`, boxShadow: `0 4px 16px ${realizedShadow}`, padding: '16px 18px' }}>
          <div style={{ fontSize: 13, color: '#5A7D7A', fontWeight: 600 }}>🪙 {hasYear ? `รายได้ใน${scopeName}` : 'รายได้รับรู้แล้ว (ปันผล+ขาย)'}</div>
          <div style={{ font: '700 28px Mitr,sans-serif', color: realizedColor, marginTop: 4 }}>฿{hasYear ? d.realizedScopedF : d.realizedTotalF}</div>
          <div style={{ fontSize: 13, color: '#5A7D7A', marginTop: 2 }}>{hasYear ? `ปันผลและกำไรขาย · ${scopeCaption}` : `ปันผลสุทธิ ฿${d.divTotalF} · กำไรขาย ฿${d.realizedF}`}</div>
        </div>
        <div style={{ background: '#fff', borderRadius: 16, borderLeft: '6px solid #B0A6D9', boxShadow: '0 4px 16px rgba(176,166,217,.18)', padding: '16px 18px' }}>
          <div style={{ fontSize: 13, color: '#5A7D7A', fontWeight: 600 }}>🧾 ค่าธรรมเนียมสะสมทั้งหมด (คอมมิชชั่น+VAT)</div>
          <div style={{ font: '700 28px Mitr,sans-serif', color: '#5A4E8A', marginTop: 4 }}>฿{d.feeAllTHBF}</div>
          {d.feeAllUSD > 0 && (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
              <div style={{ font: '700 22px Mitr,sans-serif', color: '#5A4E8A' }}>${d.feeAllUSDF}</div>
              <div style={{ fontSize: 13, color: '#5A7D7A' }}>(USD)</div>
            </div>
          )}
        </div>
      </div>
```

- [ ] **Step 2: Type-check**

Run: `npx tsc -b --noEmit`

Expected: clean.

- [ ] **Step 3: Build**

Run: `npm run build`

Expected: succeeds (same warning about chunk size as before is fine — that's pre-existing and out of scope).

- [ ] **Step 4: Manual verification**

Run: `npm run dev`, open **หน้าหลัก (Dashboard)**. Before any fees exist, confirm the new "ค่าธรรมเนียมสะสมทั้งหมด (คอมมิชชั่น+VAT)" card reads "฿0" with no $ line. After completing Task 7/8's manual checks (a ซื้อ with fee 1 USD and a ขาย with fee 1 USD), confirm the card now shows a $ line totaling 2.00 (USD) — native USD, no FX conversion — and the ฿ line stays at 0 (no THB-fee transactions recorded).

- [ ] **Step 5: Commit**

```bash
git add src/screens/DashboardScreen.tsx
git commit -m "Add cumulative fee card to Dashboard"
```

---

## Plan Self-Review Notes

- **Spec coverage:** every "Where it changes" bullet in the spec maps to a task: types/seed → Task 1; shares formula in save/update → Tasks 3–4; transactions.ts/recompute script fallback → Task 5; derive.ts fee totals → Task 6; AddTransactionScreen → Task 7; EditTransactionDialog → Task 8; DashboardScreen → Task 9. The spec's explicit "no changes needed" call-outs (cash, avg cost, `investedAll`, realized P&L, `realizedInScope`/`buildLiveChart`/`deriveHoldingRows`) are intentionally **not** tasks — confirmed correct by reading the current source during planning.
- **No placeholders:** every step shows the exact before/after code; no "add validation" or "handle edge cases" hand-waving.
- **Type consistency:** `fee: number` (Transaction) / `fee: string` (TxForm) used identically across Tasks 1, 3, 4, 7, 8. `feeAllTHB`/`feeAllTHBF`/`feeAllUSD`/`feeAllUSDF` used identically across Tasks 6 and 9.
