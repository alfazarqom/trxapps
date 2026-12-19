import type { Product, ProductsApiResponse, Variant } from '../types';
import { SUPABASE_PUBLISHED_KEY } from './supabase';

export const TRX_PRODUCTS_ENDPOINT =
  'https://yygxrqgqkyngibusdhhz.supabase.co/functions/v1/trxapps-products';

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? value : null;
  }
  return null;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

/**
 * Safely parse a raw Variant payload into the exact API contract shape
 * without renaming, dropping, or inventing fields.
 */
function sanitizeVariant(raw: unknown): Variant | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  if (!id) return null;

  return {
    id,
    size: asString(r.size),
    color: asString(r.color),
    price: asNumber(r.price, 0),
    sale_price: asNullableNumber(r.sale_price),
    image_link: asString(r.image_link),
    additional_image_link: asStringArray(r.additional_image_link),
    quantity_to_sell_on_facebook: Math.max(0, Math.floor(asNumber(r.quantity_to_sell_on_facebook, 0))),
  };
}

/**
 * Safely parse a raw Product payload into the exact API contract shape
 * without renaming, dropping, or inventing fields.
 */
function sanitizeProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const title = asString(r.title);
  if (!id || !title) return null;

  const variantsRaw = Array.isArray(r.variants) ? r.variants : [];
  const variants = variantsRaw
    .map(sanitizeVariant)
    .filter((v): v is Variant => v !== null);

  return {
    id,
    link: asNullableString(r.link),
    brand: asString(r.brand),
    title,
    variants,
    condition: asString(r.condition),
    description: asString(r.description),
    availability: asString(r.availability),
    product_type: asString(r.product_type),
    rich_text_description: asNullableString(r.rich_text_description),
    google_product_category: asNullableString(r.google_product_category),
  };
}

export async function fetchTrxProducts(signal?: AbortSignal): Promise<Product[]> {
  const url = `${TRX_PRODUCTS_ENDPOINT}?limit=100`;
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json', apikey: SUPABASE_PUBLISHED_KEY },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to load products (${response.status})`);
  }

  const payload = (await response.json()) as Partial<ProductsApiResponse>;
  if (!payload || typeof payload !== 'object' || !payload.success || !Array.isArray(payload.data)) {
    throw new Error('Unexpected API response structure');
  }

  return payload.data
    .map(sanitizeProduct)
    .filter((p): p is Product => p !== null && p.variants.length > 0);
}

/* ---------- Pure Display Helpers (never mutate API objects) ---------- */

export function getEffectivePrice(variant: Variant): number {
  return variant.sale_price !== null && variant.sale_price > 0
    ? variant.sale_price
    : variant.price;
}

export function hasSalePrice(variant: Variant): boolean {
  return variant.sale_price !== null && variant.sale_price > 0 && variant.sale_price < variant.price;
}

export function getDefaultVariant(product: Product): Variant | undefined {
  return product.variants[0];
}

export function getVariantGallery(variant: Variant): string[] {
  const list = [variant.image_link, ...variant.additional_image_link].filter(
    (url) => typeof url === 'string' && url.trim().length > 0
  );
  return Array.from(new Set(list));
}

export function getColorOptions(variants: Variant[]): Array<{ color: string; variant: Variant }> {
  const seen = new Set<string>();
  const result: Array<{ color: string; variant: Variant }> = [];
  for (const variant of variants) {
    const label = variant.color.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ color: label, variant });
  }
  return result;
}

export function getSizeOptions(variants: Variant[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const variant of variants) {
    const label = variant.size.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }
  return result;
}

export function findVariantBySelection(
  variants: Variant[],
  color: string,
  size: string
): Variant | undefined {
  const cNorm = color.trim().toLowerCase();
  const sNorm = size.trim().toLowerCase();

  const exact = variants.find(
    (v) =>
      (!cNorm || v.color.trim().toLowerCase() === cNorm) &&
      (!sNorm || v.size.trim().toLowerCase() === sNorm)
  );
  if (exact) return exact;

  if (cNorm) {
    const byColor = variants.find((v) => v.color.trim().toLowerCase() === cNorm);
    if (byColor) return byColor;
  }

  if (sNorm) {
    const bySize = variants.find((v) => v.size.trim().toLowerCase() === sNorm);
    if (bySize) return bySize;
  }

  return variants[0];
}

export function formatVariantSummary(variant: Variant): string {
  const parts = [variant.color.trim(), variant.size.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Standard';
}

export function isProductAvailable(product: Product, variant?: Variant): boolean {
  const avail = product.availability.trim().toLowerCase();
  const productOk = !avail || avail.includes('in stock') || avail === 'available';
  if (!variant) return productOk;
  return productOk && variant.quantity_to_sell_on_facebook > 0;
}

export function formatProductType(productType: string): string {
  const key = productType.trim().toLowerCase();
  switch (key) {
    case 'iphone':
      return 'iPhone';
    case 'mac':
      return 'Mac';
    case 'ipad':
      return 'iPad';
    case 'applewatch':
      return 'Watch';
    case 'music':
      return 'Audio';
    case 'all':
    case '':
      return 'All';
    default:
      return productType
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
}

export function isSafeHttpUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Render rich_text_description safely as plain paragraphs without raw HTML injection.
 */
export function parseSafeRichText(value: string | null): string[] {
  if (!value) return [];
  const stripped = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return stripped
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function isValidStoredBagItem(raw: unknown): raw is {
  product_id: string;
  title: string;
  variant: Variant;
  quantity: number;
} {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.product_id !== 'string' || typeof r.title !== 'string') return false;
  if (typeof r.quantity !== 'number' || r.quantity <= 0) return false;
  return sanitizeVariant(r.variant) !== null;
}
