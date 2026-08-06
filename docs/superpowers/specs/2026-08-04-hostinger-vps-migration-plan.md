# Migrate Off Firebase to the Hostinger VPS — Plan

## Context

Dime Port Dashboard currently runs entirely on Firebase: Hosting serves the built
SPA (project `money-e3a51`, default `*.web.app`/`*.firebaseapp.com` domain — no
custom domain is configured), Auth provides Google Sign-In, and Firestore holds
each account's `portfolios/{email}` doc plus its `transactions` subcollection (see
`docs/superpowers/specs/2026-07-02-google-auth-per-account-design.md`).

The user owns a Hostinger VPS (see `VPS-INFRA.md`) that already runs a self-hosted
Supabase-style stack (Postgres + Kong + PostgREST + Realtime + Studio + Meta, all
behind one Caddy instance) for an unrelated project, **pharmshift**. This plan
moves hosting, auth, and the database for Dime Port Dashboard onto that same VPS,
replacing Firebase entirely.

This is a large, multi-session effort. Treat each numbered phase below as its own
unit of work with its own verification step — don't collapse them.

## Goals

- The SPA is served from the VPS behind Caddy, on a new subdomain of
  `codex074.tech`, with HTTPS via the existing Cloudflare-proxied setup.
- Google Sign-In keeps working, backed by self-hosted GoTrue instead of Firebase
  Auth. Email/password signup is added as a second option (Firebase Auth today is
  Google-only — this is new scope, not a port).
- Every new signup (Google or email/password) sends a notification to admin
  (`trd.a.titans@gmail.com`) — see Phase 2.
- Portfolio data (today's `portfolios/{email}` doc + `transactions` subcollection)
  lives in Postgres on the VPS, with row-level security equivalent to today's
  `firestore.rules` (a user can only read/write their own data).
- All existing transaction history migrates with zero data loss, verified by
  recomputing aggregates from the migrated rows and diffing against Firestore's
  current derived values — not a UI spot-check.
- A backup strategy exists for the new Postgres data from day one (today there is
  none for anything on this VPS — see `VPS-INFRA.md` "Known gaps").
- The four `scripts/*.mjs` one-off Firestore scripts are each resolved —
  retired, kept Firestore-only, or superseded — per Phase 5's breakdown (not
  a blanket "repoint to Postgres": most of them have no Postgres equivalent
  to repoint to).

## Non-goals

- Multi-project Supabase reuse — this does **not** join pharmshift's existing
  Postgres/Kong/Realtime containers. Per `VPS-INFRA.md`'s naming convention, a
  second project gets its own prefix, its own compose directory, its own internal
  network. Mixing an unrelated project's data into `pharmshift`'s Postgres instance
  is out of scope.
- Preserving the current `*.web.app` URL — the app moves to a new domain,
  `gttm.codex074.tech` (confirmed by the user 2026-08-05). No redirect from
  the old Firebase URL is in scope beyond the one-time "final build
  unregisters its service worker" mitigation in Phase 6.
- Multi-region/HA anything — this is a single VPS, single point of failure, same
  as pharmshift today.

## Prerequisite: confirm the VPS actually has room

`VPS-INFRA.md` capacity numbers (2026-08-02): 2 vCPU, 7.8Gi RAM (~6.5Gi
available), 87G free disk, **no swap**. It explicitly flags "watch RAM if adding
... another Postgres instance." pharmshift already runs Postgres + Kong +
PostgREST + Realtime + Studio + Meta + Caddy on this box. Before committing to a
stack shape, run (read-only, safe to run yourself):

```bash
ssh -i ~/.ssh/pharmshift_hostinger_vps codex@187.77.114.175 \
  'free -m; docker stats --no-stream --format "table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}"; df -h /'
```

I couldn't reach the VPS from this sandbox (SSH timed out — no network egress
here), so this hasn't been run. Run it with `!ssh ...` before Phase 0 starts.

**Recommended stack shape regardless of the numbers:** skip Kong and Realtime.
Kong exists to be an API gateway you already have in Caddy — Caddy can
`reverse_proxy` straight to a `dime-postgrest` container. Realtime (websocket
live-sync across tabs/devices) is not load-bearing today: local writes in
`save()`/`updateTransaction()`/`deleteTransaction()` already update UI state
synchronously via `recomputePortfolio()` before any network round-trip; the
Firestore snapshot listeners only matter for a *second* concurrent client. For a
personal/single-user dashboard, refetch-on-mount + refetch-on-focus is enough. If
the SSH check shows plenty of headroom and cross-tab live sync matters to the
user, add Realtime back as a later increment — don't build it into the first cut.

