import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { emptyState, seedState } from '../data/seed';
import {
  getPortfolioDoc,
  getPortfolioTransactionsCollection,
  isFirebaseConfigured,
} from '../services/firebase';
import {
  fetchLatestUsdThb,
  type ExchangeRateResult,
} from '../services/exchangeRate';
import type { AppId, AssetClass, CashAccount, ConfettiPiece, Holding, PortfolioState, TabId, ToastKind, Transaction, TxForm, TxType } from '../types';
import { thDate } from '../utils/format';
import { deriveAggregatesFromTransactions, recomputePortfolio, transactionSortKey } from '../utils/transactions';

const THAI_MONTHS: Record<string, string> = {
  'ม.ค.': '01',
  'ก.พ.': '02',
  'มี.ค.': '03',
  'เม.ย.': '04',
  'พ.ค.': '05',
  'มิ.ย.': '06',
  'ก.ค.': '07',
  'ส.ค.': '08',
  'ก.ย.': '09',
  'ต.ค.': '10',
  'พ.ย.': '11',
  'ธ.ค.': '12',
};

const VALID_APP_IDS = new Set<AppId>(['dime', 'finnomena', 'streaming', 'bank', 'goldshop']);

// A plain JSON.stringify fingerprint is sensitive to object key insertion order —
// today the locally-built state and the Firestore-normalized state happen to build
// their keys in the same order, but that's an accident, not a guarantee, and a future
// field addition could silently break it (spurious "different" fingerprints trigger
// unnecessary Firestore writes on every render). Sorting keys makes the fingerprint
// depend only on content.
function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${canonicalJSON(val)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function inferISODate(dateLabel: string): string | null {
  const match = dateLabel.match(/^(\d{1,2})\s+(\S+)\s+(\d{2,4})/);
  if (!match) return null;

  const month = THAI_MONTHS[match[2]];
  // Legacy display strings only ever carry a 2-digit Buddhist-era year in the 25xx
  // range (e.g. "69" -> 2569) — this heuristic doesn't generalize past that range.
  const buddhistYear = Number(match[3]) < 100 ? 2500 + Number(match[3]) : Number(match[3]);
  const year = buddhistYear - 543;
  if (!month || year < 1900) return null;

  return `${year}-${month}-${match[1].padStart(2, '0')}`;
}

function inferTransactionClass(transaction: Partial<Transaction>): AssetClass {
  if (transaction.cls === 'stock' || transaction.cls === 'fund' || transaction.cls === 'gold' || transaction.cls === 'cash') {
    return transaction.cls;
  }
  if (transaction.type === 'ฝาก' || transaction.type === 'ถอน') return 'cash';
  const symbol = typeof transaction.sym === 'string' ? transaction.sym.toUpperCase() : '';
  if (symbol.includes('GOLD')) return 'gold';
  if (symbol.includes('-')) return 'fund';
  return 'stock';
}

function normalizeTransaction(value: unknown, documentId?: string): Transaction | null {
  if (!value || typeof value !== 'object') return null;
  const transaction = value as Partial<Transaction>;
  const dtISO = typeof transaction.dtISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(transaction.dtISO)
    ? transaction.dtISO
    : inferISODate(typeof transaction.dt === 'string' ? transaction.dt : '');

  if (
    !dtISO
    || typeof transaction.type !== 'string'
    || typeof transaction.sym !== 'string'
    || typeof transaction.amount !== 'number'
    || (transaction.ccy !== 'USD' && transaction.ccy !== 'THB')
  ) {
    return null;
  }

  const time = typeof (value as { time?: unknown }).time === 'string'
    ? (value as { time: string }).time.slice(0, 5)
    : (typeof transaction.dt === 'string' ? transaction.dt.match(/·\s*(\d{2}:\d{2})/)?.[1] : null) ?? '00:00';

  return {
    id: documentId
      || (typeof transaction.id === 'string' && transaction.id)
      || `legacy-${transaction.no ?? 0}-${dtISO}-${time}`,
    no: typeof transaction.no === 'number' ? transaction.no : 0,
    dt: typeof transaction.dt === 'string' ? transaction.dt : thDate(dtISO, time),
    dtISO,
    time,
    cls: inferTransactionClass(transaction),
    type: transaction.type as TxType,
    sym: transaction.sym,
    amount: transaction.amount,
    price: typeof transaction.price === 'number' ? transaction.price : 0,
    shares: typeof transaction.shares === 'number' ? transaction.shares : 0,
    fee: typeof transaction.fee === 'number' ? transaction.fee : 0,
    cash: typeof transaction.cash === 'number' ? transaction.cash : 0,
    ccy: transaction.ccy,
    note: typeof transaction.note === 'string' ? transaction.note : '',
  };
}

function normalizePriceHistory(value: unknown): PortfolioState['priceHistory'] {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([month, prices]) => /^\d{4}-\d{2}$/.test(month) && prices && typeof prices === 'object')
      .map(([month, prices]) => [
        month,
        Object.fromEntries(
          Object.entries(prices as Record<string, unknown>)
            .filter(([, price]) => typeof price === 'number' && Number.isFinite(price) && price > 0),
        ),
      ])
      .filter(([, prices]) => Object.keys(prices).length > 0),
  );
}

