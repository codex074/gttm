import type { AppId, AssetClass, CashAccount, Holding, PortfolioState, Transaction } from '../types';
import { convertCcy, toTHB } from './format';

export interface PortfolioAggregates {
  holdings: Holding[];
  cash: CashAccount[];
  closed: string[];
  prices: Record<string, number>;
  investedAll: number;
  realized: number;
  divClosed: number;
  warnings: string[];
}

function appFor(cls: AssetClass, ccy: Transaction['ccy']): AppId {
  if (cls === 'fund') return 'finnomena';
  if (cls === 'gold') return 'goldshop';
  if (cls === 'cash') return 'bank';
  return ccy === 'THB' ? 'streaming' : 'dime';
}

export function transactionSortKey(tx: Transaction): string {
  return `${tx.dtISO}T${tx.time || '00:00'}-${String(tx.no).padStart(10, '0')}`;
}

export function sortTransactionsChronological(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort((left, right) => (
    transactionSortKey(left).localeCompare(transactionSortKey(right))
  ));
}

interface SellPosition { shares: number; avg: number }

export interface SellOutcome {
  matched: boolean;
  soldShares: number;
  pnlNative: number;
}

// Selling "everything" rarely reproduces the exact held share count because amount/price
// rounding leaves a dust remainder. An absolute epsilon (not a % threshold) closes the
// position outright in that case without also closing out an intentional partial sale —
// e.g. selling 99.5% of a fund on purpose used to be misread as "sell it all".
const CLOSE_POSITION_EPSILON_SHARES = 1e-4;

export function resolveSell(requestedShares: number, position: SellPosition | undefined, txAmount: number): SellOutcome {
  if (!position || position.shares <= 0) {
    return { matched: false, soldShares: 0, pnlNative: 0 };
  }
  const remainder = position.shares - requestedShares;
  const soldShares = remainder <= CLOSE_POSITION_EPSILON_SHARES ? position.shares : Math.min(requestedShares, position.shares);
  return { matched: true, soldShares, pnlNative: txAmount - soldShares * position.avg };
}

function txShares(tx: Transaction): number {
  // Prefer the transaction's own recorded share count over amount÷price. The fallback
  // only fires for legacy/corrupted data with no stored shares — it mirrors the app's
  // fee-aware formula (amount already includes the fee on a buy, excludes it on a sell).
  const grossForShares = tx.type === 'ซื้อ'
    ? Math.max(0, tx.amount - tx.fee)
    : tx.type === 'ขาย'
      ? tx.amount + tx.fee
      : tx.amount;
  return tx.shares > 0 ? tx.shares : (tx.price > 0 ? grossForShares / tx.price : 0);
}

type NonCashAggregates = Omit<PortfolioAggregates, 'cash'>;

function applyNonCashTransaction(acc: NonCashAggregates, tx: Transaction, fx: number): void {
  const shares = txShares(tx);

  if (tx.type === 'ซื้อ') {
    acc.investedAll += toTHB(tx.amount, tx.ccy, fx);
    if (!acc.prices[tx.sym] && tx.price > 0) acc.prices[tx.sym] = tx.price;
    const holding = acc.holdings.find((item) => item.sym === tx.sym && item.cls === tx.cls);
    if (holding) {
      const nextShares = holding.shares + shares;
      holding.avg = nextShares > 0
        ? ((holding.shares * holding.avg) + tx.amount) / nextShares
        : holding.avg;
      holding.shares = nextShares;
    } else {
      acc.holdings.push({
        cls: tx.cls,
        app: appFor(tx.cls, tx.ccy),
        ccy: tx.ccy,
        sym: tx.sym,
        shares,
        avg: shares > 0 ? tx.amount / shares : tx.price,
        div: 0,
      });
      acc.closed = acc.closed.filter((symbol) => symbol !== tx.sym);
    }
    return;
  }

  if (tx.type === 'ขาย') {
    let holding = acc.holdings.find((item) => item.sym === tx.sym && item.cls === tx.cls);
    if (!holding) {
      const fallback = acc.holdings.find((item) => item.sym === tx.sym);
      if (fallback) {
        holding = fallback;
        acc.warnings.push(
          `ขาย ${tx.sym}: ไม่พบสถานะถือครองในหมวด "${tx.cls}" แต่พบในหมวด "${fallback.cls}" — ใช้สถานะนั้นแทน กรุณาตรวจสอบหมวดหมู่ของธุรกรรมนี้`,
        );
      }
    }
    const outcome = resolveSell(shares, holding, tx.amount);
    if (!outcome.matched || !holding) {
      acc.warnings.push(
        `ขาย ${tx.sym}: ไม่พบสถานะถือครอง — บันทึกรายการแล้ว แต่ไม่ได้นับเป็นกำไร/ขาดทุน กรุณาตรวจสอบยอดถือครอง`,
      );
      return;
    }
    acc.realized += toTHB(outcome.pnlNative, holding.ccy, fx);
    holding.shares -= outcome.soldShares;
    if (holding.shares < 1e-6) {
      acc.holdings = acc.holdings.filter((item) => item !== holding);
      if (holding.cls === 'stock') acc.closed.unshift(tx.sym);
    }
    return;
  }

  if (tx.type === 'ปันผล') {
    const holding = acc.holdings.find((item) => item.sym === tx.sym && item.cls === tx.cls);
    if (holding) holding.div += convertCcy(tx.amount, tx.ccy, holding.ccy, fx);
    else acc.divClosed += toTHB(tx.amount, tx.ccy, fx);
    return;
  }

  if (tx.type === 'ภาษี') {
    const holding = acc.holdings.find((item) => item.sym === tx.sym && item.cls === tx.cls);
    if (holding) holding.div -= convertCcy(tx.amount, tx.ccy, holding.ccy, fx);
    else acc.divClosed -= toTHB(tx.amount, tx.ccy, fx);
  }
}

