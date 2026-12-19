import { getAuthenticatedCustomer } from '../_shared/auth.ts';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { generateSecureToken, sha256Hex } from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import { asTrimmedString } from '../_shared/validation.ts';
import { formatCurrency } from '../_shared/whatsapp.ts';

const ORDER_ID_REGEX = /\bTRX-[A-Z0-9-]{4,32}\b/i;

function extractGuestChatToken(req: Request, bodyToken?: unknown): string {
  const fromHeader = (req.headers.get('x-chat-token') ?? '').trim();
  if (fromHeader.length >= 20) return fromHeader;
  const fromBody = asTrimmedString(bodyToken, 128);
  if (fromBody.length >= 20) return fromBody;
  return '';
}

async function resolveOrCreateThread(
  supabase: ReturnType<typeof getServiceSupabaseClient>,
  customerId: string | null,
  guestTokenRaw: string,
  createIfMissing: boolean
): Promise<{ threadId: string; newGuestToken?: string } | null> {
  if (customerId) {
    const { data: existing } = await supabase
      .from('trxapps_chat_threads')
      .select('id')
      .eq('customer_id', customerId)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing) return { threadId: existing.id };
    if (!createIfMissing) return null;

    const { data: created, error } = await supabase
      .from('trxapps_chat_threads')
      .insert({ customer_id: customerId, status: 'open' })
      .select('id')
      .single();

    if (error || !created) throw new Error('Unable to open chat thread');
    return { threadId: created.id };
  }

  if (guestTokenRaw) {
    const tokenHash = await sha256Hex(guestTokenRaw);
    const { data: existing } = await supabase
      .from('trxapps_chat_threads')
      .select('id')
      .eq('guest_token_hash', tokenHash)
      .maybeSingle();

    if (existing) return { threadId: existing.id };
  }

  if (!createIfMissing) return null;

  const newGuestToken = generateSecureToken(24);
  const newTokenHash = await sha256Hex(newGuestToken);
  const { data: created, error } = await supabase
    .from('trxapps_chat_threads')
    .insert({ guest_token_hash: newTokenHash, status: 'open' })
    .select('id')
    .single();

  if (error || !created) throw new Error('Unable to open guest chat thread');
  return { threadId: created.id, newGuestToken };
}

