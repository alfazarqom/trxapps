-- ============================================================================
-- Migration: 20261218000004_store_business_domain.sql
-- Purpose  : Full Supabase backend domain schema for Apple TRX:
--            - Store settings & authoritative shipping/discount config
--            - Promo codes with usage limits and validity windows
--            - Customers, hashed sessions, and saved addresses (Phone Lookup)
--            - Trade-in device catalog & persisted server-side quotes
--            - Notifications & live specialist chat threads/messages
--            - Hardened order columns (customer link, access token hash,
--              idempotency key, promo & trade-in tracking)
--            - Webhook retry-aware idempotency state tracking
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- 1. Singleton store settings (authoritative business rules stored in DB)
create table if not exists public.trxapps_store_settings (
  id                       smallint primary key default 1 check (id = 1),
  store_name               text not null default 'Apple The Exchange TRX',
  store_address_summary    text not null default 'Apple The Exchange TRX · Level G Pickup Counter',
  currency                 text not null default 'MYR',
  shipping_pickup_cost     numeric(12, 2) not null default 0 check (shipping_pickup_cost >= 0),
  shipping_dhl_cost        numeric(12, 2) not null default 15 check (shipping_dhl_cost >= 0),
  shipping_poslaju_cost    numeric(12, 2) not null default 25 check (shipping_poslaju_cost >= 0),
  flat_discount_amount     numeric(12, 2) not null default 100 check (flat_discount_amount >= 0),
  min_subtotal_discount    numeric(12, 2) not null default 0 check (min_subtotal_discount >= 0),
  order_expiry_hours       integer not null default 6 check (order_expiry_hours between 1 and 72),
  pickup_window_label      text not null default '15:00 - 15:30',
  delivery_window_label    text not null default 'Est. 1-3 Business Days',
  store_hours_label        text not null default '10:00 AM - 10:00 PM MYT',
  updated_at               timestamptz not null default now()
);

insert into public.trxapps_store_settings (id)
values (1)
on conflict (id) do nothing;

