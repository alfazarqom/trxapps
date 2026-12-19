// Standalone Supabase Edge Function: trxapps-auto-reject-expired-orders
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// --- SUPABASE HELPERS ---
function getServiceSupabaseClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

// --- CORS HELPERS ---
const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

function getCorsHeaders(req: Request): Record<string, string> {
  const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowlist = configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS;
  const origin = req.headers.get('origin') ?? '';
  const matchedOrigin = origin && allowlist.includes(origin) ? origin : allowlist[0];

  return {
    'Access-Control-Allow-Origin': matchedOrigin,
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-session-token, x-order-token, x-chat-token, idempotency-key',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

// --- CRYPTO HELPERS ---
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** Constant-time byte comparison to prevent timing side-channels. */
function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/** Constant-time UTF-8 string comparison. */
function timingSafeEqualString(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  return timingSafeEqualBytes(aBytes, bBytes);
}

function toBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Verifies Meta X-Hub-Signature-256 header against raw request body bytes.
 * Header format: "sha256=<64-char-hex-hmac>"
 */
async function verifyMetaWebhookSignature(
  rawBody: Uint8Array,
  signatureHeader: string | null,
  appSecret: string
): Promise<boolean> {
  if (!signatureHeader || !appSecret) return false;
  const prefix = 'sha256=';
  if (!signatureHeader.startsWith(prefix)) return false;

  const providedBytes = hexToBytes(signatureHeader.slice(prefix.length).trim());
  if (!providedBytes) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    toBufferSource(encoder.encode(appSecret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, toBufferSource(rawBody)));
  return timingSafeEqualBytes(mac, providedBytes);
}

/** Generates a URL-safe cryptographically random token. */
function generateSecureToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Computes lowercase hex SHA-256 digest of a UTF-8 string. */
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toBufferSource(encoder.encode(input)));
  return bytesToHex(new Uint8Array(digest));
}

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_HASH = 'SHA-256';
const PBKDF2_KEY_BITS = 256;

/**
 * Hashes a password with Web Crypto PBKDF2-SHA256 and a random 16-byte salt.
 * Stored format: pbkdf2-sha256$<iterations>$<saltHex>$<hashHex>
 */
async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toBufferSource(encoder.encode(password)),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toBufferSource(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: PBKDF2_HASH,
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  );

  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

/** Constant-time password verification against a stored PBKDF2-SHA256 hash. */
async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) return false;

  const salt = hexToBytes(parts[2]);
  const expectedHash = hexToBytes(parts[3]);
  if (!salt || !expectedHash || expectedHash.length !== PBKDF2_KEY_BITS / 8) return false;

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toBufferSource(encoder.encode(password)),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toBufferSource(salt),
      iterations,
      hash: PBKDF2_HASH,
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  );

  return timingSafeEqualBytes(new Uint8Array(bits), expectedHash);
}

/** Generates a readable order ID matching ^TRX-[A-Z0-9-]{4,32}$. */
function generateOrderId(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = new Uint8Array(6);
  crypto.getRandomValues(rand);
  const suffix = Array.from(rand)
    .map((b) => alphabet[b % alphabet.length])
    .join('');
  return `TRX-${y}${m}${d}-${suffix}`;
}

interface FlowEncryptedBody {
  encrypted_flow_data: string;
  encrypted_aes_key: string;
  initial_vector: string;
}

interface FlowDecryptedRequest {
  decryptedBody: Record<string, unknown>;
  aesKeyBytes: Uint8Array;
  initialVectorBuffer: Uint8Array;
}

function pemPkcs8ToBytes(pem: string): Uint8Array {
  const normalized = pem.replace(/\\n/g, '\n');
  const stripped = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  return base64ToBytes(stripped);
}

/**
 * Decrypts incoming Meta WhatsApp Flow endpoint request using:
 *  - RSA-OAEP (SHA-256) to unwrap the 128-bit AES session key
 *  - AES-128-GCM (128-bit / 16-byte tag appended to ciphertext) for payload
 */