So the target stack is: **Postgres + PostgREST + GoTrue**, three containers, no
Kong, no Realtime, no Studio (the existing SSH-tunnel pattern from pharmshift's
`studio` works identically here later if wanted).

## Identity key: keep email, not uid

Firestore's whole data model is keyed by **email** (`portfolios/{email}`,
`request.auth.token.email == email`). GoTrue's natural key is `auth.uid()` (a
UUID). Switching to uid would touch every query and need an email→uid backfill
step. Keeping email as the primary key means the schema mirrors today's shape,
the migration is close to a straight copy, and RLS reads
`email = auth.jwt() ->> 'email'` instead of `uid = auth.uid()`. **Decision: keep
email as the key.**

One UX consequence to carry into Phase 3: `signInWithPopup` (Firebase) has no
direct GoTrue equivalent — `supabase.auth.signInWithOAuth({ provider: 'google' })`
redirects the whole page by default rather than opening a popup. That changes the
sign-in flow, especially inside an installed PWA, and needs a Google Cloud OAuth
client with an authorized redirect URI on the new domain (a console step, not
code — do this first since later phases depend on it existing).

## Phases

### Phase 0 — VPS infra scaffold

- `/home/codex/dimeport/deploy/` compose project, containers prefixed `dime-`
  (`dime-postgres`, `dime-postgrest`, `dime-gotrue`, `dime-notify` — the last one
  is the admin-signup-notification receiver from Phase 2), own docker network for
  internals (not `deploy_default`).
- Join `deploy_default` (or `docker network connect`) only for the container(s)
  Caddy must reach directly (`dime-postgrest`, `dime-gotrue`, and the static-file
  container from Phase 6). `dime-notify` is called by `dime-gotrue` over the
  project's own internal network only — Caddy never routes to it, no published
  port. No published host ports except via Caddy — mirrors pharmshift's existing
  pattern.
- Add a site block to the **existing** Caddyfile (a second Caddy/nginx binding
  80/443 is impossible — already documented in `VPS-INFRA.md`).
- DNS: new subdomain(s) of `codex074.tech` added in Cloudflare, **proxied**
  (orange cloud) — this is what inherits the already-solved hospital-PC
  cert-trust fix. Don't re-litigate ACME CA choice.
- Verify: `docker ps` shows the four new containers healthy, a `curl` through
  Caddy to a placeholder route returns 200, WebSocket upgrade isn't needed yet
  (no Realtime in this cut).

### Phase 1 — Schema + RLS

New SQL migration file in the repo (replaces `firestore.rules`):

```sql
create table portfolios (
  email text primary key,
  fx numeric not null,
  prices jsonb not null default '{}',
  price_history jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table transactions (
  id text primary key,
  email text not null references portfolios(email) on delete cascade,
  no integer not null,
  dt_iso date not null,
  time text not null,
  cls text not null,
  type text not null,
  sym text not null,
  amount numeric not null,
  price numeric not null default 0,
  shares numeric not null default 0,
  fee numeric not null default 0,
  cash numeric not null default 0,
  ccy text not null,
  note text not null default '',
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

alter table portfolios enable row level security;
alter table transactions enable row level security;

create policy "own portfolio" on portfolios
  for all using (email = auth.jwt() ->> 'email');
create policy "own transactions" on transactions
  for all using (email = auth.jwt() ->> 'email');
```

