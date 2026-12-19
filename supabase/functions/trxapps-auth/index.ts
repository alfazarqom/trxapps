import {
  extractSessionToken,
  getAuthenticatedCustomer,
  issueCustomerSession,
  toSafeCustomerProfile,
} from '../_shared/auth.ts';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { hashPassword, sha256Hex, verifyPassword } from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import {
  asTrimmedString,
  formatPhoneDisplay,
  isValidEmail,
  normalizePhoneE164,
  sanitizeAddress,
} from '../_shared/validation.ts';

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
