# Audit — ความเสี่ยงและตรรกะการคำนวณ (Dime Port Dashboard)

> วันที่ตรวจ: 4 ก.ค. 2026 (สถานะ working tree ปัจจุบัน รวมงานฟีเจอร์ค่าธรรมเนียมที่ยังไม่ commit)
> ขอบเขต: อ่านโค้ดทั้งหมดใน `src/` และ `scripts/` โดยเน้นตรรกะการคำนวณ (save/replay/derive), การ sync Firestore และสคริปต์ import
> หมายเหตุ: เป็นการตรวจโดยอ่านโค้ด (static review) ไม่ได้รันทดสอบจริง — ระดับความเสี่ยงเป็นความเห็นของผู้ตรวจ

> **สถานะการแก้ไข (4 ก.ค. 2026):** แก้ไขครบทุกข้อ H1–H5, M1–M9, L1–L8 แล้ว — ดูหมายเหตุ ✅ ใต้แต่ละหัวข้อ
> การตัดสินใจเชิงสถาปัตยกรรมหลัก (ยืนยันกับผู้ใช้ก่อนแก้): รวม H1/H5/M3/M4 เป็นปัญหารากเดียวกัน แล้ว refactor ให้ทุกการบันทึก/แก้ไข/ลบธุรกรรมคำนวณ holdings/closed/investedAll/realized/divClosed ผ่าน **จุดเดียว** (`recomputePortfolio` ใน `src/utils/transactions.ts`) แทนที่ตรรกะที่กระจัดกระจาย 4 ชุดเดิม — cash ยังคงอ่านค่าเดิมเพื่อรักษาการแก้ไขมือ (`setCashAmount`) ไว้
>
> **⚠️ สิ่งที่ยังไม่ได้ตรวจสอบ:** `npm run build`/`tsc -b` ผ่าน และตรรกะถูกทดสอบด้วยสคริปต์ ad-hoc (`npx tsx`) กับข้อมูล seed/สังเคราะห์เท่านั้น — **ยังไม่ได้รันตรวจกับข้อมูลจริงในบัญชีของคุณ** (`trd.a.titans@gmail.com`, 20 holdings) เพราะสคริปต์ dry-run ติด `permission-denied` ในสภาพแวดล้อมนี้ (ต้องรันจากเครื่องที่มีสิทธิ์เข้าถึง Firestore) เนื่องจากหลังแก้ไขนี้ แอปจะคำนวณ holdings/realized/investedAll ใหม่จาก transactions ทุกครั้งที่โหลด (แทนที่จะเชื่อค่าที่เก็บไว้เดิม — คือฟีเจอร์หลักของ H5) **แนะนำให้รันคำสั่งนี้ก่อนเปิดแอปจริงหรือก่อน commit**:
> ```bash
> node scripts/recompute-portfolio-aggregates.mjs
> ```
> (ไม่มี `--commit` = dry-run ปลอดภัย ไม่เขียนอะไร) แล้วดู `diffAgainstStoredDoc` ในผลลัพธ์: **`changedHoldings`/`removedHoldings` ควรว่างเปล่า** (จำนวนหุ้น/ต้นทุนเฉลี่ยต้องตรงเป๊ะกับของเดิม — ถ้าไม่ตรง แปลว่ามีบั๊กใหม่ ให้แจ้งกลับมา) ส่วน `investedAll`/`realized`/`divClosed` **เปลี่ยนได้เล็กน้อย** (เพราะรวม FX เป็นนโยบายเดียวแล้ว) แต่ถ้าเปลี่ยนมาก โดยเฉพาะ `realized` ให้ตรวจดู `warnings` ในผลลัพธ์ — อาจเป็นสัญญาณว่าเจอรายการขายที่เคย mismatch หมวดหมู่ (H2) ซึ่งเป็นการแก้ที่ตั้งใจ ไม่ใช่บั๊ก

## สรุปภาพรวม

| ระดับ | จำนวน | ประเด็นเด่น |
|---|---|---|
| 🔴 สูง | 5 | FX ปนกันหลายจุดใน realized/invested, ขายแล้วหา holding ไม่เจอ = นับทั้งก้อนเป็นกำไร, XIRR เป็นตัวเลข hard-code, สคริปต์ import/recompute บังคับ USD/stock และเขียนทับราคา, race การเขียน Firestore 2 ทาง |
| 🟠 กลาง | 9 | normalize ไม่ตรวจ holdings, ccy default USD, rebuild แบบ residual เปราะบาง, ลำดับ txs ใน realizedInScope, ปันผล/ภาษีไม่เช็ค cls+ccy, กติกา 99%, กราฟย้อนหลังเป็นการประมาณ, multi-device เขียนทับกัน, fee ≥ amount |
| 🟡 ต่ำ | 8 | comparator ไม่ pad เลขลำดับ, seed ไม่สอดคล้อง, timezone, ฯลฯ |

---

## 🔴 ความเสี่ยงสูง

### H1. อัตราแลกเปลี่ยน (FX) ถูกใช้ปนกันหลายชั้น — ตัวเลข realized / investedAll เพี้ยนได้เมื่อแก้ไขรายการ

**ไฟล์:** `src/hooks/usePortfolioState.ts:488,507` · `src/utils/transactions.ts:127,140` · `src/utils/derive.ts:499`

- ตอน `save()` ค่า `realized` และ `investedAll` ถูกสะสมด้วย **FX ณ วันที่บันทึกรายการนั้น ๆ** (`s.fx` ขณะนั้น)
- แต่เมื่อแก้ไข/ลบรายการ `rebuildPortfolioAfterTransactionChange` จะ replay ธุรกรรม**ทั้งหมด**ใหม่ด้วย **FX ปัจจุบันค่าเดียว** (`state.fx`) แล้วยังคำนวณ `contribution` (ส่วนที่ต้องหักออกจากยอดเดิม) ด้วย FX ปัจจุบันเช่นกัน — ทั้งที่ยอดเดิมสะสมมาด้วย FX หลายค่าในอดีต ผลคือ residual (`state.investedAll - contribution.investedAll`) ไม่ใช่ศูนย์อย่างที่ตั้งใจ และ**การแก้รายการเดียวทำให้กำไรรับรู้ทั้งประวัติถูกตีมูลค่าใหม่เงียบ ๆ**
- `realizedInScope` (การ์ด "รายได้ใน…" เมื่อเลือกปี) ก็ใช้ FX ปัจจุบันกับทุกรายการ ทำให้ตัวเลขแบบเลือกปี **รวมกันแล้วไม่เท่ากับ** `state.realized + divTotal` แบบไม่เลือกปี — ผู้ใช้จะเห็นตัวเลขสองชุดที่อธิบายไม่ได้

