/*
 * SPAYD (Short Payment Descriptor), the text inside a QR Platba code.
 *
 * Source: "Specifikace formátu", https://qr-platba.cz/pro-vyvojare/specifikace-formatu/
 * (tables 1 and 2 for keys and limits, retrieved 2026-12-28).
 */
import { accountToIban, parseAccount, type BankAccount } from './account.js';
import { crc32 } from './crc32.js';
import { formatHundredths, parseHundredths } from './decimal.js';
import { parseIban } from './iban.js';
import { fail, KitException, ok, type Result } from './result.js';

export interface SpaydAccount {
  readonly iban: string;
  /** SWIFT code (ISO 9362), 8 or 11 characters. */
  readonly bic?: string;
}

export interface SpaydPayment {
  /** ACC. */
  readonly account: SpaydAccount;
  /** ALT-ACC, at most two. */
  readonly alternativeAccounts?: readonly SpaydAccount[];
  /** AM, a decimal string with a dot, from "0" to "9999999.99". */
  readonly amount?: string;
  /** CC, ISO 4217. Domestic payments work only in CZK. */
  readonly currency?: string;
  /** RF, payment reference for the payee, up to 16 digits. */
  readonly reference?: string;
  /** RN, name of the payee, up to 35 characters. */
  readonly recipientName?: string;
  /** DT, due date as `YYYY-MM-DD`. */
  readonly dueDate?: string;
  /** PT, payment type, up to 3 characters. `IP` asks for an instant payment. */
  readonly paymentType?: string;
  /** MSG, message for the payee, up to 60 characters. */
  readonly message?: string;
  /** NT and NTA: where the payee wants to be notified. */
  readonly notify?: { readonly channel: 'phone' | 'email'; readonly address: string };
  /** X-PER, days to keep retrying a failed payment, 0 to 30. */
  readonly retryDays?: number;
  /** X-VS, up to 10 digits. */
  readonly variableSymbol?: string;
  /** X-SS, up to 10 digits. */
  readonly specificSymbol?: string;
  /** X-KS, up to 10 digits. */
  readonly constantSymbol?: string;
  /** X-ID, identifier on the payer's side, up to 20 characters. */
  readonly payerId?: string;
  /** X-URL, up to 140 characters. */
  readonly url?: string;
  /** Other `X-` attributes, decoded. */
  readonly extra?: readonly { readonly key: string; readonly value: string }[];
}

export interface SpaydBuildOptions {
  /** Append the optional CRC32 attribute. */
  readonly crc?: boolean;
  /**
   * Rewrite the free text fields to upper case without diacritics, so that the QR code can use the
   * denser alphanumeric mode, which the specification recommends. The text is changed for good.
   */
  readonly simplifyText?: boolean;
}

export type SpaydErrorCode =
  'header' | 'syntax' | 'encoding' | 'duplicate' | 'missing-account' | 'value';

export interface ParsedSpayd {
  readonly version: string;
  readonly payment: SpaydPayment;
  readonly crc: 'absent' | 'match' | 'mismatch';
  /** Things a payment app would silently accept: truncated texts and unknown keys. */
  readonly warnings: readonly string[];
}

type TextField = 'recipientName' | 'message' | 'payerId' | 'url' | 'paymentType';
type DigitField = 'reference' | 'variableSymbol' | 'specificSymbol' | 'constantSymbol';

// Order of the attributes in the output. ACC, ALT-ACC, AM and CC precede these.
const TEXT_FIELDS: readonly (readonly [string, TextField, number])[] = [
  ['RN', 'recipientName', 35],
  ['PT', 'paymentType', 3],
  ['MSG', 'message', 60],
  ['X-ID', 'payerId', 20],
  ['X-URL', 'url', 140],
];
const DIGIT_FIELDS: readonly (readonly [string, DigitField, number])[] = [
  ['RF', 'reference', 16],
  ['X-VS', 'variableSymbol', 10],
  ['X-SS', 'specificSymbol', 10],
  ['X-KS', 'constantSymbol', 10],
];
const HANDLED_KEYS = new Set([
  ...['ACC', 'ALT-ACC', 'AM', 'CC', 'DT', 'NT', 'NTA', 'X-PER', 'CRC32'],
  ...TEXT_FIELDS.map(([key]) => key),
  ...DIGIT_FIELDS.map(([key]) => key),
]);

