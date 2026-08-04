# deploy/ — Hostinger VPS artifacts

Companion to
`docs/superpowers/specs/2026-08-04-hostinger-vps-migration-plan.md` at the
repo root (read that first — this is the "how to run it" index). Nothing
here has touched the live VPS or Firebase — this is all local, unrun config,
covering Phase 0 (infra), Phase 1 (schema), part of Phase 2 (admin-notify
service), Phase 6 (app container), and Phase 7 (backups) of that plan.

## What's here

```
deploy/
  docker-compose.yml       dime-db, dime-rest, dime-gotrue, dime-notify, dime-app
  db-init/                 Postgres role/JWT/webhook-secret bootstrap (runs once, on first `db` start)
  schema/
    zzz-portfolios-transactions.sql   portfolios + transactions tables, RLS (auto-applied with db-init)
    002-signup-webhook-trigger.sql    auth.users trigger -> dime-notify (apply MANUALLY, see step 5 below)
  notify/                  admin signup notification receiver (Phase 2)
  app/                     static-file Caddy for the built SPA (Phase 6)
  caddy-site-block.txt     what to add to pharmshift's shared Caddyfile — not applied automatically
  backup.sh + cron.d/      nightly pg_dump (Phase 7)
  generate-keys.mjs        JWT_SECRET / ANON_KEY / SERVICE_ROLE_KEY / WEBHOOK_SECRET generator
  .env.example             copy to deploy/.env and fill in
```

## Still blocked on (see the plan's "Open questions")

- **VPS capacity confirmation** — the plan's numbers come from `VPS-INFRA.md`
  (2026-08-02 snapshot: 2 vCPU, ~6.5Gi RAM available, no swap), not a live
  check. Run `ssh -i ~/.ssh/pharmshift_hostinger_vps codex@187.77.114.175
  'free -m; docker stats --no-stream; df -h /'` before Phase 0.
- **Subdomain name** — `DOMAIN` in `.env.example` is a placeholder
  (`dime.codex074.tech`). Confirm before generating the Google OAuth
  redirect URI or the Caddy site block.
- **Google OAuth client** — console step only the account owner can do;
  needed before `auth` (GoTrue) can actually authenticate anyone.
- **SMTP credentials** — needed by both GoTrue (email/password
  confirmation/reset mail) and `dime-notify` (admin signup alerts to
  `trd.a.titans@gmail.com`).
- **Off-box backup destination** — `backup.sh` refuses to pretend a
  same-disk dump is a backup; `BACKUP_REMOTE_DEST` (passed via the cron
  line, see `cron.d/dimeport`) is a placeholder until this is decided.
- **`pg_net` availability is unconfirmed** on the pinned
  `supabase/postgres:17.6.1.136` image — step 5 below is the check.

## Run order (once the above are resolved)

1. `node deploy/generate-keys.mjs` → paste output into `deploy/.env` (copy
   from `deploy/.env.example` first), then fill in `DOMAIN`,
   `GOOGLE_CLIENT_ID`/`SECRET`, SMTP settings, `ADMIN_EMAIL`.
2. On the VPS: `mkdir -p /home/codex/dimeport` and rsync this `deploy/`
   directory there (mirrors how pharmshift is deployed — rsynced, not
   git-cloned, per `VPS-INFRA.md`), then rsync the rest of the repo
   alongside it (`dime-app`'s build needs the full source tree, not just
   `deploy/`, since its Dockerfile context is `..`).
3. `cd /home/codex/dimeport/deploy && docker compose up -d db` — wait for
   healthy, then confirm the RLS helper functions and our own tables both
   exist (this is the check that discriminates "the schema design works"
   from "the whole RLS approach needs rethinking" — do this before anything
   else):
   ```
   docker exec dime-db psql -U postgres -c '\df auth.jwt'
   docker exec dime-db psql -U postgres -c '\dt public.*'
   ```
4. `docker compose up -d rest auth notify` — confirm `dime-gotrue`'s health
   endpoint responds and it created its own tables in the `auth` schema:
   `docker exec dime-db psql -U postgres -c '\dt auth.*'` (expect `users`,
   `sessions`, `identities`, etc. — this table only exists *after* GoTrue's
   first successful boot, which is why step 5 can't run any earlier).
5. Apply the signup-notification trigger (not auto-run — see the comment at
   the top of `schema/002-signup-webhook-trigger.sql` for why):
   ```
   docker exec -i dime-db psql -U postgres -d postgres \
     < schema/002-signup-webhook-trigger.sql
   ```
   If `create extension pg_net` errors here, that's the "pg_net
   availability unconfirmed" risk above resolving one way or the other —
   don't guess past it, re-read the error before continuing.
6. `docker compose up -d app`.
7. Apply `deploy/caddy-site-block.txt` to pharmshift's Caddyfile (manual —
   see that file for exact steps) and add the Cloudflare DNS record.
8. Verify end-to-end: sign in with Google, sign up with email/password,
   confirm the admin notification email lands at `trd.a.titans@gmail.com`
   for both, then confirm a portfolio write round-trips through PostgREST
   with RLS enforced (a second account must not see the first's data).
9. Install `deploy/cron.d/dimeport` (`sudo cp ... /etc/cron.d/dimeport`,
   filling in `__BACKUP_REMOTE_DEST__` first) and confirm `deploy/backup.sh`
   produces a dump on the next 03:00 run.

Phases 3 (rewiring `usePortfolioState.ts`/`useAuth.ts`), 4 (data migration
from Firestore), 5 (repointing `scripts/*.mjs`), and 9 (decommissioning
Firebase) are app-code changes, not infra — tracked in the plan doc, not
here.
