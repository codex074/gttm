import type { TxType } from '../types';

// Dime! order-detail screenshots OCR unreliably on Thai text with tesseract.js's bundled
// "tha" model — verified against real slips, not just assumed: Thai script comes out with
// a stray space between every glyph ("ม ู ล ค ่ า ห ุ ้ น"), breaking substring matches,
// and running with both "eng+tha" loaded caused the Latin ticker "DAL" to be misread as
// Thai glyphs entirely. Running "eng" only fixed the ticker misread and left every Latin/
// numeric token (SONY, DAL, NYSE, USD, VAT, TAF, Market) intact — Thai labels become
// unusable transliteration noise instead, so this parser doesn't try to read them.
//
// Instead it locates fields by position relative to the "VAT" and "TAF" lines, which are
// the only label text guaranteed to survive: Dime's slip layout always prints
// shareValue → commission → VAT (in that fixed order), and for sells, exchangeFee → TAF
// right after. That's a fact about the app's layout, not a guess about OCR fidelity.

export interface DimeSlipParseResult {
  type: TxType;
  sym: string | null;
  price: number | null;
  shares: number | null;
  fee: number | null;
  amount: number | null;
  confident: boolean;
  warnings: string[];
}

const EXCLUDED_SYMBOLS = new Set(['NYSE', 'NASDAQ', 'USD', 'VAT', 'TAF', 'FEE', 'MARKET', 'AMEX', 'THB']);
const RECONCILE_TOLERANCE_FRACTION = 0.01;
const RECONCILE_TOLERANCE_MIN = 0.05;

function extractSymbol(lines: string[]): string | null {
  const head = lines.slice(0, 3).join(' ');
  const matches = head.match(/\b[A-Z]{2,6}\b/g) || [];
  return matches.find((m) => !EXCLUDED_SYMBOLS.has(m)) ?? null;
}

function lastNumberIn(line: string | undefined): number | null {
  if (!line) return null;
  const numbers = line.match(/-?\d[\d,]*\.\d+/g);
  if (!numbers || numbers.length === 0) return null;
  return Math.abs(parseFloat(numbers[numbers.length - 1].replace(/,/g, '')));
}

function firstShareCountIn(lines: string[]): number | null {
  // Share counts print with 4+ decimal places on these slips; money never does (VAT's
  // 0.0033 is the closest at 4, but it lives well below this search window's upper bound).
  for (const line of lines) {
    const m = line.match(/\b(\d{1,6}\.\d{4,8})\b/);
    if (m) return parseFloat(m[1]);
  }
  return null;
}

function round(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(RECONCILE_TOLERANCE_MIN, Math.abs(b) * RECONCILE_TOLERANCE_FRACTION);
}

export function parseDimeSlipText(rawText: string): DimeSlipParseResult {
  const warnings: string[] = [];
  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);

  const sym = extractSymbol(lines);
  if (!sym) warnings.push('ไม่พบสัญลักษณ์หุ้น');

  const isSell = /\bTAF\b/i.test(rawText);
  const type: TxType = isSell ? 'ขาย' : 'ซื้อ';

  const vatIdx = lines.findIndex((l) => /\bVAT\b/i.test(l));
  if (vatIdx === -1) {
    warnings.push('ไม่พบภาษีมูลค่าเพิ่ม (VAT) — อ่านสลิปไม่สำเร็จ');
    return { type, sym, price: null, shares: null, fee: null, amount: null, confident: false, warnings };
  }
  const vat = lastNumberIn(lines[vatIdx]);
  const commission = vatIdx >= 1 ? lastNumberIn(lines[vatIdx - 1]) : null;
  const shareValue = vatIdx >= 2 ? lastNumberIn(lines[vatIdx - 2]) : null;
  if (vat == null) warnings.push('ไม่พบภาษีมูลค่าเพิ่ม (VAT)');
  if (commission == null) warnings.push('ไม่พบค่าคอมมิชชัน');
  if (shareValue == null) warnings.push('ไม่พบมูลค่าหุ้น');

  let price: number | null = null;
  let shares: number | null = null;
  let fee: number | null = null;
  let amount: number | null = null;

  const headLines = lines.slice(0, Math.max(0, vatIdx - 2));

  if (!isSell) {
    // Buy slips print price and shares on the same line, e.g. "20.80 USD  1.4393502".
    const combinedLine = headLines.find((l) => /\d+(?:\.\d+)?\s*USD.*\d{1,6}\.\d{3,8}/.test(l));
    const combined = combinedLine?.match(/(\d{1,6}(?:\.\d+)?)\s*USD[^\d]{0,40}?(\d{1,6}\.\d{3,8})/);
    if (combined) {
      price = parseFloat(combined[1]);
      shares = parseFloat(combined[2]);
    } else {
      warnings.push('ไม่พบราคาหรือจำนวนหุ้น');
    }
    fee = (commission ?? 0) + (vat ?? 0);
    if (shareValue != null) amount = round(shareValue + fee, 2);

    if (price != null && shares != null && shareValue != null && !approxEqual(price * shares, shareValue)) {
      warnings.push('ราคา × จำนวนหุ้น ไม่ตรงกับมูลค่าหุ้นบนสลิป กรุณาตรวจสอบ');
    }
  } else {
    const tafIdx = lines.findIndex((l) => /\bTAF\b/i.test(l));
    const exchangeFee = tafIdx >= 1 ? lastNumberIn(lines[tafIdx - 1]) : null;
    const tafFee = tafIdx !== -1 ? lastNumberIn(lines[tafIdx]) : null;
    if (exchangeFee == null) warnings.push('ไม่พบค่าธรรมเนียมตลาดหลักทรัพย์');
    if (tafFee == null) warnings.push('ไม่พบค่าธรรมเนียมการขาย (TAF)');
    fee = (commission ?? 0) + (vat ?? 0) + (exchangeFee ?? 0) + (tafFee ?? 0);

    // Sell slips print the share count right under the ticker, well above the fee block.
    shares = firstShareCountIn(headLines);
    if (shares == null) warnings.push('ไม่พบจำนวนหุ้น');

    if (shareValue != null && shares) price = round(shareValue / shares, 4);
    if (shareValue != null) amount = round(shareValue - fee, 2);
  }

  const confident = Boolean(sym && price && shares && amount != null && warnings.length === 0);
  return { type, sym, price, shares, fee, amount, confident, warnings };
}

export async function ocrDimeSlipImage(file: File, onProgress?: (percent: number) => void): Promise<string> {
  const Tesseract = await import('tesseract.js');
  const worker = await Tesseract.createWorker('eng', undefined, {
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) onProgress(Math.round(m.progress * 100));
    },
  });
  try {
    const { data } = await worker.recognize(file);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
