-- ============================================================================
-- Migration: 20261218000003_schedule_auto_reject_orders.sql
-- Purpose  : Automatically reject pending orders after 6 hours using pg_cron.
--
-- Note: In Supabase Dashboard, ensure pg_cron is enabled under
--       Database > Extensions > pg_cron before running in production.
--       For WhatsApp notifications on auto-rejection, optionally enable pg_net
--       and Supabase Vault using the commented snippet at the bottom.
-- ============================================================================

create extension if not exists pg_cron with schema extensions;

-- Replace any existing job cleanly so this migration is idempotent.
do $$
begin
  perform cron.unschedule('trx-auto-reject-expired-orders');
exception
  when others then
    null;
end $$;

-- Run every 5 minutes inside PostgreSQL (zero external infrastructure required).
select cron.schedule(
  'trx-auto-reject-expired-orders',
  '*/5 * * * *',
  $$select public.auto_reject_expired_trx_orders();$$
);

-- ============================================================================
-- OPTIONAL: Notify customers via WhatsApp when an order auto-rejects after 6h.
-- Run the following manually in Supabase SQL Editor AFTER setting Vault secrets
-- and deploying functions/auto-reject-expired-orders:
--
--   create extension if not exists pg_net with schema extensions;
--   select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'trx_project_url');
--   select vault.create_secret('<CRON_SECRET>', 'trx_cron_secret');
--
--   select cron.unschedule('trx-auto-reject-expired-orders');
--   select cron.schedule(
--     'trx-auto-reject-expired-orders',
--     '*/5 * * * *',
--     $$
--     select net.http_post(
--       url := (select decrypted_secret from vault.decrypted_secrets where name = 'trx_project_url')
--              || '/functions/v1/auto-reject-expired-orders',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'trx_cron_secret')
--       ),
--       body := jsonb_build_object('trigger', 'pg_cron', 'ran_at', now())
--     ) as request_id;
--     $$
--   );
-- ============================================================================
