import { parseBirthNumber, type BirthNumber, type BirthNumberOptions } from './birth-number.js';
import { parseIco } from './ico.js';
import { fail, ok, type Result } from './result.js';

export type DicErrorCode = 'prefix' | 'format' | 'length' | 'checksum' | 'birth-number';

export type Dic =
  | {
      /** The core part is an IČO: companies, and persons registered under their IČO. */
      readonly kind: 'ico';
      readonly value: string;
      readonly ico: string;
    }
  | {
      /** The core part is the birth number of a natural person. Treat it as personal data. */
      readonly kind: 'birth-number';
      readonly value: string;
      readonly birthNumber: BirthNumber;
    }
  | {
      /**
       * An identifier issued by the tax office (vlastní identifikátor správce daně): nine digits
       * starting with 6. Used where no birth number or IČO exists or the person asked for it, and
       * for VAT groups.
       */
      readonly kind: 'tax-office';
      readonly value: string;
      /**
       * Whether the last digit agrees with a check digit rule that circulates in open source
       * validators. The Czech authorities have not published the rule, so a mismatch is reported
       * here and is not an error. See {@link taxOfficeCheckDigit}.
       */
      readonly unofficialChecksum: 'match' | 'mismatch';
    };

export interface DicOptions extends BirthNumberOptions {
  /** Accept input without the `CZ` prefix. */
  readonly allowMissingPrefix?: boolean;
}

/**
 * Parses a Czech tax identification number (DIČ).
 *
 * Sources:
 * - Act No. 280/2009 Coll. (Tax Code), § 130: "CZ" plus a core part, which is the birth number of a
 *   natural person, the IČO of a legal person, or an identifier assigned by the tax administrator.
 *   https://www.zakonyprolidi.cz/cs/2009-280#p130
 * - OECD, Czechia: Information on Tax Identification Numbers, section II: 8 digits, 9 or 10 digits,
 *   and "699999999, 9 digits (first digit is 6)" for the generated identifier; section I also says
 *   that a natural person may be registered under a business registration number.
 *   https://www.oecd.org/content/dam/oecd/en/topics/policy-issue-focus/aeoi/czechia-tin.pdf
 *
 * Nine digits starting with 6 could in theory be the birth number of somebody born in 1860 to 1869.
 * They are read as a tax office identifier.
 */
export function parseDic(input: string, options: DicOptions = {}): Result<Dic, DicErrorCode> {
  const compact = input.replace(/\s/g, '').toUpperCase();
  const hasPrefix = compact.startsWith('CZ');
  if (!hasPrefix && options.allowMissingPrefix !== true) {
    return fail('prefix', 'a Czech DIČ starts with CZ');
  }
  const core = hasPrefix ? compact.slice(2) : compact;
  if (!/^\d+$/.test(core)) return fail('format', 'CZ must be followed by digits only');
  if (core.length < 8 || core.length > 10) {
    return fail('length', 'CZ must be followed by 8, 9 or 10 digits');
  }
  const value = `CZ${core}`;

  if (core.length === 8) {
    const ico = parseIco(core, { pad: false });
    if (!ico.ok) return fail('checksum', ico.error.message);
    return ok({ kind: 'ico', value, ico: ico.value });
  }
  if (core.length === 9 && core.startsWith('6')) {
    const matches = taxOfficeCheckDigit(core.slice(0, 8)) === Number(core[8]);
    return ok({ kind: 'tax-office', value, unofficialChecksum: matches ? 'match' : 'mismatch' });
  }
  const birthNumber = parseBirthNumber(core, options);
  if (!birthNumber.ok) return fail('birth-number', birthNumber.error.message);
  return ok({ kind: 'birth-number', value, birthNumber: birthNumber.value });
}

export function isValidDic(input: string, options?: DicOptions): boolean {
  return parseDic(input, options).ok;
}

/**
 * Check digit of a tax office identifier, from its first eight digits. UNOFFICIAL.
 *
 * The Austrian finance ministry, which publishes the construction rules of EU VAT numbers, states
 * that publication of the Czech rules "was not agreed to" (BMF, UID-Konstruktionsregeln, 2 Nov 2020,
 * p. 20). The formula is the one python-stdnum uses (`stdnum/cz/dic.py`, calc_check_digit_special):
 * digits 2 to 8 weighted 8 to 2, sum modulo 11, then a mapping of the remainder.
 * It agrees with the VAT group numbers returned by ARES that are listed in the tests.
 */
export function taxOfficeCheckDigit(firstEight: string): number {
  if (!/^6\d{7}$/.test(firstEight)) throw new TypeError('expected eight digits starting with 6');
  let sum = 0;
  for (let i = 1; i < 8; i++) sum += Number(firstEight[i]) * (9 - i);
  // The mapping in table form; the original writes it as (8 - (10 - r) mod 11) mod 10.
  return [8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8][sum % 11] ?? 0;
}
