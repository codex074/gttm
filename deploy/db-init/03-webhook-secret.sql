\set webhook_secret `echo "$WEBHOOK_SECRET"`

-- Read by deploy/schema/002-signup-webhook-trigger.sql's trigger function
-- (current_setting('app.settings.webhook_secret', true)) so it can prove to
-- dime-notify the request really came from this database, not something
-- else on the internal docker network.
ALTER DATABASE postgres SET "app.settings.webhook_secret" TO :'webhook_secret';