**Update (2026-08-05, confirmed live):** the `CREATE POLICY` statements above
can't actually run in the same file/timing as the `CREATE TABLE`s — `auth.jwt()`
doesn't exist until GoTrue's own first-boot migrations create it (empty `auth`
schema otherwise, verified against a fresh `dime-db`), the same ordering
constraint Phase 2's admin-notify trigger already has against `auth.users`.
The actual repo layout splits this: table/index/grant DDL auto-applies via
`deploy/schema/zzz-portfolios-transactions.sql` during `db`'s first boot;
the `CREATE POLICY` statements are in `deploy/schema/003-rls-policies.sql`,
applied manually after `auth` (GoTrue) boots for the first time (see
`deploy/README.md`'s run order). Until that runs, both tables sit RLS-enabled
with zero policies — default-deny, safe, just non-functional.

Before finalizing the `portfolios` columns: `holdings`, `cash`, `closed`,
`realized`, `divClosed`, `investedAll` are all fully re-derived from `txs` on
every read via `deriveAggregatesFromTransactions()` (`src/utils/transactions.ts`).
Storing them at all — as Firestore does today — only exists to work around
Firestore's lack of a cheap "recompute on read" story, and is also the direct
cause of the "doc's `txs` lags the subcollection" hazard
`usePortfolioState.ts` has to work around (`remoteTransactions.current` overrides
`remoteState.txs`, see lines 331-336). In Postgres, dropping those six columns
from `portfolios` and deriving them in the client from `transactions` on every
fetch removes that whole class of bug. Recommendation: drop them; keep only
`fx`, `prices`, `priceHistory` as persisted portfolio-level state.

### Phase 2 — Auth

- Configure GoTrue with two providers, not one:
  - **Google OAuth** (client id/secret from the Google Cloud console step in the
    Identity section above).
  - **Email/password signup** — new scope, Firebase Auth today is Google-only.
    Needs GoTrue's SMTP settings configured (`GOTRUE_SMTP_*`) so it can send
    confirmation/reset emails at all; an app-password on `trd.a.titans@gmail.com`
    or a transactional provider (Resend/Postmark/etc.) works — pick one during
    implementation, not now, since it needs an account the user provisions.
- Rewrite `src/hooks/useAuth.ts`: replace `onAuthStateChanged`/`signInWithPopup`/
  `signOut` with `supabase.auth.onAuthStateChange` /
  `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })`
  for Google, `supabase.auth.signUp({ email, password })` /
  `supabase.auth.signInWithPassword({ email, password })` for email/password, and
  `supabase.auth.signOut()`. `SignInScreen` needs a form for the email/password
  path alongside the existing Google button.
- `authErrorMessage()`'s Firebase-code mapping (`auth/popup-closed-by-user`,
  `auth/popup-blocked`, `auth/network-request-failed`) does not carry over —
  GoTrue's error shapes are different and need their own mapping, not a port. Add
  Thai messages for the new email/password failure modes too (weak password,
  email already registered, wrong password).

**Admin signup notification (`trd.a.titans@gmail.com`)** — fires on every new
account, either provider, since GoTrue creates a row in `auth.users` on both
paths. **Revised mechanism (superseded the original plan below): a Postgres
`AFTER INSERT` trigger on `auth.users` using the `pg_net` extension**, not
GoTrue's legacy webhook env vars. `pg_net` is already available — the stack
was already going to run `supabase/postgres` (not vanilla `postgres`), which
bundles the `pg_net` extension itself, so there's no extra dependency here.
(`auth.jwt()`/`auth.uid()`, used by the RLS policies elsewhere in this
plan, are a separate matter — confirmed live 2026-08-05 that those come
from GoTrue's own first-boot migrations, not from this image. See Phase 1's
"identity key" section and `deploy/schema/003-rls-policies.sql`.)
The trigger POSTs to a single-route Node receiver (`dime-notify`, a fourth
container in Phase 0's compose file, internal-network-only — nothing routes
to it from Caddy, only `dime-db` calls it) which sends the email via the
same SMTP credentials as GoTrue's own mail config. Implemented in
`deploy/schema/002-signup-webhook-trigger.sql` — note it can't run during
`db`'s initial bootstrap since `auth.users` doesn't exist until GoTrue's own
first-boot migrations create it; it's applied manually right after that (see
`deploy/README.md`'s run order).

Originally planned as GoTrue's built-in webhook (`GOTRUE_WEBHOOK_URL` /
`GOTRUE_WEBHOOK_EVENTS=signup`) instead — rejected during implementation:
that mechanism predates the `gotrue` → `@supabase/auth` rename, and
research turned up real risk it's silently ignored by the pinned image
version (modern Supabase Auth documents a different `GOTRUE_HOOK_*`
Standard-Webhooks-based hook system instead) — with no error anywhere if
so. The trigger fires regardless of GoTrue's webhook config format, since
GoTrue has to write the `auth.users` row for every signup either way.
- Verify: sign in/out (both providers) round-trips against the VPS's GoTrue in a
  throwaway test page before touching `usePortfolioState`, confirm
  `create extension pg_net` actually succeeds against the pinned image, and
  confirm the admin notification email actually lands for one test signup
  of each kind.

### Phase 3 — Data layer

- New `src/services/supabase.ts` replacing `src/services/firebase.ts`: exports a
  Supabase client (`createClient(url, anonKey)`) and `isSupabaseConfigured`
  (mirrors today's `isFirebaseConfigured` fallback-to-seed-data behavior for local
  dev without the VPS reachable).