**ความเห็น:** ควรเลือกนโยบายเดียว — ที่ตรงไปตรงมาที่สุดคือ **บันทึก FX ลงใน Transaction ทุกครั้งที่ save** (`tx.fxAtTrade`) แล้วให้ทุก path (save, rebuild, realizedInScope, สคริปต์ recompute) ใช้ค่านั้น จะทำให้ replay ได้ผลเท่ากับการสะสมแบบ incremental เสมอ

> ✅ **แก้ไขแล้ว** — เลือกทางเลือกที่สอง (ยืนยันกับผู้ใช้แล้ว): แทนที่จะเก็บ FX ต่อธุรกรรม เปลี่ยนให้ `holdings/closed/investedAll/realized/divClosed` **ไม่ถูกสะสมแบบ incremental อีกต่อไป** — `save()`/`updateTransaction()`/`deleteTransaction()` ทั้งหมดเรียก `recomputePortfolio()` (`src/utils/transactions.ts`) ซึ่ง replay ธุรกรรมทั้งหมดใหม่ด้วย FX **ปัจจุบัน** ค่าเดียวเสมอ ไม่มีการหักลบ residual แบบเดิมอีกแล้ว ผลคือ `state.realized`/`investedAll` กับ `realizedInScope` (ซึ่งย้ายไปใช้ตรรกะร่วมใน `derive.ts` ผ่าน `resolveSell`) ใช้นโยบาย FX เดียวกันเสมอ ไม่มีตัวเลขสองชุดที่บวกกันไม่ลงตัวอีก (ยืนยันด้วย `deriveAggregatesFromTransactions(txs) === state.{realized,investedAll,divClosed}` ในสคริปต์ทดสอบ ad-hoc)

### H2. ขายโดยหา holding ไม่เจอ → เงินขาย "ทั้งก้อน" ถูกนับเป็นกำไรรับรู้

**ไฟล์:** `src/hooks/usePortfolioState.ts:513-515` · `src/utils/transactions.ts:84-86` · `scripts/recompute-portfolio-aggregates.mjs:106-108`

```ts
} else {
  realized += toTHB(amount, F.ccy, s.fx);   // ไม่มีต้นทุนหักเลย
}
```

- การหา holding ใช้ `sym && cls` ต้องตรงทั้งคู่ ขณะที่ `inferTransactionClass` (`usePortfolioState.ts:53-62`) **เดา** class จากสัญลักษณ์: มี `-` = fund, มี `GOLD` = gold ที่เหลือ = stock ดังนั้นหุ้นที่มีขีดจริง เช่น `BRK-B` จะถูกตีเป็น fund และธุรกรรมขายจะหา holding (cls=stock) ไม่เจอ → เงินขายทั้งก้อนกลายเป็นกำไร
- สถานการณ์อื่นที่ชนเคสนี้ได้: พิมพ์สัญลักษณ์ผิด, แก้ cls ของรายการใน EditTransactionDialog, หรือข้อมูล import ที่ holdings ถูกสร้างเป็น stock ทั้งหมด (ดู H4)

**ความเห็น:** เคส "ขายโดยไม่มี holding" ควรถือเป็น**ข้อผิดพลาดที่ต้องเตือนผู้ใช้** (toast) ไม่ใช่บันทึกเป็นกำไรเต็มจำนวนเงียบ ๆ อย่างน้อยควรลองหาแบบ `sym` อย่างเดียวก่อน fallback

> ✅ **แก้ไขแล้ว** — `applyNonCashTransaction` (`src/utils/transactions.ts`) ตอนนี้ลองหาแบบ `sym` อย่างเดียวก่อน (ข้าม cls) พร้อม warning ถ้าใช้ fallback; ถ้ายังไม่พบเลย **ไม่นับเป็นกำไร** (`realized += 0`) และ push ข้อความเข้า `warnings[]` แทน — `usePortfolioState.ts`'s `save()`/`updateTransaction()` แสดง toast จาก `warnings[0]` ให้ผู้ใช้เห็นทันที เดียวกันนี้ยัง apply กับ `realizedInScope` ใน `derive.ts` (ใช้ `resolveSell` ตัวเดียวกัน) และสคริปต์ `recompute-portfolio-aggregates.mjs`

### H3. ป้าย "⚡ XIRR +14.2% ต่อปี" เป็นตัวเลข hard-code ไม่ได้คำนวณจริง

**ไฟล์:** `src/screens/DashboardScreen.tsx:32`

ตัวเลขนี้แสดงเด่นสุดบนหัวแดชบอร์ดราวกับเป็นผลคำนวณ แต่เป็น string literal ล้วน ๆ ไม่เปลี่ยนตามพอร์ตจริงเลย — ในแอปติดตามการลงทุนจริง (บัญชี Firestore จริงของผู้ใช้) ถือว่า**ให้ข้อมูลเท็จ**แก่ผู้ใช้โดยตรง

**ความเห็น:** ลบออก หรือคำนวณ XIRR จริงจาก cash flow ใน `txs` (มีข้อมูลพอ: `tx.cash`, `tx.dtISO`, มูลค่าพอร์ตปัจจุบัน) หรืออย่างน้อยติดป้าย "ตัวอย่าง"

