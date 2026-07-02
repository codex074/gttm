import { appsMeta, clsMeta, histInvest, histValue, monthLabels, names } from '../data/seed';
import type { AppMeta, AssetClass, CashAccount, Holding, PortfolioState, Transaction } from '../types';
import { f0, f2, f4, moneyP, money, signedNative, signedTHB, toTHB } from './format';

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
}

export interface TxRowView {
  no: number;
  dt: string;
  beYear: number;
  quarter: 1 | 2 | 3 | 4;
  type: string;
  sym: string;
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
  totalTHB: number;
  totalTHBF: string;
  totalUSDF: string;
  totalCostF: string;
  plTHB: number;
  plF: string;
  plPctF: string;
  plColor: string;
  investedAllF: string;
  investedAllUSDF: string;
  investedScopedF: string;
  realizedScopedF: string;
  divTotal: number;
  divTotalF: string;
  realizedF: string;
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
    widthPct: Math.max(item.net === 0 ? 0 : 4, (Math.abs(item.net) / maxAbs) * 100),
    buyF: f0(item.buy),
    sellF: f0(item.sell),
    divF: signedTHB(item.div),
  }));
}

function realizedInScope(txs: Transaction[], year: string, quarter: string, fx: number): number {
  const positions = new Map<string, { shares: number; avg: number }>();
  let total = 0;
  [...txs].reverse().forEach((tx) => {
    if (tx.type === 'ซื้อ' && tx.sym) {
      const current = positions.get(tx.sym) ?? { shares: 0, avg: 0 };
      const nextShares = current.shares + tx.shares;
      positions.set(tx.sym, {
        shares: nextShares,
        avg: nextShares > 0 ? ((current.shares * current.avg) + tx.amount) / nextShares : 0,
      });
      return;
    }
    if (tx.type === 'ขาย' && tx.sym) {
      const current = positions.get(tx.sym) ?? { shares: 0, avg: 0 };
      const sold = Math.min(tx.shares, current.shares);
      const pnl = current.shares > 0 ? tx.amount - sold * current.avg : tx.amount;
      if (inScope(tx, year, quarter)) total += toTHB(pnl, tx.ccy, fx);
      current.shares = Math.max(0, current.shares - sold);
      positions.set(tx.sym, current);
      return;
    }
    if (inScope(tx, year, quarter)) {
      if (tx.type === 'ปันผล') total += toTHB(tx.amount, tx.ccy, fx);
      if (tx.type === 'ภาษี') total -= toTHB(tx.amount, tx.ccy, fx);
    }
  });
  return total;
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

function buildHoldingRow(r: HoldingDerived, i: number, cls: AssetClass, totalTHB: number): HoldingRow {
  const isTop = i === 0 && r.pl > 0;
  const isLoss = r.pl < 0;
  const rank = i + 1;
  const appM = appsMeta[r.app] ?? null;
  const unitName = cls === 'gold' ? 'กรัม' : cls === 'fund' ? 'หน่วย' : 'หุ้น';
  const avatarIsText = cls === 'stock';
  return {
    sym: r.sym,
    name: names[r.sym] || r.sym,
    cls,
    rank,
    rankLabel: rank <= 3 ? ['🥇', '🥈', '🥉'][rank - 1] : String(rank),
    unitsLine: (r.shares % 1 === 0 ? f0(r.shares) : f4(r.shares)) + ' ' + unitName + ' · ต้นทุนเฉลี่ย ' + moneyP(r.avg, r.ccy),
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
  const plTHB = investTHB - costTHB;
  const plPct = costTHB > 0 ? (plTHB / costTHB) * 100 : 0;
  const divTotal = rows.reduce((a, r) => a + toTHB(r.div, r.ccy, fx), 0) + state.divClosed;
  const scopedInvestTHB = scopedRows.reduce((a, r) => a + r.valTHB, 0);
  const scopedCostTHB = scopedRows.reduce((a, r) => a + r.costTHB, 0);
  const scopedTotalTHB = scopedInvestTHB + cashTHB;
  const scopedPlTHB = scopedInvestTHB - scopedCostTHB;
  const scopedPlPct = scopedCostTHB > 0 ? (scopedPlTHB / scopedCostTHB) * 100 : 0;
  const scopeTxs = state.txs.filter((tx) => inScope(tx, state.yearFilter, state.quarterFilter));
  const investedScoped = state.yearFilter === 'ทั้งหมด'
    ? state.investedAll
    : scopeTxs.filter((tx) => tx.type === 'ซื้อ').reduce((sum, tx) => sum + toTHB(tx.amount, tx.ccy, fx), 0);
  const realizedScoped = state.yearFilter === 'ทั้งหมด'
    ? state.realized + divTotal
    : realizedInScope(state.txs, state.yearFilter, state.quarterFilter, fx);

  // class sections
  const classSections: ClassSection[] = (['stock', 'fund', 'gold'] as AssetClass[]).map((cls) => {
    const list = scopedRows.filter((r) => r.cls === cls).sort((a, b) => b.plPct - a.plPct);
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

  // chart
  const valSeries = [...histValue, totalTHB];
  const invSeries = [...histInvest, state.investedAll];
  const maxV = Math.max(...valSeries, ...invSeries) * 1.12;
  const X0 = 48, X1 = 648, Y0 = 218, Y1 = 16;
  const xs = (i: number) => X0 + (X1 - X0) * i / (valSeries.length - 1);
  const ys = (v: number) => Y0 - (Y0 - Y1) * v / maxV;
  const valuePath = buildPath(valSeries, xs, ys);
  const investPath = buildPath(invSeries, xs, ys);
  const areaPath = valuePath + ' L' + X1 + ',' + Y0 + ' L' + X0 + ',' + Y0 + ' Z';
  const yTicks: YTick[] = [0, .25, .5, .75, 1].map((fr) => {
    const v = maxV * fr, y = ys(v);
    return { y: y.toFixed(1), ty: (y + 4).toFixed(1), label: '฿' + (v / 1000).toFixed(0) + 'k' };
  });
  const xTicks: XTick[] = [0, 3, 6, 9, 12].map((i) => ({ x: xs(i).toFixed(1), label: monthLabels[i] }));
  const chart: ChartData = {
    valuePath, investPath, areaPath, yTicks, xTicks,
    lastX: xs(valSeries.length - 1).toFixed(1), lastY: ys(totalTHB).toFixed(1),
  };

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
    no: t.no, dt: t.dt, beYear: txYear(t), quarter: txQuarter(t), type: t.type, sym: t.sym || '—',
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
    totalTHB,
    totalTHBF: f0(totalTHB),
    totalUSDF: f2(totalTHB / fx),
    totalCostF: f0(costTHB),
    plTHB,
    plF: signedTHB(plTHB),
    plPctF: (plPct >= 0 ? '+' : '−') + f2(Math.abs(plPct)) + '%',
    plColor: plTHB >= 0 ? '#27AE60' : '#E74C3C',
    investedAllF: f0(state.investedAll),
    investedAllUSDF: f2(state.investedAll / fx),
    investedScopedF: f0(investedScoped),
    realizedScopedF: f0(realizedScoped),
    divTotal,
    divTotalF: f0(divTotal),
    realizedF: f0(state.realized),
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
