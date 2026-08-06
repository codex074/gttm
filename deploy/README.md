# deploy/ — Hostinger VPS artifacts

Companion to
`docs/superpowers/specs/2026-08-04-hostinger-vps-migration-plan.md` at the
repo root (read that first — this is the "how to run it" index).

## Status (2026-08-07): production has cut over — this is now the live app

All five containers (`dime-db`, `dime-rest`, `dime-gotrue`, `dime-notify`,
`dime-app`) are up, healthy, and reachable at `https://gttm.codex074.tech`
through pharmshift's shared Caddy. Verified end-to-end **through the real
external URL** (not just the internal docker network): signup, sign-in,
RLS-scoped insert/read, cross-account isolation (a second account cannot see
the first's data), the admin-signup-notification chain (trigger → pg_net →
`dime-notify` → real email via Gmail SMTP), and that pharmshift's own site
(`db.codex074.tech`) and containers were unaffected throughout.

**2026-08-07 cutover**: Firebase Hosting is now frozen (no new builds pushed
there) and this VPS deployment is the live production app — see CLAUDE.md's
"Migration status" note for the full picture. Before cutting over, a drift
check against Firestore (`node scripts/migrate-firestore-to-postgres.mjs`,
dry-run — read-only) confirmed 350/350 transactions match with zero drift.
It also turned up one stray test transaction (a manually-entered LULU buy,
`no: 1`, dated 2026-08-06) still sitting in `transactions` from the
2026-08-05 verification pass above — despite this section previously
claiming "all test users/rows created during verification were deleted
afterward." That claim was wrong for at least this one row. It's deleted now
(`transactions` count confirmed back to 350, matching Firestore exactly),
but treat any future "cleaned up" claim with suspicion — verify by count and
latest-date against the Firestore source, don't just trust the note.

**Only remaining item: off-box backup destination** (`BACKUP_REMOTE_DEST`,
see "Still blocked on") — this is now a live-production blocker, not a
someday item: real financial data, unbacked, on a single disk with no swap.

This file spent most of 2026-08-05 as a live incident log while deploying
for the first time. Four distinct bugs were found and fixed **live, on the
production path** — read all four before touching this stack again, since
each one produces a *plausible-looking but wrong* symptom that's easy to
misdiagnose from the surface error alone.

## Four live-verified gotchas — read before re-running any of this

1. **Compose project-name collision.** Both this project's and pharmshift's
   compose directories are named `deploy`, so Compose's directory-basename
   default project name collided. The first `docker compose up -d db` run
   here recreated pharmshift's live `pharmshift-db` container under this
   project's identity. Recovered without data loss (pharmshift's own
   `docker compose up -d db` reclaimed the container/volume; verified with a
   read-only row count against their real tables). **Fixed**: `name: dimeport`
   is now pinned at the top of `docker-compose.yml` — never remove that line.

2. **`GOTRUE_API_EXTERNAL_URL` is silently ignored.** GoTrue reads this one
   key as bare `API_EXTERNAL_URL` — no `GOTRUE_` prefix, unlike every other
   GoTrue env var. Symptom: `dime-gotrue` crash-loops with `{"level":"fatal",
   "msg":"Failed to load configuration: required key API_EXTERNAL_URL
   missing value"}`. **Fixed** in `docker-compose.yml`.

3. **RLS policies / triggers must be applied as `supabase_admin`, not
   `postgres`.** `postgres` is not the table owner (`supabase_admin` is,
   matching `POSTGRES_USER: supabase_admin`) and isn't a superuser either —
   `psql -U postgres < schema/003-rls-policies.sql` fails with `must be
   owner of table portfolios`. Use `psql -U supabase_admin`. Separately:
   `auth.jwt()`/`auth.uid()` are NOT in the base `supabase/postgres` image —
   they're created by GoTrue's own first-boot migrations — so
   `schema/003-rls-policies.sql` can only be applied *after* `auth` has
   booted once, never during `db`'s own bootstrap.

