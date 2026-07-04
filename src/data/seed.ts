import type { AppId, AppMeta, AssetClass, ClassMeta, Currency, PortfolioState, Transaction, TxType } from '../types';
import { nowHHMM, todayISO } from '../utils/format';
import { deriveAggregatesFromTransactions } from '../utils/transactions';

export const appsMeta: Record<AppId, AppMeta> = {
  dime: { name: 'Dime!', img: '/icons/dime.png' },
  finnomena: { name: 'FINNOMENA', img: '/icons/finnomena.png' },
  streaming: { name: 'Streaming', img: '/icons/streaming.png' },
  bank: { name: 'ธนาคาร', img: '' },
  goldshop: { name: 'ออมทอง', img: '' },
};

export const clsMeta: Record<AssetClass, ClassMeta> = {
  stock: { label: 'หุ้น', icon: '📈', color: '#2BA8A2' },
  fund: { label: 'กองทุน', icon: '🧺', color: '#5DADE2' },
  gold: { label: 'ทองคำ', icon: '🪙', color: '#FFD23F' },
  cash: { label: 'เงินสด', icon: '💵', color: '#B0C5C2' },
};

export const names: Record<string, string> = {
  NVDA: 'NVIDIA Corporation', AAPL: 'Apple Inc.', MSFT: 'Microsoft Corporation',
  GOOG: 'Alphabet Inc. (Class C)', TSLA: 'Tesla, Inc.', AMZN: 'Amazon.com, Inc.',
  OXY: 'Occidental Petroleum Corp.', INTC: 'Intel Corporation', RACE: 'Ferrari N.V.', ARM: 'Arm Holdings plc',
  PTT: 'ปตท. (SET)', CPALL: 'ซีพี ออลล์ (SET)',
  'K-CHANGE-A(A)': 'กองทุนหุ้น Climate Change', 'KFGBRAND-A': 'กองทุนหุ้นแบรนด์ระดับโลก',
  'GOLD96.5': 'ออมทองคำแท่ง 96.5% (กรัม)',
  'ONE-UGG-RA': 'กองทุนหุ้นโกลบอลโกรท (วรรณ)', 'K-CHINA-A(D)': 'กองทุนหุ้นจีน (เค)',
  'K-EUSMALL': 'กองทุนหุ้นยุโรปขนาดเล็ก (เค)', 'KT-Ashares-A': 'กองทุนหุ้นจีน A-Shares (เคแทม)',
  'K-USA-A(A)': 'กองทุนหุ้นสหรัฐฯ (เค)', 'K-VIETNAM': 'กองทุนหุ้นเวียดนาม (เค)',
  'P-CGREEN': 'กองทุนหุ้นกรีน/พลังงานสะอาด (ภัทร)', 'SCBKEQTG': 'กองทุนหุ้นเกาหลี (ไทยพาณิชย์)',
  'SCBNK225': 'กองทุนดัชนีนิกเกอิ 225 (ไทยพาณิชย์)', 'SCBNEXT(A)': 'กองทุนหุ้นเทคโนโลยี Next Gen (ไทยพาณิชย์)',
  'TISCOHD-A': 'กองทุนหุ้นปันผลสูง (ทิสโก้)', 'K-CASH-A': 'กองทุนตลาดเงิน (เค)',
  'ES-GQG': 'กองทุนหุ้นคุณภาพทั่วโลก (อีสท์สปริง)', 'ASP-EVOCHINA': 'กองทุนหุ้นจีน (แอสเซทพลัส)',
  'PRINCIPAL VNEQ-A': 'กองทุนหุ้นเวียดนาม (พรินซิเพิล)',
  KFGGSSF: 'กองทุนหุ้นโกลบอลโกรท เพื่อการออม SSF (กรุงศรี)', 'K-USA-SSF': 'กองทุนหุ้นสหรัฐฯ เพื่อการออม SSF (เค)',
  'K-CHINA-SSF': 'กองทุนหุ้นจีน เพื่อการออม SSF (เค)', 'K-CHANGE-SSF': 'กองทุนหุ้น Climate Change เพื่อการออม SSF (เค)',
  'KTAG-ThaiESG': 'กองทุนหุ้นไทย ESG (เคแทม)', 'TDSThaiESG-A': 'กองทุนหุ้นไทย ESG',
  'KTAG70/30-ThaiESG': 'กองทุนผสมหุ้น/ตราสารหนี้ 70/30 ไทย ESG (เคแทม)',
};

