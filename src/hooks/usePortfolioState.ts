import { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import type { AssetClass, ConfettiPiece, PortfolioState, TabId, ToastKind, Transaction, TxType } from '../types';
import { thDate, toTHB } from '../utils/format';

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

function inferISODate(dateLabel: string): string | null {
  const match = dateLabel.match(/^(\d{1,2})\s+(\S+)\s+(\d{2,4})/);
  if (!match) return null;

  const month = THAI_MONTHS[match[2]];
  const buddhistYear = Number(match[3]) < 100 ? 2500 + Number(match[3]) : Number(match[3]);
  const year = buddhistYear - 543;
  if (!month || year < 1900) return null;

  return `${year}-${month}-${match[1].padStart(2, '0')}`;
}

function normalizeTransaction(value: unknown): Transaction | null {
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
  ) {
    return null;
  }

  const time = typeof (value as { time?: unknown }).time === 'string'
    ? (value as { time: string }).time.slice(0, 5)
    : '00:00';

  return {
    no: typeof transaction.no === 'number' ? transaction.no : 0,
    dt: typeof transaction.dt === 'string' ? transaction.dt : thDate(dtISO, time),
    dtISO,
    type: transaction.type as TxType,
    sym: transaction.sym,
    amount: transaction.amount,
    price: typeof transaction.price === 'number' ? transaction.price : 0,
    shares: typeof transaction.shares === 'number' ? transaction.shares : 0,
    cash: typeof transaction.cash === 'number' ? transaction.cash : 0,
    ccy: transaction.ccy === 'THB' ? 'THB' : 'USD',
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

function normalizePortfolioState(value: unknown): PortfolioState | null {
  if (!value || typeof value !== 'object') return null;
  const state = value as Partial<PortfolioState>;
  const yearFilter = typeof state.yearFilter === 'string' ? state.yearFilter : 'ทั้งหมด';
  const quarterFilter = typeof state.quarterFilter === 'string' ? state.quarterFilter : 'ทั้งปี';
  const transactions = Array.isArray(state.txs) ? state.txs.map(normalizeTransaction) : null;
  const isValid = typeof state.tab === 'string'
    && typeof state.fx === 'number'
    && Boolean(state.prices && typeof state.prices === 'object')
    && Array.isArray(state.holdings)
    && Array.isArray(state.cash)
    && Array.isArray(state.closed)
    && Boolean(transactions && transactions.every((tx) => tx !== null))
    && typeof state.filter === 'string'
    && Boolean(state.form && typeof state.form === 'object')
    && typeof state.realized === 'number'
    && typeof state.divClosed === 'number'
    && typeof state.investedAll === 'number';

  if (!isValid) return null;

  return {
    tab: state.tab as PortfolioState['tab'],
    fx: state.fx as number,
    prices: state.prices as PortfolioState['prices'],
    priceHistory: normalizePriceHistory(state.priceHistory),
    holdings: state.holdings as PortfolioState['holdings'],
    cash: state.cash as PortfolioState['cash'],
    closed: state.closed as PortfolioState['closed'],
    txs: transactions as Transaction[],
    filter: state.filter as string,
    yearFilter,
    quarterFilter,
    form: state.form as PortfolioState['form'],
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

          const nextState = remoteTransactions.current
            ? { ...remoteState, txs: remoteTransactions.current }
            : remoteState;
          const fingerprint = JSON.stringify(nextState);
          remoteStateFingerprint.current = fingerprint;
          setState((current) => (
            JSON.stringify(current) === fingerprint ? current : nextState
          ));
        } else {
          const initial = emptyState();
          remoteStateFingerprint.current = JSON.stringify(initial);
          setState(initial);
          void setDoc(docRef, { ...initial, updatedAt: serverTimestamp() })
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
          .map((transactionDoc) => normalizeTransaction(transactionDoc.data()))
          .filter((transaction): transaction is Transaction => transaction !== null);

        if (transactions.length !== snapshot.size) {
          setPersistenceError('มีบางรายการใน Firestore ที่โครงสร้างไม่รองรับ');
        }

        remoteTransactions.current = transactions;
        setState((current) => {
          const nextState = { ...current, txs: transactions };
          const fingerprint = JSON.stringify(nextState);
          remoteStateFingerprint.current = fingerprint;
          return JSON.stringify(current) === fingerprint ? current : nextState;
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

    const fingerprint = JSON.stringify(state);
    if (remoteStateFingerprint.current === fingerprint) return;

    const timer = setTimeout(() => {
      setDoc(docRef, { ...state, updatedAt: serverTimestamp() })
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
    setState((s) => ({ ...s, form: { ...s.form, sym: '', amount: '', price: '', note: '' } }));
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
    const isCash = F.cls === 'cash';
    const sym = isCash ? (F.sym || '').trim() : (F.sym || '').trim().toUpperCase();
    const needSym = isCash || (['ซื้อ', 'ขาย', 'ปันผล', 'ภาษี'] as TxType[]).includes(F.type);

    if (needSym && !sym) return celebrate(isCash ? '⚠️ กรุณาระบุชื่อบัญชี' : '⚠️ กรุณาระบุสัญลักษณ์', 'error');
    if (!amount || (F.type !== 'อื่นๆ' && amount <= 0)) return celebrate('⚠️ กรุณาระบุจำนวนเงิน', 'error');
    if (!isCash && (F.type === 'ซื้อ' || F.type === 'ขาย') && (!price || price <= 0)) {
      return celebrate('⚠️ กรุณาระบุราคาต่อหน่วย', 'error');
    }

    {
      let holdings = s.holdings.map((h) => ({ ...h }));
      let cashArr = s.cash.map((c) => ({ ...c }));
      const prices = { ...s.prices };
      let closed = [...s.closed];
      let { realized, investedAll, divClosed } = s;
      const shares = price > 0 ? amount / price : 0;

      if (isCash) {
        let c = cashArr.find((x) => x.name === sym);
        if (!c) {
          c = { app: 'bank', ccy: F.ccy, name: sym, amount: 0 };
          cashArr.push(c);
        }
        if (F.type === 'ฝาก') c.amount += amount;
        else c.amount = Math.max(0, c.amount - amount);
      } else if (F.type === 'ซื้อ') {
        investedAll += toTHB(amount, F.ccy, s.fx);
        if (!prices[sym]) prices[sym] = price;
        const h = holdings.find((x) => x.sym === sym && x.cls === F.cls);
        if (h) {
          h.avg = (h.shares * h.avg + amount) / (h.shares + shares);
          h.shares += shares;
        } else {
          const app = F.cls === 'fund' ? 'finnomena' : F.cls === 'gold' ? 'goldshop' : (F.ccy === 'THB' ? 'streaming' : 'dime');
          holdings.push({ cls: F.cls, app, ccy: F.ccy, sym, shares, avg: price, div: 0 });
          closed = closed.filter((c) => c !== sym);
        }
      } else if (F.type === 'ขาย') {
        const h = holdings.find((x) => x.sym === sym && x.cls === F.cls);
        if (h) {
          const sold = Math.min(shares, h.shares);
          realized += toTHB(amount - sold * h.avg, h.ccy, s.fx);
          h.shares -= sold;
          if (h.shares < 1e-6) {
            holdings = holdings.filter((x) => x !== h);
            if (h.cls === 'stock') closed.unshift(sym);
          }
        } else {
          realized += toTHB(amount, F.ccy, s.fx);
        }
      } else if (F.type === 'ปันผล') {
        const h = holdings.find((x) => x.sym === sym);
        if (h) h.div += amount;
        else divClosed += toTHB(amount, F.ccy, s.fx);
      } else if (F.type === 'ภาษี') {
        const h = holdings.find((x) => x.sym === sym);
        if (h) h.div -= amount;
      }

      const nextNo = (s.txs[0] ? s.txs[0].no : 0) + 1;
      let cash = 0;
      if (F.type === 'ซื้อ' || F.type === 'ภาษี' || F.type === 'ถอน') cash = -Math.abs(amount);
      else if (F.type === 'ขาย' || F.type === 'ปันผล' || F.type === 'ฝาก') cash = Math.abs(amount);
      else cash = amount;
      const tx = {
        no: nextNo, dt: thDate(F.date, F.time), dtISO: F.date, type: F.type, sym: needSym ? sym : '',
        amount, price: price || 0, shares: isCash ? 0 : shares, cash, ccy: F.ccy, note: F.note,
      };

      const transactionsCollection = accountEmail
        ? getPortfolioTransactionsCollection(accountEmail)
        : null;
      if (transactionsCollection) {
        const transactionRef = doc(transactionsCollection);
        const occurredAt = Timestamp.fromDate(new Date(`${F.date}T${F.time}:00+07:00`));
        void setDoc(transactionRef, {
          ...tx,
          time: F.time,
          dateTimeISO: `${F.date}T${F.time}:00+07:00`,
          occurredAt,
          createdAt: serverTimestamp(),
        }).catch(() => setPersistenceError('บันทึกรายการไป Firestore ไม่สำเร็จ'));
      }

      setState({
        ...s,
        holdings, cash: cashArr, prices, closed, realized, investedAll, divClosed,
        txs: [tx, ...s.txs],
        form: { ...s.form, sym: '', amount: '', price: '', note: '' },
      });
      celebrate('🎉 บันทึกรายการเรียบร้อย!', 'ok', confettiOn);
    }
  }, [state, celebrate, accountEmail]);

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
    save,
    showToast, toastMsg, toastKind,
    confettiPieces,
  };
}
