import { appsMeta, clsMeta, names, taxSavingFundSymbols } from '../data/seed';
import type { AppMeta, AssetClass, CashAccount, Holding, PortfolioState, Transaction } from '../types';
import { f0, f2, f4, moneyP, money, signedNative, signedTHB, toTHB, todayISO } from './format';
import { resolveSell, sortTransactionsChronological } from './transactions';

export interface HoldingDerived extends Holding {
  price: number;
  cost: number;
  val: number;
  pl: number;
  plPct: number;
  valTHB: number;
  costTHB: number;
  plTHB: number;
}

export interface HoldingRow {
  sym: string;
  name: string;
  cls: AssetClass;
  rank: number;
  rankLabel: string;
  unitsLine: string;
  priceLabel: string;
  priceNF: string;
  divLine: string;
  valNF: string;
  subVal: string;
  plF: string;
  plPctF: string;
  plColor: string;
  plBg: string;
  allocF: string;
  allocPct: number;
  allocColor: string;
  isTop: boolean;
  isLoss: boolean;
  appMeta: AppMeta | null;
  avatarLabel: string;
  avatarIsText: boolean;
  isGold: boolean;
}

export interface ClassSection {
  cls: AssetClass;
  icon: string;
  label: string;
  color: string;
  count: string;
  valF: string;
  pctF: string;
  plF: string;
  plPctF: string;
  plColor: string;
  rows: HoldingRow[];
}

export interface CashRowView {
  name: string;
  ccy: string;
  appMeta: AppMeta | null;
  amountNF: string;
  subVal: string;
}

export interface DonutSegment {
  cls: AssetClass;
  icon: string;
  label: string;
  color: string;
  valF: string;
  pctF: string;
  from: number;
  to: number;
}

export interface PlBar {
  sym: string;
  widthPct: number;
  color: string;
  plF: string;
}

export interface YTick { y: string; ty: string; label: string; }
export interface XTick { x: string; label: string; }

export interface ChartData {
  valuePath: string;
  investPath: string;
  areaPath: string;
  yTicks: YTick[];
  xTicks: XTick[];
  lastX: string;
  lastY: string;
  periodLabel: string;
  lastValueF: string;
  pointCount: number;
  historyMonthCount: number;
}

export interface TxRowView {
  id: string;
  no: number;
  dt: string;
  dtISO: string;
  beYear: number;
  quarter: 1 | 2 | 3 | 4;
  type: string;
  sym: string;
  assetName: string;
  amountF: string;
  priceF: string;
  sharesF: string;
  cashF: string;
  cashColor: string;
  note: string;
  badgeColors: [string, string];
}

export interface QuarterBar {
  label: string;
  netF: string;
  netColor: string;
  widthPct: number;
  buyF: string;
  sellF: string;
  divF: string;
}

export interface PriceRowView {
  sym: string;
  name: string;
  cls: AssetClass;
  avatarLabel: string;
  cur: string;
  price: number;
  unitsF: string;
}

export interface PriceGroupView {
  title: string;
  subtitle: string;
  accent: string;
  source: string;
  appMeta: AppMeta | null;
  rows: PriceRowView[];
}

export interface CashEditRowView {
  index: number;
  name: string;
  ccy: string;
  appMeta: AppMeta | null;
  cur: string;
  amount: number;
}

export interface ClosedRowView {
  sym: string;
  name: string;
  priceF: string;
}

export interface DerivedPortfolio {
  fx: number;
  xirrF: string | null;
  totalTHB: number;
  totalUSD: number;
  totalTHBF: string;
  totalUSDF: string;
  totalCostF: string;
  plTHB: number;
  plF: string;
  plPctF: string;
  plColor: string;
  investedAllF: string;
  investedAllUSD: number;
  investedAllUSDF: string;
  feeAllTHB: number;
  feeAllTHBF: string;
  feeAllUSD: number;
  feeAllUSDF: string;
  taxSavingFundTotal: number;
  taxSavingFundTotalF: string;
  investedScopedF: string;
  realizedScoped: number;
  realizedScopedF: string;
  divTotal: number;
  divTotalF: string;
  realizedF: string;
  realizedTotal: number;
  realizedTotalF: string;
  cashTHB: number;
  cashTotalF: string;
  cashPctF: string;
  cashCount: string;
  holdingsTotalTHBF: string;
  holdingsTotalCostF: string;
  holdingsPlF: string;
  holdingsPlPctF: string;
  chart: ChartData;
  donutGradient: string;
  donutLegend: DonutSegment[];
  totalShortF: string;
  plBars: PlBar[];
  classSections: ClassSection[];
  cashRows: CashRowView[];
  txRows: TxRowView[];
  quarterly: QuarterBar[];
  priceGroups: PriceGroupView[];
  cashEditRows: CashEditRowView[];
  closedRows: ClosedRowView[];
}

