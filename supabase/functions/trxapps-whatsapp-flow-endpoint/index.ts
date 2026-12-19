// Standalone Supabase Edge Function: trxapps-whatsapp-flow-endpoint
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

function nonEmptyFlowText(value: string | null | undefined, fallback: string, maxLength = 700): string {
  const cleaned = (value ?? '').trim();
  const text = cleaned.length > 0 ? cleaned : fallback;
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

function buildOrderFlowData(order: TrxOrderRow): Record<string, string> {
  return {
    order_id: nonEmptyFlowText(order.order_id, 'TRX-ORDER', 40),
    customer_name: nonEmptyFlowText(order.customer_name, 'Customer', 120),
    items_summary: nonEmptyFlowText(formatItemsSummary(order.items), 'Order items', 700),
    fulfillment_label: nonEmptyFlowText(formatShippingLabel(order.shipping_method), 'Apple TRX Store Pickup', 120),
    payment_label: nonEmptyFlowText(formatPaymentLabel(order.payment_method), 'Payment', 80),
    address_summary: nonEmptyFlowText(order.address_summary, 'Apple The Exchange TRX · Level G', 300),
    total_display: nonEmptyFlowText(formatCurrency(order.total_amount, order.currency), 'RM 0.00', 40),
    expires_at_display: nonEmptyFlowText(formatMalaysiaDateTime(order.expires_at), '6 hours from order', 60),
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
/**
 * Encrypted endpoint for WhatsApp Flows using `flow_action: "data_exchange"`.
 * Conforms to official Meta WhatsApp Flows Endpoint specification:
 *  - Verifies X-Hub-Signature-256 HMAC-SHA256 on raw body (HTTP 432 on failure)
 *  - Decrypts via RSA-OAEP (SHA-256) + AES-128-GCM and returns HTTP 421 on decryption failure
 *  - Returns HTTP 427 when flow_token is missing or invalid so the client disables the CTA
 *  - Encrypts responses with bitwise-inverted IV and returns text/plain base64
 */
Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const privateKeyPem = Deno.env.get('WHATSAPP_FLOW_PRIVATE_KEY') ?? '';
  if (!privateKeyPem) {
    console.error('Missing WHATSAPP_FLOW_PRIVATE_KEY');
    return new Response('Endpoint not configured', { status: 500 });
  }

  const appSecret = Deno.env.get('WHATSAPP_APP_SECRET') ?? '';
  if (!appSecret) {
    console.error('Missing WHATSAPP_APP_SECRET');
    return new Response('Endpoint not configured', { status: 500 });
  }

  const rawBody = new Uint8Array(await req.arrayBuffer());
  const signature = req.headers.get('x-hub-signature-256');
  const isValidSignature = await verifyMetaWebhookSignature(rawBody, signature, appSecret);
  if (!isValidSignature) {
    return new Response('Invalid signature', { status: 432 });
  }

  let encryptedBody: FlowEncryptedBody;
  try {
    encryptedBody = JSON.parse(decoder.decode(rawBody)) as FlowEncryptedBody;
    if (
      !encryptedBody.encrypted_flow_data ||
      !encryptedBody.encrypted_aes_key ||
      !encryptedBody.initial_vector
    ) {
      return new Response('Invalid encrypted payload', { status: 400 });
    }
  } catch {
    return new Response('Invalid JSON body', { status: 400 });
  }

  let decrypted: Awaited<ReturnType<typeof decryptFlowRequest>>;
  try {
    decrypted = await decryptFlowRequest(encryptedBody, privateKeyPem);
  } catch (err) {
    console.error('WhatsApp Flow decryption failure:', err);
    return new Response('Decryption failure', { status: 421 });
  }

  const { decryptedBody, aesKeyBytes, initialVectorBuffer } = decrypted;
  const action = typeof decryptedBody.action === 'string' ? decryptedBody.action : '';
  const flowToken =
    typeof decryptedBody.flow_token === 'string' ? decryptedBody.flow_token.trim() : '';
  const data =
    decryptedBody.data && typeof decryptedBody.data === 'object'
      ? (decryptedBody.data as Record<string, unknown>)
      : {};

  let responsePayload: Record<string, unknown>;

  try {
    if (action === 'ping') {
      responsePayload = { data: { status: 'active' } };
    } else if (action === 'INIT' || action === 'BACK') {
      if (!flowToken) {
        return new Response('Invalid flow token', { status: 427 });
      }
      const supabase = getServiceSupabaseClient();
      const { data: order } = await supabase
        .from('trxapps_orders')
        .select(
          'order_id, pickup_code, pickup_window, status, customer_name, customer_phone, customer_wa_id, shipping_method, payment_method, address_summary, items, subtotal, shipping_cost, discount, total_amount, currency, flow_token, expires_at, rejection_reason'
        )
        .eq('flow_token', flowToken)
        .maybeSingle<TrxOrderRow>();

      if (!order) {
        return new Response('Invalid flow token', { status: 427 });
      }

      if (
        order.status !== 'pending' ||
        new Date(order.expires_at).getTime() <= Date.now()
      ) {
        responsePayload = {
          screen: 'STATUS_SCREEN',
          data: {
            title: 'Order Unavailable',
            message: `Order ${order.order_id} is no longer pending (status: ${order.status}).`,
          },
        };
      } else {
        responsePayload = {
          screen: 'ORDER_CONFIRMATION',
          data: buildOrderFlowData(order),
        };
      }
    } else if (action === 'data_exchange') {
      const decision =
        typeof data.decision === 'string' ? data.decision.trim().toLowerCase() : '';
      const note =
        typeof data.rejection_note === 'string' ? data.rejection_note.trim().slice(0, 240) : null;

      if (!flowToken) {
        return new Response('Invalid flow token', { status: 427 });
      } else if (decision !== 'confirm' && decision !== 'reject') {
        responsePayload = {
          screen: 'STATUS_SCREEN',
          data: {
            title: 'Invalid Selection',
            message: 'Please resend your Order ID on WhatsApp and choose Confirm or Reject Order.',
          },
        };
      } else {
        const supabase = getServiceSupabaseClient();
        const { data: rpcResult, error: rpcError } = await supabase.rpc('trxapps_resolve_order', {
          p_flow_token: flowToken,
          p_wa_id: null,
          p_decision: decision,
          p_reason: decision === 'reject' ? note || 'customer_rejected' : null,
          p_wamid: null,
        });

        if (rpcError || !rpcResult || typeof rpcResult !== 'object') {
          console.error('trxapps_resolve_order failed in flow endpoint:', rpcError);
          responsePayload = {
            screen: 'STATUS_SCREEN',
            data: {
              title: 'Update Failed',
              message: 'We could not update your order right now. Please try again shortly.',
            },
          };
        } else {
          const res = rpcResult as {
            ok?: boolean;
            code?: string;
            order_id?: string;
            status?: string;
          };

          if (!res.ok) {
            if (res.code === 'ORDER_NOT_FOUND') {
              return new Response('Invalid flow token', { status: 427 });
            }
            responsePayload = {
              screen: 'STATUS_SCREEN',
              data: {
                title: 'Order Unavailable',
                message: 'This confirmation session is invalid or has already expired.',
              },
            };
          } else if (res.code === 'EXPIRED') {
            responsePayload = {
              screen: 'STATUS_SCREEN',
              data: {
                title: 'Order Expired',
                message: `Order ${res.order_id ?? ''} exceeded the 6-hour confirmation limit and was automatically rejected.`,
              },
            };
          } else if (res.code === 'ALREADY_RESOLVED') {
            responsePayload = {
              screen: 'STATUS_SCREEN',
              data: {
                title: 'Already Processed',
                message: `Order ${res.order_id ?? ''} was already finalized (${(res.status ?? '').toUpperCase()}).`,
              },
            };
          } else {
            responsePayload = {
              screen: 'SUCCESS',
              data: {
                extension_message_response: {
                  params: {
                    flow_token: flowToken,
                    order_id: res.order_id ?? '',
                    decision,
                    status: res.status ?? (decision === 'confirm' ? 'confirmed' : 'rejected'),
                  },
                },
              },
            };
          }
        }
      }
    } else {
      responsePayload = { data: { status: 'active' } };
    }
  } catch (err) {
    console.error('trxapps-whatsapp-flow-endpoint handler error:', err);
    responsePayload = {
      screen: 'STATUS_SCREEN',
      data: {
        title: 'Temporary Error',
        message: 'Unable to process your order right now. Please try again shortly.',
      },
    };
  }

  const encryptedResponse = await encryptFlowResponse(
    responsePayload,
    aesKeyBytes,
    initialVectorBuffer
  );

  return new Response(encryptedResponse, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
});
