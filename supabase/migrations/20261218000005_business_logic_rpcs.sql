-- ============================================================================
-- Migration: 20261218000005_business_logic_rpcs.sql
-- Purpose  : Atomic PostgreSQL RPCs encapsulating all Apple TRX business logic:
--            - trxapps_preview_promo_code
--            - trxapps_create_order_atomic (idempotency, promo, trade-in credit, audit, notif)
--            - trxapps_bind_order_whatsapp_flow (race-free WhatsApp owner binding)
--            - trxapps_resolve_order (confirm/reject/expire + automatic credit/promo refund)
--            - trxapps_cancel_order (owner self-cancellation for pending orders + refund)
--            - trxapps_auto_reject_expired_orders (SKIP LOCKED + automatic refund + notif)
--            - trxapps_calculate_and_save_trade_in_quote
--            - trxapps_set_default_customer_address
--            - trxapps_claim_webhook_event (retry-safe idempotency)
-- ============================================================================

-- 1. Read-only promo code evaluation helper
create or replace function public.trxapps_preview_promo_code(
  p_code     text,
  p_subtotal numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_promo public.trxapps_promo_codes%rowtype;
  v_now   timestamptz := now();
  v_disc  numeric(12, 2) := 0;
begin
  if v_clean = '' then
    return jsonb_build_object('valid', false, 'code', 'EMPTY_CODE');
  end if;

  if p_subtotal is null or p_subtotal <= 0 then
    return jsonb_build_object('valid', false, 'code', 'INVALID_SUBTOTAL');
  end if;

  select *
    into v_promo
    from public.trxapps_promo_codes
   where code = v_clean;

  if not found or not v_promo.is_active then
    return jsonb_build_object('valid', false, 'code', 'NOT_FOUND');
  end if;

  if v_promo.valid_from is not null and v_now < v_promo.valid_from then
    return jsonb_build_object('valid', false, 'code', 'NOT_STARTED');
  end if;

  if v_promo.valid_until is not null and v_now > v_promo.valid_until then
    return jsonb_build_object('valid', false, 'code', 'EXPIRED');
  end if;

  if v_promo.usage_limit is not null and v_promo.used_count >= v_promo.usage_limit then
    return jsonb_build_object('valid', false, 'code', 'USAGE_LIMIT_REACHED');
  end if;

  if p_subtotal < v_promo.min_subtotal then
    return jsonb_build_object(
      'valid', false,
      'code', 'MIN_SUBTOTAL_NOT_MET',
      'min_subtotal', v_promo.min_subtotal
    );
  end if;

  if v_promo.discount_type = 'fixed' then
    v_disc := v_promo.discount_value;
  else
    v_disc := round((p_subtotal * v_promo.discount_value) / 100.0, 2);
  end if;

  if v_promo.max_discount is not null then
    v_disc := least(v_disc, v_promo.max_discount);
  end if;

  v_disc := least(greatest(v_disc, 0), p_subtotal);

  return jsonb_build_object(
    'valid', true,
    'promo_code', v_promo.code,
    'description', v_promo.description,
    'discount_type', v_promo.discount_type,
    'discount_value', v_promo.discount_value,
    'discount_amount', v_disc
  );
end;
$$;

-- 2. Atomic order creation with idempotency, DB settings, promo, trade-in credit & audit
create or replace function public.trxapps_create_order_atomic(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings          public.trxapps_store_settings%rowtype;
  v_existing          public.trxapps_orders%rowtype;
  v_created           public.trxapps_orders%rowtype;
  v_promo             public.trxapps_promo_codes%rowtype;
  v_customer          public.trxapps_customers%rowtype;
  v_now               timestamptz := now();
  v_idempotency_key   text := nullif(trim(coalesce(p_order->>'idempotency_key', '')), '');
  v_order_id          text := trim(coalesce(p_order->>'order_id', ''));
  v_pickup_code       text := trim(coalesce(p_order->>'pickup_code', ''));
  v_customer_id       uuid := nullif(trim(coalesce(p_order->>'customer_id', '')), '')::uuid;
  v_customer_name     text := trim(coalesce(p_order->>'customer_name', ''));
  v_customer_phone    text := trim(coalesce(p_order->>'customer_phone', ''));
  v_customer_email    text := nullif(trim(coalesce(p_order->>'customer_email', '')), '');
  v_shipping_method   text := trim(coalesce(p_order->>'shipping_method', ''));
  v_payment_method    text := trim(coalesce(p_order->>'payment_method', ''));
  v_shipping_address  jsonb := coalesce(p_order->'shipping_address', '{}'::jsonb);
  v_address_summary   text := trim(coalesce(p_order->>'address_summary', ''));
  v_items             jsonb := coalesce(p_order->'items', '[]'::jsonb);
  v_subtotal          numeric(12, 2) := round(coalesce((p_order->>'subtotal')::numeric, 0), 2);
  v_access_token_hash text := nullif(trim(coalesce(p_order->>'access_token_hash', '')), '');
  v_promo_code_raw    text := upper(trim(coalesce(p_order->>'promo_code', '')));
  v_apply_trade_in    boolean := coalesce((p_order->>'apply_trade_in_credit')::boolean, false);
  v_shipping_cost     numeric(12, 2) := 0;
  v_store_discount    numeric(12, 2) := 0;
  v_promo_discount    numeric(12, 2) := 0;
  v_trade_in_applied  numeric(12, 2) := 0;
  v_total_discount    numeric(12, 2) := 0;
  v_total_amount      numeric(12, 2) := 0;
  v_applied_promo     text := null;
  v_pickup_window     text;
  v_expires_at        timestamptz;
  v_remaining         numeric(12, 2);
  v_item_count        integer := 0;
begin
  -- Return existing order idempotently when retried with the same Idempotency-Key.
  if v_idempotency_key is not null then
    select *
      into v_existing
      from public.trxapps_orders
     where idempotency_key = v_idempotency_key;

    if found then
      return jsonb_build_object(
        'ok', true,
        'already_existed', true,
        'order', jsonb_build_object(
          'order_id', v_existing.order_id,
          'pickup_code', v_existing.pickup_code,
          'pickup_window', v_existing.pickup_window,
          'status', v_existing.status::text,
          'subtotal', v_existing.subtotal,
          'shipping_cost', v_existing.shipping_cost,
          'discount', v_existing.discount,
          'promo_code', v_existing.promo_code,
          'promo_discount', v_existing.promo_discount,
          'trade_in_credit_applied', v_existing.trade_in_credit_applied,
          'total_amount', v_existing.total_amount,
          'currency', v_existing.currency,
          'expires_at', v_existing.expires_at,
          'address_summary', v_existing.address_summary,
          'created_at', v_existing.created_at
        )
      );
    end if;
  end if;

  if v_order_id = '' or v_customer_name = '' or length(regexp_replace(v_customer_phone, '\D', '', 'g')) < 9 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ORDER_FIELDS');
  end if;

  if v_shipping_method not in ('pickup', 'dhl', 'poslaju') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_SHIPPING_METHOD');
  end if;

  if v_payment_method not in ('bank', 'ewallet', 'card', 'cod') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_PAYMENT_METHOD');
  end if;

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 or v_subtotal <= 0 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ITEMS');
  end if;

  select * into v_settings from public.trxapps_store_settings where id = 1;
  if not found then
    v_settings.currency := 'MYR';
    v_settings.store_address_summary := 'Apple The Exchange TRX · Level G Pickup Counter';
    v_settings.shipping_pickup_cost := 0;
    v_settings.shipping_dhl_cost := 15;
    v_settings.shipping_poslaju_cost := 25;
    v_settings.flat_discount_amount := 100;
    v_settings.min_subtotal_discount := 0;
    v_settings.order_expiry_hours := 6;
    v_settings.pickup_window_label := '15:00 - 15:30';
    v_settings.delivery_window_label := 'Est. 1-3 Business Days';
  end if;

  v_shipping_cost := case v_shipping_method
    when 'pickup'  then v_settings.shipping_pickup_cost
    when 'dhl'     then v_settings.shipping_dhl_cost
    when 'poslaju' then v_settings.shipping_poslaju_cost
  end;

  v_pickup_window := case v_shipping_method
    when 'pickup' then v_settings.pickup_window_label
    else v_settings.delivery_window_label
  end;

  if v_shipping_method = 'pickup' then
    v_address_summary := v_settings.store_address_summary;
  end if;

  if v_subtotal >= v_settings.min_subtotal_discount then
    v_store_discount := least(v_settings.flat_discount_amount, v_subtotal);
  end if;

  -- Optional promo code validation + atomic usage increment
  if v_promo_code_raw <> '' then
    select *
      into v_promo
      from public.trxapps_promo_codes
     where code = v_promo_code_raw
     for update;

    if not found or not v_promo.is_active then
      return jsonb_build_object('ok', false, 'code', 'PROMO_NOT_FOUND');
    end if;

    if (v_promo.valid_from is not null and v_now < v_promo.valid_from)
       or (v_promo.valid_until is not null and v_now > v_promo.valid_until) then
      return jsonb_build_object('ok', false, 'code', 'PROMO_EXPIRED');
    end if;

    if v_promo.usage_limit is not null and v_promo.used_count >= v_promo.usage_limit then
      return jsonb_build_object('ok', false, 'code', 'PROMO_LIMIT_REACHED');
    end if;

    if v_subtotal < v_promo.min_subtotal then
      return jsonb_build_object(
        'ok', false,
        'code', 'PROMO_MIN_SUBTOTAL',
        'min_subtotal', v_promo.min_subtotal
      );
    end if;

    if v_promo.discount_type = 'fixed' then
      v_promo_discount := v_promo.discount_value;
    else
      v_promo_discount := round((v_subtotal * v_promo.discount_value) / 100.0, 2);
    end if;

    if v_promo.max_discount is not null then
      v_promo_discount := least(v_promo_discount, v_promo.max_discount);
    end if;

    v_promo_discount := least(greatest(v_promo_discount, 0), greatest(v_subtotal - v_store_discount, 0));

    update public.trxapps_promo_codes
       set used_count = used_count + 1
     where code = v_promo.code;

    v_applied_promo := v_promo.code;
  end if;

  v_remaining := greatest(v_subtotal + v_shipping_cost - v_store_discount - v_promo_discount, 0);

  -- Optional trade-in credit deduction for signed-in customers only (row-locked)
  if v_apply_trade_in and v_customer_id is not null and v_remaining > 0 then
    select *
      into v_customer
      from public.trxapps_customers
     where id = v_customer_id
     for update;

    if found and v_customer.trade_in_credit > 0 then
      v_trade_in_applied := least(v_customer.trade_in_credit, v_remaining);
      update public.trxapps_customers
         set trade_in_credit = trade_in_credit - v_trade_in_applied
       where id = v_customer_id;
    end if;
  end if;

  v_total_discount := round(v_store_discount + v_promo_discount + v_trade_in_applied, 2);
  v_total_amount := greatest(round(v_subtotal + v_shipping_cost - v_total_discount, 2), 0);
  v_expires_at := v_now + make_interval(hours => v_settings.order_expiry_hours);

  insert into public.trxapps_orders (
    order_id,
    pickup_code,
    pickup_window,
    status,
    customer_id,
    customer_name,
    customer_phone,
    customer_email,
    shipping_method,
    payment_method,
    shipping_address,
    address_summary,
    items,
    subtotal,
    shipping_cost,
    discount,
    promo_code,
    promo_discount,
    trade_in_credit_applied,
    total_amount,
    currency,
    access_token_hash,
    idempotency_key,
    expires_at
  )
  values (
    v_order_id,
    v_pickup_code,
    v_pickup_window,
    'pending',
    v_customer_id,
    v_customer_name,
    v_customer_phone,
    v_customer_email,
    v_shipping_method,
    v_payment_method,
    v_shipping_address,
    v_address_summary,
    v_items,
    v_subtotal,
    v_shipping_cost,
    v_total_discount,
    v_applied_promo,
    v_promo_discount,
    v_trade_in_applied,
    v_total_amount,
    v_settings.currency,
    v_access_token_hash,
    v_idempotency_key,
    v_expires_at
  )
  returning * into v_created;

  select coalesce(sum(greatest((elem->>'quantity')::integer, 0)), 0)
    into v_item_count
    from jsonb_array_elements(v_items) elem;

  insert into public.trxapps_order_events (order_id, event_type, actor, payload)
  values (
    v_created.order_id,
    'order_created',
    case when v_customer_id is not null then 'customer:' || v_customer_id::text else 'checkout_client' end,
    jsonb_build_object(
      'shipping_method', v_shipping_method,
      'payment_method', v_payment_method,
      'item_count', v_item_count,
      'subtotal', v_subtotal,
      'shipping_cost', v_shipping_cost,
      'store_discount', v_store_discount,
      'promo_code', v_applied_promo,
      'promo_discount', v_promo_discount,
      'trade_in_credit_applied', v_trade_in_applied,
      'total_amount', v_total_amount
    )
  );

  if v_customer_id is not null then
    insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
    values (
      v_customer_id,
      v_created.order_id,
      'Order ' || v_created.order_id || ' Pending Confirmation',
      'Send your Order ID on WhatsApp within ' || v_settings.order_expiry_hours || ' hours to confirm your order.',
      'order',
      'order-confirmed'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'already_existed', false,
    'order', jsonb_build_object(
      'order_id', v_created.order_id,
      'pickup_code', v_created.pickup_code,
      'pickup_window', v_created.pickup_window,
      'status', v_created.status::text,
      'subtotal', v_created.subtotal,
      'shipping_cost', v_created.shipping_cost,
      'discount', v_created.discount,
      'promo_code', v_created.promo_code,
      'promo_discount', v_created.promo_discount,
      'trade_in_credit_applied', v_created.trade_in_credit_applied,
      'total_amount', v_created.total_amount,
      'currency', v_created.currency,
      'expires_at', v_created.expires_at,
      'address_summary', v_created.address_summary,
      'created_at', v_created.created_at
    )
  );
end;
$$;

-- 3. Atomically bind a WhatsApp sender and flow_token to a pending order (prevents hijacking races)
create or replace function public.trxapps_bind_order_whatsapp_flow(
  p_order_id   text,
  p_wa_id      text,
  p_flow_token text,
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
begin
  select *
    into v_order
    from public.trxapps_orders
   where order_id = upper(trim(coalesce(p_order_id, '')))
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND');
  end if;

  if v_order.customer_wa_id is not null and v_order.customer_wa_id <> p_wa_id then
    return jsonb_build_object('ok', false, 'code', 'SENDER_MISMATCH', 'order_id', v_order.order_id);
  end if;

  if v_order.status = 'confirmed' then
    return jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_CONFIRMED',
      'order_id', v_order.order_id,
      'pickup_code', v_order.pickup_code,
      'total_amount', v_order.total_amount,
      'currency', v_order.currency
    );
  end if;

  if v_order.status = 'rejected' then
    return jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_REJECTED',
      'order_id', v_order.order_id,
      'rejection_reason', v_order.rejection_reason
    );
  end if;

  if v_order.expires_at <= v_now then
    update public.trxapps_orders
       set status = 'rejected',
           rejected_at = v_now,
           rejection_reason = 'auto_expired_6h',
           customer_wa_id = coalesce(customer_wa_id, p_wa_id),
           last_wamid = coalesce(p_wamid, last_wamid)
     where id = v_order.id
    returning * into v_order;

    if v_order.trade_in_credit_applied > 0 and v_order.customer_id is not null then
      update public.trxapps_customers
         set trade_in_credit = trade_in_credit + v_order.trade_in_credit_applied
       where id = v_order.customer_id;
    end if;

    if v_order.promo_code is not null then
      update public.trxapps_promo_codes
         set used_count = greatest(used_count - 1, 0)
       where code = v_order.promo_code;
    end if;

    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    values (
      v_order.order_id,
      'auto_rejected_6h',
      'whatsapp_webhook',
      jsonb_build_object('wa_id', p_wa_id, 'wamid', p_wamid)
    );

    if v_order.customer_id is not null then
      insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
      values (
        v_order.customer_id,
        v_order.order_id,
        'Order ' || v_order.order_id || ' Expired',
        'This order exceeded the 6-hour confirmation window and was automatically rejected.',
        'order',
        'order-confirmed'
      );
    end if;

    return jsonb_build_object('ok', false, 'code', 'EXPIRED', 'order_id', v_order.order_id);
  end if;

  update public.trxapps_orders
     set flow_token = p_flow_token,
         customer_wa_id = p_wa_id,
         flow_sent_at = v_now,
         last_wamid = coalesce(p_wamid, last_wamid)
   where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'ok', true,
    'code', 'BOUND',
    'order', row_to_json(v_order)::jsonb
  );
