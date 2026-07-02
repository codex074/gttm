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

// Replays every transaction in portfolios/{id}/transactions through the same
// reducer usePortfolioState.ts's save() uses for interactive entries, then
// writes the resulting holdings/prices/investedAll/realized/divClosed/closed
// back onto the parent portfolio doc. Needed because the bulk XLSX importer
// only inserts raw transaction rows and never recomputes these aggregates —
// see docs/firebase-setup.md for the investigation that found this gap.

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

// Mirrors the ซื้อ/ขาย/ปันผล/ภาษี branches of save() in src/hooks/usePortfolioState.ts.
function applyTransaction(acc, tx, fx) {
  const shares = tx.price > 0 ? tx.amount / tx.price : 0;

  if (tx.type === 'ซื้อ') {
    acc.investedAll += toTHB(tx.amount, tx.ccy, fx);
    if (!acc.prices[tx.sym]) acc.prices[tx.sym] = tx.price;
    const h = acc.holdings.find((x) => x.sym === tx.sym && x.cls === 'stock');
    if (h) {
      h.avg = (h.shares * h.avg + tx.amount) / (h.shares + shares);
      h.shares += shares;
    } else {
      acc.holdings.push({
        cls: 'stock',
        app: tx.ccy === 'THB' ? 'streaming' : 'dime',
        ccy: tx.ccy,
        sym: tx.sym,
        shares,
        avg: tx.price,
        div: 0,
      });
      acc.closed = acc.closed.filter((c) => c !== tx.sym);
    }
  } else if (tx.type === 'ขาย') {
    const h = acc.holdings.find((x) => x.sym === tx.sym && x.cls === 'stock');
    if (h) {
      const sold = Math.min(shares, h.shares);
      acc.realized += toTHB(tx.amount - sold * h.avg, h.ccy, fx);
      h.shares -= sold;
      if (h.shares < 1e-6) {
        acc.holdings = acc.holdings.filter((x) => x !== h);
        acc.closed.unshift(tx.sym);
      }
    } else {
      acc.realized += toTHB(tx.amount, tx.ccy, fx);
    }
  } else if (tx.type === 'ปันผล') {
    const h = acc.holdings.find((x) => x.sym === tx.sym);
    if (h) h.div += tx.amount;
    else acc.divClosed += toTHB(tx.amount, tx.ccy, fx);
  } else if (tx.type === 'ภาษี') {
    const h = acc.holdings.find((x) => x.sym === tx.sym);
    if (h) h.div -= tx.amount;
  }
  // ฝาก/ถอน/อื่นๆ only affect cash accounts, which this import never touched.
}

function printSummary(acc, commit) {
  console.log(JSON.stringify({
    mode: commit ? 'commit' : 'dry-run',
    investedAll: acc.investedAll,
    realized: acc.realized,
    divClosed: acc.divClosed,
    openHoldings: acc.holdings.map((h) => `${h.sym} ${h.shares.toFixed(4)}@${h.avg.toFixed(2)}`),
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
const fx = portfolioSnap.data().fx;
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

const acc = { holdings: [], prices: {}, closed: [], investedAll: 0, realized: 0, divClosed: 0 };
for (const transactionDoc of transactionsSnap.docs) {
  applyTransaction(acc, transactionDoc.data(), fx);
}

printSummary(acc, options.commit);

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