function normalizePrices(value: unknown): PortfolioState['prices'] {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0),
  );
}

function normalizeHolding(value: unknown): Holding | null {
  if (!value || typeof value !== 'object') return null;
  const h = value as Partial<Holding>;
  if (
    typeof h.sym !== 'string' || !h.sym
    || (h.cls !== 'stock' && h.cls !== 'fund' && h.cls !== 'gold' && h.cls !== 'cash')
    || (h.ccy !== 'USD' && h.ccy !== 'THB')
    || typeof h.app !== 'string' || !VALID_APP_IDS.has(h.app as AppId)
    || typeof h.shares !== 'number' || !Number.isFinite(h.shares)
    || typeof h.avg !== 'number' || !Number.isFinite(h.avg)
    || typeof h.div !== 'number' || !Number.isFinite(h.div)
  ) return null;
  return { cls: h.cls, app: h.app as AppId, ccy: h.ccy, sym: h.sym, shares: h.shares, avg: h.avg, div: h.div };
}

function normalizeCashAccount(value: unknown): CashAccount | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as Partial<CashAccount>;
  if (
    typeof c.name !== 'string' || !c.name
    || (c.ccy !== 'USD' && c.ccy !== 'THB')
    || typeof c.app !== 'string' || !VALID_APP_IDS.has(c.app as AppId)
    || typeof c.amount !== 'number' || !Number.isFinite(c.amount)
  ) return null;
  return { app: c.app as AppId, ccy: c.ccy, name: c.name, amount: c.amount };
}

// `form` is deliberately excluded here — it's ephemeral per-device input state,
// never round-tripped through Firestore (see the debounced write effect below).
type PersistedPortfolioState = Omit<PortfolioState, 'form'>;

