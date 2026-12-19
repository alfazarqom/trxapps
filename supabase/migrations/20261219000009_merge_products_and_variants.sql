-- Products Catalog v2.0: consolidate product metadata and variant inventory into one row per variant.
-- The old parent/variant tables are renamed temporarily, copied into the flat table, then removed.
-- Existing catalogue is empty in production at the time this migration was prepared.

do $preflight$
begin
  if exists (
    select 1
    from public.trxapps_products p
    left join public.trxapps_product_variants v on v.product_id = p.id
    where v.id is null
  ) then
    raise exception 'Catalog v2 migration stopped: product rows without variants cannot be represented as flat catalog rows.';
  end if;
end
$preflight$;

alter table public.trxapps_products rename to trxapps_products_legacy_v1;
alter table public.trxapps_product_variants rename to trxapps_product_variants_legacy_v1;

create table public.trxapps_products (
  id text primary key check (length(trim(id)) > 0),
  item_group_id text not null check (length(trim(item_group_id)) > 0),
  title text not null check (length(trim(title)) > 0),
  description text not null default '',
  rich_text_description text not null default '',
  brand text not null default 'Apple',
  product_type text not null default '',
  google_product_category text not null default '',
  availability text not null default 'in stock',
  condition text not null default 'new',
  size text not null default '',
  color text not null default '',
  price numeric(12,2) not null check (price >= 0),
  sale_price numeric(12,2) check (sale_price is null or sale_price >= 0),
  sale_price_effective_date text not null default '',
  link text not null default '',
  image_link text not null default '',
  additional_image_link jsonb not null default '[]'::jsonb
    check (jsonb_typeof(additional_image_link) = 'array'),
  quantity_to_sell_on_facebook integer not null default 0
    check (quantity_to_sell_on_facebook >= 0),
  custom_label_0 text not null default '',
  custom_label_1 text not null default '',
  custom_label_2 text not null default '',
  custom_label_3 text not null default '',
  custom_label_4 text not null default '',
  fb_product_category text not null default '',
  gtin text not null default '',
  mpn text not null default '',
  is_active boolean not null default true,
  product_sort_order integer not null default 0,
  variant_sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.trxapps_products (
  id, item_group_id, title, description, rich_text_description, brand, product_type,
  google_product_category, availability, condition, size, color, price, sale_price,
  link, image_link, additional_image_link, quantity_to_sell_on_facebook,
  is_active, product_sort_order, variant_sort_order, created_at, updated_at
)
select
  v.id, p.id, p.title, p.description, coalesce(p.rich_text_description, ''),
  p.brand, p.product_type, coalesce(p.google_product_category, ''),
  p.availability, p.condition, v.size, v.color, v.price, v.sale_price,
  coalesce(p.link, ''), v.image_link, v.additional_image_link,
  v.quantity_to_sell_on_facebook, p.is_active, p.sort_order, v.sort_order,
  v.created_at, v.updated_at
from public.trxapps_products_legacy_v1 p
join public.trxapps_product_variants_legacy_v1 v on v.product_id = p.id;

drop table public.trxapps_product_variants_legacy_v1;
drop table public.trxapps_products_legacy_v1;

create index idx_trxapps_products_group_active_order
  on public.trxapps_products (item_group_id, is_active, product_sort_order, variant_sort_order);
create index idx_trxapps_products_type_active_order
  on public.trxapps_products (product_type, product_sort_order, variant_sort_order)
  where is_active = true;

drop trigger if exists trg_trxapps_products_updated_at on public.trxapps_products;
create trigger trg_trxapps_products_updated_at
  before update on public.trxapps_products
  for each row execute function public.trxapps_set_updated_at();

alter table public.trxapps_products enable row level security;
revoke all on table public.trxapps_products from anon, authenticated;
grant all on table public.trxapps_products to service_role;
