import { fail, ok, type Result } from './result.js';

export type BirthNumberErrorCode =
  'format' | 'length' | 'date' | 'future-date' | 'checksum' | 'insurance-number';

export interface BirthNumber {
  /** 9 or 10 digits without the slash. */
  readonly digits: string;
  /** ISO 8601 date, `YYYY-MM-DD`. A string on purpose: a birth date has no time zone. */
  readonly birthDate: string;
  readonly sex: 'female' | 'male';
  /**
   * `additional` when the month is raised by 20 (men) or 70 (women). Such numbers are handed out
   * once all ordinary numbers for the day are used up.
   */
  readonly series: 'ordinary' | 'additional';
  /**
   * - `none`: nine digits, no check digit exists
   * - `divisible`: the whole number is divisible by 11
   * - `remainder-10`: the historic exception, see {@link BirthNumberOptions.remainder10}
   */
  readonly checksum: 'none' | 'divisible' | 'remainder-10';
}

export interface BirthNumberOptions {
  /**
   * What to do with a ten digit number whose first nine digits give remainder 10 modulo 11 and which
   * ends in 0. About a thousand were assigned, so rejecting them locks out real people.
   *
   * - `until-1985` (default): accept for births up to and including 1985
   * - `always`: accept for any year (the catalogue does not rule out a few later cases)
   * - `never`: apply the letter of § 13 (3), as the ČSSZ checks do
   */
  readonly remainder10?: 'until-1985' | 'always' | 'never';
  /** Births after this ISO date are rejected. Defaults to today in UTC plus one day. */
  readonly asOf?: string;
}

/**
 * Parses and validates a Czech birth number (rodné číslo).
 *
 * Sources:
 * - Act No. 133/2000 Coll., § 13 (3) to (5): structure, +50 for women, nine digits before
 *   1 January 1954, divisibility by 11, and the additional series +20 / +70 (ten digits only).
 *   https://www.zakonyprolidi.cz/cs/2000-133#p13
 * - Katalog datových prvků ISVS, sheet AA0001 "Rodné číslo občana", p. 4: the check digit is the
 *   remainder of the first nine digits modulo 11 and is 0 when that remainder is 10; assigned "only
 *   until 1985, about 1000 cases" under FSÚ directive ČVK 2898/1985. The same sheet says that the
 *   ending 000 was assigned to nine digit numbers, so it is accepted here although ČSSZ rejects it.
 *   https://web.archive.org/web/20100613152808/http://aplikace.mvcr.cz/archiv2008/micr/files/2429/mi_katalog_dp_isvs_20050602.pdf
 * - ČSSZ, "Standardní kontrola Rodného čísla a Evidenčního čísla pojištěnce": the century rule and
 *   the day + 40 mark of insurance numbers (EČP), which are not birth numbers.
 *   https://www.cssz.gov.cz/web/cz/standardni-kontrola-rodneho-cisla-a-evidencniho-cisla-pojistence
 *
 * The statute ties the additional series to the calendar day of birth, not to births after 2004, so
 * +20 / +70 is accepted for any ten digit number. Some published validators limit it to births from
 * 2004 on; that limit is in neither source above.
 */
export function parseBirthNumber(
  input: string,
  options: BirthNumberOptions = {},
): Result<BirthNumber, BirthNumberErrorCode> {
  const match = /^(\d{6})\/?(\d+)$/.exec(input.replace(/\s/g, ''));
  if (!match) return fail('format', 'expected digits with an optional slash after the sixth');
  const digits = `${match[1] ?? ''}${match[2] ?? ''}`;
  if (digits.length !== 9 && digits.length !== 10) {
    return fail('length', 'a birth number has 9 or 10 digits');
  }

  const yy = Number(digits.slice(0, 2));
  const rawMonth = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  const tenDigits = digits.length === 10;

  // Nine digits: births before 1954. Ten digits: births from 1954 on.
  const year = tenDigits ? (yy < 54 ? 2000 + yy : 1900 + yy) : yy < 54 ? 1900 + yy : 1800 + yy;

  const female = rawMonth > 50;
  const withoutSex = female ? rawMonth - 50 : rawMonth;
  const additional = withoutSex > 20;
  const month = additional ? withoutSex - 20 : withoutSex;

  if (day > 40 && isDate(year, month, day - 40)) {
    return fail('insurance-number', 'day + 40 marks an insurance number (EČP), not a birth number');
  }
  if (!isDate(year, month, day)) return fail('date', 'the first six digits are not a valid date');
  if (additional && !tenDigits) {
    return fail('date', 'month + 20 / + 70 exists only in ten digit numbers');
  }

  const birthDate = `${year}-${pad2(month)}-${pad2(day)}`;
  if (birthDate > (options.asOf ?? tomorrowUtc())) {
    return fail('future-date', `birth date ${birthDate} is in the future`);
  }

  let checksum: BirthNumber['checksum'] = 'none';
  if (tenDigits) {
    const remainder = Number(digits.slice(0, 9)) % 11;
    const last = Number(digits[9]);
    if (remainder === last) {
      checksum = 'divisible';
    } else if (remainder === 10 && last === 0 && remainder10Allowed(year, options.remainder10)) {
      checksum = 'remainder-10';
    } else {
      return fail('checksum', 'the number is not divisible by 11');
    }
  }

  return ok({
    digits,
    birthDate,
    sex: female ? 'female' : 'male',
    series: additional ? 'additional' : 'ordinary',
    checksum,
  });
}

export function isValidBirthNumber(input: string, options?: BirthNumberOptions): boolean {
  return parseBirthNumber(input, options).ok;
}

/** Writes the number the usual way, with a slash after the sixth digit. */
export function formatBirthNumber(value: BirthNumber): string {
  return `${value.digits.slice(0, 6)}/${value.digits.slice(6)}`;
}

function remainder10Allowed(year: number, mode: BirthNumberOptions['remainder10']): boolean {
  if (mode === 'never') return false;
  return mode === 'always' || year <= 1985;
}

function isDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (days[month - 1] ?? 0);
}

// One day of slack: at 00:30 in Prague it is still yesterday in UTC.
function tomorrowUtc(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
