import { fail, ok, type Result } from './result.js';

export type IbanErrorCode = 'format' | 'length' | 'checksum';

/**
 * Remainder modulo 97 of an alphanumeric string, letters counting as 10 to 35 (ISO 7064 as used by
 * ISO 13616). Works digit by digit, so nothing is ever larger than 97 * 100.
 */
export function mod97(text: string): number {
  let remainder = 0;
  for (const char of text) {
    const value = parseInt(char, 36);
    if (Number.isNaN(value)) throw new TypeError(`unexpected character "${char}"`);
    remainder = (remainder * (value > 9 ? 100 : 10) + value) % 97;
  }
  return remainder;
}

/** Completes an IBAN from its country code and national part (BBAN). */
export function buildIban(country: string, bban: string): string {
  const check = 98 - mod97(`${bban}${country}00`);
  return `${country}${String(check).padStart(2, '0')}${bban}`;
}

/**
 * Parses an IBAN of any country and returns the electronic form (no spaces, upper case).
 *
 * Checked: characters, total length up to 34, exactly 24 characters for `CZ` (decree 169/2011 § 4),
 * check digits. The national lengths of other countries are not checked.
 *
 * Sources: ISO 13616 as described by ČNB, https://www.cnb.cz/cs/platebni-styk/iban/, and
 * decree No. 169/2011 Coll., § 4.
 */
export function parseIban(input: string): Result<string, IbanErrorCode> {
  const iban = input.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) {
    return fail('format', 'an IBAN starts with a country code and two check digits');
  }
  if (iban.length > 34 || iban.length < 15)
    return fail('length', 'an IBAN has 15 to 34 characters');
  if (iban.startsWith('CZ')) {
    if (iban.length !== 24) return fail('length', 'a Czech IBAN has 24 characters');
    if (!/^CZ\d{22}$/.test(iban)) return fail('format', 'a Czech IBAN has only digits after CZ');
  }
  const check = Number(iban.slice(2, 4));
  // 00, 01 and 99 satisfy the modulo 97 test in some IBANs but are never issued (range 02 to 98).
  if (check < 2 || check > 98 || mod97(iban.slice(4) + iban.slice(0, 4)) !== 1) {
    return fail('checksum', 'the IBAN check digits do not match');
  }
  return ok(iban);
}

export function isValidIban(input: string): boolean {
  return parseIban(input).ok;
}

/** Paper form: groups of four characters separated by spaces. */
export function formatIban(iban: string): string {
  return iban.replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ');
}
