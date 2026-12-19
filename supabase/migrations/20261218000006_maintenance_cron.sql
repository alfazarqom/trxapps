-- ============================================================================
-- Migration: 20261218000006_maintenance_cron.sql
-- Purpose  : Periodic housekeeping inside PostgreSQL (sessions & old webhook logs).
-- ============================================================================

create or replace function public.cleanup_trx_housekeeping()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Remove expired or revoked sessions older than 7 days
  delete from public.trx_customer_sessions
   where expires_at < now() - interval '7 days'
      or (revoked_at is not null and revoked_at < now() - interval '7 days');

  -- Mark expired trade-in quotes
  update public.trx_trade_in_quotes
     set status = 'expired'
   where status = 'active'
     and expires_at <= now();

  -- Retain processed webhook deduplication records for 30 days
  delete from public.trx_whatsapp_webhook_events
   where received_at < now() - interval '30 days'
     and processing_status = 'processed';
end;
$$;

revoke all on function public.cleanup_trx_housekeeping() from public, anon, authenticated;
grant execute on function public.cleanup_trx_housekeeping() to service_role;

do $$
begin
  perform cron.unschedule('trx-daily-housekeeping');
exception
  when others then
    null;
end $$;

do $$
begin
  perform cron.schedule(
    'trx-daily-housekeeping',
    '30 19 * * *', -- 03:30 MYT daily
    $$select public.cleanup_trx_housekeeping();$$
  );
exception
  when others then
    null;
end $$;