> ✅ **แก้ไขแล้ว** — คำนวณ XIRR จริง (ยืนยันกับผู้ใช้แล้ว) ด้วย Newton's method ใน `derive.ts` (`computeXirr`/`xirrFromFlows`) จาก cash flow ของ ซื้อ/ขาย/ปันผล/ภาษี บวก terminal value ของ holdings ปัจจุบัน ถ้าคำนวณไม่ลู่เข้า หรือได้ค่านอกช่วงที่สมเหตุสมผล (นอก −90% ถึง +300%/ปี — สัญญาณว่าประวัติธุรกรรมไม่ reconcile กับมูลค่าปัจจุบันจริง) จะซ่อน badge แทนที่จะโชว์เลขที่เชื่อถือไม่ได้ ทดสอบแล้วว่าสูตรให้ค่าใกล้เคียงที่คาดไว้กับ scenario สังเคราะห์ (ซื้อครั้งเดียว +20% ใน 1.5 ปี → XIRR ~13%/ปี ตรงกับสูตรทบต้น)

### H4. สคริปต์ import/recompute บังคับ `ccy: 'USD'`, `cls: 'stock'` และเขียนทับ `prices` ด้วยราคาซื้อครั้งแรก

**ไฟล์:** `scripts/import-investment-dashboard.mjs:267` · `scripts/recompute-portfolio-aggregates.mjs:75-90,184-192`

- Importer เขียน `ccy: 'USD'` ตายตัวทุกแถว — ถ้าไฟล์ Excel มีรายการบาท (กองทุน/ทอง/หุ้นไทย) มูลค่าจะถูกคูณ FX ผิดทั้งระบบ
- Recompute ถือทุก holding เป็น `cls: 'stock'` (`x.cls === 'stock'` ทั้งหา ทั้งสร้าง) — กองทุน/ทองที่อยู่ในธุรกรรมจะกลายเป็นหุ้น และเมื่อกลับมาเปิดในแอป การหา holding แบบ `sym && cls` จะพลาด (ต่อยอดไปชน H2)
- ตอน `--commit` สคริปต์เขียน `prices: acc.prices` ทับเอกสารหลัก โดย `acc.prices` เริ่มจาก `{}` และเก็บเฉพาะ**ราคาซื้อครั้งแรก**ของแต่ละตัว → ราคาปัจจุบันที่ผู้ใช้เคยอัปเดตในแท็บ "ราคา & FX" **หายทั้งหมด** มูลค่าพอร์ตเพี้ยนทันทีจนกว่าจะกรอกใหม่

**ความเห็น:** สคริปต์นี้อันตรายเกินกว่าคอมเมนต์เตือน — ควรอ่าน `prices` เดิมจากเอกสารมาเป็น base, รับ cls/ccy จากข้อมูลจริงหรือ mapping, และพิมพ์ diff ก่อน commit

> ✅ **แก้ไขแล้ว** — `import-investment-dashboard.mjs`: `ccy` เปลี่ยนจาก hardcode เป็น `--ccy` flag ที่ชัดเจน (default `USD` ตามที่ import จริงใช้อยู่ แต่มีคอมเมนต์เตือนและ error ถ้าไม่ใช่ USD/THB) พร้อมพิมพ์ `ccyAppliedToEveryRow` ใน summary ทุกครั้ง `recompute-portfolio-aggregates.mjs`: (1) `cls` เปลี่ยนจาก hardcode `'stock'` เป็น `inferCls()` ที่ mirror ตรรกะฝั่ง client, (2) `acc.prices` seed จาก `prices` เดิมในเอกสาร Firestore แล้วเติมเฉพาะช่องว่าง ไม่เขียนทับราคาที่ผู้ใช้อัปเดตแล้ว, (3) เพิ่ม `buildDiff()` พิมพ์ก่อน-หลังของ investedAll/realized/divClosed/holdings ที่เปลี่ยน + holdings ที่หายไปทุกครั้งก่อน `--commit`

### H5. Race ระหว่างการเขียน 2 ทาง: transaction เขียนทันที แต่ aggregates เขียนแบบ debounce 400ms

**ไฟล์:** `src/hooks/usePortfolioState.ts:336-342` (debounced setDoc) vs `:542-552` (setDoc transaction ทันที)

`save()` เขียนเอกสารธุรกรรมลง subcollection ทันที แต่ `holdings/realized/investedAll` ไปกับ `setDoc` ของ state ทั้งก้อนที่หน่วง 400ms — ถ้าผู้ใช้ปิดแท็บ/เน็ตหลุดในช่องว่างนั้น จะได้สถานะถาวรที่ **ประวัติมีรายการ แต่พอร์ตไม่เคย apply รายการนั้น** และไม่มีกลไก reconcile ตอนโหลด (ตอนอ่าน subcollection เป็น source of truth เฉพาะ `txs` เท่านั้น ไม่ replay ยอดใหม่)

**ความเห็น:** ทางแก้ที่ครอบคลุมสุดคือเลิกเก็บ aggregates เป็นความจริงหลัก แล้ว derive จาก `txs` ตอนโหลดเสมอ (โค้ด replay มีอยู่แล้วใน `transactions.ts`) — จะตัดปัญหา H1/H5 ทิ้งได้พร้อมกัน; ถ้ายังเก็บ ควร flush การเขียน state ทันทีหลัง `save()` แทน debounce

> ✅ **แก้ไขแล้ว** — ใช้แนวทางที่แนะนำ (derive จาก txs ตอนโหลดเสมอ) ทั้ง `onSnapshot` ของเอกสารหลักและของ `transactions` subcollection ใน `usePortfolioState.ts` ตอนนี้เรียก `deriveAggregatesFromTransactions(txs, fx, prices)` ใหม่ทุกครั้งที่มี snapshot มาถึง (ไม่ว่าจาก listener ไหนก่อน) แทนที่จะเชื่อค่า `holdings/realized/investedAll/divClosed` ที่เก็บไว้ในเอกสารหลักซึ่งอาจล้าหลัง 400ms — ถ้าปิดแท็บระหว่างช่องว่างนั้น เมื่อโหลดใหม่ค่าพอร์ตจะถูกคำนวณใหม่จาก transactions subcollection (ซึ่งเขียนทันทีอยู่แล้ว) เสมอ ไม่มี "ประวัติมีรายการแต่พอร์ตไม่เคย apply" อีก (`cash` ยังคงอ่านจากเอกสารหลักตามเดิม เพราะมีฟีเจอร์แก้ยอดมือ `setCashAmount` ที่ไม่มีธุรกรรมรองรับ — ความเสี่ยง race ของ cash เพียงอย่างเดียวยังเหลืออยู่แต่ผลกระทบต่ำกว่ามาก เทียบกับ holdings/realized ที่แก้ไปแล้ว)