/**
 * Derives holdings/closed/investedAll/realized/divClosed/prices-gapfill purely from
 * a transaction list — used whenever the client (re)loads from Firestore, so it never
 * trusts the main doc's stored aggregate fields (which lag behind on a debounced
 * write) over what the transactions subcollection actually confirms (Audit.md H5).
 * Cash is intentionally excluded (see recomputePortfolio's cash-baseline comment).
 */
export function deriveAggregatesFromTransactions(
  transactions: Transaction[],
  fx: number,
  prices: Record<string, number>,
): NonCashAggregates {
  return replayNonCash(transactions, fx, prices);
}

function replayNonCash(transactions: Transaction[], fx: number, prices: Record<string, number>): NonCashAggregates {
  const acc: NonCashAggregates = {
    holdings: [],
    closed: [],
    prices: { ...prices },
    investedAll: 0,
    realized: 0,
    divClosed: 0,
    warnings: [],
  };
  sortTransactionsChronological(transactions).forEach((tx) => applyNonCashTransaction(acc, tx, fx));
  return acc;
}

function applyCashDelta(cash: CashAccount[], tx: Transaction): void {
  let account = cash.find((item) => item.name === tx.sym && item.ccy === tx.ccy);
  if (!account) {
    account = { app: 'bank', ccy: tx.ccy, name: tx.sym, amount: 0 };
    cash.push(account);
  }
  if (tx.type === 'ฝาก') account.amount += tx.amount;
  else if (tx.type === 'ถอน') account.amount -= tx.amount;
}

function invertCashTx(tx: Transaction): Transaction {
  return { ...tx, type: tx.type === 'ฝาก' ? 'ถอน' : 'ฝาก' };
}

/**
 * Single recompute engine used by save(), updateTransaction(), deleteTransaction()
 * and derive.ts's realizedInScope helpers — replacing four independent
 * implementations that used to drift out of sync (see Audit.md H1).
 *
 * holdings/closed/investedAll/realized/divClosed are always derived by a full
 * replay of `nextTransactions` with the *current* fx — never accumulated
 * incrementally with whatever fx happened to be current at save time. That is
 * what keeps a single edit from silently restating years of realized P&L.
 *
 * cash is the one field that reads prior state: it reverses state.txs' net cash
 * effect off state.cash, then replays nextTransactions' effect on top. That's
 * required because PricesScreen's manual cash correction (setCashAmount) has no
 * backing transaction — a full from-scratch replay would silently discard it.
 */
export function recomputePortfolio(state: PortfolioState, nextTransactions: Transaction[]): PortfolioAggregates {
  const cashBase = state.cash.map((account) => ({ ...account }));
  sortTransactionsChronological(state.txs)
    .filter((tx) => tx.cls === 'cash')
    .forEach((tx) => applyCashDelta(cashBase, invertCashTx(tx)));
  sortTransactionsChronological(nextTransactions)
    .filter((tx) => tx.cls === 'cash')
    .forEach((tx) => applyCashDelta(cashBase, tx));
  const cash = cashBase.map((account) => ({ ...account, amount: Math.max(0, account.amount) }));

  const rest = replayNonCash(nextTransactions, state.fx, state.prices);
  return { ...rest, cash };
}
