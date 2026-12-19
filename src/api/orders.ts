import {
  callEdgeFunction,
  getOrderAccessToken,
  setOrderAccessToken,
} from './client';
import { getEffectivePrice } from './products';
import type {
  BagItem,
  OrderRecord,
  PaymentMethodId,
  ShippingAddress,
  ShippingMethodId,
} from '../types';

export { SUPABASE_PUBLISHED_KEY, SUPABASE_URL } from './supabase';

export interface CreateOrderRequest {
  items: BagItem[];
  address: ShippingAddress;
  shippingMethod: ShippingMethodId;
  paymentMethod: PaymentMethodId;
  customerEmail?: string;
  promoCode?: string;
  applyTradeInCredit?: boolean;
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

interface BackendOrderItem {
  product_id?: string;
  title?: string;
  variant_id?: string;
  color?: string;
  size?: string;
  unit_price?: number | string;
  quantity?: number | string;
}

interface BackendOrderRow {
  order_id: string;
  pickup_code: string;
  pickup_window: string;
  status: 'pending' | 'confirmed' | 'rejected';
  shipping_method: ShippingMethodId;
  payment_method: PaymentMethodId;
  address_summary?: string;
  items?: BackendOrderItem[];
  subtotal?: number | string;
  shipping_cost?: number | string;
  discount?: number | string;
  total_amount?: number | string;
  currency?: string;
  expires_at?: string;
  created_at?: string;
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

function formatCreatedAtLabel(iso?: string): string {
  if (!iso) return 'Recent';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  try {
    return new Intl.DateTimeFormat('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return iso;
  }
}

function mapBackendOrderItem(item: BackendOrderItem, idx: number): BagItem {
  const unitPrice = Number(item.unit_price ?? 0);
  return {
    product_id: item.product_id || `item-${idx}`,
    title: item.title || 'Apple Product',
    quantity: Math.max(1, Math.floor(Number(item.quantity ?? 1))),
    variant: {
      id: item.variant_id || `var-${idx}`,
      color: item.color || '',
      size: item.size || '',
      price: Number.isFinite(unitPrice) ? unitPrice : 0,
      sale_price: null,
      image_link: '',
      additional_image_link: [],
      quantity_to_sell_on_facebook: 1,
    },
  };
}

export function mapBackendOrderToRecord(row: BackendOrderRow): OrderRecord {
  const items = Array.isArray(row.items) ? row.items.map(mapBackendOrderItem) : [];
  return {
    orderNumber: row.order_id,
    pickupCode: row.pickup_code || row.order_id,
    pickupWindow: row.pickup_window || 'Same-Day Pickup',
    items,
    shippingMethod: row.shipping_method || 'pickup',
    paymentMethod: row.payment_method || 'card',
    shippingCost: Number(row.shipping_cost ?? 0),
    discount: Number(row.discount ?? 0),
    totalPaid: Number(row.total_amount ?? 0),
    status: formatOrderStatusLabel(row.status),
    createdAt: formatCreatedAtLabel(row.created_at),
    addressSummary: row.address_summary || '',
    expiresAt: row.expires_at,
    whatsappUrl: buildWhatsAppConfirmationUrl(row.order_id),
    savedToSupabase: true,
  };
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
    promo_code: input.promoCode?.trim() || undefined,
    apply_trade_in_credit: Boolean(input.applyTradeInCredit),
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

  const data = await callEdgeFunction<{
    success?: boolean;
    error?: string;
    whatsapp_url?: string;
    access_token?: string;
    order?: BackendOrderRow;
  }>('trxapps-create-order', {
    method: 'POST',
    body: payload,
  });

  if (!data.success || !data.order) {
    throw new Error(data.error || 'Failed to save order');
  }

  if (data.access_token) {
    setOrderAccessToken(data.order.order_id, data.access_token);
  }

  return {
    orderId: data.order.order_id,
    pickupCode: data.order.pickup_code,
    pickupWindow: data.order.pickup_window,
    status: data.order.status,
    subtotal: Number(data.order.subtotal ?? 0),
    shippingCost: Number(data.order.shipping_cost ?? 0),
    discount: Number(data.order.discount ?? 0),
    totalAmount: Number(data.order.total_amount ?? 0),
    currency: data.order.currency || 'MYR',
    expiresAt: data.order.expires_at ?? '',
    addressSummary: data.order.address_summary || fallbackTotals.addressSummary,
    whatsappUrl: data.whatsapp_url || buildWhatsAppConfirmationUrl(data.order.order_id),
    savedToSupabase: true,
  };
}

export async function fetchOrderHistory(limit = 20): Promise<OrderRecord[]> {
  const data = await callEdgeFunction<{
    success?: boolean;
    orders?: BackendOrderRow[];
  }>('trxapps-orders', {
    method: 'GET',
    query: { limit },
  });

  if (!data.success || !Array.isArray(data.orders)) return [];
  return data.orders.map(mapBackendOrderToRecord);
}

export async function fetchOrderStatus(orderId: string): Promise<OrderRecord | null> {
  const cleanId = orderId.trim().replace(/^#/, '').toUpperCase();
  if (!cleanId) return null;

  const data = await callEdgeFunction<{
    success?: boolean;
    order?: BackendOrderRow;
  }>('trxapps-orders', {
    method: 'GET',
    query: { order_id: cleanId },
    orderToken: getOrderAccessToken(cleanId),
  });

  if (!data.success || !data.order) return null;
  return mapBackendOrderToRecord(data.order);
}

export async function previewPromoCode(
  promoCode: string,
  subtotal: number
): Promise<{ valid: boolean; discountAmount: number; code?: string }> {
  const data = await callEdgeFunction<{
    success?: boolean;
    valid?: boolean;
    discount_amount?: number;
    code?: string;
  }>('trxapps-orders', {
    method: 'POST',
    body: {
      action: 'preview_promo',
      promo_code: promoCode,
      subtotal,
    },
  });

  return {
    valid: Boolean(data.valid),
    discountAmount: Number(data.discount_amount ?? 0),
    code: data.code,
  };
}

export async function cancelTrxOrder(orderId: string, reason = 'customer_cancelled'): Promise<boolean> {
  const data = await callEdgeFunction<{ success?: boolean }>('trxapps-orders', {
    method: 'POST',
    body: {
      action: 'cancel',
      order_id: orderId.trim().replace(/^#/, '').toUpperCase(),
      reason,
    },
  });
  return Boolean(data.success);
}