// Whether a fund carries a personal-income-tax deduction limit (SSF/ThaiESG) is a
// property of the ticker, not the individual trade — classification lives here as a
// static lookup rather than a per-transaction field (see fund-transactions-import spec).
export const taxSavingFundSymbols: ReadonlySet<string> = new Set([
  'KFGGSSF', 'K-USA-SSF', 'K-CHINA-SSF', 'K-CHANGE-SSF',
  'KTAG-ThaiESG', 'TDSThaiESG-A', 'KTAG70/30-ThaiESG',
]);

function makeTx(
  no: number, dt: string, dtISO: string, type: TxType, sym: string, amount: number, price: number, ccy: Currency, note: string
): Transaction {
  const time = dt.match(/·\s*(\d{2}:\d{2})/)?.[1] ?? '00:00';
  const cls: AssetClass = type === 'ฝาก' || type === 'ถอน'
    ? 'cash'
    : sym.includes('GOLD')
      ? 'gold'
      : sym.includes('-')
        ? 'fund'
        : 'stock';
  const shares = price > 0 ? amount / price : 0;
  let cash = 0;
  if (type === 'ซื้อ' || type === 'ภาษี' || type === 'ถอน') cash = -Math.abs(amount);
  else if (type === 'ขาย' || type === 'ปันผล' || type === 'ฝาก') cash = Math.abs(amount);
  else cash = amount;
  return { id: `seed-${no}`, no, dt, dtISO, time, cls, type, sym, amount, price, shares, fee: 0, cash, ccy, note: note || '' };
}

export function emptyState(fxRate = 36.5): PortfolioState {
  return {
    tab: 'dashboard',
    fx: fxRate,
    prices: {},
    priceHistory: {},
    holdings: [],
    cash: [],
    closed: [],
    txs: [],
    filter: 'ทั้งหมด',
    yearFilter: 'ทั้งหมด',
    quarterFilter: 'ทั้งปี',
    form: { date: todayISO(), time: nowHHMM(), cls: 'stock', ccy: 'USD', type: 'ซื้อ', sym: '', amount: '', price: '', shares: '', fee: '', note: '' },
    realized: 0,
    divClosed: 0,
    investedAll: 0,
  };
}

