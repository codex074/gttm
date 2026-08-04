import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const DEFAULT_SERVICE_ACCOUNT = 'serviceAccountKey.json';

// Removes specific corrupted priceHistory[month][sym] entries where the bulk-imported
// historical close is on a wildly different scale than what the recorded trades from
// that period actually paid (e.g. an unadjusted stock split). Deleting the entry
// (rather than guessing a replacement number) lets derive.ts's own priceAt() fallback
// take over: it walks up to the nearest earlier month with a valid price for that
// symbol, or falls back to the last recorded trade price / current price.
//
// Found via manual investigation of trd.a.titans@gmail.com's chart spike (2026-07-06):
//  - NFLX: priceHistory showed ~1,090-1,200/share for Dec 2025-Jun 2026, but every
//    recorded trade in that window paid $72-97/share (ratio 11-16x).
//  - INTU: priceHistory showed 710.20 for May 2026 (its first-ever month held), but
//    all 3 trades that month paid ~$307-312 (ratio 2.3x).
// ARM showed a smaller, less consistent mismatch (~2.2-2.8x in only 2 of ~35 months,
// with surrounding months matching trades reasonably well) and was deliberately left
// alone — not enough evidence to say which side is wrong.

const FIXES = [
  { sym: 'NFLX', months: ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'] },
  { sym: 'INTU', months: ['2026-05', '2026-06'] },
];

function parseArgs(argv) {
  const options = { commit: false, envFile: '.env.local', serviceAccount: DEFAULT_SERVICE_ACCOUNT, portfolioId: 'trd.a.titans@gmail.com' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') options.commit = true;
    else if (arg === '--env-file') options.envFile = argv[++index];
    else if (arg === '--service-account') options.serviceAccount = argv[++index];
    else if (arg === '--portfolio-id') options.portfolioId = argv[++index];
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
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

const options = parseArgs(process.argv.slice(2));
const env = { ...parseEnvFile(resolve(options.envFile)), ...process.env };
const serviceAccount = JSON.parse(readFileSync(resolve(options.serviceAccount), 'utf8'));

initializeApp({ credential: cert(serviceAccount), projectId: env.VITE_FIREBASE_PROJECT_ID });
const database = getFirestore();
const portfolioRef = database.collection('portfolios').doc(options.portfolioId);
const snapshot = await portfolioRef.get();
if (!snapshot.exists) throw new Error(`ไม่พบเอกสาร portfolios/${options.portfolioId}`);
const priceHistory = snapshot.data().priceHistory ?? {};

console.log(`Portfolio: ${options.portfolioId}`);
console.log(options.commit ? 'MODE: --commit (จะเขียนจริง)' : 'MODE: dry-run (ยังไม่เขียน ใส่ --commit เพื่อยืนยัน)');
console.log('');

const updates = {};
let changeCount = 0;
for (const { sym, months } of FIXES) {
  for (const month of months) {
    const current = priceHistory[month]?.[sym];
    if (current === undefined) {
      console.log(`  [skip] ${month}.${sym} — ไม่มีอยู่แล้ว`);
      continue;
    }
    console.log(`  [remove] priceHistory.${month}.${sym}: ${current} -> (ลบ, ให้ fallback ไปใช้ราคาซื้อขายจริง/ราคาปัจจุบันแทน)`);
    updates[`priceHistory.${month}.${sym}`] = FieldValue.delete();
    changeCount += 1;
  }
}

console.log(`\nรวม ${changeCount} รายการที่จะลบ`);

if (!options.commit) {
  console.log('\ndry-run เท่านั้น — รันใหม่พร้อม --commit เพื่อเขียนจริง');
} else if (changeCount > 0) {
  await portfolioRef.update(updates);
  console.log('\nเขียนสำเร็จแล้ว');
} else {
  console.log('\nไม่มีอะไรต้องเขียน');
}
