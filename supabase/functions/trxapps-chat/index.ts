// Standalone Supabase Edge Function: trxapps-chat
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

// --- VALIDATION HELPERS ---
const ALLOWED_COUNTRY_CODES = new Set(['+60', '+65', '+62', '+66']);

function asTrimmedString(value: unknown, maxLen = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function asPositiveNumber(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

function asPositiveInt(value: unknown, min = 1, max = 99): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.floor(num);
  if (intVal < min || intVal > max) return null;
  return intVal;
}

function isValidEmail(email: string): boolean {
  if (!email) return true;
  if (email.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Normalizes a phone number into E.164 format (+digits).
 * Supports Malaysia (+60), Singapore (+65), Indonesia (+62), Thailand (+66).
 */
function normalizePhoneE164(raw: string, preferredCountryCode = '+60'): string {
  const cleaned = raw.trim();
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (!digitsOnly) return '';

  if (cleaned.startsWith('+')) {
    return digitsOnly.length >= 9 && digitsOnly.length <= 15 ? `+${digitsOnly}` : '';
  }

  // Known regional prefixes without '+'
  for (const prefix of ['60', '65', '62', '66']) {
    if (digitsOnly.startsWith(prefix) && digitsOnly.length >= 10 && digitsOnly.length <= 15) {
      return `+${digitsOnly}`;
    }
  }

  const cc = ALLOWED_COUNTRY_CODES.has(preferredCountryCode) ? preferredCountryCode : '+60';
  const ccDigits = cc.slice(1);
  const local = digitsOnly.startsWith('0') ? digitsOnly.slice(1) : digitsOnly;
  const full = `${ccDigits}${local}`;

  if (full.length < 9 || full.length > 15) return '';
  return `+${full}`;
}

function formatPhoneDisplay(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  for (const prefix of ['60', '65', '62', '66']) {
    if (digits.startsWith(prefix)) {
      return `+${prefix} ${digits.slice(prefix.length)}`;
    }
  }
  return phoneE164;
}

interface SanitizedAddress {
  label: 'Home' | 'Office' | 'Other';
  name: string;
  phone: string;
  street: string;
  postcode: string;
  city: string;
  state: string;
  notes: string;
  isDefault: boolean;
}

function sanitizeAddress(
  raw: Record<string, unknown> | null | undefined,
  fallbackName = '',
  fallbackPhone = ''
): SanitizedAddress {
  const obj = raw ?? {};
  const rawLabel = asTrimmedString(obj.label, 20);
  const label: SanitizedAddress['label'] =
    rawLabel === 'Office' || rawLabel === 'Other' ? rawLabel : 'Home';
  const rawPhone = asTrimmedString(obj.phone, 40) || fallbackPhone;
  const normalized = normalizePhoneE164(rawPhone);

  return {
    label,
    name: asTrimmedString(obj.name, 120) || fallbackName,
    phone: normalized || rawPhone,
    street: asTrimmedString(obj.street, 300),
    postcode: asTrimmedString(obj.postcode, 20),
    city: asTrimmedString(obj.city, 80),
    state: asTrimmedString(obj.state, 80) || 'Kuala Lumpur',
    notes: asTrimmedString(obj.notes, 300),
    isDefault: Boolean(obj.isDefault ?? obj.is_default),
  };
}

function formatAddressSummary(addr: SanitizedAddress): string {
  return [
    addr.street,
    `${addr.postcode} ${addr.city}`.trim(),
    addr.state,
    addr.street || addr.city ? 'Malaysia' : '',
  ]
    .filter(Boolean)
    .join(', ');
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

// --- AUTH HELPERS ---
interface SafeCustomerProfile {
  id: string;
  phone_e164: string;
  phone_display: string;
  full_name: string;
  email: string | null;
  member_label: string;
  trade_in_credit: number;
  avatar_url: string;
  created_at: string;
}

const SESSION_TTL_DAYS = 30;

function extractSessionToken(req: Request): string {
  const headerToken = req.headers.get('x-session-token')?.trim() ?? '';
  if (headerToken.length >= 20) return headerToken;
  return '';
}

function extractOrderAccessToken(req: Request, queryToken?: string | null): string {
  const headerToken = req.headers.get('x-order-token')?.trim() ?? '';
  if (headerToken.length >= 20) return headerToken;
  const fromQuery = queryToken?.trim() ?? '';
  if (fromQuery.length >= 20) return fromQuery;
  return '';
}

function toSafeCustomerProfile(row: {
  id: string;
  phone_e164: string;
  phone_display: string;
  full_name: string;
  email: string | null;
  member_label: string;
  trade_in_credit: number | string;
  avatar_url: string;
  created_at: string;
}): SafeCustomerProfile {
  return {
    id: row.id,
    phone_e164: row.phone_e164,
    phone_display: row.phone_display,
    full_name: row.full_name,
    email: row.email,
    member_label: row.member_label,
    trade_in_credit: Number(row.trade_in_credit ?? 0),
    avatar_url: row.avatar_url ?? '',
    created_at: row.created_at,
  };
}

async function issueCustomerSession(
  supabase: SupabaseClient,
  customerId: string,
  req: Request
): Promise<{ token: string; expiresAt: string }> {
  const token = generateSecureToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const userAgent = (req.headers.get('user-agent') ?? '').slice(0, 240) || null;

  const { error } = await supabase.from('trxapps_customer_sessions').insert({
    customer_id: customerId,
    token_hash: tokenHash,
    user_agent: userAgent,
    expires_at: expiresAt,
  });

  if (error) {
    throw new Error(`Unable to create session: ${error.message}`);
  }

  return { token, expiresAt };
}

async function getAuthenticatedCustomer(
  supabase: SupabaseClient,
  req: Request
): Promise<{ customer: SafeCustomerProfile; sessionId: string } | null> {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const { data: session, error } = await supabase
    .from('trxapps_customer_sessions')
    .select(
      'id, expires_at, revoked_at, trxapps_customers(id, phone_e164, phone_display, full_name, email, member_label, trade_in_credit, avatar_url, created_at)'
    )
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle();

  if (error || !session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) return null;

  const rawCustomer = session.trxapps_customers as unknown as
    | Parameters<typeof toSafeCustomerProfile>[0]
    | Array<Parameters<typeof toSafeCustomerProfile>[0]>
    | null;
  const customerRow = Array.isArray(rawCustomer) ? rawCustomer[0] : rawCustomer;
  if (!customerRow) return null;

  // Best-effort heartbeat update
  void supabase
    .from('trxapps_customer_sessions')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', session.id);

  return {
    customer: toSafeCustomerProfile(customerRow),
    sessionId: session.id,
  };
}

// --- HANDLER ---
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
