// Standalone Supabase Edge Function: trxapps-create-order
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { getPublicCorsHeaders } from '../_shared/public-cors.mjs';

// --- SUPABASE HELPERS ---
function getServiceSupabaseClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
  const secretKey = secretKeys.default;

  if (!supabaseUrl || !secretKey) {
    throw new Error('Missing SUPABASE_URL or default SUPABASE_SECRET_KEYS entry');
  }

  return createClient(supabaseUrl, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

// --- CORS HELPERS ---
function getCorsHeaders(): Record<string, string> {
  return getPublicCorsHeaders('POST, OPTIONS');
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

// --- CATALOG HELPERS ---
interface CatalogVariant {
  id: string;
  size: string;
  color: string;
  price: number;
  sale_price: number | null;
  quantity_to_sell_on_facebook: number;
}

interface CatalogProduct {
  id: string;
  title: string;
  availability: string;
  variants: CatalogVariant[];
}

interface VerifiedLineItem {
  product_id: string;
  title: string;
  variant_id: string;
  color: string;
  size: string;
  unit_price: number;
  quantity: number;
}

function getTrustedCatalogUrl(): string {
  const override = (Deno.env.get('TRX_PRODUCTS_URL') ?? '').trim();
  const baseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '');
  const candidate = override || (baseUrl ? `${baseUrl}/functions/v1/trxapps-products` : '');

  if (!candidate) {
    throw new Error('Missing SUPABASE_URL or TRX_PRODUCTS_URL');
  }

  const parsed = new URL(candidate);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid catalog URL protocol');
  }

  parsed.searchParams.set('limit', '100');
  return parsed.toString();
}

function isProductInStock(availability: string): boolean {
  const normalized = availability.trim().toLowerCase();
  return !normalized || normalized.includes('in stock') || normalized === 'available';
}

function getEffectiveCatalogPrice(variant: CatalogVariant): number {
  return variant.sale_price !== null && variant.sale_price > 0
    ? Math.round(Number(variant.sale_price) * 100) / 100
    : Math.round(Number(variant.price) * 100) / 100;
}

async function fetchAuthoritativeCatalog(): Promise<Map<string, CatalogProduct>> {
  const baseUrl = getTrustedCatalogUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const publishableKeys = JSON.parse(
      Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}'
    ) as Record<string, string>;
    const publishableKey = publishableKeys.default;
    if (!publishableKey) {
      throw new Error('Missing default SUPABASE_PUBLISHABLE_KEYS entry');
    }

    const map = new Map<string, CatalogProduct>();
    let offset = 0;

    while (true) {
      const pageUrl = new URL(baseUrl);
      pageUrl.searchParams.set('limit', '100');
      pageUrl.searchParams.set('offset', String(offset));

      const response = await fetch(pageUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json', apikey: publishableKey },
        signal: controller.signal,
      });

      if (!response.ok) throw new Error(\`Catalog lookup failed (\${response.status})\`);

      const payload = (await response.json()) as {
        success?: boolean;
        data?: Array<Record<string, unknown>>;
      };
      if (!payload?.success || !Array.isArray(payload.data)) {
        throw new Error('Unexpected catalog payload');
      }

      for (const raw of payload.data) {
        const productId = typeof raw.item_group_id === 'string' ? raw.item_group_id : '';
        const variantId = typeof raw.id === 'string' ? raw.id : '';
        const title = typeof raw.title === 'string' ? raw.title : '';
        if (!productId || !variantId || !title) continue;

        let product = map.get(productId);
        if (!product) {
          product = {
            id: productId,
            title,
            availability: typeof raw.availability === 'string' ? raw.availability : 'in stock',
            variants: [],
          };
          map.set(productId, product);
        }

        product.variants.push({
          id: variantId,
          size: typeof raw.size === 'string' ? raw.size : '',
          color: typeof raw.color === 'string' ? raw.color : '',
          price: Number(raw.price ?? 0),
          sale_price:
            raw.sale_price === null || raw.sale_price === undefined || raw.sale_price === ''
              ? null
              : Number(raw.sale_price),
          quantity_to_sell_on_facebook: Math.max(
            0,
            Math.floor(Number(raw.quantity_to_sell_on_facebook ?? 0))
          ),
        });
      }

      if (payload.data.length < 100) break;
      offset += payload.data.length;
    }

    return map;
  } finally {
    clearTimeout(timeout);
  }
}

function verifyItemsAgainstCatalog(
  incomingItems: Array<{
    product_id: string;
    title: string;
    variant_id: string;
    color: string;
    size: string;
    unit_price: number;
    quantity: number;
  }>,
  catalog: Map<string, CatalogProduct>
): { ok: true; items: VerifiedLineItem[]; subtotal: number } | { ok: false; error: string; status: number } {
  // Aggregate requested quantities per product+variant to catch split-line stock bypasses
  const qtyByKey = new Map<string, number>();
  const verified: VerifiedLineItem[] = [];
  let subtotal = 0;

  for (const item of incomingItems) {
    const product = catalog.get(item.product_id);
    if (!product) {
      return { ok: false, error: `Product not found in catalogue: ${item.product_id}`, status: 400 };
    }

    if (!isProductInStock(product.availability)) {
      return { ok: false, error: `${product.title} is currently out of stock`, status: 409 };
    }

    const variant = item.variant_id
      ? product.variants.find((v) => v.id === item.variant_id)
      : product.variants[0];

    if (!variant) {
      return { ok: false, error: `Selected variant is unavailable for ${product.title}`, status: 400 };
    }

    const key = `${product.id}::${variant.id}`;
    const totalRequested = (qtyByKey.get(key) ?? 0) + item.quantity;
    qtyByKey.set(key, totalRequested);

    if (totalRequested > variant.quantity_to_sell_on_facebook) {
      return {
        ok: false,
        error: `Insufficient stock for ${product.title} (${variant.color || variant.size || 'Standard'})`,
        status: 409,
      };
    }

    const authoritativePrice = getEffectiveCatalogPrice(variant);
    if (!Number.isFinite(authoritativePrice) || authoritativePrice <= 0) {
      return { ok: false, error: `Invalid catalogue price for ${product.title}`, status: 422 };
    }

    subtotal += authoritativePrice * item.quantity;
    verified.push({
      product_id: product.id,
      title: product.title,
      variant_id: variant.id,
      color: variant.color || item.color,
      size: variant.size || item.size,
      unit_price: authoritativePrice,
      quantity: item.quantity,
    });
  }

  return {
    ok: true,
    items: verified,
    subtotal: Math.round(subtotal * 100) / 100,
  };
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
type ShippingMethod = 'pickup' | 'dhl' | 'poslaju';
type PaymentMethod = 'bank' | 'ewallet' | 'card' | 'cod';

const VALID_SHIPPING = new Set<ShippingMethod>(['pickup', 'dhl', 'poslaju']);
const VALID_PAYMENTS = new Set<PaymentMethod>(['bank', 'ewallet', 'card', 'cod']);

interface IncomingItem {
  product_id?: unknown;
  title?: unknown;
  variant_id?: unknown;
  color?: unknown;
  size?: unknown;
  unit_price?: unknown;
  quantity?: unknown;
}

function buildWhatsAppOrderUrl(orderId: string): string {
  const configured = (Deno.env.get('WHATSAPP_BUSINESS_NUMBER') ?? '').replace(/\D/g, '');
  const message = encodeURIComponent(`Hi Apple TRX, I would like to confirm my order: ${orderId}`);
  return configured ? `https://wa.me/${configured}?text=${message}` : `https://wa.me/?text=${message}`;
}

