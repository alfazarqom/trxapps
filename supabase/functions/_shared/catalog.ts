export interface CatalogVariant {
  id: string;
  size: string;
  color: string;
  price: number;
  sale_price: number | null;
  quantity_to_sell_on_facebook: number;
}

export interface CatalogProduct {
  id: string;
  title: string;
  availability: string;
  variants: CatalogVariant[];
}

export interface VerifiedLineItem {
  product_id: string;
  title: string;
  variant_id: string;
  color: string;
  size: string;
  unit_price: number;
  quantity: number;
}

function getTrustedCatalogUrl(): string {
  const override = (Deno.env.get('TRX_PRODUCTS_URL') ?? '').trim();
  const baseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '');
  const candidate = override || (baseUrl ? `${baseUrl}/functions/v1/trx-products` : '');

  if (!candidate) {
    throw new Error('Missing SUPABASE_URL or TRX_PRODUCTS_URL');
  }

  const parsed = new URL(candidate);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid catalog URL protocol');
  }

  parsed.searchParams.set('limit', '100');
  return parsed.toString();
}

function isProductInStock(availability: string): boolean {
  const normalized = availability.trim().toLowerCase();
  return !normalized || normalized.includes('in stock') || normalized === 'available';
}

function getEffectiveCatalogPrice(variant: CatalogVariant): number {
  return variant.sale_price !== null && variant.sale_price > 0
    ? Math.round(Number(variant.sale_price) * 100) / 100
    : Math.round(Number(variant.price) * 100) / 100;
}

export async function fetchAuthoritativeCatalog(): Promise<Map<string, CatalogProduct>> {
  const url = getTrustedCatalogUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Catalog lookup failed (${response.status})`);
    }

    const payload = (await response.json()) as {
      success?: boolean;
      data?: Array<Record<string, unknown>>;
    };

    if (!payload?.success || !Array.isArray(payload.data)) {
      throw new Error('Unexpected catalog payload');
    }

    const map = new Map<string, CatalogProduct>();
    for (const raw of payload.data) {
      if (typeof raw?.id !== 'string' || typeof raw?.title !== 'string') continue;
      const variantsRaw = Array.isArray(raw.variants) ? raw.variants : [];
      const variants: CatalogVariant[] = [];

      for (const v of variantsRaw) {
        if (!v || typeof v !== 'object') continue;
        const vr = v as Record<string, unknown>;
        if (typeof vr.id !== 'string') continue;
        variants.push({
          id: vr.id,
          size: typeof vr.size === 'string' ? vr.size : '',
          color: typeof vr.color === 'string' ? vr.color : '',
          price: Number(vr.price ?? 0),
          sale_price:
            vr.sale_price === null || vr.sale_price === undefined || vr.sale_price === ''
              ? null
              : Number(vr.sale_price),
          quantity_to_sell_on_facebook: Math.max(0, Math.floor(Number(vr.quantity_to_sell_on_facebook ?? 0))),
        });
      }

      map.set(raw.id, {
        id: raw.id,
        title: raw.title,
        availability: typeof raw.availability === 'string' ? raw.availability : 'in stock',
        variants,
      });
    }

    return map;
  } finally {
    clearTimeout(timeout);
  }
}

export function verifyItemsAgainstCatalog(
  incomingItems: Array<{
    product_id: string;
    title: string;
    variant_id: string;
    color: string;
    size: string;
    unit_price: number;
    quantity: number;
  }>,
  catalog: Map<string, CatalogProduct>
): { ok: true; items: VerifiedLineItem[]; subtotal: number } | { ok: false; error: string; status: number } {
  // Aggregate requested quantities per product+variant to catch split-line stock bypasses
  const qtyByKey = new Map<string, number>();
  const verified: VerifiedLineItem[] = [];
  let subtotal = 0;

  for (const item of incomingItems) {
    const product = catalog.get(item.product_id);
    if (!product) {
      return { ok: false, error: `Product not found in catalogue: ${item.product_id}`, status: 400 };
    }

    if (!isProductInStock(product.availability)) {
      return { ok: false, error: `${product.title} is currently out of stock`, status: 409 };
    }

    const variant = item.variant_id
      ? product.variants.find((v) => v.id === item.variant_id)
      : product.variants[0];

    if (!variant) {
      return { ok: false, error: `Selected variant is unavailable for ${product.title}`, status: 400 };
    }

    const key = `${product.id}::${variant.id}`;
    const totalRequested = (qtyByKey.get(key) ?? 0) + item.quantity;
    qtyByKey.set(key, totalRequested);

    if (totalRequested > variant.quantity_to_sell_on_facebook) {
      return {
        ok: false,
        error: `Insufficient stock for ${product.title} (${variant.color || variant.size || 'Standard'})`,
        status: 409,
      };
    }

    const authoritativePrice = getEffectiveCatalogPrice(variant);
    if (!Number.isFinite(authoritativePrice) || authoritativePrice <= 0) {
      return { ok: false, error: `Invalid catalogue price for ${product.title}`, status: 422 };
    }

    subtotal += authoritativePrice * item.quantity;
    verified.push({
      product_id: product.id,
      title: product.title,
      variant_id: variant.id,
      color: variant.color || item.color,
      size: variant.size || item.size,
      unit_price: authoritativePrice,
      quantity: item.quantity,
    });
  }

  return {
    ok: true,
    items: verified,
    subtotal: Math.round(subtotal * 100) / 100,
  };
}
