import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// One-off Firestore -> Postgres data migration (Phase 4 of
// docs/superpowers/specs/2026-08-04-hostinger-vps-migration-plan.md).
//
// Reads portfolios/{email} + its transactions subcollection from Firestore
// (read-only — never writes to Firestore) and, with --commit, writes a
// reviewable SQL file that inserts the equivalent rows into the Postgres
// `portfolios`/`transactions` tables (see deploy/schema/zzz-portfolios-transactions.sql).
// This script never connects to Postgres directly (dime-db has no published
// host port, by design — see VPS-INFRA.md) — applying the generated SQL is a
// separate, explicit step: scp it to the VPS and run it through
// `docker exec -i dime-db psql -U supabase_admin -d postgres`.
//
// `applyTransaction`/`inferCls`/`toTHB`/`convertCcy` below are copied
// verbatim from recompute-portfolio-aggregates.mjs so the "expected
// aggregates" baseline this script prints is computed by the exact same
// logic already trusted for that script's job — not a second
// reimplementation that could quietly diverge.

const DEFAULT_SERVICE_ACCOUNT = 'serviceAccountKey.json';
const VALID_TYPES = new Set(['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี', 'ฝาก', 'ถอน', 'อื่นๆ']);
const VALID_CCYS = new Set(['USD', 'THB']);
const VALID_CLS = new Set(['stock', 'fund', 'gold', 'cash']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;

function parseArgs(argv) {
  const options = {
    commit: false,
    envFile: '.env.local',
    serviceAccount: DEFAULT_SERVICE_ACCOUNT,
    email: 'trd.a.titans@gmail.com',
    sqlOut: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') options.commit = true;
    else if (arg === '--env-file') options.envFile = argv[++index];
    else if (arg === '--service-account') options.serviceAccount = argv[++index];
    else if (arg === '--email') options.email = argv[++index];
    else if (arg === '--sql-out') options.sqlOut = argv[++index];
    else throw new Error(`ไม่รู้จัก argument: ${arg}`);
  }
  return options;
}

function toTHB(value, ccy, fx) {
  return ccy === 'THB' ? value : value * fx;
}

function convertCcy(value, fromCcy, toCcy, fx) {
  if (fromCcy === toCcy) return value;
  return fromCcy === 'USD' ? value * fx : value / fx;
}

function inferCls(tx) {
  if (tx.cls === 'stock' || tx.cls === 'fund' || tx.cls === 'gold' || tx.cls === 'cash') return tx.cls;
  if (tx.type === 'ฝาก' || tx.type === 'ถอน') return 'cash';
  const symbol = (tx.sym || '').toUpperCase();
  if (symbol.includes('GOLD')) return 'gold';
  if (symbol.includes('-')) return 'fund';
  return 'stock';
}

const CLOSE_POSITION_EPSILON_SHARES = 1e-4;

function applyTransaction(acc, tx, fx) {
  const cls = inferCls(tx);
  const grossForShares = tx.type === 'ซื้อ'
    ? Math.max(0, tx.amount - (tx.fee || 0))
    : tx.type === 'ขาย'
      ? tx.amount + (tx.fee || 0)
      : tx.amount;
  const shares = tx.shares > 0 ? tx.shares : (tx.price > 0 ? grossForShares / tx.price : 0);

  if (tx.type === 'ซื้อ') {
    acc.investedAll += toTHB(tx.amount, tx.ccy, fx);
    if (!acc.prices[tx.sym] && tx.price > 0) acc.prices[tx.sym] = tx.price;
    const h = acc.holdings.find((x) => x.sym === tx.sym && x.cls === cls);
    if (h) {
      h.avg = (h.shares * h.avg + tx.amount) / (h.shares + shares);
      h.shares += shares;
    } else {
      acc.holdings.push({
        cls,
        sym: tx.sym,
        shares,
        avg: shares > 0 ? tx.amount / shares : tx.price,
        div: 0,
      });
      acc.closed = acc.closed.filter((c) => c !== tx.sym);
    }
  } else if (tx.type === 'ขาย') {
    let h = acc.holdings.find((x) => x.sym === tx.sym && x.cls === cls);
    if (!h) {
      const fallback = acc.holdings.find((x) => x.sym === tx.sym);
      if (fallback) h = fallback;
    }
    if (h && h.shares > 0) {
      const remainder = h.shares - shares;
      const sold = remainder <= CLOSE_POSITION_EPSILON_SHARES ? h.shares : Math.min(shares, h.shares);
      acc.realized += toTHB(tx.amount - sold * h.avg, h.ccy, fx);
      h.shares -= sold;
      if (h.shares < 1e-6) {
        acc.holdings = acc.holdings.filter((x) => x !== h);
        if (h.cls === 'stock') acc.closed.unshift(tx.sym);
      }
    } else {
      acc.warnings.push(`ขาย ${tx.sym}: ไม่พบสถานะถือครอง`);
    }
  } else if (tx.type === 'ปันผล') {
    const h = acc.holdings.find((x) => x.sym === tx.sym && x.cls === cls);
    if (h) h.div += convertCcy(tx.amount, tx.ccy, h.ccy, fx);
    else acc.divClosed += toTHB(tx.amount, tx.ccy, fx);
  } else if (tx.type === 'ภาษี') {
    const h = acc.holdings.find((x) => x.sym === tx.sym && x.cls === cls);
    if (h) h.div -= convertCcy(tx.amount, tx.ccy, h.ccy, fx);
    else acc.divClosed -= toTHB(tx.amount, tx.ccy, fx);
  }
}

function replay(txs, fx) {
  const acc = { holdings: [], prices: {}, closed: [], investedAll: 0, realized: 0, divClosed: 0, warnings: [] };
  for (const tx of txs) applyTransaction(acc, tx, fx);
  return acc;
}

// Validates one Firestore transaction doc against the Postgres CHECK
// constraints / NOT NULL columns in deploy/schema/zzz-portfolios-transactions.sql,
// *before* any SQL is generated — one bad row would otherwise abort the
// whole `BEGIN;...COMMIT;` transaction on the live database.
function validateTx(id, tx) {
  const errors = [];
  if (!VALID_TYPES.has(tx.type)) errors.push(`type ไม่ถูกต้อง: ${JSON.stringify(tx.type)}`);
  if (!VALID_CCYS.has(tx.ccy)) errors.push(`ccy ไม่ถูกต้อง: ${JSON.stringify(tx.ccy)}`);
  const cls = inferCls(tx);
  if (!VALID_CLS.has(cls)) errors.push(`cls infer ไม่ถูกต้อง: ${JSON.stringify(cls)}`);
  if (!DATE_RE.test(tx.dtISO || '')) errors.push(`dtISO รูปแบบไม่ถูกต้อง: ${JSON.stringify(tx.dtISO)}`);
  if (typeof tx.time !== 'string' || tx.time.length < 5) errors.push(`time รูปแบบไม่ถูกต้อง: ${JSON.stringify(tx.time)}`);
  if (typeof tx.amount !== 'number' || Number.isNaN(tx.amount)) errors.push(`amount ไม่ใช่ตัวเลข: ${JSON.stringify(tx.amount)}`);
  if (typeof tx.no !== 'number') errors.push(`no ไม่ใช่ตัวเลข: ${JSON.stringify(tx.no)}`);
  if (typeof tx.sym !== 'string' || !tx.sym) errors.push('sym หายไปหรือว่างเปล่า');
  if (typeof tx.dateTimeISO !== 'string' || !tx.dateTimeISO) errors.push('dateTimeISO หายไป — ต้องใช้เป็น occurred_at');
  return errors;
}

function sqlText(value) {
  return `'${String(value).replace(/'/gu, "''")}'`;
}

function sqlJsonb(value) {
  return `${sqlText(JSON.stringify(value ?? {}))}::jsonb`;
}

function sqlNum(value) {
  const n = Number(value) || 0;
  if (!Number.isFinite(n)) throw new Error(`ค่าตัวเลขไม่ถูกต้อง: ${value}`);
  return String(n);
}

// Row shape sent to Postgres — this is also what gets replayed to produce
// the "post-migration" baseline compared against the pre-migration one, so
// mapping bugs (not just row loss / math errors) get caught by the
// field-by-field diff step in the caller.
function toPgRow(id, tx, email) {
  return {
    id,
    email,
    no: tx.no,
    dt_iso: tx.dtISO,
    // Truncated to HH:MM — normalizeTransaction() in usePortfolioState.ts
    // does `.time.slice(0, 5)` on every load, and transactionRowFromTx()
    // rebuilds occurred_at as `${dtISO}T${time}:00+07:00` on the next edit.
    // Migrating the raw HH:MM:SS from Firestore verbatim would make that
    // rebuilt string malformed (double seconds), silently failing the
    // user's first edit of a migrated row.
    time: tx.time.slice(0, 5),
    cls: inferCls(tx),
    type: tx.type,
    sym: tx.sym,
    amount: tx.amount,
    price: tx.price || 0,
    shares: tx.shares || 0,
    fee: tx.fee || 0,
    cash: tx.cash || 0,
    ccy: tx.ccy,
    note: tx.note || '',
    occurred_at: tx.dateTimeISO,
  };
}

function buildSql(email, portfolioFields, rows) {
  const lines = [];
  lines.push('-- Generated by scripts/migrate-firestore-to-postgres.mjs — review before applying.');
  lines.push('BEGIN;');
  lines.push('');
  // DO UPDATE, not DO NOTHING: a brand-new account's first sign-in already
  // auto-upserts an empty shell row (fx=default/auto-refreshed,
  // prices/price_history={}) before any transaction is ever saved — see
  // usePortfolioState.ts's loadPortfolio(). Skipping the conflict would
  // silently drop the real Firestore-sourced prices/price_history snapshot
  // this migration exists to bring over.
  lines.push(
    `INSERT INTO portfolios (email, fx, prices, price_history) VALUES (${sqlText(email)}, ${sqlNum(portfolioFields.fx)}, ${sqlJsonb(portfolioFields.prices)}, ${sqlJsonb(portfolioFields.priceHistory)}) ON CONFLICT (email) DO UPDATE SET fx = EXCLUDED.fx, prices = EXCLUDED.prices, price_history = EXCLUDED.price_history;`,
  );
  lines.push('');
  const valuesSql = rows.map((r) => `  (${sqlText(r.id)}, ${sqlText(r.email)}, ${sqlNum(r.no)}, ${sqlText(r.dt_iso)}, ${sqlText(r.time)}, ${sqlText(r.cls)}, ${sqlText(r.type)}, ${sqlText(r.sym)}, ${sqlNum(r.amount)}, ${sqlNum(r.price)}, ${sqlNum(r.shares)}, ${sqlNum(r.fee)}, ${sqlNum(r.cash)}, ${sqlText(r.ccy)}, ${sqlText(r.note)}, ${sqlText(r.occurred_at)}::timestamptz)`).join(',\n');
  lines.push('INSERT INTO transactions (id, email, no, dt_iso, time, cls, type, sym, amount, price, shares, fee, cash, ccy, note, occurred_at) VALUES');
  lines.push(`${valuesSql}`);
  lines.push('ON CONFLICT (id) DO NOTHING;');
  lines.push('');
  lines.push('COMMIT;');
  return lines.join('\n');
}

const options = parseArgs(process.argv.slice(2));
const serviceAccountPath = resolve(options.serviceAccount);
const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8'));

const app = initializeApp({ credential: cert(serviceAccount) });
const database = getFirestore(app);
const portfolioRef = database.collection('portfolios').doc(options.email);
const portfolioSnap = await portfolioRef.get();
if (!portfolioSnap.exists) {
  throw new Error(`ไม่พบเอกสาร portfolios/${options.email}`);
}
const portfolioData = portfolioSnap.data();
const fx = portfolioData.fx;
if (typeof fx !== 'number') {
  throw new Error('เอกสารพอร์ตไม่มีค่า fx ที่ใช้แปลงสกุลเงิน');
}

const transactionsSnap = await portfolioRef.collection('transactions').orderBy('occurredAt', 'asc').get();
if (transactionsSnap.empty) {
  throw new Error(`ไม่พบธุรกรรมใน portfolios/${options.email}/transactions`);
}

const rawTxs = transactionsSnap.docs.map((d) => ({ id: d.id, data: d.data() }));

const validationErrors = [];
for (const { id, data } of rawTxs) {
  const errors = validateTx(id, data);
  if (errors.length > 0) validationErrors.push({ id, errors });
}

const idCounts = new Map();
for (const { id } of rawTxs) idCounts.set(id, (idCounts.get(id) || 0) + 1);
const duplicateIds = [...idCounts.entries()].filter(([, count]) => count > 1).map(([id]) => id);

const expectedAggregates = replay(rawTxs.map((r) => r.data), fx);

const pgRows = rawTxs.map(({ id, data }) => toPgRow(id, data, options.email));

console.log(JSON.stringify({
  mode: options.commit ? 'commit' : 'dry-run',
  email: options.email,
  fx,
  txCount: rawTxs.length,
  dateRange: rawTxs.length > 0
    ? [rawTxs[0].data.dtISO, rawTxs[rawTxs.length - 1].data.dtISO]
    : null,
  validationErrors,
  duplicateIds,
  expectedAggregates: {
    investedAll: expectedAggregates.investedAll,
    realized: expectedAggregates.realized,
    divClosed: expectedAggregates.divClosed,
    openHoldingsCount: expectedAggregates.holdings.length,
    closedCount: expectedAggregates.closed.length,
    warnings: expectedAggregates.warnings,
  },
}, null, 2));

if (validationErrors.length > 0 || duplicateIds.length > 0) {
  console.error(`\nพบปัญหา ${validationErrors.length} รายการ / ID ซ้ำ ${duplicateIds.length} รายการ — ไม่สร้างไฟล์ SQL จนกว่าจะแก้ไข`);
  process.exit(1);
}

if (options.commit) {
  const outPath = resolve(options.sqlOut || 'migrate-firestore-to-postgres.sql');
  const sql = buildSql(options.email, portfolioData, pgRows);
  writeFileSync(outPath, sql, 'utf8');
  console.log(`\nเขียนไฟล์ SQL แล้ว: ${outPath} (${pgRows.length} รายการธุรกรรม) — ยังไม่ได้ apply กับ Postgres จริง ต้อง scp + psql แยกต่างหาก`);
}