const badgeColors: Record<string, [string, string]> = {
  ซื้อ: ['#E8F6F5', '#1E8C86'], ขาย: ['#FFF3C4', '#8A6D00'],
  ปันผล: ['#E3F1FB', '#2E6E9E'], ภาษี: ['#FDEAE4', '#D45233'],
  ฝาก: ['#E3F1FB', '#2E6E9E'], ถอน: ['#FDEAE4', '#D45233'], 'อื่นๆ': ['#EEF1F1', '#5A6A70'],
};

function buildPath(series: number[], xs: (i: number) => number, ys: (v: number) => number): string {
  return series.map((v, i) => (i === 0 ? 'M' : 'L') + xs(i).toFixed(1) + ',' + ys(v).toFixed(1)).join(' ');
}

const chartMonths = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

function isoDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function dateISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const date = isoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return dateISO(date);
}

function endOfMonth(year: number, month: number): string {
  return dateISO(new Date(Date.UTC(year, month, 0)));
}

function chartRange(yearFilter: string, quarterFilter: string, txs: Transaction[]) {
  const today = todayISO();
  if (yearFilter === 'ทั้งหมด') {
    const earliest = [...txs].sort((a, b) => a.dtISO.localeCompare(b.dtISO))[0]?.dtISO ?? today;
    return {
      start: `${earliest.slice(0, 7)}-01`,
      end: today,
      interval: 'month' as const,
      periodLabel: 'ทุกช่วงเวลา',
    };
  }

  const year = Number(yearFilter) - 543;
  const quarter = quarterFilter === 'ทั้งปี' ? 0 : Number(quarterFilter.slice(1));
  const startMonth = quarter ? (quarter - 1) * 3 + 1 : 1;
  const endMonth = quarter ? startMonth + 2 : 12;
  const start = `${year}-${String(startMonth).padStart(2, '0')}-01`;
  const periodEnd = endOfMonth(year, endMonth);
  return {
    start,
    end: periodEnd > today ? today : periodEnd,
    interval: quarter ? 'week' as const : 'month' as const,
    periodLabel: quarter ? `${quarterFilter} · ปี ${yearFilter}` : `ปี ${yearFilter}`,
  };
}

function chartDates(start: string, end: string, interval: 'month' | 'week'): string[] {
  if (start > end) return [start, start];
  const dates = [start];
  if (interval === 'week') {
    let cursor = addDays(start, 7);
    while (cursor < end) {
      dates.push(cursor);
      cursor = addDays(cursor, 7);
    }
  } else {
    const startDate = isoDate(start);
    let year = startDate.getUTCFullYear();
    let month = startDate.getUTCMonth() + 1;
    let cursor = endOfMonth(year, month);
    while (cursor < end) {
      if (cursor > start) dates.push(cursor);
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
      cursor = endOfMonth(year, month);
    }
  }
  if (dates[dates.length - 1] !== end) dates.push(end);
  if (dates.length === 1) dates.push(end);
  return dates;
}

function chartDateLabel(iso: string, includeYear: boolean): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (includeYear) return `${chartMonths[month - 1]}${String(year + 543).slice(-2)}`;
  return `${day} ${chartMonths[month - 1]}`;
}

function compactTHB(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `฿${(value / 1_000_000).toFixed(1)}ล.`;
  if (Math.abs(value) >= 1_000) return `฿${(value / 1_000).toFixed(0)}k`;
  return `฿${f0(value)}`;
}

