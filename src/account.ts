import { buildIban, parseIban, type IbanErrorCode } from './iban.js';
import { fail, ok, type Result } from './result.js';

export type AccountErrorCode =
  'format' | 'prefix-length' | 'number-length' | 'prefix-checksum' | 'number-checksum';

/** A Czech account number. Leading zeros carry no meaning (decree § 5) and are removed. */
export interface BankAccount {
  /** First part of the client identifier, up to 6 digits. Empty when there is none. */
  readonly prefix: string;
  /** Second part of the client identifier, 2 to 10 digits. */
  readonly number: string;
  /** Four digit payment system code. Look it up with `findBank`. */
  readonly bankCode: string;
}

// Position n = 1 to 10 counted from the right. These are the powers of two modulo 11.
const WEIGHTS = [1, 2, 4, 8, 5, 10, 9, 7, 3, 6];

/**
 * The check from the annex to decree No. 169/2011 Coll.: digits weighted from the right by
 * 1, 2, 4, 8, 5, 10, 9, 7, 3, 6 must add up to a multiple of 11. Each part of the client
 * identifier has to satisfy it on its own.
 */
export function satisfiesAccountCheck(part: string): boolean {
  if (!/^\d{1,10}$/.test(part)) return false;
  let sum = 0;
  for (let i = 0; i < part.length; i++) {
    sum += Number(part[part.length - 1 - i]) * (WEIGHTS[i] ?? 0);
  }
  return sum % 11 === 0;
}

/**
 * Parses an account number written as `19-2000145399/0800` or `2000145399/0800`.
 *
 * The bank code is not looked up: an unknown code is a matter of the code list edition, not of the
 * number itself.
 *
 * Source: decree No. 169/2011 Coll. of the Czech National Bank, § 3, § 5, § 6 and annex.
 * https://www.cnb.cz/export/sites/cnb/cs/legislativa/.galleries/vyhlasky/vyhlaska_169_2011.pdf
 */
export function parseAccount(input: string): Result<BankAccount, AccountErrorCode> {
  const match = /^(?:(\d+)-)?(\d+)\/(\d{4})$/.exec(input.replace(/\s/g, ''));
  if (!match) return fail('format', 'expected [prefix-]number/bank code, e.g. 19-2000145399/0800');
  return checkParts(match[1] ?? '', match[2] ?? '', match[3] ?? '');
}

export function isValidAccount(input: string): boolean {
  return parseAccount(input).ok;
}

export function formatAccount(account: BankAccount): string {
  const prefix = account.prefix === '' ? '' : `${account.prefix}-`;
  return `${prefix}${account.number}/${account.bankCode}`;
}

/**
 * IBAN of a Czech account: `CZ`, two check digits, bank code (4), prefix (6), number (10).
 * Source: decree No. 169/2011 Coll., § 4.
 */
export function accountToIban(account: BankAccount): string {
  const { prefix, number, bankCode } = account;
  return buildIban('CZ', `${bankCode}${prefix.padStart(6, '0')}${number.padStart(10, '0')}`);
}

/** Reads the national account number back from a Czech IBAN and checks both parts of it. */
export function ibanToAccount(
  input: string,
): Result<BankAccount, AccountErrorCode | IbanErrorCode | 'country'> {
  const iban = parseIban(input);
  if (!iban.ok) return iban;
  if (!iban.value.startsWith('CZ')) return fail('country', 'not a Czech IBAN');
  return checkParts(iban.value.slice(8, 14), iban.value.slice(14), iban.value.slice(4, 8));
}

function checkParts(
  rawPrefix: string,
  rawNumber: string,
  bankCode: string,
): Result<BankAccount, AccountErrorCode> {
  const prefix = rawPrefix.replace(/^0+/, '');
  const number = rawNumber.replace(/^0+/, '');
  if (rawPrefix.length > 6) return fail('prefix-length', 'the prefix has at most 6 digits');
  if (rawNumber.length > 10) return fail('number-length', 'the number has at most 10 digits');
  if (number.length < 2) return fail('number-length', 'the number needs at least two digits');
  if (prefix !== '' && !satisfiesAccountCheck(prefix)) {
    return fail('prefix-checksum', 'the prefix fails the modulo 11 check');
  }
  if (!satisfiesAccountCheck(number)) {
    return fail('number-checksum', 'the account number fails the modulo 11 check');
  }
  return ok({ prefix, number, bankCode });
}
