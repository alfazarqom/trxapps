import type { ShippingAddress, UserProfile } from '../types';
import { callEdgeFunction, setGuestChatToken, setSessionToken } from './client';

export interface BackendCustomer {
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

export interface BackendAddress {
  id: string;
  label: 'Home' | 'Office' | 'Other';
  name: string;
  phone: string;
  street: string;
  postcode: string;
  city: string;
  state: string;
  notes: string;
  is_default: boolean;
}

export function mapCustomerToProfile(customer: BackendCustomer): UserProfile {
  return {
    name: customer.full_name,
    phone: customer.phone_display || customer.phone_e164,
    email: customer.email ?? '',
    memberLabel: customer.member_label || 'Apple TRX Member',
    tradeInCredit: Number(customer.trade_in_credit ?? 0),
    avatar: customer.avatar_url ?? '',
    isSignedIn: true,
  };
}

export function mapBackendAddressToShipping(addr: BackendAddress): ShippingAddress {
  return {
    label: addr.label === 'Office' || addr.label === 'Other' ? addr.label : 'Home',
    name: addr.name ?? '',
    phone: addr.phone ?? '+60 ',
    street: addr.street ?? '',
    postcode: addr.postcode ?? '',
    city: addr.city ?? '',
    state: addr.state ?? 'Kuala Lumpur',
    notes: addr.notes ?? '',
    isDefault: Boolean(addr.is_default),
  };
}

export async function lookupPhone(
  phone: string,
  countryCode = '+60'
): Promise<{ exists: boolean; phoneE164: string; phoneDisplay: string }> {
  const data = await callEdgeFunction<{
    success?: boolean;
    exists?: boolean;
    phone_e164?: string;
    phone_display?: string;
  }>('trxapps-auth', {
    method: 'POST',
    includeSessionToken: false,
    body: {
      action: 'lookup',
      phone,
      country_code: countryCode,
    },
  });

  return {
    exists: Boolean(data.exists),
    phoneE164: data.phone_e164 ?? phone,
    phoneDisplay: data.phone_display ?? phone,
  };
}

export async function loginWithPhone(
  phone: string,
  countryCode: string,
  password: string
): Promise<UserProfile> {
  const data = await callEdgeFunction<{
    success?: boolean;
    session_token?: string;
    customer?: BackendCustomer;
  }>('trxapps-auth', {
    method: 'POST',
    includeSessionToken: false,
    body: {
      action: 'login',
      phone,
      country_code: countryCode,
      password,
    },
  });

  if (!data.session_token || !data.customer) {
    throw new Error('Invalid sign-in response from server');
  }

  setSessionToken(data.session_token);
  return mapCustomerToProfile(data.customer);
}

export async function registerWithPhone(input: {
  phone: string;
  countryCode: string;
  fullName: string;
  email: string;
  password: string;
}): Promise<UserProfile> {
  const data = await callEdgeFunction<{
    success?: boolean;
    session_token?: string;
    customer?: BackendCustomer;
  }>('trxapps-auth', {
    method: 'POST',
    includeSessionToken: false,
    body: {
      action: 'register',
      phone: input.phone,
      country_code: input.countryCode,
      full_name: input.fullName,
      email: input.email,
      password: input.password,
    },
  });

  if (!data.session_token || !data.customer) {
    throw new Error('Invalid registration response from server');
  }

  setSessionToken(data.session_token);
  return mapCustomerToProfile(data.customer);
}

export async function logoutSession(): Promise<void> {
  try {
    await callEdgeFunction('trxapps-auth', {
      method: 'POST',
      body: { action: 'logout' },
    });
  } catch {
    // Clear local session regardless of network failure
  } finally {
    setSessionToken(null);
    setGuestChatToken(null);
  }
}

export async function fetchSessionProfile(): Promise<{
  profile: UserProfile;
  addresses: ShippingAddress[];
}> {
  const data = await callEdgeFunction<{
    success?: boolean;
    customer?: BackendCustomer;
    addresses?: BackendAddress[];
  }>('trxapps-auth', {
    method: 'GET',
  });

  if (!data.customer) {
    throw new Error('No active session');
  }

  return {
    profile: mapCustomerToProfile(data.customer),
    addresses: Array.isArray(data.addresses)
      ? data.addresses.map(mapBackendAddressToShipping)
      : [],
  };
}

export async function saveCustomerAddress(
  address: ShippingAddress,
  addressId?: string
): Promise<ShippingAddress> {
  const data = await callEdgeFunction<{
    success?: boolean;
    address?: BackendAddress;
  }>('trxapps-auth', {
    method: 'POST',
    body: {
      action: 'save_address',
      ...(addressId ? { address_id: addressId } : {}),
      address,
    },
  });

  if (!data.address) {
    throw new Error('Unable to save shipping address');
  }

  return mapBackendAddressToShipping(data.address);
}