function mapRpcError(code: string, extra: Record<string, unknown> = {}): {
  status: number;
  error: string;
} {
  switch (code) {
    case 'PROMO_NOT_FOUND':
      return { status: 400, error: 'Promo code is invalid or inactive' };
    case 'PROMO_EXPIRED':
      return { status: 400, error: 'Promo code has expired or is not yet active' };
    case 'PROMO_LIMIT_REACHED':
      return { status: 409, error: 'Promo code usage limit has been reached' };
    case 'PROMO_MIN_SUBTOTAL':
      return {
        status: 400,
        error: `Promo code requires a minimum subtotal of RM ${extra.min_subtotal ?? 0}`,
      };
    case 'INVALID_SHIPPING_METHOD':
      return { status: 400, error: 'Invalid shipping_method' };
    case 'INVALID_PAYMENT_METHOD':
      return { status: 400, error: 'Invalid payment_method' };
    case 'INVALID_ITEMS':
      return { status: 400, error: 'Invalid order items or subtotal' };
    default:
      return { status: 400, error: 'Unable to process order request' };
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders();

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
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

  const shippingMethod = asTrimmedString(body.shipping_method, 20) as ShippingMethod;
  if (!VALID_SHIPPING.has(shippingMethod)) {
    return jsonResponse({ success: false, error: 'Invalid shipping_method' }, 400, corsHeaders);
  }

  const paymentMethod = asTrimmedString(body.payment_method, 20) as PaymentMethod;
  if (!VALID_PAYMENTS.has(paymentMethod)) {
    return jsonResponse({ success: false, error: 'Invalid payment_method' }, 400, corsHeaders);
  }

  const rawItems = Array.isArray(body.items) ? (body.items as IncomingItem[]) : [];
  if (rawItems.length === 0 || rawItems.length > 50) {
    return jsonResponse(
      { success: false, error: 'Order must contain 1 to 50 items' },
      400,
      corsHeaders
    );
  }

  const parsedItems: Array<{
    product_id: string;
    title: string;
    variant_id: string;
    color: string;
    size: string;
    unit_price: number;
    quantity: number;
  }> = [];

  for (const item of rawItems) {
    const productId = asTrimmedString(item.product_id, 120);
    const title = asTrimmedString(item.title, 200);
    const quantity = asPositiveInt(item.quantity, 1, 99);
    const fallbackPrice = asPositiveNumber(item.unit_price) ?? 0;

    if (!productId || !title || quantity === null) {
      return jsonResponse({ success: false, error: 'Invalid line item in order' }, 400, corsHeaders);
    }

    parsedItems.push({
      product_id: productId,
      title,
      variant_id: asTrimmedString(item.variant_id, 120),
      color: asTrimmedString(item.color, 80),
      size: asTrimmedString(item.size, 80),
      unit_price: fallbackPrice,
      quantity,
    });
  }

  const rawAddr =
    body.shipping_address && typeof body.shipping_address === 'object'
      ? (body.shipping_address as Record<string, unknown>)
      : {};

  const customerName = asTrimmedString(body.customer_name || rawAddr.name, 120);
  const customerPhone = normalizePhoneE164(asTrimmedString(body.customer_phone || rawAddr.phone, 40));
  const customerEmail = asTrimmedString(body.customer_email, 160);

  if (!customerName || !customerPhone) {
    return jsonResponse(
      { success: false, error: 'Valid customer_name and customer_phone are required' },
      400,
      corsHeaders
    );
  }

  if (!isValidEmail(customerEmail)) {
    return jsonResponse({ success: false, error: 'Invalid customer_email' }, 400, corsHeaders);
  }

  const shippingAddress = sanitizeAddress(rawAddr, customerName, customerPhone);
  if (shippingMethod !== 'pickup' && !shippingAddress.street) {
    return jsonResponse(
      { success: false, error: 'Street address is required for courier delivery' },
      400,
      corsHeaders
    );
  }

  // Authoritative server-side catalog verification (blocks client price tampering & overselling)
  let verifiedItems = parsedItems;
  let subtotal = 0;
  const allowUnverified = Deno.env.get('ALLOW_UNVERIFIED_PRICING') === 'true';

  try {
    const catalog = await fetchAuthoritativeCatalog();
    const check = verifyItemsAgainstCatalog(parsedItems, catalog);
    if (!check.ok) {
      return jsonResponse({ success: false, error: check.error }, check.status, corsHeaders);
    }
    verifiedItems = check.items;
    subtotal = check.subtotal;
  } catch (catalogErr) {
    console.error('Catalog verification error:', catalogErr);
    if (!allowUnverified) {
      return jsonResponse(
        { success: false, error: 'Unable to verify product pricing and stock right now' },
        503,
        corsHeaders
      );
    }
    // Explicit local-dev-only fallback when ALLOW_UNVERIFIED_PRICING=true
    for (const item of parsedItems) {
      if (item.unit_price <= 0) {
        return jsonResponse({ success: false, error: 'Invalid line item unit_price' }, 400, corsHeaders);
      }
      subtotal += item.unit_price * item.quantity;
    }
    subtotal = Math.round(subtotal * 100) / 100;
  }

  const idempotencyKey = asTrimmedString(
    req.headers.get('idempotency-key') || body.idempotency_key,
    120
  );
  const promoCode = asTrimmedString(body.promo_code, 32).toUpperCase();
  const applyTradeInCredit = Boolean(body.apply_trade_in_credit);

  try {
    const supabase = getServiceSupabaseClient();
    const auth = await getAuthenticatedCustomer(supabase, req);

    const orderId = generateOrderId();
    const pickupCode = `TRX-${orderId.slice(-6)}`;
    const accessToken = generateSecureToken(24);
    const accessTokenHash = await sha256Hex(accessToken);

    const { data: rpcResult, error: rpcError } = await supabase.rpc('trxapps_create_order_atomic', {
      p_order: {
        order_id: orderId,
        pickup_code: pickupCode,
        customer_id: auth?.customer.id ?? null,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail || auth?.customer.email || null,
        shipping_method: shippingMethod,
        payment_method: paymentMethod,
        shipping_address: shippingAddress,
        address_summary: formatAddressSummary(shippingAddress),
        items: verifiedItems,
        subtotal,
        promo_code: promoCode || null,
        apply_trade_in_credit: applyTradeInCredit && Boolean(auth),
        access_token_hash: accessTokenHash,
        idempotency_key: idempotencyKey || null,
      },
    });

    if (rpcError || !rpcResult || typeof rpcResult !== 'object') {
      console.error('trxapps_create_order_atomic failed:', rpcError);
      return jsonResponse({ success: false, error: 'Unable to save order' }, 500, corsHeaders);
    }

    const res = rpcResult as {
      ok?: boolean;
      code?: string;
      already_existed?: boolean;
      min_subtotal?: number;
      order?: Record<string, unknown> & { order_id?: string };
    };

    if (!res.ok || !res.order?.order_id) {
      const mapped = mapRpcError(res.code ?? '', { min_subtotal: res.min_subtotal });
      return jsonResponse({ success: false, error: mapped.error, code: res.code }, mapped.status, corsHeaders);
    }

    return jsonResponse(
      {
        success: true,
        already_existed: Boolean(res.already_existed),
        order: res.order,
        // Returned once on initial creation so guest buyers can safely check status later
        ...(res.already_existed ? {} : { access_token: accessToken }),
        whatsapp_url: buildWhatsAppOrderUrl(res.order.order_id),
      },
      res.already_existed ? 200 : 201,
      corsHeaders
    );
  } catch (err) {
    console.error('trxapps-create-order error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
