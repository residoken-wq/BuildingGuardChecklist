import crypto from 'crypto';

/**
 * Normalizes a Vietnamese phone number to the "0xxxxxxxxx" form used for login.
 * Accepts spaces, dots, dashes, parentheses and the +84 / 84 country prefix.
 * Returns '' for empty input and null when the value is not a valid number.
 */
export function normalizePhone(raw: unknown): string | null {
  let digits = String(raw ?? '').replace(/[\s.\-()]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+84')) digits = `0${digits.slice(3)}`;
  else if (/^84\d{9,10}$/.test(digits)) digits = `0${digits.slice(2)}`;
  return /^0\d{9,10}$/.test(digits) ? digits : null;
}

/**
 * Accounts created with only a phone number get an internal, never-mailed address
 * (users.email is NOT NULL UNIQUE). It is hidden from every API response.
 */
const PLACEHOLDER_DOMAIN = '@phone.local';

export function makePlaceholderEmail(): string {
  return `u-${crypto.randomBytes(6).toString('hex')}${PLACEHOLDER_DOMAIN}`;
}

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return String(email || '').toLowerCase().endsWith(PLACEHOLDER_DOMAIN);
}

/** Email as shown to clients: '' for phone-only accounts. */
export function publicEmail(email: string | null | undefined): string {
  return isPlaceholderEmail(email) ? '' : String(email || '');
}
