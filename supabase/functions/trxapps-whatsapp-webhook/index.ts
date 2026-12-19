import {
  generateSecureToken,
  timingSafeEqualString,
  verifyMetaWebhookSignature,
} from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import {
  formatCurrency,
  formatMalaysiaDateTime,
  sendWhatsAppOrderFlow,
  sendWhatsAppText,
  type TrxOrderRow,
} from '../_shared/whatsapp.ts';

const ORDER_ID_REGEX = /\bTRX-[A-Z0-9-]{4,32}\b/i;

interface MetaMessage {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    nfm_reply?: {
      response_json?: string;
      body?: string;
      name?: string;
    };
  };
}

interface MetaWebhookBody {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        messages?: MetaMessage[];
      };
    }>;
  }>;
}

async function handleIncomingTextOrderLookup(
  supabase: ReturnType<typeof getServiceSupabaseClient>,
  senderWaId: string,
  wamid: string,
  textBody: string
): Promise<void> {
  const match = textBody.match(ORDER_ID_REGEX);
  if (!match) {
    await sendWhatsAppText(
      senderWaId,
      'Welcome to Apple The Exchange TRX. Please send your Order ID (for example: TRX-20261218-AB12CD) to confirm your order.'
    );
    return;
  }

  const orderId = match[0].toUpperCase();
  const flowToken = generateSecureToken(24);

  // Atomically validate order status, sender ownership, 6-hour expiration, and bind flow_token.
  const { data: bindResult, error: bindError } = await supabase.rpc('trxapps_bind_order_whatsapp_flow', {
    p_order_id: orderId,
    p_wa_id: senderWaId,
    p_flow_token: flowToken,
    p_wamid: wamid,
  });

  if (bindError || !bindResult || typeof bindResult !== 'object') {
    console.error('trxapps_bind_order_whatsapp_flow failed:', bindError);
    await sendWhatsAppText(
      senderWaId,
      'We could not retrieve your order right now. Please try again in a moment.'
    );
    return;
  }

  const res = bindResult as {
    ok?: boolean;
    code?: string;
    order_id?: string;
    pickup_code?: string;
    total_amount?: number;
    currency?: string;
    rejection_reason?: string | null;
    order?: TrxOrderRow;
  };

  if (!res.ok) {
    switch (res.code) {
      case 'ORDER_NOT_FOUND':
        await sendWhatsAppText(
          senderWaId,
          `Order ${orderId} was not found. Please double-check your Order ID and send it again.`
        );
        return;
      case 'SENDER_MISMATCH':
        await sendWhatsAppText(
          senderWaId,
          `Order ${res.order_id ?? orderId} is already linked to another WhatsApp number. Please contact Apple TRX support if you need help.`
        );
        return;
      case 'ALREADY_CONFIRMED':
        await sendWhatsAppText(
          senderWaId,
          `Order ${res.order_id ?? orderId} is already CONFIRMED.\nTotal: ${formatCurrency(Number(res.total_amount ?? 0), res.currency ?? 'MYR')}\nPickup Code: ${res.pickup_code ?? orderId}`
        );
        return;
      case 'ALREADY_REJECTED': {
        const reasonText =
          res.rejection_reason === 'auto_expired_6h'
            ? 'automatically rejected because the 6-hour confirmation window expired'
            : 'rejected';
        await sendWhatsAppText(
          senderWaId,
          `Order ${res.order_id ?? orderId} has been ${reasonText}. Please place a new order in our store if you still wish to purchase.`
        );
        return;
      }
      case 'EXPIRED':
        await sendWhatsAppText(
          senderWaId,
          `Order ${res.order_id ?? orderId} has expired (exceeded 6 hours) and was automatically rejected.`
        );
        return;
      default:
        await sendWhatsAppText(senderWaId, 'Unable to open confirmation flow. Please try again.');
        return;
    }
  }

  if (!res.order) {
    await sendWhatsAppText(senderWaId, 'Unable to open confirmation flow. Please try again.');
    return;
  }

  const sent = await sendWhatsAppOrderFlow(senderWaId, res.order, flowToken);

  await supabase.from('trxapps_order_events').insert({
    order_id: res.order.order_id,
    event_type: 'flow_sent',
    actor: 'whatsapp_webhook',
    payload: { wa_id: senderWaId, inbound_wamid: wamid, outbound_wamid: sent.wamid ?? null },
  });
}

