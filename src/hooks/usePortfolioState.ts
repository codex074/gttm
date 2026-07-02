import { useCallback, useEffect, useRef, useState } from 'react';
import { seedState } from '../data/seed';
import type { AssetClass, ConfettiPiece, PortfolioState, TabId, ToastKind, TxType } from '../types';
import { thDate, toTHB } from '../utils/format';

const STORAGE_KEY = 'dime-port-dashboard-v2';

function loadInitialState(): PortfolioState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as PortfolioState;
  } catch {
    // ignore corrupt storage, fall back to seed
  }
  return seedState();
}

const CONFETTI_COLORS = ['#2BA8A2', '#FFD23F', '#EF6C4A', '#5DADE2', '#FFE47A', '#3CC4BD', '#FF8A6A'];

export function usePortfolioState() {
  const [state, setState] = useState<PortfolioState>(loadInitialState);
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastKind, setToastKind] = useState<ToastKind>('ok');
  const [confettiPieces, setConfettiPieces] = useState<ConfettiPiece[] | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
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
  const setFx = useCallback((fx: number) => setState((s) => ({ ...s, fx })), []);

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
        no: nextNo, dt: thDate(F.date, F.time), type: F.type, sym: needSym ? sym : '',
        amount, price: price || 0, shares: isCash ? 0 : shares, cash, ccy: F.ccy, note: F.note,
      };

      setState({
        ...s,
        holdings, cash: cashArr, prices, closed, realized, investedAll, divClosed,
        txs: [tx, ...s.txs],
        form: { ...s.form, sym: '', amount: '', price: '', note: '' },
      });
      celebrate('🎉 บันทึกรายการเรียบร้อย!', 'ok', confettiOn);
    }
  }, [state, celebrate]);

  return {
    state,
    setTab, setFilter, setFx,
    setFormField, setFormCls, clearForm, amtMinus, amtPlus,
    setPrice, setCashAmount,
    save,
    showToast, toastMsg, toastKind,
    confettiPieces,
  };
}
