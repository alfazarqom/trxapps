// Products Catalog API v2.0
// One flat JSON record per product variant. Product metadata is repeated on each variant row.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { getPublicCorsHeaders } from '../_shared/public-cors.mjs';

function getServiceSupabaseClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
  const secretKey = secretKeys.default;
  if (!supabaseUrl || !secretKey) throw new Error('Missing SUPABASE_URL or default SUPABASE_SECRET_KEYS entry');
  return createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

interface VariantRow {
  id: string;
  size: string;
  color: string;
  price: number | string;
  sale_price: number | string | null;
  image_link: string;
  additional_image_link: unknown;
  quantity_to_sell_on_facebook: number | string;
  created_at: string;
  updated_at: string;
  sort_order: number;
}

interface ProductRow {
  id: string;
  link: string | null;
  brand: string;
  title: string;
  condition: string;
  description: string;
  availability: string;
  product_type: string;
  rich_text_description: string | null;
  google_product_category: string | null;
  created_at: string;
  updated_at: string;
  trxapps_product_variants?: VariantRow[] | null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function money(value: number | string | null): string {
  if (value === null || value === '') return '';
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : '';
}

function normalizeAvailability(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (normalized === 'in stock' || normalized === 'instock') return 'in stock';
  if (normalized === 'out of stock' || normalized === 'outofstock') return 'out of stock';
  return normalized || 'in stock';
}

function mapVariant(product: ProductRow, variant: VariantRow) {
  return {
    id: variant.id,
    item_group_id: product.id,
    title: product.title,
    description: product.description ?? '',
    rich_text_description: product.rich_text_description ?? '',
    brand: product.brand ?? '',
    product_type: product.product_type ?? '',
    google_product_category: product.google_product_category ?? '',
    availability: normalizeAvailability(product.availability ?? ''),
    condition: product.condition ?? 'new',
    size: variant.size ?? '',
    color: variant.color ?? '',
    price: money(variant.price),
    sale_price: money(variant.sale_price),
    sale_price_effective_date: '',
    link: product.link ?? '',
    image_link: variant.image_link ?? '',
    additional_image_link: stringArray(variant.additional_image_link),
    quantity_to_sell_on_facebook: Math.max(0, Math.floor(Number(variant.quantity_to_sell_on_facebook ?? 0))),
    custom_label_0: '',
    custom_label_1: '',
    custom_label_2: '',
    created_at: variant.created_at,
    updated_at: variant.updated_at,
    fb_product_category: '',
    gtin: '',
    mpn: '',
    custom_label_3: '',
    custom_label_4: '',
  };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getPublicCorsHeaders('GET, OPTIONS');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'GET') return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);

  try {
    const url = new URL(req.url);
    const idParam = (url.searchParams.get('id') ?? '').trim().slice(0, 120);
    const groupIdParam = (url.searchParams.get('item_group_id') ?? '').trim().slice(0, 120);
    const productType = (url.searchParams.get('product_type') ?? '').trim().slice(0, 80);
    const search = (url.searchParams.get('search') ?? '').trim().slice(0, 120);
    const rawLimit = Number(url.searchParams.get('limit') ?? 100);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 100;
    const rawOffset = Number(url.searchParams.get('offset') ?? 0);
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.floor(rawOffset), 0) : 0;

    const supabase = getServiceSupabaseClient();
    let query = supabase
      .from('trxapps_products')
      .select(`id, link, brand, title, condition, description, availability, product_type, rich_text_description, google_product_category, created_at, updated_at, trxapps_product_variants${idParam ? '!inner' : ''}(id, size, color, price, sale_price, image_link, additional_image_link, quantity_to_sell_on_facebook, created_at, updated_at, sort_order)`)
      .eq('is_active', true);

    if (groupIdParam) query = query.eq('id', groupIdParam);
    if (idParam) query = query.eq('trxapps_product_variants.id', idParam);
    if (productType && productType.toLowerCase() !== 'all') query = query.ilike('product_type', productType);
    if (search) {
      const escaped = search.replace(/[%_,()]/g, ' ').trim();
      if (escaped) query = query.or(`title.ilike.%${escaped}%,description.ilike.%${escaped}%`);
    }

    const { data, error } = await query
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('trxapps-products query error:', error);
      return jsonResponse({ success: false, error: 'Unable to load products' }, 500, corsHeaders);
    }

    const rows = ((data ?? []) as unknown as ProductRow[])
      .flatMap((product) => (product.trxapps_product_variants ?? [])
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((variant) => mapVariant(product, variant)))
      

    return jsonResponse({ success: true, data: rows }, 200, corsHeaders);
  } catch (err) {
    console.error('trxapps-products error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
