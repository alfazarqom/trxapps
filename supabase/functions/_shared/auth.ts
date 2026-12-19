import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { generateSecureToken, sha256Hex } from './crypto.ts';

export interface SafeCustomerProfile {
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

export function extractSessionToken(req: Request): string {
  const headerToken = req.headers.get('x-session-token')?.trim() ?? '';
  if (headerToken.length >= 20) return headerToken;
  return '';
}

export function extractOrderAccessToken(req: Request, queryToken?: string | null): string {
  const headerToken = req.headers.get('x-order-token')?.trim() ?? '';
  if (headerToken.length >= 20) return headerToken;
  const fromQuery = queryToken?.trim() ?? '';
  if (fromQuery.length >= 20) return fromQuery;
  return '';
}

export function toSafeCustomerProfile(row: {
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

export async function issueCustomerSession(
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

export async function getAuthenticatedCustomer(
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