- Rewrite the four Firestore-touching effects in `usePortfolioState.ts`:
  - Portfolio doc `onSnapshot` → initial `select().eq('email', ...).single()` on
    mount + refetch-on-focus (Realtime deferred per the Prerequisite section).
  - Transactions `onSnapshot` → `select().eq('email', ...).order('occurred_at')`.
  - Debounced `setDoc` write → `upsert()` on `portfolios`.
  - `save()`/`updateTransaction()`/`deleteTransaction()` → `insert()`/`update()`/
    `delete()` on `transactions`.
- The normalizer functions (`normalizeTransaction`, `normalizePortfolioState`,
  `normalizeHolding`, `normalizeCashAccount`, `normalizePrices`,
  `normalizePriceHistory`) stay as-is — only the data source changes, the shape
  contract they enforce doesn't.
- If Phase 1's recommendation (drop derived columns) is taken, `remoteTransactions`
  / `remoteStateFingerprint` bookkeeping in `usePortfolioState.ts` simplifies —
  there's only one source of truth (`transactions` table) to derive from, not two
  that can disagree.

### Phase 4 — Data migration

- **Prerequisite, run first, against Firestore (not Postgres):**
  `scripts/fix-price-history-splits.mjs` fixes specific corrupted
  `priceHistory` entries (unadjusted stock splits) directly on
  `trd.a.titans@gmail.com`'s live Firestore doc. It operates on the *source*
  data — if it runs after the export below instead of before, the
  corruption migrates into Postgres along with everything else. Dry-run
  (default, no flag) is read-only and safe to run anytime to check current
  state; `--commit` mutates live production data and needs the user's
  explicit go-ahead first.
- One-off script using `firebase-admin` (service account already at
  `serviceAccountKey.json`, gitignored) to read every `portfolios/{email}` doc +
  `transactions` subcollection, and the `pg` package (or Supabase service-role
  client) to write into the new tables. Dry-run by default, `--commit` to write —
  same convention as the existing `scripts/*.mjs`.
- **Verification that counts**: for each migrated account, run
  `deriveAggregatesFromTransactions()` over the Postgres-sourced rows and assert
  `holdings`/`realized`/`investedAll`/`divClosed` match what the same function
  produces from the live Firestore data, exactly — not a UI spot-check.
  `scripts/recompute-portfolio-aggregates.mjs`'s replay logic is the template
  for this comparison (see Phase 5 below for why the script itself doesn't
  carry over as-is).

### Phase 5 — The standalone scripts don't get "repointed" — read this before touching them

Revised after actually reading all four `scripts/*.mjs` files (this section
originally said "repoint each at Postgres or retire" — too generic; each
script needs a different call):

- `scripts/import-investment-dashboard.mjs` and
  `scripts/import-fund-transactions.mjs` are one-off bulk XLSX→Firestore
  importers whose jobs are already done (both already ran against
  production). They have no future Postgres equivalent to repoint to —
  there's no new XLSX data queued for import. Retire at Phase 9 (or keep as
  historical reference); ask before deleting outright.
  `import-investment-dashboard.mjs` is additionally already non-functional
  today (confirmed by running it): it imports the `firebase` client SDK
  package, removed from `package.json` when the client moved to Supabase,
  and it separately predates per-account Google Sign-In (still reads a
  `VITE_FIREBASE_PORTFOLIO_ID` env var an earlier design spec already
  removed). Not worth resurrecting — its job is done and nothing depends on
  it running again.