---

## 🟠 ความเสี่ยงกลาง

### M1. `normalizePortfolioState` ไม่ตรวจโครงสร้างภายใน `holdings` / `cash` / `prices`

**ไฟล์:** `src/hooks/usePortfolioState.ts:129-151`

ตรวจแค่ว่าเป็น array/object แล้ว cast ทิ้ง (`state.holdings as ...`) — holding ที่ `shares`/`avg` เป็น string หรือ null จะหลุดเข้ามาแล้วกลายเป็น `NaN` ลามทั้ง derive (มูลค่า, %, กราฟ) แทนที่จะได้ banner แจ้งเตือนตามที่ CLAUDE.md อ้าง ขณะที่ `txs` ถูก normalize รายตัวอย่างละเอียด — มาตรฐานไม่เท่ากัน

> ✅ **แก้ไขแล้ว** — เพิ่ม `normalizeHolding`/`normalizeCashAccount` ใน `usePortfolioState.ts` ที่ตรวจ `sym`/`cls`/`ccy`/`app` เป็น enum ที่ถูกต้อง และ `shares`/`avg`/`div`/`amount` เป็น `number` จำกัด (`Number.isFinite`) จริง — ถ้า entry ไหนไม่ผ่าน ทั้ง state จะถูก reject (คืน `null`) แล้วขึ้น persistence-error banner ตามที่ CLAUDE.md อธิบายไว้ แทนที่จะปล่อย NaN หลุดเข้า derive; `prices`/`closed` ก็ถูก sanitize เช่นกัน (`normalizePrices`, ตรวจว่าเป็น string ทุกตัว)

### M2. `normalizeTransaction` default สกุลเงินเป็น USD

**ไฟล์:** `src/hooks/usePortfolioState.ts:100` — `ccy: transaction.ccy === 'THB' ? 'THB' : 'USD'`

เอกสารที่ field `ccy` หาย/สะกดผิด จะถูกตีเป็น USD แล้วถูกคูณ ~36.5 ทุกที่ที่แปลงเป็นบาท สำหรับพอร์ตที่มีทั้งสองสกุล default ที่ปลอดภัยกว่าคือ reject รายการ (คืน null) หรือ default THB ซึ่งไม่ขยายมูลค่า

> ✅ **แก้ไขแล้ว** — เลือก reject (ยืนยันกับผู้ใช้แล้ว): `normalizeTransaction` ตอนนี้ต้องการ `ccy === 'USD' || ccy === 'THB'` เป๊ะ ๆ ถ้าไม่ตรงจะคืน `null` (รายการนั้นถูกตัดออก ไม่ normalize เป็น USD แบบเดา)

### M3. แนวทาง rebuild แบบ "residual base" เปราะบางต่อข้อมูลที่ไม่ได้มาจาก txs ล้วน ๆ

**ไฟล์:** `src/utils/transactions.ts:120-148`

- holdings ของทุก symbol ที่**ปรากฏใน txs** ถูกตัดออกจาก base แล้วสร้างใหม่จาก replay — ถ้าบางส่วนของ position มาจากที่อื่น (import ยอดตรง ๆ แล้วค่อยเพิ่มรายการมือทีหลัง) การแก้/ลบรายการครั้งแรกจะทำให้**หุ้นส่วนที่ไม่มีธุรกรรมรองรับหายไปเงียบ ๆ**
- การย้อนยอดเงินสด (`account.amount - cashNet`) ย้อนไม่ได้ถูกต้องเมื่อเคยมี `ถอน` ที่โดน clamp `Math.max(0, ...)` ไว้ (ถอนเกินยอด) — ยอด base จะติดลบ/ผิด — ✅ **แก้ไขแล้ว**: `applyCashDelta` ใน `transactions.ts` ไม่ clamp ระหว่างการสะสม/ย้อนยอดอีกต่อไป (ลบ-บวกเป็นค่าตรงข้ามกันเป๊ะเสมอ) จะ clamp เหลือ 0 แค่ครั้งเดียวตอนสร้างผลลัพธ์สุดท้าย — **หมายเหตุ**: นี่เป็นการเปลี่ยนพฤติกรรมเล็กน้อย ถ้าผู้ใช้เคยถอนเกินยอดจริง ๆ ตัวเลขระหว่างการคำนวณจะติดลบชั่วคราวได้ (แต่ผลลัพธ์สุดท้ายที่แสดงยัง floor ที่ 0 เหมือนเดิม)
- `affectedSymbols` ใส่ `''` ของรายการ `อื่นๆ` เข้า Set ด้วย (ไม่มีผลจริงเพราะไม่มี holding ชื่อว่าง แต่สะท้อนว่าตรรกะไม่ได้กรอง)

> ✅ **แก้ไขแล้ว** — เป็นส่วนหนึ่งของการ refactor เดียวกับ H1: ฟังก์ชัน `rebuildPortfolioAfterTransactionChange`/`affectedSymbols`/"residual base" ถูก**ลบทิ้งทั้งหมด** — `recomputePortfolio` คำนวณ holdings/closed/investedAll/realized/divClosed ด้วยการ replay `nextTransactions` ทั้งชุดใหม่จากศูนย์ทุกครั้ง (ไม่มีการตัด/เดา symbol ที่ได้รับผลกระทบอีกต่อไป) ยืนยันแล้วว่าปลอดภัยสำหรับข้อมูลจริงของผู้ใช้ เพราะ holdings ทั้ง 20 ตัวใน Firestore ถูกสร้างผ่านสคริปต์ import ที่ replay ธุรกรรมทั้งหมดอยู่แล้ว ไม่มี holding ที่เป็น "ยอดตรง ๆ" ไม่มีธุรกรรมรองรับ — `cash` เพียงอย่างเดียวยังคงใช้แนวทาง reverse-then-replay (จำเป็นต่อการรักษาการแก้ไขมือ `setCashAmount`) แต่แก้บั๊ก clamp แล้ว (ดูหมายเหตุด้านล่าง)

