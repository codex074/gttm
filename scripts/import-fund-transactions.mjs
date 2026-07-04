import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';

const DEFAULT_INPUT = 'public/Dime_Fund_Transactions.xlsx';
const DEFAULT_SERVICE_ACCOUNT = 'serviceAccountKey.json';
const SHARED_STRINGS_XML_PATH = 'xl/sharedStrings.xml';
const SHEETS = [
  { path: 'xl/worksheets/sheet1.xml', name: 'CO(dex)toTheMoon' },
  { path: 'xl/worksheets/sheet2.xml', name: 'Tax Saving Fund' },
];
const IMPORT_ID = 'dime-fund-transactions-xlsx';
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const VALID_TRANSACTION_TYPES = new Set(['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี', 'ฝาก', 'ถอน', 'อื่นๆ']);
// A switch is economically a sell of the outgoing fund then a buy of the incoming fund
// at NAV, but "สับเปลี่ยน (ออก)"/"สับเปลี่ยน (เข้า)" aren't valid TxType literals — remap
// before validation. The original Thai note (e.g. "สับเปลี่ยนไป K-CHANGE-A(A)") is kept
// as-is so History stays legible about what happened.
const SWITCH_TYPE_REMAP = { 'สับเปลี่ยน (ออก)': 'ขาย', 'สับเปลี่ยน (เข้า)': 'ซื้อ' };

function parseArgs(argv) {
  const options = {
    commit: false,
    input: DEFAULT_INPUT,
    envFile: '.env.local',
    portfolioId: '',
    serviceAccount: DEFAULT_SERVICE_ACCOUNT,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') options.commit = true;
    else if (arg === '--input') options.input = argv[++index];
    else if (arg === '--env-file') options.envFile = argv[++index];
    else if (arg === '--portfolio-id') options.portfolioId = argv[++index];
    else if (arg === '--service-account') options.serviceAccount = argv[++index];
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

function decodeXml(value) {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/giu, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)));
}

function readZipEntry(workbookPath, entryPath) {
  return execFileSync('unzip', ['-p', workbookPath, entryPath], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function parseSharedStrings(xml) {
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gu)].map((match) => {
    const textParts = [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)];
    return textParts.map((part) => decodeXml(part[1])).join('');
  });
}

function attribute(xml, name) {
  const match = xml.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'u'));
  return match ? decodeXml(match[1]) : '';
}

function parseCells(rowXml, sharedStrings) {
  const cells = new Map();
  const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gu;

  for (const match of rowXml.matchAll(cellPattern)) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const reference = attribute(attrs, 'r');
    const column = reference.replace(/\d+/gu, '');
    const type = attribute(attrs, 't');
    const valueMatch = body.match(/<v>([\s\S]*?)<\/v>/u);
    const inlineStringMatch = body.match(/<is>([\s\S]*?)<\/is>/u);
    let value = valueMatch ? decodeXml(valueMatch[1]) : '';

    if (type === 's' && value !== '') value = sharedStrings[Number(value)] ?? '';
    if (type === 'inlineStr' && inlineStringMatch) {
      value = [...inlineStringMatch[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)]
        .map((part) => decodeXml(part[1]))
        .join('');
    }

    cells.set(column, value);
  }

  return cells;
}

function excelSerialToBangkok(serial) {
  const numericSerial = Number(serial);
  if (!Number.isFinite(numericSerial)) throw new Error(`วันที่ Excel ไม่ถูกต้อง: ${serial}`);

  const excelEpochUtc = Date.UTC(1899, 11, 30);
  const wallClockUtcMs = excelEpochUtc + Math.round(numericSerial * 86_400_000);
  const wallClock = new Date(wallClockUtcMs);
  const date = [
    wallClock.getUTCFullYear(),
    String(wallClock.getUTCMonth() + 1).padStart(2, '0'),
    String(wallClock.getUTCDate()).padStart(2, '0'),
  ].join('-');
  const time = [
    String(wallClock.getUTCHours()).padStart(2, '0'),
    String(wallClock.getUTCMinutes()).padStart(2, '0'),
    String(wallClock.getUTCSeconds()).padStart(2, '0'),
  ].join(':');

  return {
    date,
    time,
    dateTimeISO: `${date}T${time}+07:00`,
    timestamp: Timestamp.fromMillis(wallClockUtcMs - BANGKOK_OFFSET_MS),
  };
}

