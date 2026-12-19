// Standalone Supabase Edge Function: trxapps-auth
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
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const supabase = getServiceSupabaseClient();

  try {
    // GET: Return current authenticated profile, addresses, and quick stats
    if (req.method === 'GET') {
      const auth = await getAuthenticatedCustomer(supabase, req);
      if (!auth) {
        return jsonResponse({ success: false, error: 'Unauthorized' }, 401, corsHeaders);
      }

      const [addressesRes, ordersCountRes, unreadRes] = await Promise.all([
        supabase
          .from('trxapps_customer_addresses')
          .select('id, label, name, phone, street, postcode, city, state, notes, is_default, created_at')
          .eq('customer_id', auth.customer.id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('trxapps_orders')
          .select('id', { count: 'exact', head: true })
          .eq('customer_id', auth.customer.id),
        supabase
          .from('trxapps_notifications')
          .select('id', { count: 'exact', head: true })
          .eq('customer_id', auth.customer.id)
          .eq('is_read', false),
      ]);

      return jsonResponse(
        {
          success: true,
          customer: auth.customer,
          addresses: addressesRes.data ?? [],
          stats: {
            orders_count: ordersCountRes.count ?? 0,
            unread_notifications: unreadRes.count ?? 0,
          },
        },
        200,
        corsHeaders
      );
    }

    if (req.method !== 'POST' && req.method !== 'PATCH' && req.method !== 'DELETE') {
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, corsHeaders);
    }

    const action = asTrimmedString(body.action, 40).toLowerCase();

    // 1. PhoneNumberLookup: returns ONLY { exists } without leaking customer PII
    if (action === 'lookup') {
      const countryCode = asTrimmedString(body.country_code, 6) || '+60';
      const phoneE164 = normalizePhoneE164(asTrimmedString(body.phone, 40), countryCode);
      if (!phoneE164) {
        return jsonResponse(
          { success: false, error: 'Please enter a valid phone number' },
          400,
          corsHeaders
        );
      }

      const { data: existing, error } = await supabase
        .from('trxapps_customers')
        .select('id')
        .eq('phone_e164', phoneE164)
        .maybeSingle();

      if (error) {
        console.error('lookup error:', error);
        return jsonResponse({ success: false, error: 'Lookup unavailable' }, 500, corsHeaders);
      }

      return jsonResponse(
        {
          success: true,
          exists: Boolean(existing),
          phone_e164: phoneE164,
          phone_display: formatPhoneDisplay(phoneE164),
        },
        200,
        corsHeaders
      );
    }

    // 2. Register new account
    if (action === 'register') {
      const countryCode = asTrimmedString(body.country_code, 6) || '+60';
      const phoneE164 = normalizePhoneE164(asTrimmedString(body.phone, 40), countryCode);
      const fullName = asTrimmedString(body.full_name ?? body.name, 120);
      const email = asTrimmedString(body.email, 160).toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';

      if (!phoneE164) {
        return jsonResponse({ success: false, error: 'Valid phone number is required' }, 400, corsHeaders);
      }
      if (!fullName) {
        return jsonResponse({ success: false, error: 'Full name is required' }, 400, corsHeaders);
      }
      if (!isValidEmail(email)) {
        return jsonResponse({ success: false, error: 'Invalid email address' }, 400, corsHeaders);
      }
      if (password.length < 6 || password.length > 128) {
        return jsonResponse(
          { success: false, error: 'Password must be between 6 and 128 characters' },
          400,
          corsHeaders
        );
      }

      const passwordHash = await hashPassword(password);
      const phoneDisplay = formatPhoneDisplay(phoneE164);

      const { data: created, error } = await supabase
        .from('trxapps_customers')
        .insert({
          phone_e164: phoneE164,
          phone_display: phoneDisplay,
          full_name: fullName,
          email: email || null,
          password_hash: passwordHash,
          member_label: 'New Member · Kuala Lumpur',
          last_login_at: new Date().toISOString(),
        })
        .select('id, phone_e164, phone_display, full_name, email, member_label, trade_in_credit, avatar_url, created_at')
        .single();

      if (error || !created) {
        if ((error as { code?: string })?.code === '23505') {
          return jsonResponse(
            { success: false, error: 'This phone number is already registered. Please sign in.' },
            409,
            corsHeaders
          );
        }
        console.error('register error:', error);
        return jsonResponse({ success: false, error: 'Unable to create account' }, 500, corsHeaders);
      }

      const session = await issueCustomerSession(supabase, created.id, req);

      return jsonResponse(
        {
          success: true,
          session_token: session.token,
          session_expires_at: session.expiresAt,
          customer: toSafeCustomerProfile(created),
        },
        201,
        corsHeaders
      );
    }

    // 3. Login existing customer with brute-force lockout protection
    if (action === 'login') {
      const countryCode = asTrimmedString(body.country_code, 6) || '+60';
      const phoneE164 = normalizePhoneE164(asTrimmedString(body.phone, 40), countryCode);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!phoneE164 || !password) {
        return jsonResponse(
          { success: false, error: 'Phone number and password are required' },
          400,
          corsHeaders
        );
      }

      const { data: customer, error } = await supabase
        .from('trxapps_customers')
        .select(
          'id, phone_e164, phone_display, full_name, email, password_hash, member_label, trade_in_credit, avatar_url, failed_attempts, locked_until, created_at'
        )
        .eq('phone_e164', phoneE164)
        .maybeSingle();

      if (error) {
        console.error('login query error:', error);
        return jsonResponse({ success: false, error: 'Sign in unavailable' }, 500, corsHeaders);
      }

      if (!customer) {
        return jsonResponse(
          { success: false, error: 'Invalid phone number or password' },
          401,
          corsHeaders
        );
      }

      if (customer.locked_until && new Date(customer.locked_until).getTime() > Date.now()) {
        return jsonResponse(
          {
            success: false,
            error: 'Too many failed attempts. Please wait a few minutes before trying again.',
          },
          429,
          corsHeaders
        );
      }

      const valid = await verifyPassword(password, customer.password_hash);
      if (!valid) {
        const nextAttempts = Number(customer.failed_attempts ?? 0) + 1;
        const lockUntil =
          nextAttempts >= MAX_FAILED_ATTEMPTS
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
            : null;

        await supabase
          .from('trxapps_customers')
          .update({
            failed_attempts: nextAttempts >= MAX_FAILED_ATTEMPTS ? 0 : nextAttempts,
            locked_until: lockUntil,
          })
          .eq('id', customer.id);

        return jsonResponse(
          { success: false, error: 'Invalid phone number or password' },
          401,
          corsHeaders
        );
      }

      await supabase
        .from('trxapps_customers')
        .update({
          failed_attempts: 0,
          locked_until: null,
          last_login_at: new Date().toISOString(),
        })
        .eq('id', customer.id);

      const session = await issueCustomerSession(supabase, customer.id, req);

      return jsonResponse(
        {
          success: true,
          session_token: session.token,
          session_expires_at: session.expiresAt,
          customer: toSafeCustomerProfile(customer),
        },
        200,
        corsHeaders
      );
    }

    // 4. Logout (revoke session token hash)
    if (action === 'logout') {
      const rawToken = extractSessionToken(req);
      if (rawToken) {
        const tokenHash = await sha256Hex(rawToken);
        await supabase
          .from('trxapps_customer_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('token_hash', tokenHash)
          .is('revoked_at', null);
      }
      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    // All actions below require an authenticated customer session
    const auth = await getAuthenticatedCustomer(supabase, req);
    if (!auth) {
      return jsonResponse({ success: false, error: 'Unauthorized' }, 401, corsHeaders);
    }

    // 5. Update basic profile details
    if (action === 'update_profile') {
      const fullName = asTrimmedString(body.full_name ?? body.name, 120);
      const email = asTrimmedString(body.email, 160).toLowerCase();

      if (!fullName) {
        return jsonResponse({ success: false, error: 'Full name is required' }, 400, corsHeaders);
      }
      if (!isValidEmail(email)) {
        return jsonResponse({ success: false, error: 'Invalid email address' }, 400, corsHeaders);
      }

      const { data: updated, error } = await supabase
        .from('trxapps_customers')
        .update({ full_name: fullName, email: email || null })
        .eq('id', auth.customer.id)
        .select('id, phone_e164, phone_display, full_name, email, member_label, trade_in_credit, avatar_url, created_at')
        .single();

      if (error || !updated) {
        return jsonResponse({ success: false, error: 'Unable to update profile' }, 500, corsHeaders);
      }

      return jsonResponse(
        { success: true, customer: toSafeCustomerProfile(updated) },
        200,
        corsHeaders
      );
    }

    // 6. Save/create or update shipping address
    if (action === 'save_address') {
      const addressId = asTrimmedString(body.address_id, 64);
      const sanitized = sanitizeAddress(
        (body.address && typeof body.address === 'object'
          ? (body.address as Record<string, unknown>)
          : body),
        auth.customer.full_name,
        auth.customer.phone_e164
      );

      if (!sanitized.name || !sanitized.phone || !sanitized.street) {
        return jsonResponse(
          { success: false, error: 'Recipient name, phone, and street address are required' },
          400,
          corsHeaders
        );
      }

      let saved;
      if (addressId) {
        const { data, error } = await supabase
          .from('trxapps_customer_addresses')
          .update({
            label: sanitized.label,
            name: sanitized.name,
            phone: sanitized.phone,
            street: sanitized.street,
            postcode: sanitized.postcode,
            city: sanitized.city,
            state: sanitized.state,
            notes: sanitized.notes,
          })
          .eq('id', addressId)
          .eq('customer_id', auth.customer.id)
          .select('id, label, name, phone, street, postcode, city, state, notes, is_default')
          .maybeSingle();

        if (error || !data) {
          return jsonResponse({ success: false, error: 'Address not found' }, 404, corsHeaders);
        }
        saved = data;
      } else {
        const { data, error } = await supabase
          .from('trxapps_customer_addresses')
          .insert({
            customer_id: auth.customer.id,
            label: sanitized.label,
            name: sanitized.name,
            phone: sanitized.phone,
            street: sanitized.street,
            postcode: sanitized.postcode,
            city: sanitized.city,
            state: sanitized.state,
            notes: sanitized.notes,
            is_default: false,
          })
          .select('id, label, name, phone, street, postcode, city, state, notes, is_default')
          .single();

        if (error || !data) {
          return jsonResponse({ success: false, error: 'Unable to save address' }, 500, corsHeaders);
        }
        saved = data;
      }

      if (sanitized.isDefault) {
        await supabase.rpc('trxapps_set_default_customer_address', {
          p_customer_id: auth.customer.id,
          p_address_id: saved.id,
        });
        saved = { ...saved, is_default: true };
      }

      return jsonResponse({ success: true, address: saved }, 200, corsHeaders);
    }

    // 7. Delete shipping address (strictly scoped to owner)
    if (action === 'delete_address') {
      const addressId = asTrimmedString(body.address_id, 64);
      if (!addressId) {
        return jsonResponse({ success: false, error: 'address_id is required' }, 400, corsHeaders);
      }

      await supabase
        .from('trxapps_customer_addresses')
        .delete()
        .eq('id', addressId)
        .eq('customer_id', auth.customer.id);

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    return jsonResponse({ success: false, error: 'Unknown action' }, 400, corsHeaders);
  } catch (err) {
    console.error('trxapps-auth error:', err);
    return jsonResponse({ success: false, error: 'Internal server error' }, 500, corsHeaders);
  }
});
