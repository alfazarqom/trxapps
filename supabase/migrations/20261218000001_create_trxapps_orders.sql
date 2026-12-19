-- ============================================================================
-- Migration: 20261218000001_create_trxapps_orders.sql
-- Purpose  : Core schema for Apple TRX orders, audit events, and WhatsApp
--            webhook idempotency with strict RLS enabled.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- 1. Order status enum
do $$
begin
  if not exists (select 1 from pg_type where typname = 'trxapps_order_status') then
    create type public.trxapps_order_status as enum ('pending', 'confirmed', 'rejected');
  end if;
end $$;

-- 2. Main orders table: trxapps_orders
create table if not exists public.trxapps_orders (
  id                uuid primary key default gen_random_uuid(),
  order_id          text not null unique
                      check (order_id ~ '^TRX-[A-Z0-9-]{4,32}$'),
  pickup_code       text not null,
  pickup_window     text not null default '15:00 - 15:30',
  status            public.trxapps_order_status not null default 'pending',

  -- Customer identity
  customer_name     text not null check (length(trim(customer_name)) > 0),
  customer_phone    text not null check (length(trim(customer_phone)) >= 8),
  customer_wa_id    text, -- Normalized E.164 digits without '+', set when customer messages webhook
  customer_email    text,

  -- Fulfillment & payment
  shipping_method   text not null check (shipping_method in ('pickup', 'dhl', 'poslaju')),
  payment_method    text not null check (payment_method in ('bank', 'ewallet', 'card', 'cod')),
  shipping_address  jsonb not null default '{}'::jsonb,
  address_summary   text not null default '',

  -- Line items & authoritative server-computed totals
  items             jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  subtotal          numeric(12, 2) not null check (subtotal >= 0),
  shipping_cost     numeric(12, 2) not null default 0 check (shipping_cost >= 0),
  discount          numeric(12, 2) not null default 0 check (discount >= 0),
  total_amount      numeric(12, 2) not null check (total_amount >= 0),
  currency          text not null default 'MYR',

  -- WhatsApp Flow correlation
  flow_token        text unique,
  flow_sent_at      timestamptz,
  last_wamid        text,

  -- Decision & expiration tracking (auto-reject after 6 hours)
  confirmed_at      timestamptz,
  rejected_at       timestamptz,
  rejection_reason  text,
  expires_at        timestamptz not null default (now() + interval '6 hours'),

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint trxapps_orders_terminal_timestamps_chk check (
    (status = 'pending'   and confirmed_at is null and rejected_at is null) or
    (status = 'confirmed' and confirmed_at is not null and rejected_at is null) or
    (status = 'rejected'  and rejected_at is not null and confirmed_at is null)
  )
);

-- Indexes for fast webhook lookup and 6-hour expiration sweep
create index if not exists idx_trxapps_orders_status_expires_at
  on public.trxapps_orders (status, expires_at)
  where status = 'pending';

create index if not exists idx_trxapps_orders_customer_wa_id
  on public.trxapps_orders (customer_wa_id)
  where customer_wa_id is not null;

create index if not exists idx_trxapps_orders_created_at_desc
  on public.trxapps_orders (created_at desc);

-- Auto-update updated_at trigger
create or replace function public.trxapps_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_trxapps_orders_updated_at on public.trxapps_orders;
create trigger trg_trxapps_orders_updated_at
  before update on public.trxapps_orders
  for each row
  execute function public.trxapps_set_updated_at();

-- 3. Order audit events table
create table if not exists public.trxapps_order_events (
  id          uuid primary key default gen_random_uuid(),
  order_id    text not null references public.trxapps_orders (order_id) on delete cascade,
  event_type  text not null,
  actor       text not null default 'system',
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists idx_trxapps_order_events_order_id_created
  on public.trxapps_order_events (order_id, created_at desc);

-- 4. WhatsApp webhook idempotency log (prevents duplicate processing of Meta retries)
create table if not exists public.trxapps_whatsapp_webhook_events (
  wamid        text primary key,
  event_type   text not null,
  sender_wa_id text,
  order_id     text,
  raw_payload  jsonb not null default '{}'::jsonb,
  received_at  timestamptz not null default now()
);

create index if not exists idx_trxapps_wa_events_received_at
  on public.trxapps_whatsapp_webhook_events (received_at desc);

-- 5. Enable Row Level Security (strict service_role-only access; public writes go via Edge Functions)
alter table public.trxapps_orders enable row level security;
alter table public.trxapps_order_events enable row level security;
alter table public.trxapps_whatsapp_webhook_events enable row level security;

revoke all on table public.trxapps_orders from anon, authenticated;
revoke all on table public.trxapps_order_events from anon, authenticated;
revoke all on table public.trxapps_whatsapp_webhook_events from anon, authenticated;

grant all on table public.trxapps_orders to service_role;
grant all on table public.trxapps_order_events to service_role;
grant all on table public.trxapps_whatsapp_webhook_events to service_role;