export function seedState(fxRate = 36.5): PortfolioState {
  const txs: Transaction[] = [
    makeTx(250, '2 ก.ค. 69 · 10:15', '2026-07-02', 'ซื้อ', 'K-CHANGE-A(A)', 3000, 19.86, 'THB', 'DCA กองทุนรายเดือน'),
    makeTx(249, '1 ก.ค. 69 · 21:04', '2026-07-01', 'ซื้อ', 'NVDA', 50, 171.35, 'USD', 'DCA ประจำสัปดาห์'),
    makeTx(248, '1 ก.ค. 69 · 14:02', '2026-07-01', 'ซื้อ', 'GOLD96.5', 2000, 3718, 'THB', 'ออมทองรายเดือน'),
    makeTx(247, '30 มิ.ย. 69 · 11:20', '2026-06-30', 'ปันผล', 'PTT', 510, 0, 'THB', 'ปันผลระหว่างกาล'),
    makeTx(246, '28 มิ.ย. 69 · 20:45', '2026-06-28', 'ภาษี', 'OXY', 0.32, 0, 'USD', 'หัก ณ ที่จ่าย 15%'),
    makeTx(245, '28 มิ.ย. 69 · 20:45', '2026-06-28', 'ปันผล', 'OXY', 2.14, 0, 'USD', ''),
    makeTx(244, '25 มิ.ย. 69 · 21:12', '2026-06-25', 'ซื้อ', 'AAPL', 100, 212.40, 'USD', ''),
    makeTx(243, '22 มิ.ย. 69 · 09:40', '2026-06-22', 'ฝาก', 'เงินฝากออมทรัพย์', 10000, 0, 'THB', 'เงินเดือนเข้า'),
    makeTx(242, '20 มิ.ย. 68 · 20:38', '2025-06-20', 'ขาย', 'INTC', 64.50, 32.25, 'USD', 'ปิดสถานะ'),
    makeTx(241, '18 มิ.ย. 68 · 21:55', '2025-06-18', 'ซื้อ', 'MSFT', 150, 448.20, 'USD', ''),
    makeTx(240, '15 มี.ค. 68 · 20:31', '2025-03-15', 'ปันผล', 'AAPL', 1.28, 0, 'USD', ''),
    makeTx(239, '10 มี.ค. 68 · 22:02', '2025-03-10', 'ซื้อ', 'GOOG', 120, 186.70, 'USD', ''),
    makeTx(238, '5 ม.ค. 68 · 21:20', '2025-01-05', 'ซื้อ', 'PTT', 10350, 34.50, 'THB', 'หุ้นไทยผ่าน Streaming'),
    makeTx(237, '2 ม.ค. 68 · 20:30', '2025-01-02', 'อื่นๆ', '', -0.02, 0, 'USD', 'ค่าธรรมเนียม TAF Fee'),
  ];
  // realized/divClosed/investedAll are derived from the same txs list shown below
  // instead of hand-typed numbers, so the demo's Dashboard cards agree with its own
  // History tab (this is demo-only data — holdings/cash below are a curated "current
  // state" snapshot that intentionally predates this short sample tx log).
  const demoAggregates = deriveAggregatesFromTransactions(txs, fxRate, {});

  return {
    tab: 'dashboard',
    fx: fxRate,
    prices: {
      NVDA: 171.35, AAPL: 214.60, MSFT: 456.80, GOOG: 191.20, TSLA: 197.40, AMZN: 205.90, OXY: 48.55,
      INTC: 30.85, RACE: 405.20, ARM: 142.60,
      PTT: 33.75, CPALL: 64.75,
      'K-CHANGE-A(A)': 19.86, 'KFGBRAND-A': 12.42,
      'GOLD96.5': 3720,
    },
    priceHistory: {},
    holdings: [
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'NVDA', shares: 2.4501, avg: 118.20, div: 0 },
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'AAPL', shares: 5.1230, avg: 186.40, div: 14.62 },
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'MSFT', shares: 1.8020, avg: 402.10, div: 5.84 },
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'GOOG', shares: 4.2150, avg: 158.75, div: 3.90 },
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'TSLA', shares: 3.4000, avg: 232.50, div: 0 },
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'AMZN', shares: 2.9100, avg: 178.30, div: 0 },
      { cls: 'stock', app: 'dime', ccy: 'USD', sym: 'OXY', shares: 8.5200, avg: 62.40, div: 11.76 },
      { cls: 'stock', app: 'streaming', ccy: 'THB', sym: 'PTT', shares: 300, avg: 34.50, div: 510 },
      { cls: 'stock', app: 'streaming', ccy: 'THB', sym: 'CPALL', shares: 200, avg: 61.50, div: 0 },
      { cls: 'fund', app: 'finnomena', ccy: 'THB', sym: 'K-CHANGE-A(A)', shares: 1250.4521, avg: 18.20, div: 0 },
      { cls: 'fund', app: 'finnomena', ccy: 'THB', sym: 'KFGBRAND-A', shares: 2100.1102, avg: 11.85, div: 0 },
      { cls: 'gold', app: 'goldshop', ccy: 'THB', sym: 'GOLD96.5', shares: 8.5, avg: 3150, div: 0 },
    ],
    cash: [
      { app: 'dime', ccy: 'USD', name: 'เงินสดใน Dime!', amount: 120.45 },
      { app: 'finnomena', ccy: 'THB', name: 'รอลงทุน FINNOMENA', amount: 15000 },
      { app: 'streaming', ccy: 'THB', name: 'เงินสดใน Streaming', amount: 8200 },
      { app: 'bank', ccy: 'THB', name: 'เงินฝากออมทรัพย์', amount: 85000 },
    ],
    closed: ['INTC', 'RACE', 'ARM'],
    txs,
    filter: 'ทั้งหมด',
    yearFilter: 'ทั้งหมด',
    quarterFilter: 'ทั้งปี',
    form: { date: todayISO(), time: nowHHMM(), cls: 'stock', ccy: 'USD', type: 'ซื้อ', sym: '', amount: '', price: '', shares: '', fee: '', note: '' },
    realized: demoAggregates.realized,
    divClosed: demoAggregates.divClosed,
    investedAll: demoAggregates.investedAll,
  };
}
