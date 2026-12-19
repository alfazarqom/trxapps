import { getAuthenticatedCustomer } from '../_shared/auth.ts';
import {
  fetchAuthoritativeCatalog,
  verifyItemsAgainstCatalog,
} from '../_shared/catalog.ts';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { generateOrderId, generateSecureToken, sha256Hex } from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import {
  asPositiveInt,
  asPositiveNumber,
  asTrimmedString,
  formatAddressSummary,
  isValidEmail,
  normalizePhoneE164,
  sanitizeAddress,
} from '../_shared/validation.ts';

type ShippingMethod = 'pickup' | 'dhl' | 'poslaju';
type PaymentMethod = 'bank' | 'ewallet' | 'card' | 'cod';

const VALID_SHIPPING = new Set<ShippingMethod>(['pickup', 'dhl', 'poslaju']);
const VALID_PAYMENTS = new Set<PaymentMethod>(['bank', 'ewallet', 'card', 'cod']);

interface IncomingItem {
  product_id?: unknown;
  title?: unknown;
  variant_id?: unknown;
  color?: unknown;
  size?: unknown;
  unit_price?: unknown;
  quantity?: unknown;
}

function buildWhatsAppOrderUrl(orderId: string): string {
  const configured = (Deno.env.get('WHATSAPP_BUSINESS_NUMBER') ?? '').replace(/\D/g, '');
  const message = encodeURIComponent(`Hi Apple TRX, I would like to confirm my order: ${orderId}`);
  return configured ? `https://wa.me/${configured}?text=${message}` : `https://wa.me/?text=${message}`;
}

