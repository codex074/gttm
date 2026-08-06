import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyState, seedState } from '../data/seed';
import {
  isSupabaseConfigured,
  portfolioFieldsFromRow,
  portfolioRowFromState,
  supabase,
  transactionFromRow,
  transactionRowFromTx,
} from '../services/supabase';
import {
  fetchLatestUsdThb,
  type ExchangeRateResult,
} from '../services/exchangeRate';
import type { AssetClass, ConfettiPiece, PortfolioState, TabId, ToastKind, Transaction, TxForm, TxType } from '../types';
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

// A plain JSON.stringify fingerprint is sensitive to object key insertion order —
// today the locally-built state and the server-normalized state happen to build
// their keys in the same order, but that's an accident, not a guarantee, and a future
// field addition could silently break it (spurious "different" fingerprints trigger
// unnecessary writes on every render). Sorting keys makes the fingerprint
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
    || (transaction.ccy !== 'USD' && transaction.ccy !== 'THB')
  ) {
    return null;
  }

  const time = typeof (value as { time?: unknown }).time === 'string'
    ? (value as { time: string }).time.slice(0, 5)
    : (typeof transaction.dt === 'string' ? transaction.dt.match(/·\s*(\d{2}:\d{2})/)?.[1] : null) ?? '00:00';

  return {
    id: (typeof transaction.id === 'string' && transaction.id)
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

// The only fields the `portfolios` table actually stores — holdings, cash,
// closed, realized, divClosed, and investedAll are all fully re-derived from
// `txs` on every load via deriveAggregatesFromTransactions() below, so
// there's no server row for them to validate.
type PersistedPortfolioFields = Pick<PortfolioState, 'fx' | 'prices' | 'priceHistory'>;

function normalizePortfolioFields(value: unknown): PersistedPortfolioFields | null {
  if (!value || typeof value !== 'object') return null;
  const fields = value as { fx?: unknown; prices?: unknown; priceHistory?: unknown };
  if (typeof fields.fx !== 'number' || !Number.isFinite(fields.fx)) return null;
  return {
    fx: fields.fx,
    prices: normalizePrices(fields.prices),
    priceHistory: normalizePriceHistory(fields.priceHistory),
  };
}

const CONFETTI_COLORS = ['#2BA8A2', '#FFD23F', '#EF6C4A', '#5DADE2', '#FFE47A', '#3CC4BD', '#FF8A6A'];

export function usePortfolioState(accountEmail: string | null) {
  const [state, setState] = useState<PortfolioState>(() => seedState());
  const [loadedAccountEmail, setLoadedAccountEmail] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(isSupabaseConfigured && Boolean(accountEmail));
  const [persistenceError, setPersistenceError] = useState(
    isSupabaseConfigured ? '' : 'ยังไม่ได้ตั้งค่าฐานข้อมูล — การแก้ไขจะไม่ถูกบันทึก',
  );
  // True once the first load for the current account has completed —
  // gates the debounced portfolio-fields write below so it never fires
  // against data that hasn't been confirmed to match (or safely diverge
  // from) the server yet.
  const portfolioReady = useRef(false);
  const loadInFlight = useRef(false);
  // Counts in-flight transactions insert/update/delete calls. A
  // focus-triggered loadPortfolio's SELECT can race one of those fire-and-
  // forget writes and return before it's visible server-side — without this,
  // the refetch would overwrite local txs with a stale snapshot missing the
  // just-added/edited/deleted row, making it appear to vanish in the UI.
  const txMutationInFlight = useRef(0);
  const remoteStateFingerprint = useRef('');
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

  // Only fx/prices/priceHistory are written to / read from the `portfolios`
  // table — txs go through their own immediate insert/update/delete calls
  // (see save/updateTransaction/deleteTransaction below), and
  // tab/filter/yearFilter/quarterFilter/form are UI-only state that was
  // never worth persisting (see CLAUDE.md's per-account persistence notes).
  const persistedFingerprint = (s: PortfolioState) => canonicalJSON({
    fx: s.fx, prices: s.prices, priceHistory: s.priceHistory,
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
    portfolioReady.current = false;
    remoteStateFingerprint.current = '';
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
        isSupabaseConfigured ? '' : 'ยังไม่ได้ตั้งค่าฐานข้อมูล — การแก้ไขจะไม่ถูกบันทึก',
      );
    }
  }, [accountEmail]);

  const loadPortfolio = useCallback(async (email: string) => {
    if (!supabase) return;
    // Guards against overlapping loads (e.g. two focus events in quick
    // succession) racing to write portfolioReady.current /
    // remoteStateFingerprint.current in whichever order their network
    // requests happen to resolve — same pattern fxRequest uses above.
    if (loadInFlight.current) return;
    loadInFlight.current = true;

    try {
      const [portfolioResult, transactionsResult] = await Promise.all([
        supabase.from('portfolios').select('*').eq('email', email).maybeSingle(),
        // `no` as a secondary sort key matches transactionSortKey's tiebreak
        // (utils/transactions.ts) — without it, rows with the same
        // occurred_at have no guaranteed order from PostgREST, and could
        // come back in a different order than a local re-sort would put
        // them in (e.g. after updateTransaction's local
        // sortTransactionsChronological-equivalent).
        supabase.from('transactions').select('*').eq('email', email)
          .order('occurred_at', { ascending: false })
          .order('no', { ascending: false }),
      ]);

      if (currentAccountEmail.current !== email) return;

      if (portfolioResult.error || transactionsResult.error) {
        portfolioReady.current = false;
        setPersistenceError('เชื่อมต่อฐานข้อมูลไม่สำเร็จ — การแก้ไขล่าสุดอาจไม่ถูกบันทึก');
        setLoadedAccountEmail(email);
        setIsLoading(false);
        return;
      }

      const rawTransactions = transactionsResult.data ?? [];
      const transactions = rawTransactions
        .map((row) => normalizeTransaction(transactionFromRow(row)))
        .filter((tx): tx is Transaction => tx !== null);
      if (transactions.length !== rawTransactions.length) {
        setPersistenceError('มีบางรายการในฐานข้อมูลที่โครงสร้างไม่รองรับ');
      }

      let portfolioFields = normalizePortfolioFields(portfolioFieldsFromRow(portfolioResult.data));

      if (!portfolioResult.data) {
        // Brand-new account — mirror the old "Firestore doc doesn't exist
        // yet" bootstrap: create the row before anything can try to insert
        // a transaction that FKs to it. portfolioReady stays false (and
        // save()/updateTransaction()/deleteTransaction() below stay gated
        // on it) until this succeeds.
        //
        // upsert, not insert: two concurrent first-ever loads for the same
        // brand-new account (two tabs opened right after sign-up) would
        // otherwise race on the `email` primary key — the losing tab would
        // get a unique-violation and stay stuck with portfolioReady false
        // forever, with no automatic retry. upsert makes the loser a no-op
        // instead of a dead end.
        const initial = emptyState();
        portfolioFields = { fx: initial.fx, prices: initial.prices, priceHistory: initial.priceHistory };
        const { error: insertError } = await supabase
          .from('portfolios')
          .upsert(portfolioRowFromState(email, portfolioFields));
        if (insertError) {
          portfolioReady.current = false;
          setPersistenceError('สร้างข้อมูลเริ่มต้นในฐานข้อมูลไม่สำเร็จ');
          setLoadedAccountEmail(email);
          setIsLoading(false);
          return;
        }
      } else if (!portfolioFields) {
        portfolioReady.current = false;
        setPersistenceError('ข้อมูลในฐานข้อมูลเป็นโครงสร้างที่ไม่รองรับ — ยังไม่มีการเขียนทับข้อมูลเดิม');
        setLoadedAccountEmail(email);
        setIsLoading(false);
        return;
      }

      const loadedFields = portfolioFields;
      setState((current) => {
        // Only clobber local fx/prices/priceHistory with the fetched values
        // on the very first load, or when nothing local is unsaved. A
        // refetch-on-focus that lands mid-edit (before the 400ms debounced
        // write below has fired) must not stomp the in-progress edit —
        // portfolioReady.current is false only during that first load.
        const hasUnsavedLocalEdit = portfolioReady.current
          && persistedFingerprint(current) !== remoteStateFingerprint.current;
        const fields = hasUnsavedLocalEdit
          ? { fx: current.fx, prices: current.prices, priceHistory: current.priceHistory }
          : loadedFields;
        // Same idea for txs: save()/updateTransaction()/deleteTransaction()
        // fire their writes without awaiting them, so a refetch's SELECT can
        // race ahead of one and return a snapshot that doesn't include it
        // yet. Applying that snapshot would make the pending row visibly
        // vanish/revert. Keep local txs until every in-flight write settles.
        const hasPendingTxWrite = txMutationInFlight.current > 0;
        const txs = hasPendingTxWrite ? current.txs : transactions;
        const aggregates = deriveAggregatesFromTransactions(txs, fields.fx, fields.prices);
        return { ...current, ...fields, ...aggregates, txs };
      });

      // Reflects "what the server has" regardless of whether it was applied
      // locally just now — if a local edit was protected above, its
      // fingerprint still differs from this, so the write effect below
      // still fires on the next render and pushes the local edit
      // (last-write-wins, fine for a single-user app).
      remoteStateFingerprint.current = canonicalJSON({
        fx: loadedFields.fx, prices: loadedFields.prices, priceHistory: loadedFields.priceHistory,
      });
      portfolioReady.current = true;
      setLoadedAccountEmail(email);
      setPersistenceError('');
      setIsLoading(false);
    } finally {
      loadInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!accountEmail || !supabase) return;
    void loadPortfolio(accountEmail);
  }, [accountEmail, loadPortfolio]);

  useEffect(() => {
    if (!accountEmail || !supabase) return;
    const handleFocus = () => {
      if (currentAccountEmail.current === accountEmail) void loadPortfolio(accountEmail);
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [accountEmail, loadPortfolio]);

  useEffect(() => {
    const client = supabase;
    if (!accountEmail || !portfolioReady.current || !client) return;

    const fingerprint = persistedFingerprint(state);
    if (remoteStateFingerprint.current === fingerprint) return;

    const timer = setTimeout(() => {
      void client
        .from('portfolios')
        .upsert(portfolioRowFromState(accountEmail, { fx: state.fx, prices: state.prices, priceHistory: state.priceHistory }))
        .then(({ error }) => {
          if (error) {
            setPersistenceError('บันทึกข้อมูลไปฐานข้อมูลไม่สำเร็จ');
            return;
          }
          remoteStateFingerprint.current = fingerprint;
          setPersistenceError('');
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [state, accountEmail]);

  useEffect(() => {
    const autoFetchKey = isSupabaseConfigured ? accountEmail : 'local';
    const portfolioIsReady = !isSupabaseConfigured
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

    if (needSym && !sym) { celebrate(isCash ? '⚠️ กรุณาระบุชื่อบัญชี' : '⚠️ กรุณาระบุสัญลักษณ์', 'error'); return false; }
    // 'อื่นๆ' entries (e.g. a bare fee memo) are allowed to be 0 or negative; every
    // other type still requires a positive amount.
    if (Number.isNaN(amount) || (F.type !== 'อื่นๆ' && amount <= 0)) { celebrate('⚠️ กรุณาระบุจำนวนเงิน', 'error'); return false; }
    if (isTradeType && (!price || price <= 0)) {
      celebrate('⚠️ กรุณาระบุราคาต่อหน่วย', 'error');
      return false;
    }
    if (isTradeType && fee < 0) { celebrate('⚠️ ค่าธรรมเนียมติดลบไม่ได้', 'error'); return false; }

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

    if (supabase && accountEmail) {
      // Gated on portfolioReady, not just supabase/accountEmail — on a
      // brand-new account, loadPortfolio's `portfolios` row bootstrap must
      // land first, or this insert fails its FK to that row. The local
      // optimistic update below still applies either way; only the
      // database write is skipped.
      if (portfolioReady.current) {
        txMutationInFlight.current += 1;
        void supabase
          .from('transactions')
          .insert(transactionRowFromTx(accountEmail, tx))
          .then(({ error }) => {
            // supabase-js query builders resolve with { error } rather than
            // rejecting, so this single callback covers both outcomes —
            // no separate rejection path to also decrement from.
            txMutationInFlight.current -= 1;
            if (error) setPersistenceError('บันทึกรายการไปฐานข้อมูลไม่สำเร็จ');
          });
      } else {
        setPersistenceError('ยังโหลดข้อมูลบัญชีไม่เสร็จ — รายการนี้ยังไม่ถูกบันทึก กรุณาลองใหม่อีกครั้งในอีกสักครู่');
      }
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
    return true;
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

    if (supabase && accountEmail && portfolioReady.current) {
      txMutationInFlight.current += 1;
      void supabase
        .from('transactions')
        .update(transactionRowFromTx(accountEmail, updated))
        .eq('id', transactionId)
        .eq('email', accountEmail)
        .then(({ error }) => {
          txMutationInFlight.current -= 1;
          if (error) setPersistenceError('แก้ไขรายการในฐานข้อมูลไม่สำเร็จ');
        });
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

    if (supabase && accountEmail && portfolioReady.current) {
      txMutationInFlight.current += 1;
      void supabase
        .from('transactions')
        .delete()
        .eq('id', transactionId)
        .eq('email', accountEmail)
        .then(({ error }) => {
          txMutationInFlight.current -= 1;
          if (error) setPersistenceError('ลบรายการจากฐานข้อมูลไม่สำเร็จ');
        });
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