function optionalNumber(value, fallback = 0) {
  if (value == null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`ค่าตัวเลขไม่ถูกต้อง: ${value}`);
  return number;
}

function parseSheet(workbookPath, sheet, sharedStrings, sheetIndex) {
  const sheetXml = readZipEntry(workbookPath, sheet.path);
  const transactions = [];
  const rowPattern = /<row(\s[^>]*)?>([\s\S]*?)<\/row>/gu;

  for (const rowMatch of sheetXml.matchAll(rowPattern)) {
    const sourceRow = Number(attribute(rowMatch[1] ?? '', 'r'));
    if (sourceRow < 5) continue;

    const cells = parseCells(rowMatch[2], sharedStrings);
    if (!cells.get('B') || !cells.get('C') || !cells.get('D')) continue;

    const rawType = cells.get('C').trim();
    const type = SWITCH_TYPE_REMAP[rawType] ?? rawType;
    // Unlike the stock importer, fund tickers are meaningfully mixed-case in the
    // source (e.g. "KTAG-ThaiESG") and that exact case is what taxSavingFundSymbols
    // and the names map in seed.ts key off — do not uppercase here.
    const symbol = cells.get('D').trim();
    if (!VALID_TRANSACTION_TYPES.has(type)) {
      throw new Error(`ประเภทรายการไม่ถูกต้องที่ ${sheet.name} แถว ${sourceRow}: ${rawType}`);
    }
    if (!symbol) throw new Error(`ไม่มีสัญลักษณ์ที่ ${sheet.name} แถว ${sourceRow}`);

    const occurred = excelSerialToBangkok(cells.get('B'));
    const amount = optionalNumber(cells.get('E'));
    if (!Number.isFinite(amount)) throw new Error(`จำนวนเงินไม่ถูกต้องที่ ${sheet.name} แถว ${sourceRow}`);

    transactions.push({
      sheetIndex,
      sourceSheet: sheet.name,
      sourceRow,
      originalSequence: optionalNumber(cells.get('A'), sourceRow - 4),
      occurred,
      type,
      symbol,
      amount,
      shares: optionalNumber(cells.get('F')),
      price: optionalNumber(cells.get('G')),
      note: (cells.get('H') ?? '').trim(),
    });
  }

  return transactions;
}

export function parseTransactions(workbookPath) {
  const sharedStrings = parseSharedStrings(
    readZipEntry(workbookPath, SHARED_STRINGS_XML_PATH),
  );
  const transactions = SHEETS.flatMap((sheet, sheetIndex) => (
    parseSheet(workbookPath, sheet, sharedStrings, sheetIndex)
  ));

  transactions.sort((left, right) => (
    left.occurred.timestamp.toMillis() - right.occurred.timestamp.toMillis()
    || left.sheetIndex - right.sheetIndex
    || left.originalSequence - right.originalSequence
    || left.sourceRow - right.sourceRow
  ));

  const perDaySequence = new Map();
  return transactions.map((transaction) => {
    const sequence = (perDaySequence.get(transaction.occurred.date) ?? 0) + 1;
    perDaySequence.set(transaction.occurred.date, sequence);
    const documentId = `fund-${transaction.occurred.date.replaceAll('-', '')}-${String(sequence).padStart(3, '0')}`;
    return { ...transaction, documentId, dailySequence: sequence };
  });
}

export function validateTransactions(transactions) {
  if (transactions.length === 0) throw new Error('ไม่พบรายการธุรกรรมใน workbook');

  const documentIds = new Set();
  for (const transaction of transactions) {
    if (documentIds.has(transaction.documentId)) {
      throw new Error(`Document ID ซ้ำ: ${transaction.documentId}`);
    }
    documentIds.add(transaction.documentId);
  }
}

