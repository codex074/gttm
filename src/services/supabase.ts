import { createClient } from '@supabase/supabase-js';
import type { PortfolioState, Transaction } from '../types';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

// Row <-> app-model mappers for the `portfolios` / `transactions` tables
// (see deploy/schema/zzz-portfolios-transactions.sql). PostgREST returns
// column names verbatim (snake_case) — these translate to/from the camelCase
// field names `derive.ts`/screens already expect. Shape *validation* stays
// in usePortfolioState.ts's normalizers, which run on the output of the
// `*FromRow` functions below — translating names and validating shape are
// two separate jobs.

type PersistedPortfolioFields = Pick<PortfolioState, 'fx' | 'prices' | 'priceHistory'>;

export function portfolioRowFromState(email: string, fields: PersistedPortfolioFields) {
  return {
    email,
    fx: fields.fx,
    prices: fields.prices,
    price_history: fields.priceHistory,
    // `updated_at`'s `default now()` only applies on INSERT — an upsert
    // that hits the UPDATE path would otherwise leave it frozen at row
    // creation. Set it explicitly so it stays meaningful for Phase 4's
    // verification and any future "last synced" display.
    updated_at: new Date().toISOString(),
  };
}

export function portfolioFieldsFromRow(row: unknown): unknown {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  return { fx: r.fx, prices: r.prices, priceHistory: r.price_history };
}

export function transactionRowFromTx(email: string, tx: Transaction) {
  return {
    id: tx.id,
    email,
    no: tx.no,
    dt_iso: tx.dtISO,
    time: tx.time,
    cls: tx.cls,
    type: tx.type,
    sym: tx.sym,
    amount: tx.amount,
    price: tx.price,
    shares: tx.shares,
    fee: tx.fee,
    cash: tx.cash,
    ccy: tx.ccy,
    note: tx.note,
    occurred_at: `${tx.dtISO}T${tx.time}:00+07:00`,
  };
}

export function transactionFromRow(row: unknown): unknown {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  return {
    id: r.id,
    no: r.no,
    dtISO: r.dt_iso,
    time: r.time,
    cls: r.cls,
    type: r.type,
    sym: r.sym,
    amount: r.amount,
    price: r.price,
    shares: r.shares,
    fee: r.fee,
    cash: r.cash,
    ccy: r.ccy,
    note: r.note,
  };
}