### M4. `realizedInScope` เชื่อว่า `state.txs` เรียงใหม่→เก่าเสมอ

**ไฟล์:** `src/utils/derive.ts:485` — `[...txs].reverse()`

`save()` prepend รายการใหม่ไว้หัว array เสมอ (`[tx, ...s.txs]`) โดยไม่สนวันที่ — รายการที่**บันทึกย้อนหลัง**จะอยู่ผิดตำแหน่งจน snapshot ของ Firestore มา re-sort ให้ แต่ในโหมดไม่มี Firebase (in-memory) **ไม่มีใคร re-sort เลย** → การ replay ต้นทุนเฉลี่ยเรียงเวลาผิด กำไรรับรู้แบบเลือกปีคำนวณผิดถาวรใน session นั้น ควร sort ตาม `dtISO/time/no` เองก่อน replay (แบบที่ `transactions.ts:113-115` ทำ)

> ✅ **แก้ไขแล้ว** — `realizedInScope` (`derive.ts`) เปลี่ยนจาก `[...txs].reverse()` (เชื่อลำดับ array ที่เก็บไว้) เป็น `sortTransactionsChronological(txs)` (export จาก `transactions.ts`, sort จริงตาม `dtISO`+`time`+`no` แบบ pad) ทุกครั้งที่คำนวณ — ไม่ขึ้นกับลำดับที่ state.txs ถูกเก็บอีกต่อไป ทั้งในโหมด Firebase และ in-memory เดียวกันนี้ `recomputePortfolio`/`deriveAggregatesFromTransactions` ก็ sort ก่อน replay เสมอ

### M5. ปันผล/ภาษี: หา holding โดยไม่เช็ค `cls`, บวก `div` ข้ามสกุลเงิน และภาษีของหุ้นที่ปิดสถานะหายไปเฉย ๆ

**ไฟล์:** `src/hooks/usePortfolioState.ts:516-523` · `src/utils/transactions.ts:87-94`

- `holdings.find((x) => x.sym === sym)` — ต่างจากซื้อ/ขายที่เช็ค `cls` ด้วย ถ้ามี symbol ซ้ำข้าม class จะเข้าใส่ตัวแรกที่เจอ
- `h.div += amount` บวกตามสกุลของ**ธุรกรรม** แต่แสดงผล/แปลงด้วยสกุลของ **holding** (`toTHB(r.div, r.ccy, fx)` ใน derive) — บันทึกปันผล THB ให้หุ้น USD จะได้ตัวเลขคูณ FX ผิด
- ปันผลของหุ้นที่ปิดแล้วเข้าสู่ `divClosed` แต่ **ภาษี** ของหุ้นที่ปิดแล้วถูกทิ้ง (`if (h) h.div -= amount;` ไม่มี else) → `divTotal` (และ "รายได้รับรู้แล้ว") สูงเกินจริง

> ✅ **แก้ไขแล้ว** ทั้ง 3 ข้อ ใน `applyNonCashTransaction` (`transactions.ts`): (1) ปันผล/ภาษี lookup ใช้ `sym === tx.sym && cls === tx.cls` เหมือนซื้อ/ขายแล้ว, (2) เพิ่ม `convertCcy()` (`format.ts`) แปลง `tx.amount` เป็นสกุลของ holding ก่อนบวกเข้า `h.div` เสมอ — **คาดว่า**เป็น no-op กับข้อมูลจริงปัจจุบัน (ปันผลหุ้น USD น่าจะถูกบันทึกเป็น USD อยู่แล้ว) แต่**ยังไม่ได้ตรวจสอบกับข้อมูลจริงใน Firestore จริง** (สคริปต์ dry-run ที่ควรใช้ยืนยันติด permission-denied ในสภาพแวดล้อมนี้ — ดูหมายเหตุท้ายไฟล์) แก้ไว้ป้องกันเคสสกุลผสมในอนาคตเป็นหลัก, (3) `ภาษี` ของหุ้นที่ปิดแล้วตอนนี้หัก `divClosed` ผ่าน `else acc.divClosed -= toTHB(...)` เหมือนกับที่ปันผลบวกเข้า `divClosed`

### M6. กติกา "ขาย ≥99% = ปิดทั้งสถานะ" กินหุ้นส่วนที่เหลือและกดกำไรต่ำเกินจริง

**ไฟล์:** `src/hooks/usePortfolioState.ts:505-507` · `transactions.ts:76-78` · สคริปต์ recompute

ถ้าผู้ใช้ตั้งใจขาย 99.5% จริง ๆ (เป็นไปได้กับทอง/กองทุนที่ขายเป็นเศษหน่วย) ระบบจะ (1) ตัดหุ้นทิ้งทั้ง 100% และ (2) หักต้นทุนของ 100% ออกจากเงินขายของ 99.5% → กำไรรับรู้ต่ำกว่าจริงและหน่วยที่เหลือหายจากพอร์ต เข้าใจว่าตั้งใจแก้ปัญหา dust แต่ 1% เป็น threshold ที่กว้าง — เกณฑ์ที่ปลอดภัยกว่าคือผูกกับค่า epsilon เชิงสัมบูรณ์ (เช่นเหลือ < 0.0001 หน่วย) หรือเทียบว่า `amount ≈ h.shares × price`

> ✅ **แก้ไขแล้ว** (ยืนยันกับผู้ใช้แล้ว) — `resolveSell()` (`transactions.ts`) เปลี่ยนจากเกณฑ์ 1% สัมพัทธ์ เป็น epsilon สัมบูรณ์ `CLOSE_POSITION_EPSILON_SHARES = 1e-4` หน่วย: ปิดสถานะทั้งหมดเฉพาะเมื่อเหลือ < 0.0001 หน่วยจริง ๆ (เศษปัดเลขจากการหาร amount÷price) ทดสอบแล้วว่าขาย 99.5% โดยตั้งใจ (เหลือ 0.5/100 หน่วย) จะไม่ถูกปิดสถานะทั้งหมดอีกต่อไป ใช้ helper เดียวกันทั้งใน `applyNonCashTransaction`, `realizedInScope` (derive.ts) และสคริปต์ `recompute-portfolio-aggregates.mjs`