-- 2. Promo codes table
create table if not exists public.trxapps_promo_codes (
  code             text primary key check (code = upper(trim(code)) and length(code) between 3 and 32),
  description      text not null default '',
  discount_type    text not null check (discount_type in ('fixed', 'percent')),
  discount_value   numeric(12, 2) not null check (discount_value > 0),
  min_subtotal     numeric(12, 2) not null default 0 check (min_subtotal >= 0),
  max_discount     numeric(12, 2) check (max_discount is null or max_discount >= 0),
  usage_limit      integer check (usage_limit is null or usage_limit > 0),
  used_count       integer not null default 0 check (used_count >= 0),
  is_active        boolean not null default true,
  valid_from       timestamptz,
  valid_until      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

drop trigger if exists trg_trxapps_promo_codes_updated_at on public.trxapps_promo_codes;
create trigger trg_trxapps_promo_codes_updated_at
  before update on public.trxapps_promo_codes
  for each row
  execute function public.trxapps_set_updated_at();

-- 3. Customers table (PhoneNumberLookup accounts)
create table if not exists public.trxapps_customers (
  id                uuid primary key default gen_random_uuid(),
  phone_e164        text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  phone_display     text not null,
  full_name         text not null check (length(trim(full_name)) > 0),
  email             text,
  password_hash     text not null,
  member_label      text not null default 'TRX Member',
  trade_in_credit   numeric(12, 2) not null default 0 check (trade_in_credit >= 0),
  avatar_url        text not null default '',
  failed_attempts   integer not null default 0 check (failed_attempts >= 0),
  locked_until      timestamptz,
  last_login_at     timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_trxapps_customers_email_lower
  on public.trxapps_customers (lower(email))
  where email is not null and length(trim(email)) > 0;

drop trigger if exists trg_trxapps_customers_updated_at on public.trxapps_customers;
create trigger trg_trxapps_customers_updated_at
  before update on public.trxapps_customers
  for each row
  execute function public.trxapps_set_updated_at();

-- 4. Opaque server-verified customer sessions (only SHA-256 token hash stored)
create table if not exists public.trxapps_customer_sessions (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.trxapps_customers (id) on delete cascade,
  token_hash   text not null unique,
  user_agent   text,
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_trxapps_sessions_customer_id
  on public.trxapps_customer_sessions (customer_id);

create index if not exists idx_trxapps_sessions_active_expiry
  on public.trxapps_customer_sessions (expires_at)
  where revoked_at is null;

-- 5. Saved customer shipping addresses
create table if not exists public.trxapps_customer_addresses (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.trxapps_customers (id) on delete cascade,
  label        text not null default 'Home' check (label in ('Home', 'Office', 'Other')),
  name         text not null check (length(trim(name)) > 0),
  phone        text not null check (length(trim(phone)) >= 8),
  street       text not null check (length(trim(street)) > 0),
  postcode     text not null default '',
  city         text not null default '',
  state        text not null default 'Kuala Lumpur',
  notes        text not null default '',
  is_default   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_trxapps_addresses_customer_id
  on public.trxapps_customer_addresses (customer_id);

create unique index if not exists idx_trxapps_addresses_single_default
  on public.trxapps_customer_addresses (customer_id)
  where is_default = true;

drop trigger if exists trg_trxapps_addresses_updated_at on public.trxapps_customer_addresses;
create trigger trg_trxapps_addresses_updated_at
  before update on public.trxapps_customer_addresses
  for each row
  execute function public.trxapps_set_updated_at();

-- 6. Trade-in device catalog & persisted server-side quotes
create table if not exists public.trxapps_trade_in_devices (
  id              text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  label           text not null,
  category        text not null default 'iphone',
  base_credit_myr numeric(12, 2) not null check (base_credit_myr > 0),
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  updated_at      timestamptz not null default now()
);

insert into public.trxapps_trade_in_devices (id, label, category, base_credit_myr, sort_order)
values
  ('ip15pm', 'iPhone 15 Pro Max', 'iphone', 3450, 1),
  ('ip15p',  'iPhone 15 Pro',     'iphone', 2950, 2),
  ('ip14p',  'iPhone 14 Pro',     'iphone', 2150, 3),
  ('ip13',   'iPhone 13',         'iphone', 1250, 4),
  ('mba-m2', 'MacBook Air M2',    'mac',    2600, 5)
on conflict (id) do nothing;

create table if not exists public.trxapps_trade_in_quotes (
  id                uuid primary key default gen_random_uuid(),
  customer_id       uuid references public.trxapps_customers (id) on delete set null,
  device_id         text not null references public.trxapps_trade_in_devices (id),
  device_label      text not null,
  condition         text not null check (condition in ('flawless', 'good', 'worn')),
  multiplier        numeric(4, 2) not null check (multiplier > 0 and multiplier <= 1),
  base_credit_myr   numeric(12, 2) not null,
  estimated_credit  numeric(12, 2) not null check (estimated_credit >= 0),
  status            text not null default 'active' check (status in ('active', 'applied', 'expired')),
  expires_at        timestamptz not null default (now() + interval '14 days'),
  created_at        timestamptz not null default now()
);

create index if not exists idx_trxapps_trade_in_quotes_customer
  on public.trxapps_trade_in_quotes (customer_id, created_at desc);

-- 7. Notifications table (server-generated on order lifecycle & trade-in events)
create table if not exists public.trxapps_notifications (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.trxapps_customers (id) on delete cascade,
  order_id     text references public.trxapps_orders (order_id) on delete set null,
  title        text not null,
  body         text not null,
  kind         text not null default 'order' check (kind in ('order', 'promo', 'tradein')),
  target_page  text not null default 'order-confirmed',
  target_hash  text,
  is_read      boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists idx_trxapps_notifications_customer_created
  on public.trxapps_notifications (customer_id, created_at desc);

create index if not exists idx_trxapps_notifications_unread
  on public.trxapps_notifications (customer_id)
  where is_read = false;

-- 8. Live specialist chat threads & messages
create table if not exists public.trxapps_chat_threads (
  id                uuid primary key default gen_random_uuid(),
  customer_id       uuid references public.trxapps_customers (id) on delete set null,
  guest_token_hash  text unique,
  status            text not null default 'open' check (status in ('open', 'resolved')),
  last_message_at   timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  constraint trxapps_chat_owner_chk check (customer_id is not null or guest_token_hash is not null)
);

create index if not exists idx_trxapps_chat_threads_customer
  on public.trxapps_chat_threads (customer_id, last_message_at desc)
  where customer_id is not null;

create table if not exists public.trxapps_chat_messages (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.trxapps_chat_threads (id) on delete cascade,
  sender      text not null check (sender in ('customer', 'specialist')),
  body        text not null check (length(trim(body)) > 0 and length(body) <= 2000),
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists idx_trxapps_chat_messages_thread_created
  on public.trxapps_chat_messages (thread_id, created_at asc);

-- 9. Extend public.trxapps_orders with ownership, idempotency, promo & trade-in tracking
alter table public.trxapps_orders
  add column if not exists customer_id             uuid references public.trxapps_customers (id) on delete set null,
  add column if not exists access_token_hash       text,
  add column if not exists idempotency_key         text,
  add column if not exists promo_code              text references public.trxapps_promo_codes (code) on delete set null,
  add column if not exists promo_discount          numeric(12, 2) not null default 0 check (promo_discount >= 0),
  add column if not exists trade_in_credit_applied numeric(12, 2) not null default 0 check (trade_in_credit_applied >= 0),
  add column if not exists cancelled_by            text;

create unique index if not exists idx_trxapps_orders_idempotency_key
  on public.trxapps_orders (idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_trxapps_orders_customer_created
  on public.trxapps_orders (customer_id, created_at desc)
  where customer_id is not null;

create index if not exists idx_trxapps_orders_customer_phone
  on public.trxapps_orders (customer_phone);

-- 10. Extend webhook idempotency table for retry-safe processing state
alter table public.trxapps_whatsapp_webhook_events
  add column if not exists processing_status text not null default 'processed'
    check (processing_status in ('processing', 'processed', 'failed')),
  add column if not exists error_message     text,
  add column if not exists processed_at      timestamptz,
  add column if not exists attempt_count     integer not null default 1 check (attempt_count >= 1);

-- 11. Strict RLS & service_role-only grants on all new tables
alter table public.trxapps_store_settings     enable row level security;
alter table public.trxapps_promo_codes        enable row level security;
alter table public.trxapps_customers          enable row level security;
alter table public.trxapps_customer_sessions  enable row level security;
alter table public.trxapps_customer_addresses enable row level security;
alter table public.trxapps_trade_in_devices   enable row level security;
alter table public.trxapps_trade_in_quotes    enable row level security;
alter table public.trxapps_notifications      enable row level security;
alter table public.trxapps_chat_threads       enable row level security;
alter table public.trxapps_chat_messages      enable row level security;

revoke all on table public.trxapps_store_settings     from anon, authenticated;
revoke all on table public.trxapps_promo_codes        from anon, authenticated;
revoke all on table public.trxapps_customers          from anon, authenticated;
revoke all on table public.trxapps_customer_sessions  from anon, authenticated;
revoke all on table public.trxapps_customer_addresses from anon, authenticated;
revoke all on table public.trxapps_trade_in_devices   from anon, authenticated;
revoke all on table public.trxapps_trade_in_quotes    from anon, authenticated;
revoke all on table public.trxapps_notifications      from anon, authenticated;
revoke all on table public.trxapps_chat_threads       from anon, authenticated;
revoke all on table public.trxapps_chat_messages      from anon, authenticated;

grant all on table public.trxapps_store_settings     to service_role;
grant all on table public.trxapps_promo_codes        to service_role;
grant all on table public.trxapps_customers          to service_role;
grant all on table public.trxapps_customer_sessions  to service_role;
grant all on table public.trxapps_customer_addresses to service_role;
grant all on table public.trxapps_trade_in_devices   to service_role;
grant all on table public.trxapps_trade_in_quotes    to service_role;
grant all on table public.trxapps_notifications      to service_role;
grant all on table public.trxapps_chat_threads       to service_role;
grant all on table public.trxapps_chat_messages      to service_role;
