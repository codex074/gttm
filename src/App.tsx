import { useMemo } from 'react';
import { Confetti } from './components/Confetti';
import { Header } from './components/Header';
import { TabNav } from './components/TabNav';
import { Toast } from './components/Toast';
import { YearFilterBar } from './components/YearFilterBar';
import { useAuth } from './hooks/useAuth';
import { usePortfolioState } from './hooks/usePortfolioState';
import { AddTransactionScreen } from './screens/AddTransactionScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { HoldingsScreen } from './screens/HoldingsScreen';
import { PricesScreen } from './screens/PricesScreen';
import { SignInScreen } from './screens/SignInScreen';
import { isSupabaseConfigured } from './services/supabase';
import { f2, thDate, todayISO } from './utils/format';
import { availableYears, derivePortfolio } from './utils/derive';

export default function App() {
  const {
    user, authLoading, authError, awaitingEmailConfirmation,
    signInWithGoogle, signUpWithEmail, signInWithEmail, signOut,
    dismissEmailConfirmation,
  } = useAuth();
  const {
    state, isLoading, persistenceError,
    fxMeta, fxLoading, fxError, refreshFx,
    setTab, setFilter, setYearFilter, setQuarterFilter,
    setFormField, setFormCls, clearForm, amtMinus, amtPlus,
    setPrice, setHistoricalPrice, setCashAmount,
    save, updateTransaction, deleteTransaction,
    showToast, toastMsg, toastKind,
    confettiPieces,
  } = usePortfolioState(user?.email ?? null);

  const derived = useMemo(() => derivePortfolio(state), [state]);
  const years = useMemo(() => availableYears(state.txs), [state.txs]);
  const todayF = useMemo(() => thDate(todayISO()), []);
  const fxF = f2(state.fx || 36.5);
  const fxReferenceF = fxMeta ? thDate(fxMeta.referenceDate) : '';
  const showPeriodFilter = state.tab === 'dashboard' || state.tab === 'holdings' || state.tab === 'log';

  if (isSupabaseConfigured && authLoading) {
    return (
      <div style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        color: '#5A7D7A',
        font: '500 16px Mitr,sans-serif',
      }}>
        กำลังโหลดข้อมูลพอร์ต…
      </div>
    );
  }

  if (isSupabaseConfigured && !user) {
    return (
      <SignInScreen
        error={authError}
        awaitingEmailConfirmation={awaitingEmailConfirmation}
        signInWithGoogle={signInWithGoogle}
        signUpWithEmail={signUpWithEmail}
        signInWithEmail={signInWithEmail}
        dismissEmailConfirmation={dismissEmailConfirmation}
      />
    );
  }

  return (
    <div style={{ minHeight: '100vh', fontFamily: "'Noto Sans Thai',sans-serif", color: '#1E3D3B', paddingBottom: 70 }}>
      <Header
        fxF={fxF}
        fxReferenceF={fxReferenceF}
        fxLoading={fxLoading}
        todayF={todayF}
        user={isSupabaseConfigured ? user : null}
        signOut={isSupabaseConfigured ? signOut : undefined}
      />
      <TabNav tab={state.tab} setTab={setTab} />
      {!isLoading && showPeriodFilter && (
        <YearFilterBar
          years={years}
          yearFilter={state.yearFilter}
          quarterFilter={state.quarterFilter}
          setYearFilter={setYearFilter}
          setQuarterFilter={setQuarterFilter}
        />
      )}

      {persistenceError && (
        <div style={{
          maxWidth: 1080, margin: '12px auto 0', padding: '9px 14px', borderRadius: 10,
          background: '#FDEAE4', color: '#A33D25', fontSize: 13,
        }}>
          {persistenceError}
        </div>
      )}

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '8px 20px 0' }}>
        {isLoading ? (
          <div style={{ padding: 60, textAlign: 'center', color: '#5A7D7A', fontFamily: 'Mitr' }}>กำลังโหลดข้อมูลพอร์ต…</div>
        ) : state.tab === 'dashboard' ? (
          <DashboardScreen
            d={derived}
            yearFilter={state.yearFilter}
            quarterFilter={state.quarterFilter}
          />
        ) : null}
        {!isLoading && state.tab === 'holdings' && <HoldingsScreen d={derived} />}
        {!isLoading && state.tab === 'add' && (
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
        {!isLoading && state.tab === 'log' && (
          <HistoryScreen
            d={derived}
            transactions={state.txs}
            filter={state.filter}
            setFilter={setFilter}
            updateTransaction={updateTransaction}
            deleteTransaction={deleteTransaction}
          />
        )}
        {!isLoading && state.tab === 'prices' && (
          <PricesScreen
            d={derived}
            todayF={todayF}
            fxMeta={fxMeta}
            fxLoading={fxLoading}
            fxError={fxError}
            refreshFx={refreshFx}
            setPrice={setPrice}
            priceHistory={state.priceHistory}
            setHistoricalPrice={setHistoricalPrice}
            setCashAmount={setCashAmount}
          />
        )}
      </main>

      <Confetti pieces={confettiPieces} />
      <Toast show={showToast} message={toastMsg} kind={toastKind} />
    </div>
  );
}