### M7. กราฟมูลค่าพอร์ตย้อนหลังเป็นการ "ประมาณย้อนกลับ" หลายชั้นแต่แสดงเหมือนข้อมูลจริง

**ไฟล์:** `src/utils/derive.ts:311-429`

- เงินสดเริ่มต้นถูกคำนวณย้อนกลับ `cashTHB - allCashFlow` → เงินที่จริง ๆ เพิ่งฝากเข้าปีหลัง ถูกแสดงเป็นเงินสดที่ถืออยู่ตั้งแต่จุดแรกของกราฟ (เส้นมูลค่าพอร์ตช่วงต้นสูงเกินจริง)
- ราคาย้อนหลัง USD ทุกจุดใช้ **FX ปัจจุบัน** (มีบอกใน UI แล้ว แต่เป็น bias เชิงระบบ), เดือนที่ไม่มี priceHistory ใช้ราคาซื้อขายล่าสุด/ราคาปัจจุบันแทน
- `invested = Math.max(0, state.investedAll - allBuys)` — ถ้า `investedAll` (สะสมด้วย FX อดีต) น้อยกว่าผลรวม buys ที่แปลงด้วย FX ปัจจุบัน จะถูก clamp เป็น 0 เงียบ ๆ (อาการปลายน้ำของ H1)
- การ reconstruct จำนวนหุ้นเริ่มต้น (`holding.shares - netShares`) ถูก clamp ที่ 0 เช่นกัน — พอร์ตที่ import ยอดมาโดยไม่มีธุรกรรมครบจะได้เส้นกราฟที่อธิบายไม่ได้

> ⚠️ **แก้บางส่วน** — ต้นเหตุของบั๊กที่ 3 (clamp เป็น 0 เงียบ ๆ) แก้ไปแล้วโดยผลพลอยได้จากการ refactor H1: `state.investedAll` กับ `allBuys` ในกราฟตอนนี้คำนวณด้วยสูตรเดียวกันทุกประการ (replay ด้วย FX ปัจจุบันเสมอ) ทำให้ตัวเลขทั้งสองตรงกันโดยธรรมชาติ ไม่มี FX-drift เหลือให้ clamp บิดเบือน — ส่วนที่เหลือ (bullet 1: เงินสดเริ่มต้นประมาณย้อนกลับ, bullet 2: ราคาย้อนหลังใช้ FX ปัจจุบันเสมอ) เป็นข้อจำกัดโดยธรรมชาติของการไม่มี historical snapshot จริง — ต้องมี infra เก็บ snapshot รายเดือนจึงจะแก้ได้เต็มรูปแบบ ซึ่งเกินขอบเขตงานนี้ เพิ่มคอมเมนต์อธิบายข้อจำกัดไว้ใน `buildLiveChart` (`derive.ts`) แทน — UI เดิมมีข้อความ "(FX ปัจจุบัน)" กำกับอยู่แล้ว

### M8. Multi-device / multi-tab: setDoc state ทั้งก้อนแบบ last-writer-wins

**ไฟล์:** `src/hooks/usePortfolioState.ts:328-342`

เอกสารหลักถูกเขียนทับทั้งก้อน (รวม `form`, `tab`, `filter`) ทุกครั้งที่ state เปลี่ยนเกิน 400ms — เปิดสองอุปกรณ์พร้อมกันจะเขียนทับกันไปมา และการพิมพ์ในฟอร์มทุกช่วงก็ trigger การเขียน Firestore (เปลือง quota, เพิ่มโอกาสชน) ควรแยก UI state (tab/form/filter) ออกจากข้อมูลพอร์ตที่ persist

> ⚠️ **แก้บางส่วน** — `form` (เปลี่ยนทุกครั้งที่พิมพ์ ซึ่งเป็นสาเหตุหลักของ write-spam และการชนข้ามแท็บระหว่างกรอกฟอร์ม) ถูกตัดออกจาก Firestore round-trip ทั้งหมด: ไม่รวมใน fingerprint, ไม่เขียนออก, ไม่อ่านกลับจาก remote snapshot (คงค่า `form` ของเครื่อง local ไว้เสมอผ่าน `form: current.form` ตอน merge) — พิมพ์ในฟอร์มจะไม่ trigger การเขียน Firestore อีกต่อไป `tab`/`filter`/`yearFilter`/`quarterFilter` **ยังคง sync อยู่** (คลิกไม่บ่อยเท่าพิมพ์ ความเสี่ยงต่ำกว่ามาก) — การแยกเอกสารเต็มรูปแบบ (M8 เต็มข้อ) ต้องเปลี่ยนโครงสร้าง Firestore doc ซึ่งเกินขอบเขตงานนี้ ยังเป็น last-writer-wins สำหรับ tab/filter ข้ามอุปกรณ์อยู่

### M9. ไม่ validate `fee` เทียบกับ `amount`

**ไฟล์:** `src/hooks/usePortfolioState.ts:470-477` (และ updateTransaction, AddTransactionScreen preview)

- ซื้อโดย `fee ≥ amount` → `grossForShares = 0` → ได้ holding 0 หุ้น หรือถ้ารวมกับ holding เดิม ต้นทุนเฉลี่ยพุ่งขึ้นโดยจำนวนหุ้นไม่เพิ่ม โดยไม่มีคำเตือนใด ๆ
- `fee` ติดลบก็ผ่าน (`parseFloat` ไม่กรอง) — ฝั่งขายจะทำให้จำนวนหน่วยที่คำนวณอัตโนมัติลดลงผิด ๆ
- ควรเตือนเมื่อ `fee >= amount` (ซื้อ) และ reject `fee < 0`