function buildLiveChart(
  state: PortfolioState,
  totalTHB: number,
  cashTHB: number,
  fx: number,
): ChartData {
  const txs = [...state.txs]
    .filter((tx) => /^\d{4}-\d{2}-\d{2}$/.test(tx.dtISO))
    .sort((a, b) => a.dtISO.localeCompare(b.dtISO) || a.no - b.no);
  const range = chartRange(state.yearFilter, state.quarterFilter, txs);
  const dates = chartDates(range.start, range.end, range.interval);
  const historyMonths = Object.keys(state.priceHistory)
    .filter((month) => /^\d{4}-\d{2}$/.test(month))
    .sort();

  const netShares = new Map<string, number>();
  const currencies = new Map<string, 'USD' | 'THB'>();
  txs.forEach((tx) => {
    if (!tx.sym || tx.shares <= 0) return;
    currencies.set(tx.sym, tx.ccy);
    const direction = tx.type === 'ซื้อ' ? 1 : tx.type === 'ขาย' ? -1 : 0;
    netShares.set(tx.sym, (netShares.get(tx.sym) ?? 0) + direction * tx.shares);
  });

  const shares = new Map<string, number>();
  state.holdings.forEach((holding) => {
    currencies.set(holding.sym, holding.ccy);
    shares.set(holding.sym, Math.max(0, holding.shares - (netShares.get(holding.sym) ?? 0)));
  });
  netShares.forEach((net, sym) => {
    if (!shares.has(sym)) shares.set(sym, Math.max(0, -net));
  });

  // Known limitation (Audit.md M7): this chart reconstructs historical portfolio value
  // by walking backward from today's totals, so every historical point is an estimate,
  // not a stored snapshot — it uses today's FX for every past USD position (labeled
  // above) and falls back to the latest known price for months with no recorded
  // history. `state.investedAll` is now always derived with the *same* current-fx
  // formula as `allBuys` below (see transactions.ts's recomputePortfolio), which
  // removes the FX-drift bias that used to make `invested` silently clamp to 0 here —
  // but the backward reconstruction itself remains an approximation.
  const allCashFlow = txs.reduce((sum, tx) => sum + toTHB(tx.cash, tx.ccy, fx), 0);
  const allBuys = txs
    .filter((tx) => tx.type === 'ซื้อ')
    .reduce((sum, tx) => sum + toTHB(tx.amount, tx.ccy, fx), 0);
  let cash = cashTHB - allCashFlow;
  let invested = Math.max(0, state.investedAll - allBuys);
  let txIndex = 0;
  const lastTradePrices = new Map<string, number>();

  const priceAt = (sym: string, date: string) => {
    if (date === todayISO()) return state.prices[sym] || lastTradePrices.get(sym) || 0;
    const historicalMonth = [...historyMonths].reverse().find((month) => (
      endOfMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7))) <= date
      && (state.priceHistory[month]?.[sym] ?? 0) > 0
    ));
    return historicalMonth
      ? state.priceHistory[historicalMonth][sym]
      : lastTradePrices.get(sym) || state.prices[sym] || 0;
  };

  const portfolioValueAt = (date: string) => cash + [...shares.entries()].reduce((sum, [sym, units]) => {
    const ccy = currencies.get(sym) ?? 'THB';
    return sum + toTHB(units * priceAt(sym, date), ccy, fx);
  }, 0);

  const valueSeries: number[] = [];
  const investSeries: number[] = [];
  dates.forEach((date) => {
    while (txIndex < txs.length && txs[txIndex].dtISO <= date) {
      const tx = txs[txIndex];
      cash += toTHB(tx.cash, tx.ccy, fx);
      if (tx.sym && tx.price > 0) lastTradePrices.set(tx.sym, tx.price);
      if (tx.type === 'ซื้อ') {
        shares.set(tx.sym, (shares.get(tx.sym) ?? 0) + tx.shares);
        invested += toTHB(tx.amount, tx.ccy, fx);
      } else if (tx.type === 'ขาย') {
        shares.set(tx.sym, Math.max(0, (shares.get(tx.sym) ?? 0) - tx.shares));
      }
      txIndex += 1;
    }
    valueSeries.push(Math.max(0, portfolioValueAt(date)));
    investSeries.push(Math.max(0, invested));
  });

  if (range.end === todayISO()) valueSeries[valueSeries.length - 1] = totalTHB;

  const allValues = [...valueSeries, ...investSeries];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const rawSpan = Math.max(rawMax - rawMin, rawMax * 0.08, 1);
  const minV = Math.max(0, rawMin - rawSpan * 0.18);
  const maxV = rawMax + rawSpan * 0.18;
  const X0 = 48, X1 = 648, Y0 = 218, Y1 = 16;
  const xs = (i: number) => X0 + (X1 - X0) * i / Math.max(valueSeries.length - 1, 1);
  const ys = (value: number) => Y0 - (Y0 - Y1) * (value - minV) / Math.max(maxV - minV, 1);
  const valuePath = buildPath(valueSeries, xs, ys);
  const investPath = buildPath(investSeries, xs, ys);
  const areaPath = `${valuePath} L${X1},${Y0} L${X0},${Y0} Z`;
  const yTicks: YTick[] = [0, .25, .5, .75, 1].map((fraction) => {
    const value = minV + (maxV - minV) * fraction;
    const y = ys(value);
    return { y: y.toFixed(1), ty: (y + 4).toFixed(1), label: compactTHB(value) };
  });
  const tickIndexes = [...new Set([0, 1, 2, 3, 4].map((i) => (
    Math.round(i * (dates.length - 1) / 4)
  )))];
  const xTicks: XTick[] = tickIndexes.map((index) => ({
    x: xs(index).toFixed(1),
    label: chartDateLabel(dates[index], range.interval === 'month'),
  }));
  const lastIndex = valueSeries.length - 1;

  return {
    valuePath,
    investPath,
    areaPath,
    yTicks,
    xTicks,
    lastX: xs(lastIndex).toFixed(1),
    lastY: ys(valueSeries[lastIndex]).toFixed(1),
    periodLabel: range.periodLabel,
    lastValueF: f0(valueSeries[lastIndex]),
    pointCount: valueSeries.length,
    historyMonthCount: historyMonths.length,
  };
}