async function decryptFlowRequest(
  body: FlowEncryptedBody,
  privateKeyPem: string
): Promise<FlowDecryptedRequest> {
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    toBufferSource(pemPkcs8ToBytes(privateKeyPem)),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['decrypt']
  );

  const encryptedAesKeyBytes = base64ToBytes(body.encrypted_aes_key);
  const aesKeyBuffer = await crypto.subtle.decrypt(
    { name: 'RSA-OAEP' },
    privateKey,
    toBufferSource(encryptedAesKeyBytes)
  );
  const aesKeyBytes = new Uint8Array(aesKeyBuffer);

  const initialVectorBuffer = base64ToBytes(body.initial_vector);
  const flowDataBytes = base64ToBytes(body.encrypted_flow_data);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    toBufferSource(aesKeyBytes),
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  // Web Crypto AES-GCM expects ciphertext || authTag (128-bit tag), matching Meta's format.
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toBufferSource(initialVectorBuffer), tagLength: 128 },
    aesKey,
    toBufferSource(flowDataBytes)
  );

  const decryptedBody = JSON.parse(decoder.decode(decryptedBuffer)) as Record<string, unknown>;
  return { decryptedBody, aesKeyBytes, initialVectorBuffer };
}

/**
 * Encrypts outgoing WhatsApp Flow endpoint response using AES-128-GCM
 * with a bitwise-inverted IV (every byte XORed with 0xFF) per Meta spec.
 */
async function encryptFlowResponse(
  response: Record<string, unknown>,
  aesKeyBytes: Uint8Array,
  initialVectorBuffer: Uint8Array
): Promise<string> {
  const flippedIv = new Uint8Array(initialVectorBuffer.length);
  for (let i = 0; i < initialVectorBuffer.length; i++) {
    flippedIv[i] = initialVectorBuffer[i] ^ 0xff;
  }

  const aesKey = await crypto.subtle.importKey(
    'raw',
    toBufferSource(aesKeyBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toBufferSource(flippedIv), tagLength: 128 },
    aesKey,
    toBufferSource(encoder.encode(JSON.stringify(response)))
  );

  return bytesToBase64(new Uint8Array(encryptedBuffer));
}

// --- WHATSAPP HELPERS ---
interface OrderItemRow {
  product_id: string;
  title: string;
  variant_id?: string;
  color?: string;
  size?: string;
  unit_price: number;
  quantity: number;
}

interface TrxOrderRow {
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

function formatCurrency(amount: number, currency = 'MYR'): string {
  const prefix = currency === 'MYR' ? 'RM' : currency;
  return `${prefix} ${Number(amount).toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatMalaysiaDateTime(iso: string): string {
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

function formatShippingLabel(method: TrxOrderRow['shipping_method']): string {
  switch (method) {
    case 'pickup':
      return 'Apple TRX Store Pickup (Free)';
    case 'dhl':
      return 'DHL Express Standard (2-3 days)';
    case 'poslaju':
      return 'PosLaju Next-Day Priority';
  }
}

function formatPaymentLabel(method: TrxOrderRow['payment_method']): string {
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

function formatItemsSummary(items: OrderItemRow[], maxLength = 700): string {
  const lines = items.map((item) => {
    const variantParts = [item.color, item.size].filter(Boolean).join(' · ');
    const variantSuffix = variantParts ? ` (${variantParts})` : '';
    const lineTotal = formatCurrency(Number(item.unit_price) * Number(item.quantity));
    return `• ${item.title}${variantSuffix} x${item.quantity} — ${lineTotal}`;
  });
  const text = lines.join('\n');
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

function buildOrderFlowData(order: TrxOrderRow): Record<string, string> {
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

async function sendWhatsAppText(toWaId: string, body: string): Promise<{ wamid?: string }> {
  const safeTo = toWaId.replace(/\D/g, '');
  const safeBody = body.length > 4096 ? `${body.slice(0, 4093)}...` : body;
  return await postCloudApiMessage({
    to: safeTo,
    type: 'text',
    text: {
      preview_url: false,
      body: safeBody,
    },
  });
}

/**
 * Sends an interactive WhatsApp Flow message for order confirmation.
 * Follows official Meta Cloud API v23.0 interactive flow schema (flow_message_version = "3").
 */
async function sendWhatsAppOrderFlow(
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

// --- HANDLER ---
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
