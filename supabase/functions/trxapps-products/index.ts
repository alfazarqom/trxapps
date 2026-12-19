// Standalone Supabase Edge Function: trxapps-products
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// --- SUPABASE HELPERS ---
function getServiceSupabaseClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

// --- CORS HELPERS ---
const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

function getCorsHeaders(req: Request): Record<string, string> {
  const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowlist = configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get('origin') ?? '';
  const matchedOrigin = origin && allowlist.includes(origin) ? origin : allowlist[0];

  return {
    'Access-Control-Allow-Origin': matchedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

// --- TYPES ---
interface VariantRow {
  id: string;
  size: string;
  color: string;
  price: number | string;
  sale_price: number | string | null;
  image_link: string;
  additional_image_link: unknown;
  quantity_to_sell_on_facebook: number | string;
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
  trxapps_product_variants?: VariantRow[] | null;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function mapProductRow(row: ProductRow) {
  const rawVariants = Array.isArray(row.trxapps_product_variants)
    ? [...row.trxapps_product_variants].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    : [];

  return {
    id: row.id,
    link: row.link ?? null,
    brand: row.brand ?? '',
    title: row.title,
    variants: rawVariants.map((v) => ({
      id: v.id,
      size: v.size ?? '',
      color: v.color ?? '',
      price: Number(v.price ?? 0),
      sale_price:
        v.sale_price === null || v.sale_price === undefined ? null : Number(v.sale_price),
      image_link: v.image_link ?? '',
      additional_image_link: toStringArray(v.additional_image_link),
      quantity_to_sell_on_facebook: Math.max(0, Math.floor(Number(v.quantity_to_sell_on_facebook ?? 0))),
    })),
    condition: row.condition ?? 'new',
    description: row.description ?? '',
    availability: row.availability ?? 'in stock',
    product_type: row.product_type ?? '',
    rich_text_description: row.rich_text_description ?? null,
    google_product_category: row.google_product_category ?? null,
  };
}

// --- HANDLER ---
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'GET') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
  }

  try {
    const url = new URL(req.url);
    const idParam = (url.searchParams.get('id') ?? '').trim().slice(0, 120);
    const productType = (url.searchParams.get('product_type') ?? '').trim().slice(0, 80);
    const search = (url.searchParams.get('search') ?? '').trim().slice(0, 120);

    const rawLimit = Number(url.searchParams.get('limit') ?? 100);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 100;

    const rawOffset = Number(url.searchParams.get('offset') ?? 0);
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.floor(rawOffset), 0) : 0;

    const supabase = getServiceSupabaseClient();

    let query = supabase
      .from('trxapps_products')
      .select(
        'id, link, brand, title, condition, description, availability, product_type, rich_text_description, google_product_category, trxapps_product_variants(id, size, color, price, sale_price, image_link, additional_image_link, quantity_to_sell_on_facebook, sort_order)'
      )
      .eq('is_active', true);

    if (idParam) {
      query = query.eq('id', idParam);
    }

    if (productType && productType.toLowerCase() !== 'all') {
      query = query.ilike('product_type', productType);
    }

    if (search) {
      // Escape PostgREST special pattern characters safely
      const escaped = search.replace(/[%_,()]/g, ' ').trim();
      if (escaped) {
        query = query.or(`title.ilike.%${escaped}%,description.ilike.%${escaped}%`);
      }
    }

    const { data, error } = await query
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('trxapps-products query error:', error);
      return jsonResponse({ success: false, error: 'Unable to load products' }, 500, corsHeaders);
    }

    const products = ((data ?? []) as unknown as ProductRow[])
      .map(mapProductRow)
      .filter((p) => p.variants.length > 0);

    return jsonResponse(
      {
        success: true,
        data: products,
      },
      200,
      corsHeaders
    );
  } catch (err) {
    console.error('trxapps-products error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
