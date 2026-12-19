import { jsonResponse } from '../_shared/cors.ts';
import { timingSafeEqualString } from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import { formatCurrency, sendWhatsAppText } from '../_shared/whatsapp.ts';

interface ExpiredOrderRow {
  order_id: string;
  customer_name: string;
  customer_wa_id: string | null;
  total_amount: number;
  currency: string;
  rejected_at: string;
}

/**
 * Scheduled job endpoint invoked by pg_cron + pg_net (or external scheduler).
 * Protected by x-cron-secret matched against CRON_SECRET using constant-time comparison.
 */
Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  const expectedSecret = Deno.env.get('CRON_SECRET') ?? '';
  const providedSecret = req.headers.get('x-cron-secret') ?? '';

  if (!expectedSecret || !timingSafeEqualString(providedSecret, expectedSecret)) {
    return jsonResponse({ success: false, error: 'Unauthorized' }, 401);
  }

  try {
    const supabase = getServiceSupabaseClient();
    const { data, error } = await supabase.rpc('trxapps_auto_reject_expired_orders');

    if (error) {
      console.error('trxapps_auto_reject_expired_orders RPC failed:', error);
      return jsonResponse({ success: false, error: error.message }, 500);
    }

    const expiredOrders = (Array.isArray(data) ? data : []) as ExpiredOrderRow[];
    let notified = 0;

    // Best-effort WhatsApp notification to customers who started confirmation.
    const hasWaCredentials =
      Boolean(Deno.env.get('WHATSAPP_ACCESS_TOKEN')) &&
      Boolean(Deno.env.get('WHATSAPP_PHONE_NUMBER_ID'));

    if (hasWaCredentials) {
      for (const order of expiredOrders) {
        if (!order.customer_wa_id) continue;
        try {
          await sendWhatsAppText(
            order.customer_wa_id,
            `Hi ${order.customer_name}, order ${order.order_id} (${formatCurrency(order.total_amount, order.currency)}) was automatically REJECTED because it was not confirmed within 6 hours.`
          );
          notified += 1;
        } catch (notifyErr) {
          console.error(`Failed to notify ${order.customer_wa_id} for ${order.order_id}:`, notifyErr);
        }
      }
    }

    return jsonResponse({
      success: true,
      auto_rejected_count: expiredOrders.length,
      notified_count: notified,
      orders: expiredOrders.map((o) => o.order_id),
    });
  } catch (err) {
    console.error('trxapps-auto-reject-expired-orders error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500);
  }
});
