export const ALLOWED_COUNTRY_CODES = new Set(['+60', '+65', '+62', '+66']);

export function asTrimmedString(value: unknown, maxLen = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function asPositiveNumber(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

export function asPositiveInt(value: unknown, min = 1, max = 99): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.floor(num);
  if (intVal < min || intVal > max) return null;
  return intVal;
}

export function isValidEmail(email: string): boolean {
  if (!email) return true;
  if (email.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Normalizes a phone number into E.164 format (+digits).
 * Supports Malaysia (+60), Singapore (+65), Indonesia (+62), Thailand (+66).
 */
export function normalizePhoneE164(raw: string, preferredCountryCode = '+60'): string {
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

export function formatPhoneDisplay(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  for (const prefix of ['60', '65', '62', '66']) {
    if (digits.startsWith(prefix)) {
      return `+${prefix} ${digits.slice(prefix.length)}`;
    }
  }
  return phoneE164;
}

export interface SanitizedAddress {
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

export function sanitizeAddress(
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

export function formatAddressSummary(addr: SanitizedAddress): string {
  return [
    addr.street,
    `${addr.postcode} ${addr.city}`.trim(),
    addr.state,
    addr.street || addr.city ? 'Malaysia' : '',
  ]
    .filter(Boolean)
    .join(', ');
}
