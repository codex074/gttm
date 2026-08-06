-- RLS policies for portfolios/transactions — split out from
-- zzz-portfolios-transactions.sql because `auth.jwt()` does NOT come from
-- the base supabase/postgres image. Confirmed live (2026-08-05): a fresh
-- dime-db, before dime-gotrue had ever started, had `auth` as an empty
-- schema namespace with zero functions in it (`\df auth.jwt` → 0 rows).
-- `auth.jwt()` is created by GoTrue's own migrations
-- (supabase/auth's 20220531120530_add_auth_jwt_function.up.sql) the first
-- time the `auth` service boots — same dependency `auth.users` has in
-- schema/002-signup-webhook-trigger.sql's header, just easier to miss here
-- since this file's CREATE POLICY statements don't look like they touch
-- GoTrue's tables at all.
--
-- NOT part of db-init/ or the auto-run schema/ mount for that reason.
-- Apply this AFTER confirming:
--   docker exec dime-db psql -U postgres -c '\df auth.jwt'
-- returns a row. Then:
--   docker exec -i dime-db psql -U postgres -d postgres \
--     < deploy/schema/003-rls-policies.sql
--
-- Until this runs, portfolios/transactions have RLS enabled with zero
-- policies — default-deny, safe, just non-functional (PostgREST returns
-- empty results / permission errors for `authenticated`, not an open table).

-- `to authenticated` is explicit, not the default (which is PUBLIC — every
-- role, `anon` included). auth.jwt() is NULL for an unauthenticated
-- request, so email = NULL->>'email' is NULL and USING/WITH CHECK already
-- treat that as false — but that's an implicit safety net, not an explicit
-- one, and zzz-portfolios-transactions.sql's REVOKE (see its own comment)
-- was added for the same reason: don't stack one unverified assumption on
-- another when an explicit `to authenticated` costs nothing.
drop policy if exists "own portfolio" on portfolios;
create policy "own portfolio" on portfolios
  for all
  to authenticated
  using (email = auth.jwt() ->> 'email')
  with check (email = auth.jwt() ->> 'email');

drop policy if exists "own transactions" on transactions;
create policy "own transactions" on transactions
  for all
  to authenticated
  using (email = auth.jwt() ->> 'email')
  with check (email = auth.jwt() ->> 'email');