function txYear(tx: Transaction): number {
  return Number(tx.dtISO.slice(0, 4)) + 543;
}

function txQuarter(tx: Transaction): 1 | 2 | 3 | 4 {
  const month = Number(tx.dtISO.slice(5, 7));
  return Math.min(4, Math.max(1, Math.ceil(month / 3))) as 1 | 2 | 3 | 4;
}

function inScope(tx: Transaction, year: string, quarter: string): boolean {
  if (year === 'ทั้งหมด') return true;
  if (txYear(tx) !== Number(year)) return false;
  return quarter === 'ทั้งปี' || quarter === `Q${txQuarter(tx)}`;
}

export function availableYears(txs: Transaction[]): string[] {
  return [...new Set(txs.map(txYear))].sort((a, b) => b - a).map(String);
}

export function activeSymbolsIn(txs: Transaction[], year: string, quarter: string): Set<string> | null {
  if (year === 'ทั้งหมด') return null;
  return new Set(txs.filter((tx) => inScope(tx, year, quarter) && tx.sym).map((tx) => tx.sym));
}

export function deriveQuarterly(txs: Transaction[], year: string, fx: number): QuarterBar[] {
  if (year === 'ทั้งหมด') return [];
  const totals = [1, 2, 3, 4].map((quarter) => {
    const rows = txs.filter((tx) => txYear(tx) === Number(year) && txQuarter(tx) === quarter);
    const sumType = (types: string[]) => rows
      .filter((tx) => types.includes(tx.type))
      .reduce((sum, tx) => sum + toTHB(Math.abs(tx.cash), tx.ccy, fx), 0);
    return {
      quarter,
      net: rows.reduce((sum, tx) => sum + toTHB(tx.cash, tx.ccy, fx), 0),
      buy: sumType(['ซื้อ']),
      sell: sumType(['ขาย']),
      div: sumType(['ปันผล']) - sumType(['ภาษี']),
    };
  });
  const maxAbs = Math.max(...totals.map((item) => Math.abs(item.net)), 1);
  return totals.map((item) => ({
    label: `Q${item.quarter}`,
    netF: signedTHB(item.net),
    netColor: item.net >= 0 ? '#27AE60' : '#E74C3C',
    // Deliberate 4% floor so a near-zero bar stays visible/tappable — read the label
    // (netF), not the bar length, for the actual proportion (Audit.md L7).
    widthPct: Math.max(item.net === 0 ? 0 : 4, (Math.abs(item.net) / maxAbs) * 100),
    buyF: f0(item.buy),
    sellF: f0(item.sell),
    divF: signedTHB(item.div),
  }));
}

// Positions are replayed strictly oldest-to-newest via sortTransactionsChronological
// rather than trusting txs' stored array order (save() prepends new entries, but a
// backdated entry or an out-of-order Firestore snapshot can leave that order wrong —
// Audit.md M4). The sell branch shares transactions.ts's resolveSell so a sell with no
// matching position never gets misread as pure profit (Audit.md H2/M6).
function realizedInScope(txs: Transaction[], year: string, quarter: string, fx: number): number {
  const positions = new Map<string, { shares: number; avg: number }>();
  let total = 0;
  sortTransactionsChronological(txs).forEach((tx) => {
    const key = `${tx.sym}::${tx.cls}`;
    if (tx.type === 'ซื้อ' && tx.sym) {
      const current = positions.get(key) ?? { shares: 0, avg: 0 };
      const nextShares = current.shares + tx.shares;
      positions.set(key, {
        shares: nextShares,
        avg: nextShares > 0 ? ((current.shares * current.avg) + tx.amount) / nextShares : 0,
      });
      return;
    }
    if (tx.type === 'ขาย' && tx.sym) {
      let current = positions.get(key);
      if (!current) {
        for (const [posKey, pos] of positions) {
          if (posKey.startsWith(`${tx.sym}::`)) { current = pos; break; }
        }
      }
      const outcome = resolveSell(tx.shares, current, tx.amount);
      if (outcome.matched && current) {
        if (inScope(tx, year, quarter)) total += toTHB(outcome.pnlNative, tx.ccy, fx);
        current.shares -= outcome.soldShares;
      }
      return;
    }
    if (inScope(tx, year, quarter)) {
      if (tx.type === 'ปันผล') total += toTHB(tx.amount, tx.ccy, fx);
      if (tx.type === 'ภาษี') total -= toTHB(tx.amount, tx.ccy, fx);
    }
  });
  return total;
}

