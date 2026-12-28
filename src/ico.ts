import { fail, ok, type Result } from './result.js';

export type IcoErrorCode = 'format' | 'length' | 'checksum';

/**
 * Computes the check digit (8th digit) of an IČO from its first seven digits.
 *
 * Rule: the digits are multiplied from the right by 2, 3, 4, 5, 6, 7, 8 and summed. The check digit
 * is 11 minus the remainder of the sum divided by 11, with two exceptions: remainder 0 gives 1 and
 * remainder 1 gives 0. Remainder 10 gives 1, which the source spells out separately although it
 * already follows from 11 - 10.
 *
 * Source: Katalog datových prvků ISVS (2 June 2005), sheet AA0017 "Identifikační číslo (IČ)",
 * p. 18, archived at
 * https://web.archive.org/web/20100613152808/http://aplikace.mvcr.cz/archiv2008/micr/files/2429/mi_katalog_dp_isvs_20050602.pdf
 */
export function icoCheckDigit(firstSeven: string): number {
  if (!/^\d{7}$/.test(firstSeven)) throw new TypeError('expected exactly seven digits');
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(firstSeven[i]) * (8 - i);
  const remainder = sum % 11;
  if (remainder === 0) return 1;
  if (remainder === 1) return 0;
  return 11 - remainder;
}

/**
 * Parses an IČO and returns it in the canonical eight digit form.
 *
 * An IČO always has eight digits, but spreadsheets and numeric database columns drop the leading
 * zeros, so shorter input is padded from the left: `6947` becomes `00006947` (Ministry of Finance).
 * ARES itself accepts the short form in its web search. Pass `{ pad: false }` to insist on eight.
 *
 * `00000000` is rejected by the check digit (the sum is 0, so the check digit would have to be 1).
 */
export function parseIco(
  input: string,
  options: { readonly pad?: boolean } = {},
): Result<string, IcoErrorCode> {
  const compact = input.replace(/\s/g, '');
  if (!/^\d+$/.test(compact)) return fail('format', 'IČO may contain digits only');
  if (compact.length > 8) return fail('length', 'IČO has 8 digits');
  if (compact.length < 8 && options.pad === false) return fail('length', 'IČO has 8 digits');
  const ico = compact.padStart(8, '0');
  const expected = icoCheckDigit(ico.slice(0, 7));
  if (Number(ico[7]) !== expected) {
    return fail('checksum', `IČO ${ico} has a wrong check digit, expected ${expected}`);
  }
  return ok(ico);
}

export function isValidIco(input: string): boolean {
  return parseIco(input).ok;
}