4. **The hostname `db` becomes ambiguous once a container joins both
   networks — the one that actually broke production traffic.** `rest`,
   `auth`, and `app` all need to be reachable *by pharmshift-caddy*, which
   only lives on pharmshift's `deploy_default` network — so those three
   services join both `dimeport_default` (this project's own network) and
   `deploy_default`. But pharmshift's own Postgres service is *also* named
   `db` internally and is *already* a member of `deploy_default`. Once
   `dime-rest`/`dime-gotrue` joined that network too, Docker's embedded DNS
   resolved the bare hostname `db` to `pharmshift-db` instead of this
   project's own database — symptom was `password authentication failed for
   user "authenticator"` (a real error, just against the wrong server,
   which reads exactly like a misconfigured password and isn't). **Fixed**:
   `PGRST_DB_URI` and `auth`'s `DATABASE_URL` both now target `dime-db` (the
   unique `container_name`) instead of the ambiguous bare `db`.

   Compounding this: the original fix connected the three containers to
   `deploy_default` via a one-off `docker network connect` — which does
   *not* survive the next `docker compose up -d <service>` recreating them
   (recreation only reattaches networks declared *in the compose file*), so
   the routing silently broke again on the very next config change. **Fixed
   properly**: `deploy_default` is now declared `external: true` at the
   top level, and `rest`/`auth`/`app` each declare
   `networks: [default, deploy_default]` in the compose file itself — this
   is now automatic on every recreation, not a step to remember.

## What's here

```
deploy/
  docker-compose.yml       dime-db, dime-rest, dime-gotrue, dime-notify, dime-app — name: dimeport pinned;
                            rest/auth/app declare deploy_default (external) alongside default
  db-init/                 Postgres role/JWT/webhook-secret bootstrap (runs once, on first `db` start)
  schema/
    zzz-portfolios-transactions.sql   tables, indexes, RLS *enabled* (no policies yet), grants — auto-applied with db-init
    003-rls-policies.sql              the actual RLS policies — applied as supabase_admin, after auth's first boot
    002-signup-webhook-trigger.sql    auth.users trigger -> dime-notify — applied after auth's first boot
  notify/                  admin signup notification receiver — confirmed sending real mail via Gmail SMTP
  app/                     static-file Caddy for the built SPA — confirmed serving the configured (non-seed) build
  caddy-site-block.txt     the block now live in pharmshift's Caddyfile (applied 2026-08-05, reload not restart)
  backup.sh + cron.d/      nightly pg_dump — not yet installed, needs BACKUP_REMOTE_DEST
  generate-keys.mjs        JWT_SECRET / ANON_KEY / SERVICE_ROLE_KEY / WEBHOOK_SECRET generator
  .env.example             copy to deploy/.env and fill in
```

## Still blocked on

- **Off-box backup destination** — `backup.sh` refuses to pretend a
  same-disk dump is a backup; `BACKUP_REMOTE_DEST` (passed via the cron
  line, see `cron.d/dimeport`) is a placeholder until this is decided. This
  is the only remaining step before the deploy is fully complete per the
  original plan.

## Run order (all done except the last step)

1. ~~`node deploy/generate-keys.mjs`~~ — done, on the VPS itself via a
   throwaway `docker run node:20-alpine`, so the generated secrets never
   touched a local machine. `deploy/.env` exists on the VPS (mode 600) with
   every value filled in, including SMTP (Gmail app password) and Google
   OAuth. Fill in future secrets the same way — directly on the VPS
   (`nano /home/codex/dimeport/deploy/.env`), never round-tripped through a
   local file.
2. ~~rsync `deploy/` + repo to the VPS~~ — done
   (`/home/codex/dimeport/`). Re-run
   `rsync -az --delete -e "ssh -i ~/.ssh/pharmshift_hostinger_vps" --exclude node_modules --exclude dist --exclude .git --exclude serviceAccountKey.json --exclude deploy/.env ./ codex@187.77.114.175:/home/codex/dimeport/`
   after any local change that needs to reach the VPS — note the
   `--exclude deploy/.env`, or a plain `rsync --delete` without it will
   delete the live secrets file.
3. ~~`docker compose up -d`~~ (all five services) — done, all healthy. See
   gotcha #1 for why the very first attempt needed a second try.
4. ~~Apply RLS policies + signup trigger~~ — done, as `supabase_admin` (see
   gotcha #3):
   ```
   docker exec -i dime-db psql -U supabase_admin -d postgres < schema/003-rls-policies.sql
   docker exec -i dime-db psql -U supabase_admin -d postgres < schema/002-signup-webhook-trigger.sql
   ```
   Confirmed via `select policyname, roles from pg_policies` and
   `\d auth.users`'s trigger list. Also found and fixed live: the base
   image grants `anon` full table privileges on every new `public` table by
   default (confirmed via `\dp public.portfolios` showing `anon=arwdDxtm`)
   — RLS still correctly blocked `anon` regardless (a real row was
   invisible to an unauthenticated SELECT; an unauthenticated INSERT got
   `"new row violates row-level security policy"`), but
   `schema/zzz-portfolios-transactions.sql` now also has an explicit
   `revoke all ... from anon` for defense in depth — unauthenticated
   requests now get an explicit `401 permission denied` instead of an
   ambiguous `200 []`.
5. ~~Apply `deploy/caddy-site-block.txt` to pharmshift's Caddyfile~~ — done
   (2026-08-05). Backed up the original file first
   (`Caddyfile.bak.<timestamp>` in `/home/codex/pharmshift/deploy/`),
   validated with `docker exec pharmshift-caddy caddy validate` before
   reloading, reloaded (not restarted) with
   `docker exec pharmshift-caddy caddy reload --config /etc/caddy/Caddyfile`.
   Confirmed pharmshift's own site unaffected throughout.
6. ~~Verify end-to-end~~ — done, through the real external URL: signup,
   sign-in, RLS-scoped insert/read, cross-account isolation, and the full
   admin-notify chain landing a real email. See "Status" above.
7. **Not yet done** — install `deploy/cron.d/dimeport`
   (`sudo cp ... /etc/cron.d/dimeport`, filling in `__BACKUP_REMOTE_DEST__`
   first) and confirm `deploy/backup.sh` produces a dump on the next 03:00
   run. Blocked on deciding where backups should actually land.

Phases 3 (rewiring `usePortfolioState.ts`/`useAuth.ts`) and 6 (hosting +
Caddy cutover) are complete. Phase 4 (data migration from Firestore), 5
(repointing `scripts/*.mjs` — mostly N/A per the plan's own correction), and
9 (decommissioning Firebase) are not started — Phase 4 in particular still
needs its own careful pass since it's the one phase that can destroy real
user data on a mistake.