async function buildSpecialistReply(
  supabase: ReturnType<typeof getServiceSupabaseClient>,
  input: string,
  customerId: string | null
): Promise<string> {
  const orderMatch = input.match(ORDER_ID_REGEX);
  if (orderMatch) {
    const orderId = orderMatch[0].toUpperCase();
    if (!customerId) {
      return `To check order ${orderId}, please sign in to your Apple TRX account or open the WhatsApp confirmation link sent at checkout.`;
    }

    const { data: order } = await supabase
      .from('trxapps_orders')
      .select('order_id, status, pickup_code, total_amount, currency, rejection_reason')
      .eq('order_id', orderId)
      .eq('customer_id', customerId)
      .maybeSingle();

    if (!order) {
      return `I could not find order ${orderId} under your signed-in account. Please double-check the Order ID.`;
    }

    if (order.status === 'confirmed') {
      return `Order ${order.order_id} is CONFIRMED (${formatCurrency(Number(order.total_amount), order.currency)}). Show pickup code ${order.pickup_code} at Level G Pickup Counter.`;
    }
    if (order.status === 'rejected') {
      return order.rejection_reason === 'auto_expired_6h'
        ? `Order ${order.order_id} expired after 6 hours and was automatically rejected.`
        : `Order ${order.order_id} has been cancelled/rejected.`;
    }
    return `Order ${order.order_id} is currently Pending Confirmation. Please send your Order ID on WhatsApp to confirm within the 6-hour window.`;
  }

  const { data: settings } = await supabase
    .from('trxapps_store_settings')
    .select('store_hours_label, store_name')
    .eq('id', 1)
    .maybeSingle();

  const hoursLabel = settings?.store_hours_label ?? '10:00 AM - 10:00 PM MYT';
  const q = input.toLowerCase();

  if (q.includes('mac') || q.includes('laptop')) {
    return 'Mac models are ready in stock at Floor 1, The Exchange TRX for 1-hour Express Pickup or next-day delivery.';
  }
  if (q.includes('trade')) {
    return 'Bring your eligible device to Apple The Exchange TRX for an instant assessment and up to RM 3,450 credit toward a new iPhone or Mac.';
  }
  if (q.includes('hour') || q.includes('open') || q.includes('pickup')) {
    return `Apple The Exchange TRX is open daily from ${hoursLabel}. Orders placed before 18:00 qualify for Same-Day Pickup.`;
  }
  if (q.includes('airpods') || q.includes('audio')) {
    return 'AirPods models are available in store with free 1-hour pickup or insured courier delivery.';
  }
  return 'Thanks for reaching out! I have noted your request and can reserve any in-stock item at Apple The Exchange TRX for pickup today.';
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const supabase = getServiceSupabaseClient();

  try {
    const auth = await getAuthenticatedCustomer(supabase, req);
    const customerId = auth?.customer.id ?? null;

    if (req.method === 'GET') {
      const guestToken = extractGuestChatToken(req);
      const thread = await resolveOrCreateThread(supabase, customerId, guestToken, false);

      if (!thread) {
        return jsonResponse({ success: true, messages: [] }, 200, corsHeaders);
      }

      const { data: messages, error } = await supabase
        .from('trxapps_chat_messages')
        .select('id, sender, body, created_at')
        .eq('thread_id', thread.threadId)
        .order('created_at', { ascending: true })
        .limit(100);

      if (error) {
        console.error('trxapps-chat load error:', error);
        return jsonResponse({ success: false, error: 'Unable to load messages' }, 500, corsHeaders);
      }

      return jsonResponse(
        {
          success: true,
          messages: (messages ?? []).map((m) => ({
            id: m.id,
            sender: m.sender,
            text: m.body,
            created_at: m.created_at,
          })),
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

    const messageText = asTrimmedString(body.message ?? body.text, 2000);
    if (!messageText) {
      return jsonResponse({ success: false, error: 'Message text is required' }, 400, corsHeaders);
    }

    const guestToken = extractGuestChatToken(req, body.guest_token);
    const thread = await resolveOrCreateThread(supabase, customerId, guestToken, true);
    if (!thread) {
      return jsonResponse({ success: false, error: 'Unable to initialize chat' }, 500, corsHeaders);
    }

    const replyText = await buildSpecialistReply(supabase, messageText, customerId);

    const { data: insertedCustomer, error: insCustErr } = await supabase
      .from('trxapps_chat_messages')
      .insert({
        thread_id: thread.threadId,
        sender: 'customer',
        body: messageText,
      })
      .select('id, sender, body, created_at')
      .single();

    if (insCustErr || !insertedCustomer) {
      return jsonResponse({ success: false, error: 'Unable to save message' }, 500, corsHeaders);
    }

    const { data: insertedReply } = await supabase
      .from('trxapps_chat_messages')
      .insert({
        thread_id: thread.threadId,
        sender: 'specialist',
        body: replyText,
      })
      .select('id, sender, body, created_at')
      .single();

    await supabase
      .from('trxapps_chat_threads')
      .update({ last_message_at: new Date().toISOString() })
      .eq('id', thread.threadId);

    return jsonResponse(
      {
        success: true,
        ...(thread.newGuestToken ? { guest_token: thread.newGuestToken } : {}),
        customer_message: {
          id: insertedCustomer.id,
          sender: insertedCustomer.sender,
          text: insertedCustomer.body,
          created_at: insertedCustomer.created_at,
        },
        specialist_reply: insertedReply
          ? {
              id: insertedReply.id,
              sender: insertedReply.sender,
              text: insertedReply.body,
              created_at: insertedReply.created_at,
            }
          : null,
      },
      201,
      corsHeaders
    );
  } catch (err) {
    console.error('trxapps-chat error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
