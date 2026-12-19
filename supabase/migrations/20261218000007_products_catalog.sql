-- ============================================================================
-- Migration: 20261218000007_products_catalog.sql
-- Purpose  : Product catalog schema matching src/api/products.ts and Meta
--            Commerce variant contract with strict service_role-only RLS.
-- ============================================================================

create table if not exists public.trxapps_products (
  id                      text primary key check (length(trim(id)) > 0),
  link                    text,
  brand                   text not null default 'Apple',
  title                   text not null check (length(trim(title)) > 0),
  condition               text not null default 'new',
  description             text not null default '',
  availability            text not null default 'in stock',
  product_type            text not null default '',
  rich_text_description   text,
  google_product_category text,
  is_active               boolean not null default true,
  sort_order              integer not null default 0,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create index if not exists idx_trxapps_products_type_active
  on public.trxapps_products (product_type, sort_order)
  where is_active = true;

drop trigger if exists trg_trxapps_products_updated_at on public.trxapps_products;
create trigger trg_trxapps_products_updated_at
  before update on public.trxapps_products
  for each row
  execute function public.trxapps_set_updated_at();

create table if not exists public.trxapps_product_variants (
  id                          text primary key check (length(trim(id)) > 0),
  product_id                  text not null references public.trxapps_products (id) on delete cascade,
  size                        text not null default '',
  color                       text not null default '',
  price                       numeric(12, 2) not null check (price >= 0),
  sale_price                  numeric(12, 2) check (sale_price is null or sale_price >= 0),
  image_link                  text not null default '',
  additional_image_link       jsonb not null default '[]'::jsonb
                                check (jsonb_typeof(additional_image_link) = 'array'),
  quantity_to_sell_on_facebook integer not null default 0
                                check (quantity_to_sell_on_facebook >= 0),
  sort_order                  integer not null default 0,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

create index if not exists idx_trxapps_product_variants_product_id
  on public.trxapps_product_variants (product_id, sort_order);

drop trigger if exists trg_trxapps_product_variants_updated_at on public.trxapps_product_variants;
create trigger trg_trxapps_product_variants_updated_at
  before update on public.trxapps_product_variants
  for each row
  execute function public.trxapps_set_updated_at();

-- Strict RLS & service_role-only access (public reads go via trxapps-products Edge Function)
alter table public.trxapps_products enable row level security;
alter table public.trxapps_product_variants enable row level security;

revoke all on table public.trxapps_products from anon, authenticated;
revoke all on table public.trxapps_product_variants from anon, authenticated;

grant all on table public.trxapps_products to service_role;
grant all on table public.trxapps_product_variants to service_role;