function normalizePortfolioState(value: unknown): PersistedPortfolioState | null {
  if (!value || typeof value !== 'object') return null;
  const state = value as Partial<PortfolioState>;
  const yearFilter = typeof state.yearFilter === 'string' ? state.yearFilter : 'ทั้งหมด';
  const quarterFilter = typeof state.quarterFilter === 'string' ? state.quarterFilter : 'ทั้งปี';
  const transactions = Array.isArray(state.txs)
    ? state.txs.map((transaction) => normalizeTransaction(transaction))
    : null;
  const holdings = Array.isArray(state.holdings)
    ? state.holdings.map((holding) => normalizeHolding(holding))
    : null;
  const cashAccounts = Array.isArray(state.cash)
    ? state.cash.map((account) => normalizeCashAccount(account))
    : null;
  const isValid = typeof state.tab === 'string'
    && typeof state.fx === 'number'
    && Boolean(state.prices && typeof state.prices === 'object')
    && Boolean(holdings && holdings.every((h): h is Holding => h !== null))
    && Boolean(cashAccounts && cashAccounts.every((c): c is CashAccount => c !== null))
    && Array.isArray(state.closed) && state.closed.every((symbol) => typeof symbol === 'string')
    && Boolean(transactions && transactions.every((tx) => tx !== null))
    && typeof state.filter === 'string'
    && typeof state.realized === 'number'
    && typeof state.divClosed === 'number'
    && typeof state.investedAll === 'number';

  if (!isValid) return null;

  return {
    tab: state.tab as PortfolioState['tab'],
    fx: state.fx as number,
    prices: normalizePrices(state.prices),
    priceHistory: normalizePriceHistory(state.priceHistory),
    holdings: holdings as Holding[],
    cash: cashAccounts as CashAccount[],
    closed: state.closed as string[],
    txs: transactions as Transaction[],
    filter: state.filter as string,
    yearFilter,
    quarterFilter,
    realized: state.realized as number,
    divClosed: state.divClosed as number,
    investedAll: state.investedAll as number,
  };
}

const CONFETTI_COLORS = ['#2BA8A2', '#FFD23F', '#EF6C4A', '#5DADE2', '#FFE47A', '#3CC4BD', '#FF8A6A'];