// Money-weighted return (XIRR) of the invest/divest events on stock/fund/gold
// positions: ซื้อ (negative, capital committed), ขาย/ปันผล (positive, proceeds/income),
// ภาษี (negative, tax paid), plus a terminal flow on "today" equal to the current
// mark-to-market value of open positions. ฝาก/ถอน and idle cash are deliberately
// excluded — they're transfers into/out of brokerage cash, not investment performance
// events, and including them would require the deposit history to fully cover every
// buy, which imported data often doesn't (see Audit.md H3).
function xirrFromFlows(flows: { date: string; amount: number }[]): number | null {
  if (flows.length < 2) return null;
  if (!flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) return null;

  const t0 = isoDate(flows[0].date).getTime();
  const yearsFrom = (date: string) => (isoDate(date).getTime() - t0) / (365 * 86_400_000);
  const npv = (rate: number) => flows.reduce((sum, f) => sum + f.amount / (1 + rate) ** yearsFrom(f.date), 0);
  const dnpv = (rate: number) => flows.reduce((sum, f) => {
    const t = yearsFrom(f.date);
    return t === 0 ? sum : sum - (t * f.amount) / (1 + rate) ** (t + 1);
  }, 0);

  let rate = 0.1;
  for (let i = 0; i < 100; i += 1) {
    const derivative = dnpv(rate);
    if (Math.abs(derivative) < 1e-10) break;
    const nextRate = rate - npv(rate) / derivative;
    if (!Number.isFinite(nextRate) || nextRate < -0.999) break;
    if (Math.abs(nextRate - rate) < 1e-7) { rate = nextRate; break; }
    rate = nextRate;
  }
  // A converged-looking root outside a sane annual-return band almost always means the
  // buy/sell history doesn't actually reconcile with the terminal value (e.g. holdings
  // that predate the recorded transactions) rather than a genuine multi-hundred-percent
  // result — hide the badge in that case instead of showing a number nobody should trust.
  if (!Number.isFinite(rate) || Math.abs(npv(rate)) > 1 || rate > 3 || rate < -0.9) return null;
  return rate;
}

function computeXirr(txs: Transaction[], fx: number, investTHB: number): number | null {
  const flows = txs
    .filter((tx) => tx.sym && ['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี'].includes(tx.type))
    .map((tx) => {
      const signed = tx.type === 'ซื้อ' || tx.type === 'ภาษี' ? -Math.abs(tx.amount) : Math.abs(tx.amount);
      return { date: tx.dtISO, amount: toTHB(signed, tx.ccy, fx) };
    })
    .concat(investTHB !== 0 ? [{ date: todayISO(), amount: investTHB }] : [])
    .sort((a, b) => a.date.localeCompare(b.date));
  return xirrFromFlows(flows);
}

export function deriveHoldingRows(holdings: Holding[], prices: Record<string, number>, fx: number): HoldingDerived[] {
  return holdings.map((h) => {
    const price = prices[h.sym] || 0;
    const cost = h.shares * h.avg;
    const val = h.shares * price;
    const pl = val - cost;
    return {
      ...h,
      price, cost, val, pl,
      plPct: cost > 0 ? (pl / cost) * 100 : 0,
      valTHB: toTHB(val, h.ccy, fx),
      costTHB: toTHB(cost, h.ccy, fx),
      plTHB: toTHB(pl, h.ccy, fx),
    };
  });
}

function unitNameFor(cls: AssetClass): string {
  return cls === 'gold' ? 'กรัม' : cls === 'fund' ? 'หน่วย' : 'หุ้น';
}

function formatUnits(shares: number, cls: AssetClass): string {
  return (shares % 1 === 0 ? f0(shares) : f4(shares)) + ' ' + unitNameFor(cls);
}