function printSummary(transactions, destination, commit) {
  const typeCounts = Object.fromEntries(
    [...VALID_TRANSACTION_TYPES]
      .map((type) => [type, transactions.filter((transaction) => transaction.type === type).length])
      .filter(([, count]) => count > 0),
  );
  const sheetCounts = Object.fromEntries(
    SHEETS.map((sheet) => [sheet.name, transactions.filter((t) => t.sourceSheet === sheet.name).length]),
  );
  const summary = {
    mode: commit ? 'commit' : 'dry-run',
    destination,
    transactionCount: transactions.length,
    sheetCounts,
    dateRange: [
      transactions[0].occurred.date,
      transactions.at(-1).occurred.date,
    ],
    firstDocumentId: transactions[0].documentId,
    lastDocumentId: transactions.at(-1).documentId,
    typeCounts,
  };
  console.log(JSON.stringify(summary, null, 2));
}

async function commitTransactions({ database, portfolioId, transactions, workbookPath, checksum }) {
  const transactionCollection = database.collection('portfolios').doc(portfolioId).collection('transactions');
  const batch = database.batch();

  for (const transaction of transactions) {
    const reference = transactionCollection.doc(transaction.documentId);
    batch.set(reference, {
      no: transaction.originalSequence,
      dtISO: transaction.occurred.date,
      time: transaction.occurred.time,
      dateTimeISO: transaction.occurred.dateTimeISO,
      occurredAt: transaction.occurred.timestamp,
      type: transaction.type,
      sym: transaction.symbol,
      amount: transaction.amount,
      price: transaction.price,
      shares: transaction.shares,
      fee: 0,
      cash: 0,
      ccy: 'THB',
      cls: 'fund',
      note: transaction.note,
      dailySequence: transaction.dailySequence,
      sourceFile: basename(workbookPath),
      sourceSheet: transaction.sourceSheet,
      sourceRow: transaction.sourceRow,
      importId: IMPORT_ID,
      importedAt: FieldValue.serverTimestamp(),
    });
  }

  batch.set(database.collection('portfolios').doc(portfolioId).collection('imports').doc(IMPORT_ID), {
    sourceFile: basename(workbookPath),
    sourceSheets: SHEETS.map((sheet) => sheet.name),
    sourceSha256: checksum,
    transactionCount: transactions.length,
    firstDocumentId: transactions[0].documentId,
    lastDocumentId: transactions.at(-1).documentId,
    importedAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();

  const snapshot = await transactionCollection.get();
  const importedDocuments = snapshot.docs.filter(
    (document) => document.data().importId === IMPORT_ID,
  );
  const importedIds = new Set(importedDocuments.map((document) => document.id));
  const missingIds = transactions
    .map((transaction) => transaction.documentId)
    .filter((documentId) => !importedIds.has(documentId));

  if (importedDocuments.length !== transactions.length || missingIds.length > 0) {
    throw new Error(
      `ตรวจสอบหลัง import ไม่ผ่าน: พบ ${importedDocuments.length}/${transactions.length} documents`
      + (missingIds.length > 0 ? `, ขาด ${missingIds.slice(0, 5).join(', ')}` : ''),
    );
  }

  console.log(`ตรวจสอบสำเร็จ: ${importedDocuments.length} documents อยู่ใน Firestore ครบถ้วน`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parseArgs(process.argv.slice(2));
  const workbookPath = resolve(options.input);
  const envPath = resolve(options.envFile);
  const env = { ...parseEnvFile(envPath), ...process.env };

  const portfolioId = options.portfolioId || env.VITE_FIREBASE_PORTFOLIO_ID || 'default';
  const destination = `portfolios/${portfolioId}/transactions`;
  const workbookBytes = readFileSync(workbookPath);
  const checksum = createHash('sha256').update(workbookBytes).digest('hex');
  const transactions = parseTransactions(workbookPath);
  validateTransactions(transactions);
  printSummary(transactions, destination, options.commit);

  if (!options.commit) {
    console.log('ยังไม่มีการเขียนข้อมูล ใช้ --commit เมื่อต้องการ import จริง');
  } else {
    const serviceAccountPath = resolve(options.serviceAccount);
    const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8'));
    const app = initializeApp({ credential: cert(serviceAccount) });
    const database = getFirestore(app);
    await commitTransactions({ database, portfolioId, transactions, workbookPath, checksum });
  }
}
