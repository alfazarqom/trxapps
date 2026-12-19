-- ============================================================================
-- Migration: 20261218000002_order_rpc_functions.sql
-- Purpose  : Atomic PostgreSQL RPC functions for confirming/rejecting orders
--            and sweeping orders expired after 6 hours (race-condition safe).
-- ============================================================================

-- 1. Atomically resolve a pending order via WhatsApp Flow confirmation or rejection.
create or replace function public.trxapps_resolve_order(
  p_flow_token text,
  p_wa_id      text,
  p_decision   text,
  p_reason     text default null,
  p_wamid      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.trxapps_orders%rowtype;
  v_now   timestamptz := now();
  v_note  text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if p_decision not in ('confirm', 'reject') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DECISION');
  end if;

  -- Lock the matching order row to prevent races with the 6-hour auto-reject cron.
  select *
    into v_order
    from public.trxapps_orders
   where flow_token = p_flow_token
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND');
  end if;

  -- Enforce that only the WhatsApp user who initiated the flow can decide the order.
  if v_order.customer_wa_id is not null and p_wa_id is not null and v_order.customer_wa_id <> p_wa_id then
    return jsonb_build_object('ok', false, 'code', 'SENDER_MISMATCH', 'order_id', v_order.order_id);
  end if;

  -- Already finalized? Return idempotent state.
  if v_order.status <> 'pending' then
    return jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_RESOLVED',
      'order_id', v_order.order_id,
      'status', v_order.status::text,
      'rejection_reason', v_order.rejection_reason
    );
  end if;

  -- If the 6-hour window has already passed, force auto-rejection even on a confirm tap.
  if v_order.expires_at <= v_now then
    update public.trxapps_orders
       set status = 'rejected',
           rejected_at = v_now,
           rejection_reason = 'auto_expired_6h',
           last_wamid = coalesce(p_wamid, last_wamid)
     where id = v_order.id
    returning * into v_order;

    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    values (
      v_order.order_id,
      'auto_rejected_6h',
      'system',
      jsonb_build_object('attempted_decision', p_decision, 'wa_id', p_wa_id, 'wamid', p_wamid)
    );

    return jsonb_build_object(
      'ok', true,
      'code', 'EXPIRED',
      'order_id', v_order.order_id,
      'status', 'rejected',
      'rejection_reason', 'auto_expired_6h'
    );
  end if;

  if p_decision = 'confirm' then
    update public.trxapps_orders
       set status = 'confirmed',
           confirmed_at = v_now,
           rejection_reason = null,
           last_wamid = coalesce(p_wamid, last_wamid)
     where id = v_order.id
    returning * into v_order;

    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    values (
      v_order.order_id,
      'order_confirmed',
      coalesce(p_wa_id, 'whatsapp_customer'),
      jsonb_build_object('wamid', p_wamid)
    );

    return jsonb_build_object(
      'ok', true,
      'code', 'CONFIRMED',
      'order_id', v_order.order_id,
      'status', 'confirmed',
      'total_amount', v_order.total_amount,
      'currency', v_order.currency,
      'pickup_code', v_order.pickup_code
    );
  else
    update public.trxapps_orders
       set status = 'rejected',
           rejected_at = v_now,
           rejection_reason = coalesce(v_note, 'customer_rejected'),
           last_wamid = coalesce(p_wamid, last_wamid)
     where id = v_order.id
    returning * into v_order;

    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    values (
      v_order.order_id,
      'order_rejected',
      coalesce(p_wa_id, 'whatsapp_customer'),
      jsonb_build_object('reason', coalesce(v_note, 'customer_rejected'), 'wamid', p_wamid)
    );

    return jsonb_build_object(
      'ok', true,
      'code', 'REJECTED',
      'order_id', v_order.order_id,
      'status', 'rejected',
      'rejection_reason', v_order.rejection_reason
    );
  end if;
end;
$$;

-- 2. Atomically auto-reject all pending orders older than 6 hours.
create or replace function public.trxapps_auto_reject_expired_orders()
returns table (
  order_id         text,
  customer_name    text,
  customer_wa_id   text,
  total_amount     numeric,
  currency         text,
  rejected_at      timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with expired as (
    update public.trxapps_orders o
       set status = 'rejected',
           rejected_at = now(),
           rejection_reason = 'auto_expired_6h'
     where o.status = 'pending'
       and o.expires_at <= now()
    returning
      o.order_id,
      o.customer_name,
      o.customer_wa_id,
      o.total_amount,
      o.currency,
      o.rejected_at
  ),
  logged as (
    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    select
      e.order_id,
      'auto_rejected_6h',
      'pg_cron',
      jsonb_build_object('reason', 'auto_expired_6h', 'rejected_at', e.rejected_at)
    from expired e
  )
  select
    e.order_id,
    e.customer_name,
    e.customer_wa_id,
    e.total_amount,
    e.currency,
    e.rejected_at
  from expired e;
end;
$$;

-- Restrict RPC execution strictly to service_role (Edge Functions & pg_cron)
revoke all on function public.trxapps_resolve_order(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.trxapps_resolve_order(text, text, text, text, text) to service_role;

revoke all on function public.trxapps_auto_reject_expired_orders() from public, anon, authenticated;
grant execute on function public.trxapps_auto_reject_expired_orders() to service_role;