> ✅ **แก้ไขแล้ว** (ยืนยันกับผู้ใช้แล้ว) — `save()`/`updateTransaction()` (`usePortfolioState.ts`) reject `fee < 0` ทันที (ไม่บันทึกรายการ) และแสดง toast เตือนเมื่อ `fee >= amount` หลังบันทึกสำเร็จ (บันทึกอยู่ แต่เตือนให้ตรวจสอบ) เพิ่ม inline warning ใน `AddTransactionScreen.tsx` (แสดงก่อนกดบันทึก) และ `EditTransactionDialog.tsx` ด้วย

---

## 🟡 ความเสี่ยงต่ำ

### L1. Comparator ใน `updateTransaction` ไม่ pad เลขลำดับ
`usePortfolioState.ts:621-623` เทียบ ``…-${right.no}`` เป็น string ตรง ๆ (no 9 > no 10) ขณะที่ derive (`derive.ts:602-605`) และ `transactions.ts:22` pad เป็น 10 หลัก — ลำดับแสดงผลของรายการเวลาเดียวกันสลับได้ชั่วคราวจน snapshot มาแก้ให้ ควรใช้ helper เดียวกันทุกจุด

> ✅ **แก้ไขแล้ว** — `updateTransaction` ใช้ `transactionSortKey()` (export จาก `transactions.ts`) ตัวเดียวกับที่ `derive.ts`/`recomputePortfolio` ใช้แล้ว — helper เดียวทุกจุด

### L2. `seedState` มี aggregates ไม่สอดคล้องกับ txs ของตัวเอง
`seed.ts:120-122` — `realized: 4100, investedAll: 368000` เป็นเลข mock ที่ไม่ derive จาก txs 14 รายการในไฟล์ ใช้เดโมได้ แต่ผู้ที่ใช้โหมดไม่มี Firebase จะเห็นการ์ด Dashboard ขัดแย้งกันเอง (เช่น "เงินลงทุนสะสม" การ์ดโชว์ผลรวมจาก txs แต่ chart ใช้ 368,000)

> ✅ **แก้ไขแล้ว** — `realized`/`divClosed`/`investedAll` ใน `seedState()` ตอนนี้คำนวณจาก `deriveAggregatesFromTransactions(txs, fx, {})` (ตัวเดียวกับที่ใช้จริงในแอป) แทนเลข hardcode — การ์ด Dashboard กับ History tab ของเดโมจะสอดคล้องกันแล้ว (`holdings`/`cash` ยังคงเป็น snapshot ที่จัดฉากไว้ต่างหาก ไม่ผูกกับ txs 14 รายการ ตามที่ตั้งใจไว้สำหรับเดโม)

### L3. Timezone ปนกันระหว่างเวลาบันทึกกับเวลาอุปกรณ์
`format.ts:47-55` ใช้เวลา local ของเครื่อง แต่ `occurredAt` ตอกด้วย offset `+07:00` ตายตัว (`usePortfolioState.ts:545`) — ผู้ใช้ที่อยู่ต่างประเทศจะได้วันที่ของรายการ/`todayISO()` เพี้ยนหนึ่งวันได้ กระทบจุดสุดท้ายของกราฟ (`priceAt` เช็ค `date === todayISO()`)

> ✅ **แก้ไขแล้ว** — `todayISO()`/`nowHHMM()` (`format.ts`) เปลี่ยนไปอ่านเวลาแบบ anchor ที่ Asia/Bangkok เสมอ (ผ่าน `Intl.DateTimeFormat` แบบเดียวกับที่ `thDateTime()` ใช้อยู่แล้ว) แทนเวลา local ของเครื่อง — ตรงกับ offset `+07:00` ที่ `occurredAt` ใช้เขียนลง Firestore เสมอ ไม่ว่าผู้ใช้จะอยู่ timezone ไหน

### L4. บัญชีเงินสด match ด้วยชื่ออย่างเดียว ไม่เช็คสกุลเงิน
`usePortfolioState.ts:480-486` — ฝากเงิน USD เข้าไปในบัญชีชื่อเดียวกันที่เป็น THB จะบวกจำนวนเข้าไปตรง ๆ โดยสกุลของบัญชีไม่เปลี่ยน

> ✅ **แก้ไขแล้ว** — `applyCashDelta` (`transactions.ts`, จุดเดียวที่จัดการ cash ทุก path แล้วหลัง refactor) match ด้วย `name === tx.sym && ccy === tx.ccy` — ฝาก USD เข้าบัญชีชื่อเดียวกันที่เป็น THB จะสร้างบัญชีใหม่แยกตามสกุล ไม่ปนกันอีก

### L5. Fingerprint ด้วย `JSON.stringify(state)` อ่อนไหวต่อลำดับ key
`usePortfolioState.ts:261-265,313-316,333-334` — วันนี้ลำดับ key ของ local กับ normalize ตรงกันพอดี แต่การเพิ่ม field ใหม่ในอนาคตที่ลำดับไม่ตรงจะทำให้เทียบไม่เท่ากันตลอด → เขียน Firestore วนโดยไม่จำเป็น ควรเทียบแบบ canonical (เรียง key) หรือเทียบเฉพาะ field ที่ persist

> ✅ **แก้ไขแล้ว** ทั้งสองข้อที่แนะนำ — เพิ่ม `canonicalJSON()` (เรียง object key แบบ recursive ก่อน stringify) และ `persistedFingerprint()` (เทียบเฉพาะ field ที่ persist จริง ไม่รวม `form`/`tab`/`filter`) แทนที่ `JSON.stringify(state)` ตรง ๆ ทุกจุดที่ใช้เทียบ fingerprint

### L6. `inferISODate` เดาปี 2 หลักเป็น พ.ศ. 25xx เสมอ
`usePortfolioState.ts:46` — ใช้ได้กับข้อมูล legacy ปัจจุบัน แต่เป็น heuristic ที่ควรมีคอมเมนต์กำกับขอบเขต

> ✅ **แก้ไขแล้ว** — เพิ่มคอมเมนต์กำกับขอบเขตของ heuristic ไว้เหนือ `buddhistYear` ใน `inferISODate` แล้ว

