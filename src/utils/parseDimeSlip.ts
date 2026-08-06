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
  dateISO: string | null;
  time: string | null;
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
    return { type, sym, price: null, shares: null, fee: null, amount: null, dateISO: null, time: null, confident: false, warnings };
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
  return { type, sym, price, shares, fee, amount, dateISO: null, time: null, confident, warnings };
}

export interface SlipOcrResult {
  text: string;
  dateISO: string | null;
  time: string | null;
}

// "วันที่ส่งคำสั่ง" survives OCR as unusable Thai transliteration noise (see the note
// at the top of this file), but the numbers around it — day, 2-digit Buddhist year,
// and time — are plain digits and read reliably. The month abbreviation is the only
// piece that needs the actual Thai glyphs, so it gets a second, targeted OCR pass
// with the "tha" model cropped to just that word (via Tesseract's `rectangle` option,
// no image manipulation needed), fuzzy-matched against the 12 known abbreviations —
// verified against two real slips, the same real label OCR'd differently between them
// (single-character substitutions), so an exact-string dictionary would silently pick
// the wrong month; edit-distance nearest-match tolerates that noise and simply declines
// to fill the date when the result is ambiguous or too far from every candidate.
const THAI_MONTH_ABBR: Array<[string, string]> = [
  ['ม.ค.', '01'], ['ก.พ.', '02'], ['มี.ค.', '03'], ['เม.ย.', '04'],
  ['พ.ค.', '05'], ['มิ.ย.', '06'], ['ก.ค.', '07'], ['ส.ค.', '08'],
  ['ก.ย.', '09'], ['ต.ค.', '10'], ['พ.ย.', '11'], ['ธ.ค.', '12'],
];
const MONTH_MATCH_MAX_DISTANCE = 2;
// Spacing around the month token and the dash is inconsistent between OCR runs —
// sometimes "4 a.n. 69 - 00:45", sometimes "4a.n.69-00:52" with no spaces at all —
// so every separator is \s* (optional), and the month fragment is bounded by
// "anything that isn't a digit or whitespace" rather than requiring surrounding gaps.
const ORDER_DATETIME_LINE = /(\d{1,2})\s*([^\d\s]+)\s*(\d{2})\s*-\s*(\d{1,2}):(\d{2})/;

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

function matchThaiMonth(ocrFragment: string): string | null {
  // Drop anything that isn't Thai script or a dot — stray Latin/digits/symbols the
  // crop sometimes picks up at its edges would otherwise pollute the edit distance.
  const cleaned = ocrFragment.replace(/[^฀-๿.]/g, '');
  if (!cleaned) return null;
  const ranked = THAI_MONTH_ABBR
    .map(([abbr, month]) => ({ month, distance: levenshtein(cleaned, abbr) }))
    .sort((a, b) => a.distance - b.distance);
  const [best, runnerUp] = ranked;
  if (best.distance > MONTH_MATCH_MAX_DISTANCE) return null;
  if (runnerUp && runnerUp.distance === best.distance) return null;
  return best.month;
}

async function resolveOrderDateTime(Tesseract: typeof import('tesseract.js'), file: File, page: Tesseract.Page): Promise<{ dateISO: string | null; time: string | null }> {
  const lines = (page.blocks ?? []).flatMap((block) => block.paragraphs).flatMap((paragraph) => paragraph.lines);
  for (const line of lines) {
    const match = line.text.match(ORDER_DATETIME_LINE);
    if (!match) continue;
    const [, day, monthRaw, year2, hh, mm] = match;
    const time = `${hh.padStart(2, '0')}:${mm}`;

    // Spacing collapses unpredictably (see the regex comment above) — sometimes the
    // whole "4a.n.69-00:52u." fragment OCRs as a single Tesseract word, so an exact
    // match on just the month substring can miss; falling back to "contains" still
    // finds it (and matchThaiMonth's Thai-only filter discards the extra digits/dash
    // that come along for the ride in that wider crop).
    // Everything from here on is a best-effort enhancement layered on top of a
    // `time` we've already reliably parsed — a second Tesseract worker means a
    // second point of failure (e.g. fetching tha.traineddata for the first time
    // fails offline). None of that should cost the caller the `time` we already
    // have, so any failure here degrades to "no date" rather than propagating
    // and discarding the whole (otherwise-successful) OCR result upstream.
    try {
      const monthWord = line.words.find((word) => word.text === monthRaw)
        ?? line.words.find((word) => word.text.includes(monthRaw));
      if (!monthWord) return { dateISO: null, time };

      const pad = 8;
      const rectangle = {
        left: Math.max(0, monthWord.bbox.x0 - pad),
        top: Math.max(0, monthWord.bbox.y0 - pad),
        width: (monthWord.bbox.x1 - monthWord.bbox.x0) + pad * 2,
        height: (monthWord.bbox.y1 - monthWord.bbox.y0) + pad * 2,
      };
      const thaiWorker = await Tesseract.createWorker('tha');
      try {
        await thaiWorker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_WORD });
        const { data: monthPage } = await thaiWorker.recognize(file, { rectangle });
        const month = matchThaiMonth(monthPage.text);
        if (!month) return { dateISO: null, time };
        const buddhistYear = 2500 + parseInt(year2, 10);
        return { dateISO: `${buddhistYear - 543}-${month}-${day.padStart(2, '0')}`, time };
      } finally {
        await thaiWorker.terminate();
      }
    } catch {
      return { dateISO: null, time };
    }
  }
  return { dateISO: null, time: null };
}

export async function ocrDimeSlipImage(file: File, onProgress?: (percent: number) => void): Promise<SlipOcrResult> {
  const Tesseract = await import('tesseract.js');
  const worker = await Tesseract.createWorker('eng', undefined, {
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) onProgress(Math.round(m.progress * 100));
    },
  });
  try {
    const { data } = await worker.recognize(file, {}, { blocks: true });
    const { dateISO, time } = await resolveOrderDateTime(Tesseract, file, data);
    return { text: data.text, dateISO, time };
  } finally {
    await worker.terminate();
  }
}