function buildHoldingRow(r: HoldingDerived, i: number, cls: AssetClass, totalTHB: number): HoldingRow {
  const isTop = i === 0 && r.pl > 0;
  const isLoss = r.pl < 0;
  const rank = i + 1;
  const appM = appsMeta[r.app] ?? null;
  const avatarIsText = cls === 'stock';
  return {
    sym: r.sym,
    name: names[r.sym] || r.sym,
    cls,
    rank,
    rankLabel: rank <= 3 ? ['🥇', '🥈', '🥉'][rank - 1] : String(rank),
    unitsLine: formatUnits(r.shares, cls) + ' · ต้นทุนเฉลี่ย ' + moneyP(r.avg, r.ccy),
    priceLabel: cls === 'fund' ? 'NAV ปัจจุบัน' : 'ราคาปัจจุบัน',
    priceNF: moneyP(r.price, r.ccy),
    divLine: r.div > 0 ? 'ปันผลสุทธิ ' + money(r.div, r.ccy) : '',
    valNF: money(r.val, r.ccy),
    subVal: r.ccy === 'USD' ? '≈ ฿' + f0(r.valTHB) : '',
    plF: signedNative(r.pl, r.ccy),
    plPctF: (r.plPct >= 0 ? '+' : '−') + f2(Math.abs(r.plPct)) + '%',
    plColor: r.pl >= 0 ? '#27AE60' : '#E74C3C',
    plBg: r.pl >= 0 ? 'rgba(39,174,96,.12)' : 'rgba(231,76,60,.12)',
    allocF: f2(totalTHB > 0 ? (r.valTHB / totalTHB) * 100 : 0) + '%',
    allocPct: totalTHB > 0 ? (r.valTHB / totalTHB) * 100 : 0,
    allocColor: clsMeta[cls].color,
    isTop,
    isLoss,
    appMeta: appM && appM.img ? appM : null,
    avatarLabel: avatarIsText ? r.sym : clsMeta[cls].icon,
    avatarIsText,
    isGold: cls === 'gold',
  };
}