/**
 * Builds a SPAYD string.
 *
 * Every value is checked against the limits of the specification before it is written. Lengths are
 * counted in characters before percent encoding. Surrounding white space, which the format forbids,
 * is trimmed.
 *
 * @throws KitException with code `spayd-value` when a value is out of range.
 */
export function buildSpayd(payment: SpaydPayment, options: SpaydBuildOptions = {}): string {
  const attributes: [string, string][] = [];
  const text = (value: string): string => (options.simplifyText ? simplifyText(value) : value);

  attributes.push(['ACC', accountValue(payment.account)]);
  const alternatives = payment.alternativeAccounts ?? [];
  if (alternatives.length > 2) reject('ALT-ACC', 'at most two alternative accounts');
  if (alternatives.length > 0) {
    attributes.push(['ALT-ACC', alternatives.map(accountValue).join(',')]);
  }
  if (payment.amount !== undefined) attributes.push(['AM', amountValue(payment.amount)]);
  if (payment.currency !== undefined) {
    if (!/^[A-Z]{3}$/.test(payment.currency)) reject('CC', 'three capital letters expected');
    attributes.push(['CC', payment.currency]);
  }
  if (payment.dueDate !== undefined) {
    if (!isIsoDate(payment.dueDate)) reject('DT', `"${payment.dueDate}" is not a YYYY-MM-DD date`);
    attributes.push(['DT', payment.dueDate.replaceAll('-', '')]);
  }
  for (const [key, field, limit] of DIGIT_FIELDS) {
    const value = payment[field];
    if (value === undefined) continue;
    if (!new RegExp(`^\\d{1,${limit}}$`).test(value)) reject(key, `1 to ${limit} digits expected`);
    attributes.push([key, value]);
  }
  for (const [key, field, limit] of TEXT_FIELDS) {
    const raw = payment[field];
    if (raw === undefined) continue;
    const value = (field === 'url' ? raw : text(raw)).trim();
    if (value === '') continue;
    const length = Array.from(value).length;
    if (length > limit) reject(key, `${length} characters, the limit is ${limit}`);
    attributes.push([key, encodeValue(value)]);
  }
  if (payment.notify) {
    const { channel, address } = payment.notify;
    if (!isNotificationAddress(channel, address)) reject('NTA', `not a valid ${channel} address`);
    attributes.push(['NT', channel === 'phone' ? 'P' : 'E']);
    // A leading plus stays as it is, the way the specification writes it.
    attributes.push(['NTA', encodeValue(address).replace(/^%2B/, '+')]);
  }
  if (payment.retryDays !== undefined) {
    const days = payment.retryDays;
    if (!Number.isInteger(days) || days < 0 || days > 30) reject('X-PER', '0 to 30 expected');
    attributes.push(['X-PER', String(days)]);
  }
  for (const { key, value } of payment.extra ?? []) {
    if (!/^X-[A-Z-]+$/.test(key) || HANDLED_KEYS.has(key)) reject(key, 'not a free X- key');
    if (value.trim() === '') reject(key, 'empty value');
    attributes.push([key, encodeValue(value.trim())]);
  }

  const body = attributes.map(([key, value]) => `${key}:${value}`);
  if (options.crc) body.push(`CRC32:${spaydCrc('1.0', body)}`);
  return `SPD*1.0*${body.join('*')}`;
}

/**
 * Parses a SPAYD string.
 *
 * Follows the specification in cutting over-long free texts to the limit (reported in `warnings`).
 * Over-long or malformed account numbers, amounts, dates and symbols are errors instead: a payment
 * with a shortened variable symbol would be a wrong payment.
 */
