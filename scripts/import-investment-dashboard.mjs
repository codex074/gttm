import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  serverTimestamp,
  terminate,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';

const DEFAULT_INPUT = 'public/Dime_Investment_Dashboard.xlsx';
const SHEET_XML_PATH = 'xl/worksheets/sheet1.xml';
const SHARED_STRINGS_XML_PATH = 'xl/sharedStrings.xml';
const SHEET_NAME = 'รายการซื้อขาย';
const IMPORT_ID = 'dime-investment-dashboard-xlsx';
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const VALID_TRANSACTION_TYPES = new Set(['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี', 'ฝาก', 'ถอน', 'อื่นๆ']);

function parseArgs(argv) {
  const options = {
    commit: false,
    input: DEFAULT_INPUT,
    envFile: '.env.local',
    portfolioId: '',
    // The workbook has no per-row currency column, so every imported row is stamped
    // with a single currency (default USD, matching the "หุ้นสหรัฐฯ ผ่าน Dime!" sheet
    // this importer was built for). If a workbook mixes THB rows (Thai stocks, funds,
    // gold) in, pass --ccy THB per run, or split the import into multiple runs — do
    // not assume this default is safe for every workbook (see Audit.md H4).
    ccy: 'USD',
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') options.commit = true;
    else if (arg === '--input') options.input = argv[++index];
    else if (arg === '--env-file') options.envFile = argv[++index];
    else if (arg === '--portfolio-id') options.portfolioId = argv[++index];
    else if (arg === '--ccy') options.ccy = argv[++index];
    else throw new Error(`ไม่รู้จัก argument: ${arg}`);
  }

  if (options.ccy !== 'USD' && options.ccy !== 'THB') {
    throw new Error(`--ccy ต้องเป็น USD หรือ THB เท่านั้น ได้รับ: ${options.ccy}`);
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

export function parseTransactions(workbookPath) {
  const sharedStrings = parseSharedStrings(
    readZipEntry(workbookPath, SHARED_STRINGS_XML_PATH),
  );
  const sheetXml = readZipEntry(workbookPath, SHEET_XML_PATH);
  const transactions = [];
  const rowPattern = /<row(\s[^>]*)?>([\s\S]*?)<\/row>/gu;

  for (const rowMatch of sheetXml.matchAll(rowPattern)) {
    const sourceRow = Number(attribute(rowMatch[1] ?? '', 'r'));
    if (sourceRow < 5 || sourceRow > 450) continue;

    const cells = parseCells(rowMatch[2], sharedStrings);
    if (!cells.get('B') || !cells.get('C') || !cells.get('D')) continue;

    const type = cells.get('C').trim();
    const symbol = cells.get('D').trim().toUpperCase();
    if (!VALID_TRANSACTION_TYPES.has(type)) {
      throw new Error(`ประเภทรายการไม่ถูกต้องที่แถว ${sourceRow}: ${type}`);
    }
    if (!symbol) throw new Error(`ไม่มีสัญลักษณ์ที่แถว ${sourceRow}`);

    const occurred = excelSerialToBangkok(cells.get('B'));
    const amount = optionalNumber(cells.get('E'));
    if (!Number.isFinite(amount)) throw new Error(`จำนวนเงินไม่ถูกต้องที่แถว ${sourceRow}`);

    transactions.push({
      sourceRow,
      originalSequence: optionalNumber(cells.get('A'), sourceRow - 4),
      occurred,
      type,
      symbol,
      amount,
      price: optionalNumber(cells.get('F')),
      shares: optionalNumber(cells.get('G')),
      cashFlow: optionalNumber(cells.get('H')),
      note: (cells.get('I') ?? '').trim(),
    });
  }

  transactions.sort((left, right) => (
    left.occurred.timestamp.toMillis() - right.occurred.timestamp.toMillis()
    || left.originalSequence - right.originalSequence
    || left.sourceRow - right.sourceRow
  ));

  const perDaySequence = new Map();
  return transactions.map((transaction) => {
    const sequence = (perDaySequence.get(transaction.occurred.date) ?? 0) + 1;
    perDaySequence.set(transaction.occurred.date, sequence);
    const documentId = `${transaction.occurred.date.replaceAll('-', '')}-${String(sequence).padStart(3, '0')}`;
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

function printSummary(transactions, destination, commit, ccy) {
  const typeCounts = Object.fromEntries(
    [...VALID_TRANSACTION_TYPES]
      .map((type) => [type, transactions.filter((transaction) => transaction.type === type).length])
      .filter(([, count]) => count > 0),
  );
  const summary = {
    mode: commit ? 'commit' : 'dry-run',
    destination,
    ccyAppliedToEveryRow: ccy,
    transactionCount: transactions.length,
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

async function commitTransactions({ config, portfolioId, transactions, workbookPath, checksum, ccy }) {
  const app = initializeApp(config);
  const database = getFirestore(app);
  const transactionCollection = collection(database, 'portfolios', portfolioId, 'transactions');
  const batch = writeBatch(database);

  for (const transaction of transactions) {
    const reference = doc(transactionCollection, transaction.documentId);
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
      cash: transaction.cashFlow,
      ccy,
      note: transaction.note,
      dailySequence: transaction.dailySequence,
      sourceFile: basename(workbookPath),
      sourceSheet: SHEET_NAME,
      sourceRow: transaction.sourceRow,
      importId: IMPORT_ID,
      importedAt: serverTimestamp(),
    });
  }

  batch.set(doc(database, 'portfolios', portfolioId, 'imports', IMPORT_ID), {
    sourceFile: basename(workbookPath),
    sourceSheet: SHEET_NAME,
    sourceSha256: checksum,
    transactionCount: transactions.length,
    firstDocumentId: transactions[0].documentId,
    lastDocumentId: transactions.at(-1).documentId,
    importedAt: serverTimestamp(),
  });

  await batch.commit();

  const snapshot = await getDocs(transactionCollection);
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
  await terminate(database);
  await deleteApp(app);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parseArgs(process.argv.slice(2));
  const workbookPath = resolve(options.input);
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

  const portfolioId = options.portfolioId || env.VITE_FIREBASE_PORTFOLIO_ID || 'default';
  const destination = `portfolios/${portfolioId}/transactions`;
  const workbookBytes = readFileSync(workbookPath);
  const checksum = createHash('sha256').update(workbookBytes).digest('hex');
  const transactions = parseTransactions(workbookPath);
  validateTransactions(transactions);
  printSummary(transactions, destination, options.commit, options.ccy);

  if (!options.commit) {
    console.log('ยังไม่มีการเขียนข้อมูล ใช้ --commit เมื่อต้องการ import จริง');
  } else {
    await commitTransactions({
      config: {
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        appId: env.VITE_FIREBASE_APP_ID,
      },
      portfolioId,
      ccy: options.ccy,
      transactions,
      workbookPath,
      checksum,
    });
  }
}
