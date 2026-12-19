import { getEffectivePrice } from './products';
import type { BagItem, PaymentMethodId, ShippingAddress, ShippingMethodId } from '../types';

export const SUPABASE_URL = 'https://kvqukqlyzhokwmkyntad.supabase.co';
export const SUPABASE_PUBLISHED_KEY = 'sb_publishable_814_KiLbAIS9at8ni-fnlg_SdSlrdfd';

export interface CreateOrderRequest {
  items: BagItem[];
  address: ShippingAddress;
  shippingMethod: ShippingMethodId;
  paymentMethod: PaymentMethodId;
  customerEmail?: string;
}

export interface CreateOrderResult {
  orderId: string;
  pickupCode: string;
  pickupWindow: string;
  status: 'pending' | 'confirmed' | 'rejected';
  subtotal: number;
  shippingCost: number;
  discount: number;
  totalAmount: number;
  currency: string;
  expiresAt: string;
  addressSummary: string;
  whatsappUrl: string;
  savedToSupabase: boolean;
}

/**
 * Fallback wa.me link without exposing the business number on the frontend.
 * The real pre-addressed WhatsApp URL is generated server-side inside the
 * `trxapps-create-order` Edge Function using the `WHATSAPP_BUSINESS_NUMBER` Supabase Secret.
 */
export function buildWhatsAppConfirmationUrl(orderId: string): string {
  const message = encodeURIComponent(`Hi Apple TRX, I would like to confirm my order: ${orderId}`);
  return `https://wa.me/?text=${message}`;
}

export function formatOrderStatusLabel(status: CreateOrderResult['status']):
  | 'Pending Confirmation'
  | 'Confirmed'
  | 'Rejected' {
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Pending Confirmation';
  }
}

/**
 * Calls the Supabase Edge Function `trxapps-create-order` to persist the order
 * into `public.trxapps_orders` with server-computed totals, a 6-hour expiration window,
 * and a `whatsapp_url` built from the `WHATSAPP_BUSINESS_NUMBER` Supabase Secret.
 */
export async function createTrxOrder(
  input: CreateOrderRequest,
  fallbackTotals: { shippingCost: number; discount: number; totalAmount: number; addressSummary: string }
): Promise<CreateOrderResult> {
  const payload = {
    customer_name: input.address.name,
    customer_phone: input.address.phone,
    customer_email: input.customerEmail ?? '',
    shipping_method: input.shippingMethod,
    payment_method: input.paymentMethod,
    shipping_address: input.address,
    items: input.items.map((item) => ({
      product_id: item.product_id,
      title: item.title,
      variant_id: item.variant.id,
      color: item.variant.color,
      size: item.variant.size,
      unit_price: getEffectivePrice(item.variant),
      quantity: item.quantity,
    })),
  };

  const response = await fetch(`${SUPABASE_URL}/functions/v1/trxapps-create-order`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHED_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHED_KEY}`,
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    whatsapp_url?: string;
    order?: {
      order_id: string;
      pickup_code: string;
      pickup_window: string;
      status: 'pending' | 'confirmed' | 'rejected';
      subtotal: number;
      shipping_cost: number;
      discount: number;
      total_amount: number;
      currency: string;
      expires_at: string;
      address_summary: string;
    };
  };

  if (!response.ok || !data.success || !data.order) {
    throw new Error(data.error || `Failed to save order (${response.status})`);
  }

  return {
    orderId: data.order.order_id,
    pickupCode: data.order.pickup_code,
    pickupWindow: data.order.pickup_window,
    status: data.order.status,
    subtotal: Number(data.order.subtotal),
    shippingCost: Number(data.order.shipping_cost),
    discount: Number(data.order.discount),
    totalAmount: Number(data.order.total_amount),
    currency: data.order.currency || 'MYR',
    expiresAt: data.order.expires_at,
    addressSummary: data.order.address_summary || fallbackTotals.addressSummary,
    whatsappUrl: data.whatsapp_url || buildWhatsAppConfirmationUrl(data.order.order_id),
    savedToSupabase: true,
  };
}