export function parseSpayd(input: string): Result<ParsedSpayd, SpaydErrorCode> {
  const header = /^SPD\*(\d+\.\d+)\*(.*)$/s.exec(input.trim());
  if (!header) return fail('header', 'a SPAYD string starts with SPD*1.0*');
  const [, version = '', rest = ''] = header;
  const parts = (rest.endsWith('*') ? rest.slice(0, -1) : rest).split('*');

  const raw = new Map<string, string>();
  const extra: { key: string; value: string }[] = [];
  const warnings: string[] = [];
  for (const part of parts) {
    // The value may contain further colons. CRC32 is the only key with digits in it.
    const match = /^([A-Z-]+|CRC32):(.+)$/s.exec(part);
    if (!match) return fail('syntax', `"${part}" is not a KEY:value pair`);
    const [, key = '', encoded = ''] = match;
    const value = decodeValue(encoded);
    if (value === null) return fail('encoding', `${key} has a broken percent sequence`);
    if (value !== value.trim()) return fail('syntax', `${key} is surrounded by white space`);
    if (!HANDLED_KEYS.has(key)) {
      if (!key.startsWith('X-')) warnings.push(`unknown key ${key}`);
      else extra.push({ key, value });
      continue;
    }
    if (raw.has(key)) return fail('duplicate', `${key} appears twice`);
    raw.set(key, value);
  }

  const acc = raw.get('ACC');
  if (acc === undefined) return fail('missing-account', 'the mandatory key ACC is missing');

  try {
    const payment: { -readonly [K in keyof SpaydPayment]: SpaydPayment[K] } = {
      account: readAccount('ACC', acc),
    };
    const alt = raw.get('ALT-ACC');
    if (alt !== undefined) {
      payment.alternativeAccounts = alt.split(',').map((item) => readAccount('ALT-ACC', item));
    }
    const amount = raw.get('AM');
    if (amount !== undefined) payment.amount = amountValue(amount);
    const currency = raw.get('CC');
    if (currency !== undefined) {
      if (!/^[A-Z]{3}$/.test(currency)) reject('CC', 'three capital letters expected');
      payment.currency = currency;
    }
    const due = raw.get('DT');
    if (due !== undefined) {
      const iso = due.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
      if (!isIsoDate(iso)) reject('DT', `"${due}" is not a YYYYMMDD date`);
      payment.dueDate = iso;
    }
    for (const [key, field, limit] of DIGIT_FIELDS) {
      const value = raw.get(key);
      if (value === undefined) continue;
      if (!new RegExp(`^\\d{1,${limit}}$`).test(value)) {
        reject(key, `1 to ${limit} digits expected`);
      }
      payment[field] = value;
    }
    for (const [key, field, limit] of TEXT_FIELDS) {
      const value = raw.get(key);
      if (value === undefined) continue;
      const characters = Array.from(value);
      if (characters.length > limit) warnings.push(`${key} was cut to ${limit} characters`);
      payment[field] = characters.slice(0, limit).join('').trimEnd();
    }
    const channel = raw.get('NT');
    const address = raw.get('NTA');
    if (channel !== undefined || address !== undefined) {
      if (channel !== 'P' && channel !== 'E') reject('NT', 'P or E expected');
      const kind = channel === 'P' ? 'phone' : 'email';
      if (address === undefined || !isNotificationAddress(kind, address)) {
        reject('NTA', `a valid ${kind} address expected`);
      }
      payment.notify = { channel: kind, address };
    }
    const retry = raw.get('X-PER');
    if (retry !== undefined) {
      if (!/^\d{1,2}$/.test(retry) || Number(retry) > 30) reject('X-PER', '0 to 30 expected');
      payment.retryDays = Number(retry);
    }
    if (extra.length > 0) payment.extra = extra;

    const crc = raw.get('CRC32');
    let crcState: ParsedSpayd['crc'] = 'absent';
    if (crc !== undefined) {
      // Some generators print the number with "%x": in lower case and without zeros on the left.
      const written = crc.toUpperCase().padStart(8, '0');
      if (written !== crc) warnings.push('CRC32 is not eight characters 0-9 and A-F');
      const others = parts.filter((part) => !part.startsWith('CRC32:'));
      crcState = spaydCrc(version, others) === written ? 'match' : 'mismatch';
    }
    return ok({ version, payment, crc: crcState, warnings });
  } catch (error) {
    if (error instanceof KitException) return fail('value', error.message);
    throw error;
  }
}

