-- ============================================================================
-- Migration: 20261218000003_schedule_auto_reject_orders.sql
-- Purpose  : Automatically reject pending orders after 6 hours using pg_cron.
--
-- Prerequisite: pg_cron must already be enabled in the Supabase project.
-- Supabase-managed extension setup and internal cron ACLs are intentionally
-- not modified here; manage the extension through Supabase Dashboard.
--
-- For optional WhatsApp notifications, pg_net and Supabase Vault can be
-- configured separately using the commented snippet at the bottom.
-- ============================================================================

-- Replace any existing job cleanly so this migration is idempotent.
do $$
begin
  perform cron.unschedule('trxapps-auto-reject-expired-orders');
exception
  when others then
    null;
end $$;

-- Run every 5 minutes inside PostgreSQL (zero external infrastructure required).
select cron.schedule(
  'trxapps-auto-reject-expired-orders',
  '*/5 * * * *',
  $$select public.trxapps_auto_reject_expired_orders();$$
);

-- ============================================================================
-- OPTIONAL: Notify customers via WhatsApp when an order auto-rejects after 6h.
-- Run the following manually in Supabase SQL Editor AFTER setting Vault secrets
-- and deploying functions/trxapps-auto-reject-expired-orders:
--
--   create extension if not exists pg_net with schema extensions;
--   select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'trxapps_project_url');
--   select vault.create_secret('<CRON_SECRET>', 'trxapps_cron_secret');
--
--   select cron.unschedule('trxapps-auto-reject-expired-orders');
--   select cron.schedule(
--     'trxapps-auto-reject-expired-orders',
--     '*/5 * * * *',
--     $$
--     select net.http_post(
--       url := (select decrypted_secret from vault.decrypted_secrets where name = 'trxapps_project_url')
--              || '/functions/v1/trxapps-auto-reject-expired-orders',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'trxapps_cron_secret')
--       ),
--       body := jsonb_build_object('trigger', 'pg_cron', 'ran_at', now())
--     ) as request_id;
--     $$
--   );
-- ============================================================================
