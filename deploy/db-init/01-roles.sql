-- NOTE: change to your own passwords for production environments
\set pgpass `echo "$POSTGRES_PASSWORD"`

-- Only the roles this trimmed stack actually connects as get a password set:
-- `authenticator` (PostgREST) and `supabase_auth_admin` (GoTrue). Both
-- already exist in the base supabase/postgres image. `pgbouncer` and
-- `supabase_storage_admin` are left alone — no connection pooler or Storage
-- container in this stack (see docker-compose.yml header). `supabase_functions_admin`
-- is intentionally omitted too — it's created by the Edge Functions
-- bootstrap, which this stack doesn't run (confirmed against pharmshift's
-- identical setup: that role doesn't exist in the base image without it).
ALTER USER authenticator WITH PASSWORD :'pgpass';
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