/** Shortcut for the usual case: a national account number instead of an IBAN. */
export function spaydAccount(account: string | BankAccount, bic?: string): SpaydAccount {
  let parts: BankAccount;
  if (typeof account === 'string') {
    const parsed = parseAccount(account);
    if (!parsed.ok) throw new KitException(parsed.error.code, parsed.error.message);
    parts = parsed.value;
  } else {
    parts = account;
  }
  return { iban: accountToIban(parts), ...(bic === undefined ? {} : { bic }) };
}

/**
 * CRC32 over the canonical string: the header, then the other attributes sorted by key and value,
 * without an asterisk at the end, as eight upper case hexadecimal digits.
 *
 * The specification describes the sorting but not whether the final asterisk belongs to the string.
 * The worked example in https://en.wikipedia.org/wiki/Short_Payment_Descriptor (AAD80227) settles
 * it: only the form without the asterisk gives the published value.
 */
function spaydCrc(version: string, attributes: readonly string[]): string {
  const sorted = attributes
    .map((attribute) => {
      const colon = attribute.indexOf(':');
      return [attribute.slice(0, colon), attribute.slice(colon + 1)] as const;
    })
    .sort(([keyA, valueA], [keyB, valueB]) => compare(keyA, keyB) || compare(valueA, valueB))
    .map(([key, value]) => `${key}:${value}`);
  const canonical = `SPD*${version}*${sorted.join('*')}`;
  return crc32(new TextEncoder().encode(canonical)).toString(16).toUpperCase().padStart(8, '0');
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Percent encoding of a value. Encoded are the asterisk (it ends the value), the percent sign, and
 * everything outside printable ASCII. The specification would allow raw ISO-8859-1 characters, but
 * a QR reader cannot tell them from UTF-8. The plus sign is encoded as well, like in the reference
 * implementation (spayd-java), because some readers decode a bare plus as a space.
 */
function encodeValue(value: string): string {
  let result = '';
  for (const byte of new TextEncoder().encode(value)) {
    const plain = byte >= 0x20 && byte <= 0x7e && byte !== 0x2a && byte !== 0x25 && byte !== 0x2b;
    result += plain
      ? String.fromCharCode(byte)
      : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return result;
}

function decodeValue(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Upper case, no diacritics, and a space for whatever the alphanumeric QR mode cannot hold. */
function simplifyText(value: string): string {
  return value
    .toUpperCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/Ł/g, 'L')
    .replace(/Đ/g, 'D')
    .replace(/Ø/g, 'O')
    .replace(/[^0-9A-Z $%*+\-./:]+/g, ' ')
    .replace(/ {2,}/g, ' ');
}

function accountValue({ iban, bic }: SpaydAccount): string {
  const parsed = parseIban(iban);
  if (!parsed.ok) reject('ACC', parsed.error.message);
  if (bic === undefined) return parsed.value;
  if (!isBic(bic)) reject('ACC', `"${bic}" is not a BIC`);
  return `${parsed.value}+${bic}`;
}

function readAccount(key: string, value: string): SpaydAccount {
  const [iban = '', bic, ...others] = value.split('+');
  const parsed = parseIban(iban);
  if (!parsed.ok) reject(key, parsed.error.message);
  if (others.length > 0 || (bic !== undefined && !isBic(bic))) reject(key, 'malformed BIC');
  return { iban: parsed.value, ...(bic === undefined ? {} : { bic }) };
}

function isBic(bic: string): boolean {
  return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic);
}

function amountValue(amount: string): string {
  const parsed = parseHundredths(amount);
  if (!parsed.ok) reject('AM', parsed.error.message);
  if (parsed.value < 0n || parsed.value > 999_999_999n) reject('AM', '0 to 9999999.99 expected');
  return formatHundredths(parsed.value);
}

function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function isNotificationAddress(channel: 'phone' | 'email', address: string): boolean {
  if (channel === 'phone') return /^(\+|00)?\d{1,12}$/.test(address);
  // Table 1: local part up to 64 characters, domain up to 255.
  return address.length <= 320 && /^[^\s@]{1,64}@[^\s@]{1,255}$/.test(address);
}

function reject(key: string, reason: string): never {
  throw new KitException('spayd-value', `${key}: ${reason}`);
}