end;
$$;

-- 4. Upgrade trxapps_resolve_order to refund trade-in credit & promo usage and emit notifications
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

  select *
    into v_order
    from public.trxapps_orders
   where flow_token = p_flow_token
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND');
  end if;

  if v_order.customer_wa_id is not null and p_wa_id is not null and v_order.customer_wa_id <> p_wa_id then
    return jsonb_build_object('ok', false, 'code', 'SENDER_MISMATCH', 'order_id', v_order.order_id);
  end if;

  if v_order.status <> 'pending' then
    return jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_RESOLVED',
      'order_id', v_order.order_id,
      'status', v_order.status::text,
      'rejection_reason', v_order.rejection_reason
    );
  end if;

  -- Enforce 6-hour expiration atomically
  if v_order.expires_at <= v_now then
    update public.trxapps_orders
       set status = 'rejected',
           rejected_at = v_now,
           rejection_reason = 'auto_expired_6h',
           last_wamid = coalesce(p_wamid, last_wamid)
     where id = v_order.id
    returning * into v_order;

    if v_order.trade_in_credit_applied > 0 and v_order.customer_id is not null then
      update public.trxapps_customers
         set trade_in_credit = trade_in_credit + v_order.trade_in_credit_applied
       where id = v_order.customer_id;
    end if;

    if v_order.promo_code is not null then
      update public.trxapps_promo_codes
         set used_count = greatest(used_count - 1, 0)
       where code = v_order.promo_code;
    end if;

    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    values (
      v_order.order_id,
      'auto_rejected_6h',
      'system',
      jsonb_build_object('attempted_decision', p_decision, 'wa_id', p_wa_id, 'wamid', p_wamid)
    );

    if v_order.customer_id is not null then
      insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
      values (
        v_order.customer_id,
        v_order.order_id,
        'Order ' || v_order.order_id || ' Expired',
        'This order exceeded the 6-hour confirmation limit and was automatically rejected.',
        'order',
        'order-confirmed'
      );
    end if;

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

    if v_order.customer_id is not null then
      insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
      values (
        v_order.customer_id,
        v_order.order_id,
        'Order ' || v_order.order_id || ' Confirmed',
        'Your pickup/reference code is ' || v_order.pickup_code || '. Thank you for shopping with Apple TRX!',
        'order',
        'order-confirmed'
      );
    end if;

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
           cancelled_by = coalesce(p_wa_id, 'whatsapp_customer'),
           last_wamid = coalesce(p_wamid, last_wamid)
     where id = v_order.id
    returning * into v_order;

    if v_order.trade_in_credit_applied > 0 and v_order.customer_id is not null then
      update public.trxapps_customers
         set trade_in_credit = trade_in_credit + v_order.trade_in_credit_applied
       where id = v_order.customer_id;
    end if;

    if v_order.promo_code is not null then
      update public.trxapps_promo_codes
         set used_count = greatest(used_count - 1, 0)
       where code = v_order.promo_code;
    end if;

    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    values (
      v_order.order_id,
      'order_rejected',
      coalesce(p_wa_id, 'whatsapp_customer'),
      jsonb_build_object('reason', coalesce(v_note, 'customer_rejected'), 'wamid', p_wamid)
    );

    if v_order.customer_id is not null then
      insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
      values (
        v_order.customer_id,
        v_order.order_id,
        'Order ' || v_order.order_id || ' Rejected',
        'Your order has been cancelled as requested.',
        'order',
        'order-confirmed'
      );
    end if;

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