function mapRpcError(code: string, extra: Record<string, unknown> = {}): {
  status: number;
  error: string;
} {
  switch (code) {
    case 'PROMO_NOT_FOUND':
      return { status: 400, error: 'Promo code is invalid or inactive' };
    case 'PROMO_EXPIRED':
      return { status: 400, error: 'Promo code has expired or is not yet active' };
    case 'PROMO_LIMIT_REACHED':
      return { status: 409, error: 'Promo code usage limit has been reached' };
    case 'PROMO_MIN_SUBTOTAL':
      return {
        status: 400,
        error: `Promo code requires a minimum subtotal of RM ${extra.min_subtotal ?? 0}`,
      };
    case 'INVALID_SHIPPING_METHOD':
      return { status: 400, error: 'Invalid shipping_method' };
    case 'INVALID_PAYMENT_METHOD':
      return { status: 400, error: 'Invalid payment_method' };
    case 'INVALID_ITEMS':
      return { status: 400, error: 'Invalid order items or subtotal' };
    default:
      return { status: 400, error: 'Unable to process order request' };
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, corsHeaders);
  }

  const shippingMethod = asTrimmedString(body.shipping_method, 20) as ShippingMethod;
  if (!VALID_SHIPPING.has(shippingMethod)) {
    return jsonResponse({ success: false, error: 'Invalid shipping_method' }, 400, corsHeaders);
  }

  const paymentMethod = asTrimmedString(body.payment_method, 20) as PaymentMethod;
  if (!VALID_PAYMENTS.has(paymentMethod)) {
    return jsonResponse({ success: false, error: 'Invalid payment_method' }, 400, corsHeaders);
  }

  const rawItems = Array.isArray(body.items) ? (body.items as IncomingItem[]) : [];
  if (rawItems.length === 0 || rawItems.length > 50) {
    return jsonResponse(
      { success: false, error: 'Order must contain 1 to 50 items' },
      400,
      corsHeaders
    );
  }

  const parsedItems: Array<{
    product_id: string;
    title: string;
    variant_id: string;
    color: string;
    size: string;
    unit_price: number;
    quantity: number;
  }> = [];

  for (const item of rawItems) {
    const productId = asTrimmedString(item.product_id, 120);
    const title = asTrimmedString(item.title, 200);
    const quantity = asPositiveInt(item.quantity, 1, 99);
    const fallbackPrice = asPositiveNumber(item.unit_price) ?? 0;

    if (!productId || !title || quantity === null) {
      return jsonResponse({ success: false, error: 'Invalid line item in order' }, 400, corsHeaders);
    }

    parsedItems.push({
      product_id: productId,
      title,
      variant_id: asTrimmedString(item.variant_id, 120),
      color: asTrimmedString(item.color, 80),
      size: asTrimmedString(item.size, 80),
      unit_price: fallbackPrice,
      quantity,
    });
  }

  const rawAddr =
    body.shipping_address && typeof body.shipping_address === 'object'
      ? (body.shipping_address as Record<string, unknown>)
      : {};

  const customerName = asTrimmedString(body.customer_name || rawAddr.name, 120);
  const customerPhone = normalizePhoneE164(asTrimmedString(body.customer_phone || rawAddr.phone, 40));
  const customerEmail = asTrimmedString(body.customer_email, 160);

  if (!customerName || !customerPhone) {
    return jsonResponse(
      { success: false, error: 'Valid customer_name and customer_phone are required' },
      400,
      corsHeaders
    );
  }

  if (!isValidEmail(customerEmail)) {
    return jsonResponse({ success: false, error: 'Invalid customer_email' }, 400, corsHeaders);
  }

  const shippingAddress = sanitizeAddress(rawAddr, customerName, customerPhone);
  if (shippingMethod !== 'pickup' && !shippingAddress.street) {
    return jsonResponse(
      { success: false, error: 'Street address is required for courier delivery' },
      400,
      corsHeaders
    );
  }

  // Authoritative server-side catalog verification (blocks client price tampering & overselling)
  let verifiedItems = parsedItems;
  let subtotal = 0;
  const allowUnverified = Deno.env.get('ALLOW_UNVERIFIED_PRICING') === 'true';

  try {
    const catalog = await fetchAuthoritativeCatalog();
    const check = verifyItemsAgainstCatalog(parsedItems, catalog);
    if (!check.ok) {
      return jsonResponse({ success: false, error: check.error }, check.status, corsHeaders);
    }
    verifiedItems = check.items;
    subtotal = check.subtotal;
  } catch (catalogErr) {
    console.error('Catalog verification error:', catalogErr);
    if (!allowUnverified) {
      return jsonResponse(
        { success: false, error: 'Unable to verify product pricing and stock right now' },
        503,
        corsHeaders
      );
    }
    // Explicit local-dev-only fallback when ALLOW_UNVERIFIED_PRICING=true
    for (const item of parsedItems) {
      if (item.unit_price <= 0) {
        return jsonResponse({ success: false, error: 'Invalid line item unit_price' }, 400, corsHeaders);
      }
      subtotal += item.unit_price * item.quantity;
    }
    subtotal = Math.round(subtotal * 100) / 100;
  }

  const idempotencyKey = asTrimmedString(
    req.headers.get('idempotency-key') || body.idempotency_key,
    120
  );
  const promoCode = asTrimmedString(body.promo_code, 32).toUpperCase();
  const applyTradeInCredit = Boolean(body.apply_trade_in_credit);

  try {
    const supabase = getServiceSupabaseClient();
    const auth = await getAuthenticatedCustomer(supabase, req);

    const orderId = generateOrderId();
    const pickupCode = `TRX-${orderId.slice(-6)}`;
    const accessToken = generateSecureToken(24);
    const accessTokenHash = await sha256Hex(accessToken);

    const { data: rpcResult, error: rpcError } = await supabase.rpc('trxapps_create_order_atomic', {
      p_order: {
        order_id: orderId,
        pickup_code: pickupCode,
        customer_id: auth?.customer.id ?? null,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail || auth?.customer.email || null,
        shipping_method: shippingMethod,
        payment_method: paymentMethod,
        shipping_address: shippingAddress,
        address_summary: formatAddressSummary(shippingAddress),
        items: verifiedItems,
        subtotal,
        promo_code: promoCode || null,
        apply_trade_in_credit: applyTradeInCredit && Boolean(auth),
        access_token_hash: accessTokenHash,
        idempotency_key: idempotencyKey || null,
      },
    });

    if (rpcError || !rpcResult || typeof rpcResult !== 'object') {
      console.error('trxapps_create_order_atomic failed:', rpcError);
      return jsonResponse({ success: false, error: 'Unable to save order' }, 500, corsHeaders);
    }

    const res = rpcResult as {
      ok?: boolean;
      code?: string;
      already_existed?: boolean;
      min_subtotal?: number;
      order?: Record<string, unknown> & { order_id?: string };
    };

    if (!res.ok || !res.order?.order_id) {
      const mapped = mapRpcError(res.code ?? '', { min_subtotal: res.min_subtotal });
      return jsonResponse({ success: false, error: mapped.error, code: res.code }, mapped.status, corsHeaders);
    }

    return jsonResponse(
      {
        success: true,
        already_existed: Boolean(res.already_existed),
        order: res.order,
        // Returned once on initial creation so guest buyers can safely check status later
        ...(res.already_existed ? {} : { access_token: accessToken }),
        whatsapp_url: buildWhatsAppOrderUrl(res.order.order_id),
      },
      res.already_existed ? 200 : 201,
      corsHeaders
    );
  } catch (err) {
    console.error('trxapps-create-order error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
