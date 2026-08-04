-- Dime Port Dashboard — Postgres schema, replaces firestore.rules +
-- Firestore's portfolios/{email} doc + transactions subcollection.
-- See docs/superpowers/specs/2026-08-04-hostinger-vps-migration-plan.md
-- Phase 1 for the reasoning behind each decision below.
--
-- Identity key: email (not auth.uid()) — mirrors today's Firestore model
-- (portfolios/{email}), so RLS reads the JWT's email claim directly rather
-- than needing an email->uid mapping step. `auth.jwt()` here is the
-- standard Supabase Postgres helper (reads the `request.jwt.claims` GUC
-- that PostgREST sets per request) — already present in the
-- supabase/postgres base image, independent of GoTrue.
--
-- holdings/cash/closed/realized/divClosed/investedAll are deliberately NOT
-- columns here. src/utils/transactions.ts's deriveAggregatesFromTransactions()
-- already fully re-derives all of those from the transaction list on every
-- read — storing them in Firestore only existed to work around Firestore's
-- lack of a cheap "recompute on read" story, and was the direct cause of
-- the "doc's txs lags the subcollection" hazard usePortfolioState.ts has to
-- work around today (remoteTransactions.current overriding remoteState.txs).
-- Dropping them here removes that whole class of bug — the client derives
-- them fresh from `transactions` every time.

create table if not exists portfolios (
  email text primary key,
  fx numeric not null default 36.5,
  prices jsonb not null default '{}'::jsonb,
  price_history jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- `transactions.email` FKs `portfolios(email)`, so Phase 3's client code
-- must upsert a `portfolios` row for the signed-in email BEFORE the first
-- transaction insert (mirrors what the old Firestore snapshot handler did
-- when `snapshot.exists()` was false: create the empty doc first) — a
-- brand-new account's first `save()` will otherwise fail on this FK.
create table if not exists transactions (
  id text primary key,
  email text not null references portfolios(email) on delete cascade,
  no integer not null,
  dt_iso date not null,
  time text not null,
  cls text not null check (cls in ('stock', 'fund', 'gold', 'cash')),
  -- Matches TxType in src/types.ts exactly — these Thai literals are
  -- compared/switched on throughout the app (see CLAUDE.md's "Thai domain
  -- strings are data" note), so a typo here should fail loudly at insert
  -- time rather than silently produce a row normalizeTransaction() can't
  -- classify.
  type text not null check (type in ('ซื้อ', 'ขาย', 'ปันผล', 'ภาษี', 'ฝาก', 'ถอน', 'อื่นๆ')),
  sym text not null,
  amount numeric not null,
  price numeric not null default 0,
  shares numeric not null default 0,
  fee numeric not null default 0,
  cash numeric not null default 0,
  ccy text not null check (ccy in ('USD', 'THB')),
  note text not null default '',
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create index if not exists transactions_email_occurred_at_idx
  on transactions (email, occurred_at desc);

alter table portfolios enable row level security;
alter table transactions enable row level security;

drop policy if exists "own portfolio" on portfolios;
create policy "own portfolio" on portfolios
  for all
  using (email = auth.jwt() ->> 'email')
  with check (email = auth.jwt() ->> 'email');

drop policy if exists "own transactions" on transactions;
create policy "own transactions" on transactions
  for all
  using (email = auth.jwt() ->> 'email')
  with check (email = auth.jwt() ->> 'email');

-- PostgREST connects as `authenticator` and switches to this role per
-- request based on the JWT's `role` claim (GoTrue issues `authenticated`
-- for signed-in users — see GOTRUE_JWT_DEFAULT_GROUP_NAME in
-- docker-compose.yml). No grants to `anon`: an unauthenticated request
-- should fail outright, not fall through to RLS finding zero rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on portfolios to authenticated;
grant select, insert, update, delete on transactions to authenticated;