export function usePortfolioState(accountEmail: string | null) {
  const [state, setState] = useState<PortfolioState>(() => seedState());
  const [loadedAccountEmail, setLoadedAccountEmail] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(isFirebaseConfigured && Boolean(accountEmail));
  const [persistenceError, setPersistenceError] = useState(
    isFirebaseConfigured ? '' : 'ยังไม่ได้ตั้งค่า Firebase — การแก้ไขจะไม่ถูกบันทึก',
  );
  const firestoreReady = useRef(false);
  const remoteStateFingerprint = useRef('');
  const remoteTransactions = useRef<Transaction[] | null>(null);
  const currentAccountEmail = useRef(accountEmail);
  currentAccountEmail.current = accountEmail;
  const fxRequest = useRef<AbortController | null>(null);
  const autoFetchedFxFor = useRef('');
  const [fxMeta, setFxMeta] = useState<ExchangeRateResult | null>(null);
  const [fxLoading, setFxLoading] = useState(false);
  const [fxError, setFxError] = useState('');
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastKind, setToastKind] = useState<ToastKind>('ok');
  const [confettiPieces, setConfettiPieces] = useState<ConfettiPiece[] | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only this slice of PortfolioState is written to / read from Firestore.
  // form/tab/filter/yearFilter/quarterFilter are UI state; syncing them meant every
  // keystroke in the transaction form triggered a debounced Firestore write, and two
  // open tabs would fight over which one's filter/tab selection "won" (see Audit.md M8).
  const persistedFingerprint = (s: PortfolioState) => canonicalJSON({
    fx: s.fx, prices: s.prices, priceHistory: s.priceHistory, holdings: s.holdings,
    cash: s.cash, closed: s.closed, txs: s.txs, realized: s.realized,
    divClosed: s.divClosed, investedAll: s.investedAll,
  });

  const refreshFx = useCallback(async () => {
    const requestedFor = currentAccountEmail.current;
    fxRequest.current?.abort();
    const controller = new AbortController();
    fxRequest.current = controller;
    setFxLoading(true);
    setFxError('');

    try {
      const result = await fetchLatestUsdThb(controller.signal);
      if (
        fxRequest.current !== controller
        || currentAccountEmail.current !== requestedFor
      ) return;

      setState((current) => ({ ...current, fx: result.rate }));
      setFxMeta(result);
    } catch (error) {
      if (controller.signal.aborted || fxRequest.current !== controller) return;
      setFxError('ดึงอัตราแลกเปลี่ยนล่าสุดไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      if (fxRequest.current === controller) setFxLoading(false);
    }
  }, []);

  useEffect(() => {
    firestoreReady.current = false;
    remoteStateFingerprint.current = '';
    remoteTransactions.current = null;
    fxRequest.current?.abort();
    setFxMeta(null);
    setFxLoading(false);
    setFxError('');

    if (accountEmail) {
      setState(emptyState());
      setLoadedAccountEmail(null);
      setIsLoading(true);
      setPersistenceError('');
    } else {
      autoFetchedFxFor.current = '';
      setState(seedState());
      setLoadedAccountEmail(null);
      setIsLoading(false);
      setPersistenceError(
        isFirebaseConfigured ? '' : 'ยังไม่ได้ตั้งค่า Firebase — การแก้ไขจะไม่ถูกบันทึก',
      );
    }
  }, [accountEmail]);

  useEffect(() => {
    if (!accountEmail) return;
    const docRef = getPortfolioDoc(accountEmail);
    if (!docRef) return;

    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (currentAccountEmail.current !== accountEmail) return;

        if (snapshot.exists()) {
          const remoteState = normalizePortfolioState(snapshot.data());
          if (!remoteState) {
            firestoreReady.current = false;
            setPersistenceError('ข้อมูลใน Firestore เป็นโครงสร้างที่ไม่รองรับ — ยังไม่มีการเขียนทับข้อมูลเดิม');
            setLoadedAccountEmail(accountEmail);
            setIsLoading(false);
            return;
          }

          // holdings/closed/investedAll/realized/divClosed are always rederived from
          // whichever transaction list is freshest (the subcollection, which is written
          // synchronously on save/edit/delete) rather than trusted from this doc's own
          // stored fields, which lag behind on a 400ms debounce (Audit.md H5).
          const txs = remoteTransactions.current ?? remoteState.txs;
          const aggregates = deriveAggregatesFromTransactions(txs, remoteState.fx, remoteState.prices);
          setState((current) => {
            const nextState: PortfolioState = {
              ...remoteState,
              ...aggregates,
              txs,
              form: current.form,
            };
            const fingerprint = persistedFingerprint(nextState);
            remoteStateFingerprint.current = fingerprint;
            return persistedFingerprint(current) === fingerprint ? current : nextState;
          });
        } else {
          const initial = emptyState();
          remoteStateFingerprint.current = persistedFingerprint(initial);
          setState(initial);
          const { form: _initialForm, ...persisted } = initial;
          void setDoc(docRef, { ...persisted, updatedAt: serverTimestamp() })
            .catch(() => setPersistenceError('สร้างข้อมูลเริ่มต้นใน Firestore ไม่สำเร็จ'));
        }

        firestoreReady.current = true;
        setLoadedAccountEmail(accountEmail);
        setPersistenceError('');
        setIsLoading(false);
      },
      () => {
        if (currentAccountEmail.current !== accountEmail) return;
        firestoreReady.current = false;
        setPersistenceError(
          'เชื่อมต่อ Firestore ไม่สำเร็จ — การแก้ไขล่าสุดอาจไม่ถูกบันทึก',
        );
        setLoadedAccountEmail(accountEmail);
        setIsLoading(false);
      },
    );

    return unsubscribe;
  }, [accountEmail]);

  useEffect(() => {
    if (!accountEmail) return;
    const transactionsCollection = getPortfolioTransactionsCollection(accountEmail);
    if (!transactionsCollection) return;

    const unsubscribe = onSnapshot(
      query(transactionsCollection, orderBy('occurredAt', 'desc')),
      (snapshot) => {
        if (currentAccountEmail.current !== accountEmail) return;

        const transactions = snapshot.docs
          .map((transactionDoc) => normalizeTransaction(transactionDoc.data(), transactionDoc.id))
          .filter((transaction): transaction is Transaction => transaction !== null);

        if (transactions.length !== snapshot.size) {
          setPersistenceError('มีบางรายการใน Firestore ที่โครงสร้างไม่รองรับ');
        }

        remoteTransactions.current = transactions;
        setState((current) => {
          const aggregates = deriveAggregatesFromTransactions(transactions, current.fx, current.prices);
          const nextState: PortfolioState = { ...current, ...aggregates, txs: transactions };
          const fingerprint = persistedFingerprint(nextState);
          remoteStateFingerprint.current = fingerprint;
          return persistedFingerprint(current) === fingerprint ? current : nextState;
        });
      },
      () => {
        if (currentAccountEmail.current !== accountEmail) return;
        setPersistenceError('โหลดประวัติรายการจาก Firestore ไม่สำเร็จ');
      },
    );

    return unsubscribe;
  }, [accountEmail]);

  useEffect(() => {
    if (!accountEmail || !firestoreReady.current) return;
    const docRef = getPortfolioDoc(accountEmail);
    if (!docRef) return;

    const fingerprint = persistedFingerprint(state);
    if (remoteStateFingerprint.current === fingerprint) return;

    const timer = setTimeout(() => {
      const { form: _form, ...persisted } = state;
      setDoc(docRef, { ...persisted, updatedAt: serverTimestamp() })
        .then(() => setPersistenceError(''))
        .catch(() => setPersistenceError('บันทึกข้อมูลไป Firestore ไม่สำเร็จ'));
    }, 400);
    return () => clearTimeout(timer);
  }, [state, accountEmail]);

  useEffect(() => {
    const autoFetchKey = isFirebaseConfigured ? accountEmail : 'local';
    const portfolioIsReady = !isFirebaseConfigured
      || (Boolean(accountEmail) && loadedAccountEmail === accountEmail);
    if (
      !autoFetchKey
      || !portfolioIsReady
      || autoFetchedFxFor.current === autoFetchKey
    ) return;

    autoFetchedFxFor.current = autoFetchKey;
    void refreshFx();
  }, [accountEmail, loadedAccountEmail, refreshFx]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    fxRequest.current?.abort();
  }, []);

  const celebrate = useCallback((msg: string, kind: ToastKind, confettiOn = true) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    const pieces: ConfettiPiece[] | null = (kind === 'ok' && confettiOn)
      ? Array.from({ length: 16 }, (_, i) => ({
        left: 4 + Math.random() * 92,
        delay: Math.random() * 0.6,
        dur: 3.2 + Math.random() * 1.3,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        w: 8 + Math.random() * 8,
        h: 10 + Math.random() * 10,
        round: Math.random() > 0.6,
      }))
      : null;
    setShowToast(true);
    setToastMsg(msg);
    setToastKind(kind);
    setConfettiPieces(pieces);
    toastTimer.current = setTimeout(() => {
      setShowToast(false);
      setConfettiPieces(null);
    }, 3800);
  }, []);

  const setTab = useCallback((tab: TabId) => setState((s) => ({ ...s, tab })), []);
  const setFilter = useCallback((filter: string) => setState((s) => ({ ...s, filter })), []);
  const setYearFilter = useCallback((yearFilter: string) => {
    setState((s) => ({ ...s, yearFilter, quarterFilter: 'ทั้งปี' }));
  }, []);
  const setQuarterFilter = useCallback((quarterFilter: string) => {
    setState((s) => ({ ...s, quarterFilter }));
  }, []);
  const setFormField = useCallback(<K extends keyof PortfolioState['form']>(key: K, value: PortfolioState['form'][K]) => {
    setState((s) => ({ ...s, form: { ...s.form, [key]: value } }));
  }, []);

  const setFormCls = useCallback((cls: AssetClass) => {
    setState((s) => ({
      ...s,
      form: {
        ...s.form,
        cls,
        ccy: cls === 'stock' ? s.form.ccy : 'THB',
        type: cls === 'cash' ? 'ฝาก' : (s.form.type === 'ฝาก' || s.form.type === 'ถอน' ? 'ซื้อ' : s.form.type),
      },
    }));
  }, []);

  const clearForm = useCallback(() => {
    setState((s) => ({ ...s, form: { ...s.form, sym: '', amount: '', price: '', shares: '', fee: '', note: '' } }));
  }, []);

  const amtStep = (ccy: string) => (ccy === 'USD' ? 10 : 100);
  const amtMinus = useCallback(() => {
    setState((s) => ({
      ...s,
      form: { ...s.form, amount: String(Math.max(0, (parseFloat(s.form.amount) || 0) - amtStep(s.form.ccy))) },
    }));
  }, []);
  const amtPlus = useCallback(() => {
    setState((s) => ({
      ...s,
      form: { ...s.form, amount: String((parseFloat(s.form.amount) || 0) + amtStep(s.form.ccy)) },
    }));
  }, []);

  const setPrice = useCallback((sym: string, v: number) => {
    setState((s) => ({ ...s, prices: { ...s.prices, [sym]: v } }));
  }, []);

  const setHistoricalPrice = useCallback((month: string, sym: string, value: number) => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    setState((current) => {
      const monthPrices = { ...(current.priceHistory[month] ?? {}) };
      if (value > 0) monthPrices[sym] = value;
      else delete monthPrices[sym];
      const priceHistory = { ...current.priceHistory };
      if (Object.keys(monthPrices).length > 0) priceHistory[month] = monthPrices;
      else delete priceHistory[month];
      return { ...current, priceHistory };
    });
  }, []);

  const setCashAmount = useCallback((index: number, v: number) => {
    setState((s) => ({ ...s, cash: s.cash.map((c, j) => (j === index ? { ...c, amount: v } : c)) }));
  }, []);

  const save = useCallback((confettiOn = true) => {
    const s = state;
    const F = s.form;
    const amount = parseFloat(F.amount);
    const price = parseFloat(F.price);
    const fee = parseFloat(F.fee || '') || 0;
    const isCash = F.cls === 'cash';
    const sym = isCash ? (F.sym || '').trim() : (F.sym || '').trim().toUpperCase();
    const needSym = isCash || (['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี'] as TxType[]).includes(F.type);
    const isTradeType = !isCash && (F.type === 'ซื้อ' || F.type === 'ขาย');

    if (needSym && !sym) return celebrate(isCash ? '⚠️ กรุณาระบุชื่อบัญชี' : '⚠️ กรุณาระบุสัญลักษณ์', 'error');
    // 'อื่นๆ' entries (e.g. a bare fee memo) are allowed to be 0 or negative; every
    // other type still requires a positive amount.
    if (Number.isNaN(amount) || (F.type !== 'อื่นๆ' && amount <= 0)) return celebrate('⚠️ กรุณาระบุจำนวนเงิน', 'error');
    if (isTradeType && (!price || price <= 0)) {
      return celebrate('⚠️ กรุณาระบุราคาต่อหน่วย', 'error');
    }
    if (isTradeType && fee < 0) return celebrate('⚠️ ค่าธรรมเนียมติดลบไม่ได้', 'error');

    const manualShares = parseFloat(F.shares || '');
    const grossForShares = F.type === 'ซื้อ'
      ? Math.max(0, amount - fee)
      : F.type === 'ขาย'
        ? amount + fee
        : amount;
    const shares = manualShares > 0 ? manualShares : (price > 0 ? grossForShares / price : 0);

    const nextNo = Math.max(0, ...s.txs.map((item) => item.no)) + 1;
    let cash = 0;
    if (F.type === 'ซื้อ' || F.type === 'ภาษี' || F.type === 'ถอน') cash = -Math.abs(amount);
    else if (F.type === 'ขาย' || F.type === 'ปันผล' || F.type === 'ฝาก') cash = Math.abs(amount);
    else cash = amount;
    const transactionTime = F.time || '00:00';
    const tx: Transaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      no: nextNo, dt: thDate(F.date, transactionTime), dtISO: F.date, time: transactionTime, cls: F.cls,
      type: F.type, sym: needSym ? sym : '',
      amount, price: price || 0, shares: isCash ? 0 : shares, fee: isCash ? 0 : fee, cash, ccy: F.ccy, note: F.note,
    };

    const transactionsCollection = accountEmail
      ? getPortfolioTransactionsCollection(accountEmail)
      : null;
    if (transactionsCollection) {
      const transactionRef = doc(transactionsCollection);
      tx.id = transactionRef.id;
      const occurredAt = Timestamp.fromDate(new Date(`${F.date}T${transactionTime}:00+07:00`));
      void setDoc(transactionRef, {
        ...tx,
        dateTimeISO: `${F.date}T${transactionTime}:00+07:00`,
        occurredAt,
        createdAt: serverTimestamp(),
      }).catch(() => setPersistenceError('บันทึกรายการไป Firestore ไม่สำเร็จ'));
    }

    const nextTxs = [tx, ...s.txs];
    const aggregates = recomputePortfolio(s, nextTxs);

    setState({
      ...s,
      holdings: aggregates.holdings, cash: aggregates.cash, prices: aggregates.prices, closed: aggregates.closed,
      realized: aggregates.realized, investedAll: aggregates.investedAll, divClosed: aggregates.divClosed,
      txs: nextTxs,
      form: { ...s.form, sym: '', amount: '', price: '', shares: '', fee: '', note: '' },
    });

    if (isTradeType && amount > 0 && fee >= amount) {
      celebrate('⚠️ ค่าธรรมเนียมมากกว่าหรือเท่ากับจำนวนเงิน — บันทึกแล้ว แต่กรุณาตรวจสอบรายการนี้', 'error', false);
    } else if (aggregates.warnings.length > 0) {
      celebrate('⚠️ ' + aggregates.warnings[0], 'error', false);
    } else {
      celebrate('🎉 บันทึกรายการเรียบร้อย!', 'ok', confettiOn);
    }
  }, [state, celebrate, accountEmail]);

  const updateTransaction = useCallback((transactionId: string, form: TxForm) => {
    const existing = state.txs.find((tx) => tx.id === transactionId);
    if (!existing) {
      celebrate('⚠️ ไม่พบรายการที่ต้องการแก้ไข', 'error', false);
      return false;
    }

    const amount = parseFloat(form.amount);
    const price = parseFloat(form.price);
    const fee = parseFloat(form.fee || '') || 0;
    const isCash = form.cls === 'cash';
    const sym = isCash ? form.sym.trim() : form.sym.trim().toUpperCase();
    const needSym = isCash || (['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี'] as TxType[]).includes(form.type);
    const isTradeType = !isCash && (form.type === 'ซื้อ' || form.type === 'ขาย');

    if (needSym && !sym) {
      celebrate(isCash ? '⚠️ กรุณาระบุชื่อบัญชี' : '⚠️ กรุณาระบุสัญลักษณ์', 'error', false);
      return false;
    }
    if (Number.isNaN(amount) || (form.type !== 'อื่นๆ' && amount <= 0)) {
      celebrate('⚠️ กรุณาระบุจำนวนเงิน', 'error', false);
      return false;
    }
    if (isTradeType && (!price || price <= 0)) {
      celebrate('⚠️ กรุณาระบุราคาต่อหน่วย', 'error', false);
      return false;
    }
    if (isTradeType && fee < 0) {
      celebrate('⚠️ ค่าธรรมเนียมติดลบไม่ได้', 'error', false);
      return false;
    }

    const transactionTime = form.time || '00:00';
    const manualShares = parseFloat(form.shares || '');
    const grossForShares = form.type === 'ซื้อ'
      ? Math.max(0, amount - fee)
      : form.type === 'ขาย'
        ? amount + fee
        : amount;
    const shares = manualShares > 0 ? manualShares : (!isCash && price > 0 ? grossForShares / price : 0);
    let cash = amount;
    if (form.type === 'ซื้อ' || form.type === 'ภาษี' || form.type === 'ถอน') cash = -Math.abs(amount);
    else if (form.type === 'ขาย' || form.type === 'ปันผล' || form.type === 'ฝาก') cash = Math.abs(amount);

    const updated: Transaction = {
      ...existing,
      dt: thDate(form.date, transactionTime),
      dtISO: form.date,
      time: transactionTime,
      cls: form.cls,
      type: form.type,
      sym: needSym ? sym : '',
      amount,
      price: price || 0,
      shares,
      fee: isCash ? 0 : fee,
      cash,
      ccy: form.ccy,
      note: form.note,
    };
    const nextTransactions = state.txs
      .map((tx) => (tx.id === transactionId ? updated : tx))
      .sort((left, right) => transactionSortKey(right).localeCompare(transactionSortKey(left)));
    const aggregates = recomputePortfolio(state, nextTransactions);

    setState((current) => ({
      ...current,
      holdings: aggregates.holdings, cash: aggregates.cash, prices: aggregates.prices, closed: aggregates.closed,
      realized: aggregates.realized, investedAll: aggregates.investedAll, divClosed: aggregates.divClosed,
      txs: nextTransactions,
    }));

    const transactionsCollection = accountEmail
      ? getPortfolioTransactionsCollection(accountEmail)
      : null;
    if (transactionsCollection) {
      const transactionRef = doc(transactionsCollection, transactionId);
      const occurredAt = Timestamp.fromDate(new Date(`${form.date}T${transactionTime}:00+07:00`));
      void setDoc(transactionRef, {
        ...updated,
        dateTimeISO: `${form.date}T${transactionTime}:00+07:00`,
        occurredAt,
        updatedAt: serverTimestamp(),
      }, { merge: true }).catch(() => setPersistenceError('แก้ไขรายการใน Firestore ไม่สำเร็จ'));
    }

    if (isTradeType && amount > 0 && fee >= amount) {
      celebrate('⚠️ ค่าธรรมเนียมมากกว่าหรือเท่ากับจำนวนเงิน — บันทึกแล้ว แต่กรุณาตรวจสอบรายการนี้', 'error', false);
    } else if (aggregates.warnings.length > 0) {
      celebrate('⚠️ ' + aggregates.warnings[0], 'error', false);
    } else {
      celebrate('✅ แก้ไขรายการเรียบร้อย', 'ok', false);
    }
    return true;
  }, [accountEmail, celebrate, state]);

  const deleteTransaction = useCallback((transactionId: string) => {
    if (!state.txs.some((tx) => tx.id === transactionId)) {
      return celebrate('⚠️ ไม่พบรายการที่ต้องการลบ', 'error', false);
    }

    const nextTransactions = state.txs.filter((tx) => tx.id !== transactionId);
    const aggregates = recomputePortfolio(state, nextTransactions);
    setState((current) => ({
      ...current,
      holdings: aggregates.holdings, cash: aggregates.cash, prices: aggregates.prices, closed: aggregates.closed,
      realized: aggregates.realized, investedAll: aggregates.investedAll, divClosed: aggregates.divClosed,
      txs: nextTransactions,
    }));

    const transactionsCollection = accountEmail
      ? getPortfolioTransactionsCollection(accountEmail)
      : null;
    if (transactionsCollection) {
      void deleteDoc(doc(transactionsCollection, transactionId))
        .catch(() => setPersistenceError('ลบรายการจาก Firestore ไม่สำเร็จ'));
    }

    celebrate('🗑️ ลบรายการเรียบร้อย', 'ok', false);
  }, [accountEmail, celebrate, state]);

  const isWaitingForAccount = Boolean(
    accountEmail && loadedAccountEmail !== accountEmail,
  );

  return {
    state: isWaitingForAccount ? emptyState() : state,
    isLoading: isLoading || isWaitingForAccount,
    persistenceError,
    fxMeta, fxLoading, fxError, refreshFx,
    setTab, setFilter, setYearFilter, setQuarterFilter,
    setFormField, setFormCls, clearForm, amtMinus, amtPlus,
    setPrice, setHistoricalPrice, setCashAmount,
    save, updateTransaction, deleteTransaction,
    showToast, toastMsg, toastKind,
    confettiPieces,
  };
}