- `scripts/recompute-portfolio-aggregates.mjs` recomputes
  holdings/prices/investedAll/realized/divClosed/closed and writes them back
  onto the Firestore portfolio doc. Phase 1's schema deliberately has no
  columns for any of those in Postgres (they're re-derived client-side on
  every load — see Phase 1's rationale). There is nothing in Postgres for a
  repointed version of this script to write. Its only future use is as the
  *replay logic template* for Phase 4's comparison step, not as a script
  that runs unmodified against a new target.
- `scripts/fix-price-history-splits.mjs` stays Firestore-only, permanently
  — see the Phase 4 prerequisite above. It's not a candidate for repointing
  at all; it's pre-migration cleanup on the data Phase 4 is about to export.

Net effect: **no script in this repo actually gets repointed to Postgres.**
The only new script this migration needs is Phase 4's Firestore→Postgres
exporter itself, which is new code, not a repoint of something existing.

### Phase 6 — Hosting + PWA cutover

- Dockerfile: multi-stage `npm run build` → static file server (Caddy or nginx)
  serving `dist/`. Add a compose service `dime-app` on the new project's network,
  reachable by name from the shared Caddy per `VPS-INFRA.md`'s "add a site block"
  pattern.
- The new Caddy site block must reproduce **all four** cache rules currently in
  `firebase.json`, not just the SPA rewrite:
  - `**` → `/index.html` (SPA fallback)
  - `/sw.js`: `no-cache, no-store, must-revalidate`
  - `/manifest.webmanifest`: `no-cache`
  - `/assets/**`: `public, max-age=31536000, immutable`

  Getting the `sw.js` header wrong pins users to a stale build indefinitely (the
  service worker is cache-first by design — see `vite.config.ts`'s
  `pwaServiceWorker` plugin).
- Domain-orphan mitigation: the current site has no custom domain
  (`.firebaserc` → project `money-e3a51`, default `*.web.app`), so there's no
  DNS repoint to do — but anyone who installed the PWA from the `*.web.app`
  origin keeps that origin's service worker/cache forever unless it's explicitly
  retired. Ship one final Firebase Hosting build whose `sw.js` unregisters
  itself and shows a "moved to gttm.codex074.tech" message, before decommissioning
  Firebase Hosting.

### Phase 7 — Backups

`VPS-INFRA.md` "Known gaps" is explicit: no backup strategy exists for anything
on this VPS. This migration moves the only copy of real financial transaction
history off managed Firestore onto a single unbacked disk with no swap — do not
defer this to "later." Add a `pg_dump` cron job (`/etc/cron.d/dimeport`, following
the `deploy/cron.d/pharmshift` template already in the pharmshift repo: root-run,
absolute paths, logs to `/var/log/dimeport-backup-cron.log`), writing off-box
(e.g. to the same object storage/location the user already trusts, or at minimum
rsynced to the local machine).

### Phase 8 — Env vars + docs

- `.env.example`: drop `VITE_FIREBASE_*`, add `VITE_SUPABASE_URL` /
  `VITE_SUPABASE_ANON_KEY` (or equivalent PostgREST/GoTrue base URLs, since this
  is self-hosted, not Supabase Cloud — naming TBD once Phase 0's actual endpoints
  exist).
- New secrets (Postgres password, GoTrue JWT secret, Google OAuth client secret)
  live in a `.env` on the VPS only — gitignored, never committed, never in the
  repo's own `.env.example`.
- Update `CLAUDE.md`'s Architecture/Persistence sections to describe the new
  stack once it's live — this file currently documents Firebase as ground truth
  and will be actively wrong the moment Phase 3 merges.

### Phase 9 — Decommission Firebase

Only after Phase 4's verification passes and the new stack has run in production
for a stretch with no persistence errors: delete `serviceAccountKey.json` locally,
remove `firebase`/`firebase-admin` from `package.json`, delete `firebase.json` /
`.firebaserc` / `firestore.rules`, and downgrade or delete the Firebase project.

## Future phase (explicitly out of scope here): paid membership

The user's stated next phase after this migration is a paid-signup tier
("เพิ่มระบบสมัครสมาชิกเพื่อเก็บเงิน"). Not designed here — flagged only so nothing
in this plan closes that door:

- Keeping `email` as the identity key (see "Identity key" above) and having
  GoTrue own account creation means a `subscriptions`/`plan` column (or table)
  keyed by the same `email` slots in later without touching the auth flow.
- The `dime-notify` webhook receiver from Phase 2 is a natural place to later
  add a second event type (payment webhook from whatever gateway is chosen —
  e.g. Omise/2C2P/Stripe are the common options for a Thai-facing app) rather
  than building a separate notification path from scratch.
- RLS policies in Phase 1 (`email = auth.jwt() ->> 'email'`) would extend to
  something like `email = auth.jwt() ->> 'email' and exists (select 1 from
  subscriptions where email = ... and status = 'active')` for gating paid
  features — worth knowing now so Phase 1's schema isn't designed in a way
  that fights that later.

Actual payment-provider choice, pricing model, and gating rules need their own
design pass when this phase starts — don't pre-build any of it now.

## Open questions (need the user's input before or during Phase 0)

1. ~~Exact subdomain name~~ — **resolved 2026-08-05: `gttm.codex074.tech`.**
   Applied throughout this doc and to `deploy/.env.example`'s `DOMAIN`.
2. Whether to keep `firebase-admin`-based migration script's service account
   alive just long enough for Phase 4, or whether Firestore data should be
   exported another way.
3. Where backups in Phase 7 should land (which off-box destination the user
   already trusts).
4. SMTP/email provider for GoTrue (user-facing confirmation/reset emails) and
   for `dime-notify` (admin signup alerts to `trd.a.titans@gmail.com`) — a
   Gmail app-password on that same address, or a transactional provider.
