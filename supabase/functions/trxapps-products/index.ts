// Products Catalog API v2.0
// One flat JSON record per row in public.trxapps_products.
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

interface CatalogRow {
  id: string;
  item_group_id: string;
  title: string;
  description: string | null;
  rich_text_description: string | null;
  brand: string | null;
  product_type: string | null;
  google_product_category: string | null;
  availability: string | null;
  condition: string | null;
  size: string | null;
  color: string | null;
  price: number | string;
  sale_price: number | string | null;
  sale_price_effective_date: string | null;
  link: string | null;
  image_link: string | null;
  additional_image_link: unknown;
  quantity_to_sell_on_facebook: number | string;
  custom_label_0: string | null;
  custom_label_1: string | null;
  custom_label_2: string | null;
  custom_label_3: string | null;
  custom_label_4: string | null;
  fb_product_category: string | null;
  gtin: string | null;
  mpn: string | null;
  created_at: string;
  updated_at: string;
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

function mapCatalogRow(row: CatalogRow) {
  return {
    id: row.id,
    item_group_id: row.item_group_id,
    title: row.title,
    description: row.description ?? '',
    rich_text_description: row.rich_text_description ?? '',
    brand: row.brand ?? '',
    product_type: row.product_type ?? '',
    google_product_category: row.google_product_category ?? '',
    availability: normalizeAvailability(row.availability ?? ''),
    condition: row.condition ?? 'new',
    size: row.size ?? '',
    color: row.color ?? '',
    price: money(row.price),
    sale_price: money(row.sale_price),
    sale_price_effective_date: row.sale_price_effective_date ?? '',
    link: row.link ?? '',
    image_link: row.image_link ?? '',
    additional_image_link: stringArray(row.additional_image_link),
    quantity_to_sell_on_facebook: Math.max(0, Math.floor(Number(row.quantity_to_sell_on_facebook ?? 0))),
    custom_label_0: row.custom_label_0 ?? '',
    custom_label_1: row.custom_label_1 ?? '',
    custom_label_2: row.custom_label_2 ?? '',
    created_at: row.created_at,
    updated_at: row.updated_at,
    fb_product_category: row.fb_product_category ?? '',
    gtin: row.gtin ?? '',
    mpn: row.mpn ?? '',
    custom_label_3: row.custom_label_3 ?? '',
    custom_label_4: row.custom_label_4 ?? '',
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
      .select('id, item_group_id, title, description, rich_text_description, brand, product_type, google_product_category, availability, condition, size, color, price, sale_price, sale_price_effective_date, link, image_link, additional_image_link, quantity_to_sell_on_facebook, custom_label_0, custom_label_1, custom_label_2, custom_label_3, custom_label_4, fb_product_category, gtin, mpn, created_at, updated_at')
      .eq('is_active', true);

    if (idParam) query = query.eq('id', idParam);
    if (groupIdParam) query = query.eq('item_group_id', groupIdParam);
    if (productType && productType.toLowerCase() !== 'all') query = query.ilike('product_type', productType);
    if (search) {
      const escaped = search.replace(/[%_,()]/g, ' ').trim();
      if (escaped) query = query.or(\`title.ilike.%\${escaped}%,description.ilike.%\${escaped}%\`);
    }

    const { data, error } = await query
      .order('product_sort_order', { ascending: true })
      .order('variant_sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('trxapps-products query error:', error);
      return jsonResponse({ success: false, error: 'Unable to load products' }, 500, corsHeaders);
    }

    const rows = ((data ?? []) as unknown as CatalogRow[]).map(mapCatalogRow);
    return jsonResponse({ success: true, data: rows }, 200, corsHeaders);
  } catch (err) {
    console.error('trxapps-products error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
