import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  serverTimestamp,
  terminate,
  updateDoc,
} from 'firebase/firestore';

// Replays every transaction in portfolios/{id}/transactions through the same reducer
// logic src/utils/transactions.ts uses for interactive entries, then writes the
// resulting holdings/prices/investedAll/realized/divClosed/closed back onto the parent
// portfolio doc. Needed because the bulk XLSX importer only inserts raw transaction
// rows and never recomputes these aggregates.
//
// Safety notes (see Audit.md H4):
//  - cls is inferred per-transaction (mirrors the client's inferTransactionClass)
//    instead of being hard-coded to 'stock', so gold/fund transactions don't get
//    mis-bucketed and silently fail to match on a later sell.
//  - prices starts from the *existing* remote prices doc and only fills gaps, so a
//    --commit never wipes out prices the user has since updated in the Prices tab.
//  - --commit always prints a diff against the currently-stored doc first.

function parseArgs(argv) {
  const options = { commit: false, envFile: '.env.local' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') options.commit = true;
    else if (arg === '--env-file') options.envFile = argv[++index];
    else throw new Error(`ไม่รู้จัก argument: ${arg}`);
  }
  return options;
}

function parseEnvFile(path) {
  const values = {};
  const text = readFileSync(path, 'utf8');
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function toTHB(value, ccy, fx) {
  return ccy === 'THB' ? value : value * fx;
}

function convertCcy(value, fromCcy, toCcy, fx) {
  if (fromCcy === toCcy) return value;
  return fromCcy === 'USD' ? value * fx : value / fx;
}

// Mirrors src/hooks/usePortfolioState.ts's inferTransactionClass: prefers an explicit
// cls field on the doc, otherwise infers from the symbol/type the same way the client does.
function inferCls(tx) {
  if (tx.cls === 'stock' || tx.cls === 'fund' || tx.cls === 'gold' || tx.cls === 'cash') return tx.cls;
  if (tx.type === 'ฝาก' || tx.type === 'ถอน') return 'cash';
  const symbol = (tx.sym || '').toUpperCase();
  if (symbol.includes('GOLD')) return 'gold';
  if (symbol.includes('-')) return 'fund';
  return 'stock';
}

// See src/utils/transactions.ts resolveSell — an absolute epsilon (not a 1% relative
// threshold) closes a position outright on a "sell everything" rounding remainder
// without also closing out an intentional partial sale.
const CLOSE_POSITION_EPSILON_SHARES = 1e-4;

// Mirrors the ซื้อ/ขาย/ปันผล/ภาษี branches of applyNonCashTransaction in src/utils/transactions.ts.
function applyTransaction(acc, tx, fx) {
  const cls = inferCls(tx);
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
        app: cls === 'fund' ? 'finnomena' : cls === 'gold' ? 'goldshop' : (tx.ccy === 'THB' ? 'streaming' : 'dime'),
        ccy: tx.ccy,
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
      if (fallback) {
        h = fallback;
        acc.warnings.push(`ขาย ${tx.sym}: ไม่พบสถานะในหมวด "${cls}" แต่พบในหมวด "${fallback.cls}" — ใช้สถานะนั้นแทน กรุณาตรวจสอบ`);
      }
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
      acc.warnings.push(`ขาย ${tx.sym}: ไม่พบสถานะถือครอง — ไม่ได้นับเป็นกำไร/ขาดทุน กรุณาตรวจสอบยอดถือครอง`);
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
  // ฝาก/ถอน/อื่นๆ only affect cash accounts, which this import never touched.
}

function buildDiff(prior, acc) {
  const priorHoldings = new Map((prior.holdings || []).map((h) => [`${h.sym}::${h.cls}`, h]));
  const nextHoldings = new Map(acc.holdings.map((h) => [`${h.sym}::${h.cls}`, h]));
  const changedHoldings = [];
  for (const [key, next] of nextHoldings) {
    const before = priorHoldings.get(key);
    if (!before || Math.abs(before.shares - next.shares) > 1e-6 || Math.abs(before.avg - next.avg) > 1e-6) {
      changedHoldings.push({
        key,
        before: before ? `${before.shares.toFixed(4)}@${before.avg.toFixed(2)}` : '(ไม่เคยมี)',
        after: `${next.shares.toFixed(4)}@${next.avg.toFixed(2)}`,
      });
    }
  }
  const removedHoldings = [...priorHoldings.keys()].filter((key) => !nextHoldings.has(key));
  const priorPrices = prior.prices || {};
  return {
    investedAll: { before: prior.investedAll, after: acc.investedAll },
    realized: { before: prior.realized, after: acc.realized },
    divClosed: { before: prior.divClosed, after: acc.divClosed },
    changedHoldings,
    removedHoldings,
    newPriceKeys: Object.keys(acc.prices).filter((sym) => !(sym in priorPrices)),
  };
}

function printSummary(acc, diff, commit) {
  console.log(JSON.stringify({
    mode: commit ? 'commit' : 'dry-run',
    warnings: acc.warnings,
    diffAgainstStoredDoc: diff,
    investedAll: acc.investedAll,
    realized: acc.realized,
    divClosed: acc.divClosed,
    openHoldings: acc.holdings.map((h) => `${h.sym} (${h.cls}) ${h.shares.toFixed(4)}@${h.avg.toFixed(2)}`),
    closedCount: acc.closed.length,
  }, null, 2));
}

const options = parseArgs(process.argv.slice(2));
const envPath = resolve(options.envFile);
const env = { ...parseEnvFile(envPath), ...process.env };
const requiredEnvKeys = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
];
const missingEnvKeys = requiredEnvKeys.filter((key) => !env[key]);
if (missingEnvKeys.length > 0) {
  throw new Error(`ขาดค่า Firebase ใน ${options.envFile}: ${missingEnvKeys.join(', ')}`);
}