export function derivePortfolio(state: PortfolioState): DerivedPortfolio {
  const fx = state.fx || 36.5;
  const rows = deriveHoldingRows(state.holdings, state.prices, fx);
  const activeSymbols = activeSymbolsIn(state.txs, state.yearFilter, state.quarterFilter);
  const scopedRows = activeSymbols === null ? rows : rows.filter((row) => activeSymbols.has(row.sym));
  const cashTHB = state.cash.reduce((a: number, c: CashAccount) => a + toTHB(c.amount, c.ccy, fx), 0);
  const investTHB = rows.reduce((a, r) => a + r.valTHB, 0);
  const costTHB = rows.reduce((a, r) => a + r.costTHB, 0);
  const totalTHB = investTHB + cashTHB;
  const totalDisplayTHB = rows
    .filter((r) => r.ccy === 'THB')
    .reduce((sum, r) => sum + r.valTHB, 0)
    + state.cash
      .filter((c) => c.ccy === 'THB')
      .reduce((sum, c) => sum + c.amount, 0);
  const totalUSD = rows
    .filter((r) => r.ccy === 'USD')
    .reduce((sum, r) => sum + r.val, 0)
    + state.cash
      .filter((c) => c.ccy === 'USD')
      .reduce((sum, c) => sum + c.amount, 0);
  const plTHB = investTHB - costTHB;
  const plPct = costTHB > 0 ? (plTHB / costTHB) * 100 : 0;
  const xirrRate = computeXirr(state.txs, fx, investTHB);
  const xirrF = xirrRate === null ? null : (xirrRate >= 0 ? '+' : '−') + f2(Math.abs(xirrRate) * 100) + '%';
  const divTotal = rows.reduce((a, r) => a + toTHB(r.div, r.ccy, fx), 0) + state.divClosed;
  const scopedInvestTHB = scopedRows.reduce((a, r) => a + r.valTHB, 0);
  const scopedCostTHB = scopedRows.reduce((a, r) => a + r.costTHB, 0);
  const scopedTotalTHB = scopedInvestTHB + cashTHB;
  const scopedPlTHB = scopedInvestTHB - scopedCostTHB;
  const scopedPlPct = scopedCostTHB > 0 ? (scopedPlTHB / scopedCostTHB) * 100 : 0;
  const scopeTxs = state.txs
    .filter((tx) => inScope(tx, state.yearFilter, state.quarterFilter))
    .sort((left, right) => (
      `${right.dtISO}T${right.time}-${String(right.no).padStart(10, '0')}`
        .localeCompare(`${left.dtISO}T${left.time}-${String(left.no).padStart(10, '0')}`)
    ));
  const investedScoped = state.yearFilter === 'ทั้งหมด'
    ? state.investedAll
    : scopeTxs.filter((tx) => tx.type === 'ซื้อ').reduce((sum, tx) => sum + toTHB(tx.amount, tx.ccy, fx), 0);
  const investedAllTHB = state.txs
    .filter((tx) => tx.type === 'ซื้อ' && tx.ccy === 'THB')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const investedAllUSD = state.txs
    .filter((tx) => tx.type === 'ซื้อ' && tx.ccy === 'USD')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const feeAllTHB = state.txs
    .filter((tx) => (tx.type === 'ซื้อ' || tx.type === 'ขาย') && tx.ccy === 'THB')
    .reduce((sum, tx) => sum + tx.fee, 0);
  const feeAllUSD = state.txs
    .filter((tx) => (tx.type === 'ซื้อ' || tx.type === 'ขาย') && tx.ccy === 'USD')
    .reduce((sum, tx) => sum + tx.fee, 0);
  const realizedScoped = state.yearFilter === 'ทั้งหมด'
    ? state.realized + divTotal
    : realizedInScope(state.txs, state.yearFilter, state.quarterFilter, fx);
  const taxSavingFundTotal = scopeTxs
    .filter((tx) => tx.type === 'ซื้อ' && taxSavingFundSymbols.has(tx.sym))
    .reduce((sum, tx) => sum + toTHB(tx.amount, tx.ccy, fx), 0);

  // class sections
  const classSections: ClassSection[] = (['stock', 'fund', 'gold'] as AssetClass[]).map((cls) => {
    const list = scopedRows.filter((r) => r.cls === cls).sort((a, b) => b.valTHB - a.valTHB);
    const val = list.reduce((a, r) => a + r.valTHB, 0);
    const cost = list.reduce((a, r) => a + r.costTHB, 0);
    const p = val - cost;
    return {
      cls,
      icon: clsMeta[cls].icon,
      label: clsMeta[cls].label,
      color: clsMeta[cls].color,
      count: list.length + ' รายการ',
      valF: f0(val),
      pctF: f2(scopedTotalTHB > 0 ? (val / scopedTotalTHB) * 100 : 0) + '%',
      plF: signedTHB(p),
      plPctF: (p >= 0 ? '+' : '−') + f2(cost > 0 ? Math.abs((p / cost) * 100) : 0) + '%',
      plColor: p >= 0 ? '#27AE60' : '#E74C3C',
      rows: list.map((r, i) => buildHoldingRow(r, i, cls, scopedTotalTHB)),
    };
  });

  const cashRows: CashRowView[] = state.cash.map((c) => {
    const appM = appsMeta[c.app] ?? null;
    return {
      name: c.name,
      ccy: c.ccy,
      appMeta: appM && appM.img ? appM : null,
      amountNF: money(c.amount, c.ccy),
      subVal: c.ccy === 'USD'
        ? '≈ ฿' + f0(toTHB(c.amount, c.ccy, fx))
        : 'พอร์ต ' + f2(scopedTotalTHB > 0 ? (toTHB(c.amount, c.ccy, fx) / scopedTotalTHB) * 100 : 0) + '%',
    };
  });

  const chart = buildLiveChart(state, totalTHB, cashTHB, fx);

  // donut
  const clsTotals = (['stock', 'fund', 'gold', 'cash'] as AssetClass[]).map((cls) => ({
    cls,
    val: cls === 'cash' ? cashTHB : rows.filter((r) => r.cls === cls).reduce((a, r) => a + r.valTHB, 0),
  }));
  let acc = 0;
  const donutLegend: DonutSegment[] = clsTotals.map((t) => {
    const p = totalTHB > 0 ? (t.val / totalTHB) * 100 : 0;
    const seg: DonutSegment = {
      cls: t.cls, icon: clsMeta[t.cls].icon, label: clsMeta[t.cls].label, color: clsMeta[t.cls].color,
      valF: f0(t.val), pctF: p.toFixed(1) + '%', from: acc, to: acc + p,
    };
    acc += p;
    return seg;
  });
  const donutGradient = 'conic-gradient(' + donutLegend.map((s) => s.color + ' ' + s.from.toFixed(2) + '% ' + s.to.toFixed(2) + '%').join(',') + ')';

  // pl bars
  const maxAbsPl = Math.max(...rows.map((r) => Math.abs(r.plTHB)), 1);
  const plBars: PlBar[] = [...rows].sort((a, b) => b.plTHB - a.plTHB).map((r) => ({
    sym: r.sym,
    widthPct: Math.max(4, (Math.abs(r.plTHB) / maxAbsPl) * 100),
    color: r.plTHB >= 0 ? '#2BA8A2' : '#EF6C4A',
    plF: signedTHB(r.plTHB),
  }));

  // year/quarter scoping happens here; History adds its type filter on top.
  const txRows: TxRowView[] = scopeTxs.map((t: Transaction) => ({
    id: t.id, no: t.no, dt: t.dt, dtISO: t.dtISO, beYear: txYear(t), quarter: txQuarter(t),
    type: t.type, sym: t.sym || '—', assetName: names[t.sym] || t.sym || '—',
    amountF: money(Math.abs(t.amount), t.ccy),
    priceF: t.price > 0 ? moneyP(t.price, t.ccy) : '—',
    sharesF: t.shares > 0 ? f4(t.shares) : '—',
    cashF: signedNative(t.cash, t.ccy), cashColor: t.cash >= 0 ? '#27AE60' : '#E74C3C',
    note: t.note || '',
    badgeColors: badgeColors[t.type] || badgeColors['อื่นๆ'],
  }));

  // prices tab
  const mkPriceRow = (r: Holding): PriceRowView => ({
    sym: r.sym,
    name: names[r.sym] || r.sym,
    cls: r.cls,
    avatarLabel: r.cls === 'stock' ? r.sym : clsMeta[r.cls].icon,
    cur: r.ccy === 'USD' ? '$' : '฿',
    price: state.prices[r.sym] || 0,
    unitsF: formatUnits(r.shares, r.cls),
  });
  const priceGroupDefs: { cls: AssetClass; filter: (r: Holding) => boolean; title: string; subtitle: string; app: keyof typeof appsMeta; accent: string; source: string }[] = [
    { cls: 'stock', filter: (r) => r.cls === 'stock' && r.ccy === 'USD', title: 'หุ้นสหรัฐฯ', subtitle: '— ซื้อผ่าน Dime! (USD)', app: 'dime', accent: '#2BA8A2', source: 'Yahoo Finance' },
    { cls: 'stock', filter: (r) => r.cls === 'stock' && r.ccy === 'THB', title: 'หุ้นไทย', subtitle: '— ซื้อผ่าน Streaming (บาท)', app: 'streaming', accent: '#3CC4BD', source: 'SET' },
    { cls: 'fund', filter: (r) => r.cls === 'fund', title: 'กองทุนรวม (NAV)', subtitle: '— ซื้อผ่าน FINNOMENA (บาท)', app: 'finnomena', accent: '#5DADE2', source: 'NAV ล่าสุด' },
    { cls: 'gold', filter: (r) => r.cls === 'gold', title: 'ทองคำ', subtitle: '— ราคา ฿/กรัม', app: 'goldshop', accent: '#FFD23F', source: 'สมาคมค้าทองคำ' },
  ];
  const priceGroups: PriceGroupView[] = priceGroupDefs
    .map((g) => {
      const appM = appsMeta[g.app];
      return {
        title: g.title, subtitle: g.subtitle, accent: g.accent, source: g.source,
        appMeta: appM && appM.img ? appM : null,
        rows: state.holdings.filter(g.filter).map(mkPriceRow),
      };
    })
    .filter((g) => g.rows.length > 0);

  const cashEditRows: CashEditRowView[] = state.cash.map((c, i) => {
    const appM = appsMeta[c.app] ?? null;
    return {
      index: i, name: c.name, ccy: c.ccy,
      appMeta: appM && appM.img ? appM : null,
      cur: c.ccy === 'USD' ? '$' : '฿',
      amount: c.amount,
    };
  });

  const closedRows: ClosedRowView[] = state.closed.map((sym) => ({
    sym, name: names[sym] || sym, priceF: f2(state.prices[sym] || 0),
  }));

  return {
    fx,
    xirrF,
    totalTHB,
    totalUSD,
    totalTHBF: f0(totalDisplayTHB),
    totalUSDF: f2(totalUSD),
    totalCostF: f0(costTHB),
    plTHB,
    plF: signedTHB(plTHB),
    plPctF: (plPct >= 0 ? '+' : '−') + f2(Math.abs(plPct)) + '%',
    plColor: plTHB >= 0 ? '#27AE60' : '#E74C3C',
    investedAllF: f0(investedAllTHB),
    investedAllUSD,
    investedAllUSDF: f2(investedAllUSD),
    feeAllTHB,
    feeAllTHBF: f0(feeAllTHB),
    feeAllUSD,
    feeAllUSDF: f2(feeAllUSD),
    taxSavingFundTotal,
    taxSavingFundTotalF: f0(taxSavingFundTotal),
    investedScopedF: f0(investedScoped),
    realizedScoped,
    realizedScopedF: f0(realizedScoped),
    divTotal,
    divTotalF: f0(divTotal),
    realizedF: f0(state.realized),
    realizedTotal: state.realized + divTotal,
    realizedTotalF: f0(state.realized + divTotal),
    cashTHB,
    cashTotalF: f0(cashTHB),
    cashPctF: f2(totalTHB > 0 ? (cashTHB / totalTHB) * 100 : 0) + '%',
    cashCount: state.cash.length + ' แหล่ง',
    holdingsTotalTHBF: f0(scopedTotalTHB),
    holdingsTotalCostF: f0(scopedCostTHB),
    holdingsPlF: signedTHB(scopedPlTHB),
    holdingsPlPctF: (scopedPlPct >= 0 ? '+' : '−') + f2(Math.abs(scopedPlPct)) + '%',
    chart,
    donutGradient,
    donutLegend,
    totalShortF: '฿' + (totalTHB / 1000).toFixed(0) + 'k',
    plBars,
    classSections,
    cashRows,
    txRows,
    quarterly: deriveQuarterly(state.txs, state.yearFilter, fx),
    priceGroups,
    cashEditRows,
    closedRows,
  };
}
