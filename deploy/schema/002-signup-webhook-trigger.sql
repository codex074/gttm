-- Admin signup notification — Postgres trigger + pg_net, NOT a GoTrue
-- webhook env var. See docker-compose.yml's `auth` service comment for why:
-- the legacy GOTRUE_WEBHOOK_URL/GOTRUE_WEBHOOK_EVENTS mechanism predates
-- the gotrue -> @supabase/auth rename and may be silently ignored by the
-- pinned image version, with no error anywhere. A trigger on `auth.users`
-- fires regardless of GoTrue's webhook config format, since GoTrue has to
-- write that row for every signup (Google or email/password) either way.
--
-- NOT part of db-init/ — cannot run during `db`'s initial bootstrap because
-- `auth.users` doesn't exist yet at that point. GoTrue creates it via its
-- own internal migrations the first time the `auth` container starts.
-- Apply this AFTER confirming that:
--   docker exec dime-db psql -U postgres -c '\dt auth.*'
-- shows `auth.users`. Then:
--   docker exec -i dime-db psql -U postgres -d postgres \
--     < deploy/schema/002-signup-webhook-trigger.sql

create extension if not exists pg_net with schema extensions;

create or replace function public.notify_admin_of_signup()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform net.http_post(
    url := 'http://notify:8787/signup',
    body := jsonb_build_object(
      'event', 'signup',
      'email', new.email,
      'provider', new.raw_app_meta_data ->> 'provider'
    ),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-webhook-secret', current_setting('app.settings.webhook_secret', true)
    )
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_notify_admin on auth.users;
create trigger on_auth_user_created_notify_admin
  after insert on auth.users
  for each row
  execute function public.notify_admin_of_signup();