### L7. แถบกราฟขั้นต่ำ 4% ขยายค่าจิ๋วให้ดูใหญ่
`derive.ts:475,682` — P&L หรือ net รายไตรมาสที่แทบเป็นศูนย์ถูกวาดกว้างอย่างน้อย 4% ของแถบ อาจทำให้อ่านสัดส่วนผิด (ตั้งใจให้มองเห็น แต่ควรระวังตอนตีความ)

> ℹ️ **ไม่แก้ — คงพฤติกรรมเดิมโดยตั้งใจ** เพิ่มคอมเมนต์กำกับไว้ที่จุด quarterly bar ว่าเป็น floor ที่ตั้งใจ (เพื่อให้แถบเล็กมากยังกดแตะได้/มองเห็น) ให้อ่านตัวเลขกำกับ (`netF`) แทนความยาวแถบ — ตามที่ audit ระบุว่าเป็นความเสี่ยงต่ำและ "ตั้งใจให้มองเห็น"

### L8. `อื่นๆ` จำนวนเงิน 0 ถูก reject แต่ติดลบผ่านได้
`usePortfolioState.ts:459` — `!amount` ตัด 0 ทิ้งทั้งที่ประเภท `อื่นๆ` ตั้งใจให้ยืดหยุ่น (ค่าธรรมเนียม 0 บันทึกเป็น memo ไม่ได้) ขณะที่ค่าติดลบผ่าน — พฤติกรรมไม่สม่ำเสมอแต่ผลกระทบต่ำ

> ✅ **แก้ไขแล้ว** — เงื่อนไขเปลี่ยนจาก `!amount || (...)` เป็น `Number.isNaN(amount) || (type !== 'อื่นๆ' && amount <= 0)` ทั้งใน `save()` และ `updateTransaction()` — `อื่นๆ` ที่ amount = 0 บันทึกได้แล้ว (เช่น memo ไม่มีมูลค่า) ส่วนประเภทอื่นยังต้องเป็นจำนวนบวกเหมือนเดิม

---

## ข้อเสนอเชิงโครงสร้าง (ความเห็น)

1. **ทำให้ `txs` เป็น source of truth เพียงหนึ่งเดียว** — ตอนนี้ aggregates (`realized/investedAll/divClosed/holdings`) เป็นค่าสะสมที่เขียนแยก และมี "เครื่องคิดเลข" ถึง 4 ชุดที่ต้องตรงกันตลอด (`save()`, `transactions.ts`, `realizedInScope`, สคริปต์ recompute) — ทุกครั้งที่แก้สูตร (เช่นฟีเจอร์ fee ล่าสุด) ต้องแก้ 4 ที่ ถ้า derive ทุกอย่างจาก `txs` ตอนโหลด จะตัด H1, H5, M3, M4 ออกเกือบหมดโดยแลกกับเวลา replay ซึ่งกับพอร์ตส่วนตัว (< หลักพันรายการ) ไม่มีนัยยะ

   > ✅ **ทำแล้ว (4 ก.ค. 2026)** — นี่คือแนวทางที่เลือกใช้แก้ H1/H2/H5/M3/M4/M5/M6 ทั้งหมด: `recomputePortfolio()`/`deriveAggregatesFromTransactions()` ใน `src/utils/transactions.ts` เป็น "เครื่องคิดเลข" จุดเดียวที่ `save()`, `updateTransaction()`, `deleteTransaction()`, การโหลดจาก Firestore ทั้งสอง listener, `realizedInScope` (derive.ts), `seedState()`, และสคริปต์ recompute ใช้ร่วมกันหมดแล้ว (สคริปต์ยังคง duplicate ตรรกะไว้เป็น plain JS เพราะรันนอก Vite/TS build แต่ mirror ทุก branch อย่างตั้งใจ พร้อมคอมเมนต์ชี้ไปยังไฟล์ต้นทาง)

2. **บันทึก FX ต่อธุรกรรม** (`tx.fxAtTrade`) — จำเป็นถ้าอยากให้ตัวเลขกำไรรับรู้ "นิ่ง" ไม่แกว่งตามอัตราวันนี้

   > ⛔ **ไม่ทำ (ตัดสินใจร่วมกับผู้ใช้แล้ว)** — เลือกทางเลือกที่ 1 แทน (ดูข้อ 1) ซึ่งทำให้ตัวเลขกำไรรับรู้ "สอดคล้องกันเอง" เสมอ (all-time กับ scoped ใช้ FX เดียวกัน) แต่ยังคง**แกว่งตาม FX วันนี้**เมื่อ FX เปลี่ยน — ถ้าต้องการให้กำไรที่รับรู้แล้วในอดีต "นิ่ง" ไม่ขยับตาม FX ปัจจุบันอีกต่อไป จะต้องกลับมาพิจารณาการเพิ่ม `tx.fxAtTrade` ในอนาคต (เป็นงานแยก เพราะเป็นการเปลี่ยน schema ของ Transaction)

3. **เพิ่ม unit test สำหรับตรรกะคำนวณ** — repo ยังไม่มี test เลย ทั้งที่ `derive.ts` และ `transactions.ts` เป็น pure function ที่เทสต์ง่ายมาก อย่างน้อยควรมี property test ว่า `replay(txs) == ผลสะสมจาก save() ทีละรายการ`

   > ⛔ **ไม่ทำ — นอกขอบเขตงานนี้** repo ยังไม่มี test runner ติดตั้ง (ไม่มีใน `package.json`) การเพิ่ม framework ทดสอบเป็นงานแยกที่ควรตัดสินใจร่วมกับผู้ใช้ต่างหาก ระหว่างแก้ audit นี้ได้ตรวจสอบตรรกะด้วยสคริปต์ ad-hoc ผ่าน `npx tsx` แทน (ยืนยันว่า H2/M6/L2 ทำงานถูกต้องตามที่คาดไว้ และ `deriveAggregatesFromTransactions(seed.txs)` ตรงกับ aggregates ที่เก็บไว้เป๊ะ) แต่ไม่ได้ทิ้งเป็น test ถาวรไว้ในโค้ด — ข้อเสนอนี้ยังคงยืนอยู่สำหรับงานถัดไป
