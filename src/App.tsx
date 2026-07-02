import { useMemo } from 'react';
import { Confetti } from './components/Confetti';
import { Header } from './components/Header';
import { TabNav } from './components/TabNav';
import { Toast } from './components/Toast';
import { usePortfolioState } from './hooks/usePortfolioState';
import { AddTransactionScreen } from './screens/AddTransactionScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { HoldingsScreen } from './screens/HoldingsScreen';
import { PricesScreen } from './screens/PricesScreen';
import { f2, thDate, todayISO } from './utils/format';
import { derivePortfolio } from './utils/derive';

export default function App() {
  const {
    state, setTab, setFilter, setFx,
    setFormField, setFormCls, clearForm, amtMinus, amtPlus,
    setPrice, setCashAmount,
    save,
    showToast, toastMsg, toastKind,
    confettiPieces,
  } = usePortfolioState();

  const derived = useMemo(() => derivePortfolio(state), [state]);
  const todayF = useMemo(() => thDate(todayISO()), []);
  const fxF = f2(state.fx || 36.5);

  return (
    <div style={{ minHeight: '100vh', fontFamily: "'Noto Sans Thai',sans-serif", color: '#1E3D3B', paddingBottom: 70 }}>
      <Header fxF={fxF} todayF={todayF} />
      <TabNav tab={state.tab} setTab={setTab} />

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '8px 20px 0' }}>
        {state.tab === 'dashboard' && <DashboardScreen d={derived} />}
        {state.tab === 'holdings' && <HoldingsScreen d={derived} />}
        {state.tab === 'add' && (
          <AddTransactionScreen
            state={state}
            setFormField={setFormField}
            setFormCls={setFormCls}
            amtMinus={amtMinus}
            amtPlus={amtPlus}
            clearForm={clearForm}
            save={save}
          />
        )}
        {state.tab === 'log' && <HistoryScreen d={derived} filter={state.filter} setFilter={setFilter} />}
        {state.tab === 'prices' && (
          <PricesScreen d={derived} todayF={todayF} setFx={setFx} setPrice={setPrice} setCashAmount={setCashAmount} />
        )}
      </main>

      <Confetti pieces={confettiPieces} />
      <Toast show={showToast} message={toastMsg} kind={toastKind} />
    </div>
  );
}