-- 5. Authenticated customer self-cancellation for pending orders
create or replace function public.trxapps_cancel_order(
  p_order_id    text,
  p_customer_id uuid,
  p_reason      text default 'customer_cancelled'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.trxapps_orders%rowtype;
  v_now   timestamptz := now();
  v_note  text := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'customer_cancelled');
begin
  select *
    into v_order
    from public.trxapps_orders
   where order_id = upper(trim(coalesce(p_order_id, '')))
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND');
  end if;

  if v_order.customer_id is null or v_order.customer_id <> p_customer_id then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;

  if v_order.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'NOT_CANCELLABLE', 'status', v_order.status::text);
  end if;

  update public.trxapps_orders
     set status = 'rejected',
         rejected_at = v_now,
         rejection_reason = v_note,
         cancelled_by = 'customer:' || p_customer_id::text
   where id = v_order.id
  returning * into v_order;

  if v_order.trade_in_credit_applied > 0 then
    update public.trxapps_customers
       set trade_in_credit = trade_in_credit + v_order.trade_in_credit_applied
     where id = p_customer_id;
  end if;

  if v_order.promo_code is not null then
    update public.trxapps_promo_codes
       set used_count = greatest(used_count - 1, 0)
     where code = v_order.promo_code;
  end if;

  insert into public.trxapps_order_events (order_id, event_type, actor, payload)
  values (
    v_order.order_id,
    'order_cancelled_by_customer',
    'customer:' || p_customer_id::text,
    jsonb_build_object('reason', v_note)
  );

  insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
  values (
    p_customer_id,
    v_order.order_id,
    'Order ' || v_order.order_id || ' Cancelled',
    'Your pending order has been cancelled and any applied credit or promo has been restored.',
    'order',
    'order-confirmed'
  );

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order.order_id,
    'status', v_order.status::text,
    'rejected_at', v_order.rejected_at,
    'rejection_reason', v_order.rejection_reason
  );
