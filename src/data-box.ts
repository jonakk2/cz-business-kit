import { fail, ok, type Result } from './result.js';

export type DataBoxErrorCode = 'length' | 'format' | 'checksum';

// 24 letters (no l, no o) and 8 digits (no 0, no 1). The position in the string is the value.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/**
 * Computes the seventh character of a data box ID from the first six (Luhn, base 32).
 *
 * Source: ISDS web services for manipulating data messages (WS manipulace s datovými zprávami),
 * version 3.0 of 14 December 2023, section 1.3.4.1 "Výpočet kontrolního znaku", with the worked
 * example aydaad -> k.
 * https://testrs.gov.cz/smlouva/soubor/382322/WS_manipulace_s_datovymi_zpravami.pdf
 */
export function dataBoxCheckChar(firstSix: string): string {
  if (firstSix.length !== 6) throw new TypeError('expected exactly six characters');
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    const value = ALPHABET.indexOf(firstSix[i] ?? '');
    if (value < 0) throw new TypeError('character outside the data box alphabet');
    const weighted = i % 2 === 1 ? value * 2 : value;
    sum += Math.floor(weighted / 32) + (weighted % 32);
  }
  return ALPHABET[(32 - (sum % 32)) % 32] ?? '';
}

/** Parses a data box ID (ID datové schránky) and returns it in lower case. */
export function parseDataBoxId(input: string): Result<string, DataBoxErrorCode> {
  const id = input.trim().toLowerCase();
  if (id.length !== 7) return fail('length', 'a data box ID has 7 characters');
  for (const char of id) {
    if (!ALPHABET.includes(char)) {
      return fail(
        'format',
        `"${char}" cannot appear in a data box ID (0, 1, l and o are not used)`,
      );
    }
  }
  if (dataBoxCheckChar(id.slice(0, 6)) !== id[6]) {
    return fail('checksum', 'the last character does not match the rest of the ID');
  }
  return ok(id);
}

export function isValidDataBoxId(input: string): boolean {
  return parseDataBoxId(input).ok;
}