const portfolioId = env.VITE_FIREBASE_PORTFOLIO_ID || 'default';
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(config);
const database = getFirestore(app);
const portfolioRef = doc(database, 'portfolios', portfolioId);
const portfolioSnap = await getDoc(portfolioRef);
if (!portfolioSnap.exists()) {
  throw new Error(`ไม่พบเอกสาร portfolios/${portfolioId}`);
}
const priorData = portfolioSnap.data();
const fx = priorData.fx;
if (typeof fx !== 'number') {
  throw new Error('เอกสารพอร์ตไม่มีค่า fx ที่ใช้แปลงสกุลเงิน');
}

const transactionsQuery = query(
  collection(database, 'portfolios', portfolioId, 'transactions'),
  orderBy('occurredAt', 'asc'),
);
const transactionsSnap = await getDocs(transactionsQuery);
if (transactionsSnap.empty) {
  throw new Error(`ไม่พบธุรกรรมใน portfolios/${portfolioId}/transactions`);
}

// Seed prices from what's already stored so --commit only ever *adds* gap-fill prices
// (from a transaction's own recorded price) — it never overwrites a price the user has
// since updated in the Prices tab.
const acc = {
  holdings: [],
  prices: { ...(priorData.prices || {}) },
  closed: [],
  investedAll: 0,
  realized: 0,
  divClosed: 0,
  warnings: [],
};
for (const transactionDoc of transactionsSnap.docs) {
  applyTransaction(acc, transactionDoc.data(), fx);
}

const diff = buildDiff(priorData, acc);
printSummary(acc, diff, options.commit);

if (options.commit) {
  await updateDoc(portfolioRef, {
    holdings: acc.holdings,
    prices: acc.prices,
    closed: acc.closed,
    investedAll: acc.investedAll,
    realized: acc.realized,
    divClosed: acc.divClosed,
    updatedAt: serverTimestamp(),
  });
  console.log('เขียนยอดสรุปพอร์ตทับเอกสารหลักสำเร็จ');
}

await terminate(database);
await deleteApp(app);