end;
$$;

-- 6. Upgrade trxapps_auto_reject_expired_orders with SKIP LOCKED, refunds & notifications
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
  with locked as (
    select o.id
      from public.trxapps_orders o
     where o.status = 'pending'
       and o.expires_at <= now()
     for update skip locked
  ),
  expired as (
    update public.trxapps_orders o
       set status = 'rejected',
           rejected_at = now(),
           rejection_reason = 'auto_expired_6h'
      from locked l
     where o.id = l.id
    returning
      o.order_id,
      o.customer_id,
      o.customer_name,
      o.customer_wa_id,
      o.total_amount,
      o.currency,
      o.promo_code,
      o.trade_in_credit_applied,
      o.rejected_at
  ),
  credit_refunds as (
    select e.customer_id, sum(e.trade_in_credit_applied) as total_refund
      from expired e
     where e.customer_id is not null and e.trade_in_credit_applied > 0
     group by e.customer_id
  ),
  refunded_customers as (
    update public.trxapps_customers c
       set trade_in_credit = c.trade_in_credit + cr.total_refund
      from credit_refunds cr
     where c.id = cr.customer_id
  ),
  promo_refunds as (
    select e.promo_code, count(*)::integer as release_count
      from expired e
     where e.promo_code is not null
     group by e.promo_code
  ),
  refunded_promos as (
    update public.trxapps_promo_codes p
       set used_count = greatest(p.used_count - pr.release_count, 0)
      from promo_refunds pr
     where p.code = pr.promo_code
  ),
  logged as (
    insert into public.trxapps_order_events (order_id, event_type, actor, payload)
    select
      e.order_id,
      'auto_rejected_6h',
      'pg_cron',
      jsonb_build_object(
        'reason', 'auto_expired_6h',
        'rejected_at', e.rejected_at,
        'refunded_trade_in_credit', e.trade_in_credit_applied,
        'released_promo_code', e.promo_code
      )
    from expired e
  ),
  notified as (
    insert into public.trxapps_notifications (customer_id, order_id, title, body, kind, target_page)
    select
      e.customer_id,
      e.order_id,
      'Order ' || e.order_id || ' Expired',
      'This order exceeded the 6-hour confirmation limit and was automatically rejected.',
      'order',
      'order-confirmed'
    from expired e
    where e.customer_id is not null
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

-- 7. Server-side trade-in quote calculation & persistence
create or replace function public.trxapps_calculate_and_save_trade_in_quote(
  p_device_id   text,
  p_condition   text,
  p_customer_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device     public.trxapps_trade_in_devices%rowtype;
  v_cond       text := lower(trim(coalesce(p_condition, '')));
  v_multiplier numeric(4, 2);
  v_estimated  numeric(12, 2);
  v_quote      public.trxapps_trade_in_quotes%rowtype;
begin
  if v_cond = 'flawless' then
    v_multiplier := 1.00;
  elsif v_cond = 'good' then
    v_multiplier := 0.85;
  elsif v_cond = 'worn' then
    v_multiplier := 0.65;
  else
    return jsonb_build_object('ok', false, 'code', 'INVALID_CONDITION');
  end if;

  select *
    into v_device
    from public.trxapps_trade_in_devices
   where id = lower(trim(coalesce(p_device_id, '')))
     and is_active = true;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_NOT_FOUND');
  end if;

  v_estimated := round(v_device.base_credit_myr * v_multiplier, 0);

  insert into public.trxapps_trade_in_quotes (
    customer_id,
    device_id,
    device_label,
    condition,
    multiplier,
    base_credit_myr,
    estimated_credit,
    status
  )
  values (
    p_customer_id,
    v_device.id,
    v_device.label,
    v_cond,
    v_multiplier,
    v_device.base_credit_myr,
    v_estimated,
    case when p_customer_id is not null then 'applied' else 'active' end
  )
  returning * into v_quote;

  if p_customer_id is not null then
    update public.trxapps_customers
       set trade_in_credit = v_estimated
     where id = p_customer_id;

    insert into public.trxapps_notifications (customer_id, title, body, kind, target_page)
    values (
      p_customer_id,
      'Trade-In Estimate Saved',
      v_device.label || ' (' || initcap(v_cond) || ') estimated at RM ' || to_char(v_estimated, 'FM999,999,990') || '.',
      'tradein',
      'profile'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'quote', jsonb_build_object(
      'id', v_quote.id,
      'device_id', v_quote.device_id,
      'device_label', v_quote.device_label,
      'condition', v_quote.condition,
      'multiplier', v_quote.multiplier,
      'base_credit_myr', v_quote.base_credit_myr,
      'estimated_credit', v_quote.estimated_credit,
      'currency', 'MYR',
      'expires_at', v_quote.expires_at,
      'status', v_quote.status
    )
  );
end;
$$;

-- 8. Atomically set default shipping address for a customer
create or replace function public.trxapps_set_default_customer_address(
  p_customer_id uuid,
  p_address_id  uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exists boolean;
begin
  select exists (
    select 1
      from public.trxapps_customer_addresses
     where id = p_address_id and customer_id = p_customer_id
  ) into v_exists;

  if not v_exists then
    return false;
  end if;

  update public.trxapps_customer_addresses
     set is_default = false
   where customer_id = p_customer_id
     and is_default = true;

  update public.trxapps_customer_addresses
     set is_default = true
   where id = p_address_id
     and customer_id = p_customer_id;

  return true;
end;
$$;

-- 9. Retry-safe Meta WhatsApp webhook event claimer
create or replace function public.trxapps_claim_webhook_event(
  p_wamid        text,
  p_event_type   text,
  p_sender_wa_id text,
  p_order_id     text,
  p_raw_payload  jsonb
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.trxapps_whatsapp_webhook_events%rowtype;
begin
  insert into public.trxapps_whatsapp_webhook_events (
    wamid,
    event_type,
    sender_wa_id,
    order_id,
    raw_payload,
    processing_status,
    attempt_count
  )
  values (
    p_wamid,
    p_event_type,
    p_sender_wa_id,
    p_order_id,
    coalesce(p_raw_payload, '{}'::jsonb),
    'processing',
    1
  )
  on conflict (wamid) do nothing;

  if found then
    return 'claimed';
  end if;

  select *
    into v_existing
    from public.trxapps_whatsapp_webhook_events
   where wamid = p_wamid
   for update;

  if v_existing.processing_status = 'failed' then
    update public.trxapps_whatsapp_webhook_events
       set processing_status = 'processing',
           attempt_count = v_existing.attempt_count + 1,
           error_message = null
     where wamid = p_wamid;
    return 'claimed';
  end if;

  return 'duplicate';
end;
$$;

-- Restrict ALL RPC execution strictly to service_role
revoke all on function public.trxapps_preview_promo_code(text, numeric) from public, anon, authenticated;
grant execute on function public.trxapps_preview_promo_code(text, numeric) to service_role;

revoke all on function public.trxapps_create_order_atomic(jsonb) from public, anon, authenticated;
grant execute on function public.trxapps_create_order_atomic(jsonb) to service_role;

revoke all on function public.trxapps_bind_order_whatsapp_flow(text, text, text, text) from public, anon, authenticated;
grant execute on function public.trxapps_bind_order_whatsapp_flow(text, text, text, text) to service_role;

revoke all on function public.trxapps_resolve_order(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.trxapps_resolve_order(text, text, text, text, text) to service_role;

revoke all on function public.trxapps_cancel_order(text, uuid, text) from public, anon, authenticated;
grant execute on function public.trxapps_cancel_order(text, uuid, text) to service_role;

revoke all on function public.trxapps_auto_reject_expired_orders() from public, anon, authenticated;
grant execute on function public.trxapps_auto_reject_expired_orders() to service_role;

revoke all on function public.trxapps_calculate_and_save_trade_in_quote(text, text, uuid) from public, anon, authenticated;
grant execute on function public.trxapps_calculate_and_save_trade_in_quote(text, text, uuid) to service_role;

revoke all on function public.trxapps_set_default_customer_address(uuid, uuid) from public, anon, authenticated;
grant execute on function public.trxapps_set_default_customer_address(uuid, uuid) to service_role;

revoke all on function public.trxapps_claim_webhook_event(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.trxapps_claim_webhook_event(text, text, text, text, jsonb) to service_role;
