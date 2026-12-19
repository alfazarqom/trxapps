import { extractOrderAccessToken, getAuthenticatedCustomer } from '../_shared/auth.ts';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { sha256Hex, timingSafeEqualString } from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import { asPositiveNumber, asTrimmedString } from '../_shared/validation.ts';

const ORDER_PUBLIC_COLUMNS =
  'order_id, pickup_code, pickup_window, status, customer_id, customer_name, customer_phone, shipping_method, payment_method, address_summary, items, subtotal, shipping_cost, discount, promo_code, promo_discount, trade_in_credit_applied, total_amount, currency, expires_at, confirmed_at, rejected_at, rejection_reason, created_at, updated_at, access_token_hash';

function stripInternalOrderFields(row: Record<string, unknown>) {
  const { access_token_hash: _hash, customer_id: _cid, ...safe } = row;
  return safe;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const supabase = getServiceSupabaseClient();

  try {
    // GET: Single order status sync OR authenticated customer order history
    if (req.method === 'GET') {
      const url = new URL(req.url);
      const orderId = asTrimmedString(url.searchParams.get('order_id'), 40).toUpperCase();
      const auth = await getAuthenticatedCustomer(supabase, req);

      if (orderId) {
        const { data: order, error } = await supabase
          .from('trxapps_orders')
          .select(ORDER_PUBLIC_COLUMNS)
          .eq('order_id', orderId)
          .maybeSingle();

        if (error) {
          console.error('trxapps-orders get error:', error);
          return jsonResponse({ success: false, error: 'Unable to fetch order' }, 500, corsHeaders);
        }

        if (!order) {
          return jsonResponse({ success: false, error: 'Order not found' }, 404, corsHeaders);
        }

        // Verify ownership via authenticated session OR constant-time order access token
        const isOwner = Boolean(auth && order.customer_id && order.customer_id === auth.customer.id);
        let hasValidOrderToken = false;

        if (!isOwner && order.access_token_hash) {
          const suppliedToken = extractOrderAccessToken(req, url.searchParams.get('token'));
          if (suppliedToken) {
            const suppliedHash = await sha256Hex(suppliedToken);
            hasValidOrderToken = timingSafeEqualString(suppliedHash, order.access_token_hash);
          }
        }

        if (!isOwner && !hasValidOrderToken) {
          return jsonResponse({ success: false, error: 'Unauthorized' }, 401, corsHeaders);
        }

        const { data: events } = await supabase
          .from('trxapps_order_events')
          .select('event_type, actor, created_at')
          .eq('order_id', order.order_id)
          .order('created_at', { ascending: false })
          .limit(20);

        return jsonResponse(
          {
            success: true,
            order: stripInternalOrderFields(order as unknown as Record<string, unknown>),
            events: events ?? [],
          },
          200,
          corsHeaders
        );
      }

      // Order history requires authenticated session
      if (!auth) {
        return jsonResponse({ success: false, error: 'Unauthorized' }, 401, corsHeaders);
      }

      const rawLimit = Number(url.searchParams.get('limit') ?? 20);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 50) : 20;

      const { data: orders, error } = await supabase
        .from('trxapps_orders')
        .select(ORDER_PUBLIC_COLUMNS)
        .eq('customer_id', auth.customer.id)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.error('trxapps-orders list error:', error);
        return jsonResponse({ success: false, error: 'Unable to fetch orders' }, 500, corsHeaders);
      }

      return jsonResponse(
        {
          success: true,
          orders: (orders ?? []).map((row) =>
            stripInternalOrderFields(row as unknown as Record<string, unknown>)
          ),
        },
        200,
        corsHeaders
      );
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

    const action = asTrimmedString(body.action, 40).toLowerCase();

    // Read-only promo code preview (safe for checkout before placing order)
    if (action === 'preview_promo') {
      const promoCode = asTrimmedString(body.promo_code, 32).toUpperCase();
      const subtotal = asPositiveNumber(body.subtotal);
      if (!promoCode || subtotal === null) {
        return jsonResponse(
          { success: false, error: 'Valid promo_code and subtotal are required' },
          400,
          corsHeaders
        );
      }

      const { data, error } = await supabase.rpc('trxapps_preview_promo_code', {
        p_code: promoCode,
        p_subtotal: subtotal,
      });

      if (error) {
        console.error('trxapps_preview_promo_code error:', error);
        return jsonResponse({ success: false, error: 'Unable to validate promo code' }, 500, corsHeaders);
      }

      return jsonResponse({ success: true, ...(data as Record<string, unknown>) }, 200, corsHeaders);
    }

    // Authenticated customer self-cancellation for pending orders
    if (action === 'cancel') {
      const auth = await getAuthenticatedCustomer(supabase, req);
      if (!auth) {
        return jsonResponse({ success: false, error: 'Unauthorized' }, 401, corsHeaders);
      }

      const orderId = asTrimmedString(body.order_id, 40).toUpperCase();
      const reason = asTrimmedString(body.reason, 240) || 'customer_cancelled';

      if (!orderId) {
        return jsonResponse({ success: false, error: 'order_id is required' }, 400, corsHeaders);
      }

      const { data, error } = await supabase.rpc('trxapps_cancel_order', {
        p_order_id: orderId,
        p_customer_id: auth.customer.id,
        p_reason: reason,
      });

      if (error || !data || typeof data !== 'object') {
        console.error('trxapps_cancel_order error:', error);
        return jsonResponse({ success: false, error: 'Unable to cancel order' }, 500, corsHeaders);
      }

      const res = data as { ok?: boolean; code?: string };
      if (!res.ok) {
        const status =
          res.code === 'ORDER_NOT_FOUND' ? 404 : res.code === 'FORBIDDEN' ? 403 : 409;
        return jsonResponse({ success: false, error: res.code ?? 'Cannot cancel order' }, status, corsHeaders);
      }

      return jsonResponse({ success: true, order: data }, 200, corsHeaders);
    }

    return jsonResponse({ success: false, error: 'Unknown action' }, 400, corsHeaders);
  } catch (err) {
    console.error('trxapps-orders error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
