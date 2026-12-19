export interface OrderItemRow {
  product_id: string;
  title: string;
  variant_id?: string;
  color?: string;
  size?: string;
  unit_price: number;
  quantity: number;
}

export interface TrxOrderRow {
  order_id: string;
  pickup_code: string;
  pickup_window: string;
  status: 'pending' | 'confirmed' | 'rejected';
  customer_name: string;
  customer_phone: string;
  customer_wa_id: string | null;
  shipping_method: 'pickup' | 'dhl' | 'poslaju';
  payment_method: 'bank' | 'ewallet' | 'card' | 'cod';
  address_summary: string;
  items: OrderItemRow[];
  subtotal: number;
  shipping_cost: number;
  discount: number;
  total_amount: number;
  currency: string;
  flow_token: string | null;
  expires_at: string;
  rejection_reason: string | null;
}

function getWhatsAppConfig() {
  const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') ?? '';
  const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '';
  const graphVersion = Deno.env.get('WHATSAPP_GRAPH_VERSION') ?? 'v23.0';
  if (!accessToken || !phoneNumberId) {
    throw new Error('Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID');
  }
  return { accessToken, phoneNumberId, graphVersion };
}

export function formatCurrency(amount: number, currency = 'MYR'): string {
  const prefix = currency === 'MYR' ? 'RM' : currency;
  return `${prefix} ${Number(amount).toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatMalaysiaDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso)) + ' MYT';
  } catch {
    return iso;
  }
}

export function formatShippingLabel(method: TrxOrderRow['shipping_method']): string {
  switch (method) {
    case 'pickup':
      return 'Apple TRX Store Pickup (Free)';
    case 'dhl':
      return 'DHL Express Standard (2-3 days)';
    case 'poslaju':
      return 'PosLaju Next-Day Priority';
  }
}

export function formatPaymentLabel(method: TrxOrderRow['payment_method']): string {
  switch (method) {
    case 'bank':
      return 'Bank Transfer / FPX';
    case 'ewallet':
      return 'E-Wallet';
    case 'card':
      return 'Credit / Debit Card';
    case 'cod':
      return 'Cash on Delivery';
  }
}

export function formatItemsSummary(items: OrderItemRow[], maxLength = 700): string {
  const lines = items.map((item) => {
    const variantParts = [item.color, item.size].filter(Boolean).join(' · ');
    const variantSuffix = variantParts ? ` (${variantParts})` : '';
    const lineTotal = formatCurrency(Number(item.unit_price) * Number(item.quantity));
    return `• ${item.title}${variantSuffix} x${item.quantity} — ${lineTotal}`;
  });
  const text = lines.join('\n');
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

export function buildOrderFlowData(order: TrxOrderRow): Record<string, string> {
  return {
    order_id: order.order_id,
    customer_name: order.customer_name,
    items_summary: formatItemsSummary(order.items),
    fulfillment_label: formatShippingLabel(order.shipping_method),
    payment_label: formatPaymentLabel(order.payment_method),
    address_summary: order.address_summary || 'Apple The Exchange TRX · Level G',
    total_display: formatCurrency(order.total_amount, order.currency),
    expires_at_display: formatMalaysiaDateTime(order.expires_at),
  };
}

async function postCloudApiMessage(payload: Record<string, unknown>): Promise<{ wamid?: string }> {
  const { accessToken, phoneNumberId, graphVersion } = getWhatsAppConfig();
  const endpoint = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...payload,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string; code?: number };
  };

  if (!response.ok) {
    throw new Error(
      `WhatsApp Cloud API error (${response.status}): ${data.error?.message ?? 'Unknown error'}`
    );
  }

  return { wamid: data.messages?.[0]?.id };
}

export async function sendWhatsAppText(toWaId: string, body: string): Promise<{ wamid?: string }> {
  return await postCloudApiMessage({
    to: toWaId,
    type: 'text',
    text: {
      preview_url: false,
      body,
    },
  });
}

/**
 * Sends an interactive WhatsApp Flow message for order confirmation.
 * Follows official Meta Cloud API v23.0 interactive flow schema (flow_message_version = "3").
 */
export async function sendWhatsAppOrderFlow(
  toWaId: string,
  order: TrxOrderRow,
  flowToken: string
): Promise<{ wamid?: string }> {
  const flowId = Deno.env.get('WHATSAPP_FLOW_ID') ?? '';
  if (!flowId) {
    throw new Error('Missing WHATSAPP_FLOW_ID environment variable');
  }

  const mode = Deno.env.get('WHATSAPP_FLOW_MODE') === 'draft' ? 'draft' : 'published';
  const flowAction =
    Deno.env.get('WHATSAPP_FLOW_ACTION') === 'data_exchange' ? 'data_exchange' : 'navigate';
  const flowCta = Deno.env.get('WHATSAPP_FLOW_CTA') ?? 'Confirm Order';
  const firstScreen = Deno.env.get('WHATSAPP_FLOW_FIRST_SCREEN') ?? 'ORDER_CONFIRMATION';

  const parameters: Record<string, unknown> = {
    flow_message_version: '3',
    flow_token: flowToken,
    flow_id: flowId,
    flow_cta: flowCta,
    flow_action: flowAction,
    mode,
  };

  if (flowAction === 'navigate') {
    parameters.flow_action_payload = {
      screen: firstScreen,
      data: buildOrderFlowData(order),
    };
  }

  return await postCloudApiMessage({
    to: toWaId,
    type: 'interactive',
    interactive: {
      type: 'flow',
      header: {
        type: 'text',
        text: `Order ${order.order_id}`,
      },
      body: {
        text:
          `Hi ${order.customer_name}, please review and confirm or reject your Apple TRX order (${formatCurrency(order.total_amount, order.currency)}).\n\n` +
          `This order expires automatically on ${formatMalaysiaDateTime(order.expires_at)}.`,
      },
      footer: {
        text: 'Apple The Exchange TRX',
      },
      action: {
        name: 'flow',
        parameters,
      },
    },
  });
}
