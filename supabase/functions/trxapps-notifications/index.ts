import { getAuthenticatedCustomer } from '../_shared/auth.ts';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import { asTrimmedString } from '../_shared/validation.ts';

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const supabase = getServiceSupabaseClient();
  const auth = await getAuthenticatedCustomer(supabase, req);
  if (!auth) {
    return jsonResponse({ success: false, error: 'Unauthorized' }, 401, corsHeaders);
  }

  try {
    if (req.method === 'GET') {
      const { data: notifications, error } = await supabase
        .from('trxapps_notifications')
        .select('id, order_id, title, body, kind, target_page, target_hash, is_read, created_at')
        .eq('customer_id', auth.customer.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        console.error('trxapps-notifications fetch error:', error);
        return jsonResponse(
          { success: false, error: 'Unable to load notifications' },
          500,
          corsHeaders
        );
      }

      const items = notifications ?? [];
      const unreadCount = items.filter((n) => !n.is_read).length;

      return jsonResponse(
        {
          success: true,
          unread_count: unreadCount,
          notifications: items,
        },
        200,
        corsHeaders
      );
    }

    if (req.method !== 'POST' && req.method !== 'PATCH') {
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, corsHeaders);
    }

    const action = asTrimmedString(body.action, 32).toLowerCase();

    if (action === 'mark_all_read') {
      await supabase
        .from('trxapps_notifications')
        .update({ is_read: true })
        .eq('customer_id', auth.customer.id)
        .eq('is_read', false);

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    if (action === 'mark_read') {
      const notificationId = asTrimmedString(body.notification_id, 64);
      if (!notificationId) {
        return jsonResponse(
          { success: false, error: 'notification_id is required' },
          400,
          corsHeaders
        );
      }

      await supabase
        .from('trxapps_notifications')
        .update({ is_read: true })
        .eq('id', notificationId)
        .eq('customer_id', auth.customer.id);

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    return jsonResponse({ success: false, error: 'Unknown action' }, 400, corsHeaders);
  } catch (err) {
    console.error('trxapps-notifications error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