async function handleFlowReply(
  supabase: ReturnType<typeof getServiceSupabaseClient>,
  senderWaId: string,
  wamid: string,
  responseJsonRaw: string
): Promise<void> {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(responseJsonRaw) as Record<string, unknown>;
  } catch {
    console.error('Invalid nfm_reply.response_json');
    return;
  }

  const flowToken = typeof parsed.flow_token === 'string' ? parsed.flow_token.trim() : '';
  const rawDecision = typeof parsed.decision === 'string' ? parsed.decision.trim().toLowerCase() : '';
  const rejectionNote =
    typeof parsed.rejection_note === 'string' ? parsed.rejection_note.trim().slice(0, 240) : null;

  if (!flowToken || (rawDecision !== 'confirm' && rawDecision !== 'reject')) {
    await sendWhatsAppText(
      senderWaId,
      'We could not read your order confirmation choice. Please send your Order ID again.'
    );
    return;
  }

  const { data: rpcResult, error: rpcError } = await supabase.rpc('trxapps_resolve_order', {
    p_flow_token: flowToken,
    p_wa_id: senderWaId,
    p_decision: rawDecision,
    p_reason: rawDecision === 'reject' ? rejectionNote || 'customer_rejected' : null,
    p_wamid: wamid,
  });

  if (rpcError || !rpcResult || typeof rpcResult !== 'object') {
    console.error('trxapps_resolve_order failed:', rpcError);
    await sendWhatsAppText(
      senderWaId,
      'Unable to update your order status right now. Please try again.'
    );
    return;
  }

  const res = rpcResult as {
    ok?: boolean;
    code?: string;
    order_id?: string;
    status?: string;
    total_amount?: number;
    currency?: string;
    pickup_code?: string;
  };

  if (!res.ok) {
    await sendWhatsAppText(
      senderWaId,
      'This confirmation session is invalid or belongs to another WhatsApp account.'
    );
    return;
  }

  if (res.code === 'CONFIRMED') {
    await sendWhatsAppText(
      senderWaId,
      `Order ${res.order_id} is CONFIRMED.\n` +
        `Total: ${formatCurrency(Number(res.total_amount ?? 0), res.currency ?? 'MYR')}\n` +
        `Reference / Pickup Code: ${res.pickup_code ?? res.order_id}\n\n` +
        `Thank you for shopping with Apple The Exchange TRX!`
    );
  } else if (res.code === 'REJECTED') {
    await sendWhatsAppText(
      senderWaId,
      `Order ${res.order_id} has been REJECTED as requested. No further action is needed.`
    );
  } else if (res.code === 'EXPIRED') {
    await sendWhatsAppText(
      senderWaId,
      `Order ${res.order_id} exceeded the 6-hour confirmation limit and was automatically REJECTED.`
    );
  } else if (res.code === 'ALREADY_RESOLVED') {
    await sendWhatsAppText(
      senderWaId,
      `Order ${res.order_id} was already finalized with status: ${(res.status ?? '').toUpperCase()}.`
    );
  }
}

Deno.serve(async (req: Request) => {
  // 1. Meta Webhook Verification Handshake (GET)
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const mode = url.searchParams.get('hub.mode') ?? '';
    const token = url.searchParams.get('hub.verify_token') ?? '';
    const challenge = url.searchParams.get('hub.challenge') ?? '';
    const expectedToken = Deno.env.get('WHATSAPP_VERIFY_TOKEN') ?? '';

    if (mode === 'subscribe' && expectedToken && timingSafeEqualString(token, expectedToken)) {
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    return new Response('Forbidden', { status: 403 });
  }

  // 2. Incoming Webhook Events (POST)
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const appSecret = Deno.env.get('WHATSAPP_APP_SECRET') ?? '';
  if (!appSecret) {
    console.error('Missing WHATSAPP_APP_SECRET');
    return new Response('Server misconfigured', { status: 500 });
  }

  const rawBody = new Uint8Array(await req.arrayBuffer());
  const signature = req.headers.get('x-hub-signature-256');
  const isValidSignature = await verifyMetaWebhookSignature(rawBody, signature, appSecret);

  if (!isValidSignature) {
    return new Response('Invalid signature', { status: 403 });
  }

  let payload: MetaWebhookBody;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBody)) as MetaWebhookBody;
  } catch {
    return new Response('Bad Request', { status: 400 });
  }

  if (payload.object !== 'whatsapp_business_account') {
    return new Response('OK', { status: 200 });
  }

  const supabase = getServiceSupabaseClient();

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      const messages = change.value?.messages ?? [];

      for (const msg of messages) {
        const wamid = typeof msg.id === 'string' ? msg.id : '';
        const senderWaId = typeof msg.from === 'string' ? msg.from.replace(/\D/g, '') : '';
        if (!wamid || !senderWaId) continue;

        const { data: claimState, error: claimErr } = await supabase.rpc('trxapps_claim_webhook_event', {
          p_wamid: wamid,
          p_event_type: msg.interactive?.type ?? msg.type ?? 'unknown',
          p_sender_wa_id: senderWaId,
          p_order_id: msg.text?.body?.match(ORDER_ID_REGEX)?.[0]?.toUpperCase() ?? null,
          p_raw_payload: msg as Record<string, unknown>,
        });

        if (claimErr) {
          console.error('trxapps_claim_webhook_event error:', claimErr);
          continue;
        }

        if (claimState !== 'claimed') {
          continue;
        }

        try {
          if (msg.type === 'text' && msg.text?.body) {
            await handleIncomingTextOrderLookup(supabase, senderWaId, wamid, msg.text.body);
          } else if (
            msg.type === 'interactive' &&
            msg.interactive?.type === 'nfm_reply' &&
            msg.interactive.nfm_reply?.response_json
          ) {
            await handleFlowReply(
              supabase,
              senderWaId,
              wamid,
              msg.interactive.nfm_reply.response_json
            );
          }

          await supabase
            .from('trxapps_whatsapp_webhook_events')
            .update({
              processing_status: 'processed',
              processed_at: new Date().toISOString(),
              error_message: null,
            })
            .eq('wamid', wamid);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error(
            `Failed handling message ${wamid} (${formatMalaysiaDateTime(new Date().toISOString())}):`,
            errMsg
          );
          await supabase
            .from('trxapps_whatsapp_webhook_events')
            .update({
              processing_status: 'failed',
              error_message: errMsg.slice(0, 500),
            })
            .eq('wamid', wamid);
        }
      }
    }
  }

  return new Response('OK', { status: 200 });
});
