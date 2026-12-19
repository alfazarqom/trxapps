import { getAuthenticatedCustomer } from '../_shared/auth.ts';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import { asTrimmedString } from '../_shared/validation.ts';

const CONDITION_OPTIONS = [
  { id: 'flawless', label: 'Flawless', multiplier: 1.0 },
  { id: 'good', label: 'Good', multiplier: 0.85 },
  { id: 'worn', label: 'Worn', multiplier: 0.65 },
];

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const supabase = getServiceSupabaseClient();

  try {
    // GET: Public trade-in device catalog & condition multipliers
    if (req.method === 'GET') {
      const { data: devices, error } = await supabase
        .from('trxapps_trade_in_devices')
        .select('id, label, category, base_credit_myr')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });

      if (error) {
        console.error('trxapps-trade-in catalog error:', error);
        return jsonResponse({ success: false, error: 'Unable to load trade-in devices' }, 500, corsHeaders);
      }

      return jsonResponse(
        {
          success: true,
          devices: (devices ?? []).map((d) => ({
            id: d.id,
            label: d.label,
            category: d.category,
            base_credit_myr: Number(d.base_credit_myr),
          })),
          conditions: CONDITION_OPTIONS,
        },
        200,
        corsHeaders
      );
    }

    // POST: Server-authoritative trade-in quote calculation (persisted & applied if signed in)
    if (req.method !== 'POST') {
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, corsHeaders);
    }

    const deviceId = asTrimmedString(body.device_id, 40).toLowerCase();
    const condition = asTrimmedString(body.condition, 20).toLowerCase();

    if (!deviceId || !condition) {
      return jsonResponse(
        { success: false, error: 'device_id and condition are required' },
        400,
        corsHeaders
      );
    }

    const auth = await getAuthenticatedCustomer(supabase, req);

    const { data, error } = await supabase.rpc('trxapps_calculate_and_save_trade_in_quote', {
      p_device_id: deviceId,
      p_condition: condition,
      p_customer_id: auth?.customer.id ?? null,
    });

    if (error || !data || typeof data !== 'object') {
      console.error('trxapps_calculate_and_save_trade_in_quote error:', error);
      return jsonResponse({ success: false, error: 'Unable to calculate quote' }, 500, corsHeaders);
    }

    const res = data as { ok?: boolean; code?: string; quote?: Record<string, unknown> };
    if (!res.ok) {
      const status = res.code === 'DEVICE_NOT_FOUND' ? 404 : 400;
      return jsonResponse({ success: false, error: res.code ?? 'Invalid trade-in request' }, status, corsHeaders);
    }

    return jsonResponse(
      {
        success: true,
        applied_to_account: Boolean(auth),
        quote: res.quote,
      },
      200,
      corsHeaders
    );
  } catch (err) {
    console.error('trxapps-trade-in error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
