import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatBirthNumber, parseBirthNumber, unwrap } from '../src/index.js';

/*
 * ALL BIRTH NUMBERS IN THIS FILE ARE SYNTHETIC. They were made up from a date and an arbitrary
 * serial by `synthetic()` below. Any match with a real person is a coincidence.
 */

const AS_OF = '2026-12-28';

/** Builds a number from its parts, independently of the code under test (BigInt, no shared code). */
function synthetic(date: string, monthOffset: number, serial: string): string {
  const [year = '', month = '', day = ''] = date.split('-');
  const nine = `${year.slice(2)}${String(Number(month) + monthOffset).padStart(2, '0')}${day}${serial}`;
  if (Number(year) < 1954) return nine;
  return `${nine}${(BigInt(nine) % 11n) % 10n}`;
}

const parse = (input: string, options = {}) => parseBirthNumber(input, { asOf: AS_OF, ...options });

const dateBetween = (from: string, to: string) =>
  fc
    .integer({ min: Date.parse(from) / 86_400_000, max: Date.parse(to) / 86_400_000 })
    .map((days) => new Date(days * 86_400_000).toISOString().slice(0, 10));

const serial = fc.integer({ min: 0, max: 999 }).map((n) => String(n).padStart(3, '0'));

describe('birth number (synthetic data)', () => {
  it('reads date and sex back for births from 1954 on, all four month offsets', () => {
    fc.assert(
      fc.property(
        dateBetween('1954-01-01', AS_OF),
        serial,
        fc.constantFrom(0, 20, 50, 70),
        (birthDate, ending, offset) => {
          const digits = synthetic(birthDate, offset, ending);
          const divisible = BigInt(digits) % 11n === 0n;
          const result = parse(digits);
          if (!divisible && birthDate >= '1986') {
            expect(result).toMatchObject({ ok: false, error: { code: 'checksum' } });
            return;
          }
          expect(result).toEqual({
            ok: true,
            value: {
              digits,
              birthDate,
              sex: offset >= 50 ? 'female' : 'male',
              series: offset === 20 || offset === 70 ? 'additional' : 'ordinary',
              checksum: divisible ? 'divisible' : 'remainder-10',
            },
          });
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('reads date and sex back for births before 1954', () => {
    fc.assert(
      fc.property(
        dateBetween('1854-01-01', '1953-12-31'),
        serial,
        fc.constantFrom(0, 50),
        (birthDate, ending, offset) => {
          const digits = synthetic(birthDate, offset, ending);
          expect(digits).toHaveLength(9);
          expect(parse(digits)).toMatchObject({
            ok: true,
            value: { birthDate, checksum: 'none', sex: offset === 50 ? 'female' : 'male' },
          });
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('detects every single wrong digit in a divisible number', () => {
    fc.assert(
      fc.property(
        dateBetween('1954-01-01', AS_OF),
        serial,
        fc.integer({ min: 0, max: 9 }),
        fc.integer({ min: 1, max: 9 }),
        (birthDate, ending, position, delta) => {
          const digits = synthetic(birthDate, 0, ending);
          fc.pre(BigInt(digits) % 11n === 0n);
          const changed = (Number(digits[position]) + delta) % 10;
          const wrong = `${digits.slice(0, position)}${changed}${digits.slice(position + 1)}`;
          expect(parse(wrong, { remainder10: 'never' }).ok).toBe(false);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('switches between nine and ten digits at the turn of 1953 and 1954', () => {
    const last = synthetic('1953-12-31', 0, '123');
    const first = synthetic('1954-01-01', 0, '123');
    expect(parse(last)).toMatchObject({ value: { birthDate: '1953-12-31' } });
    expect(parse(first)).toMatchObject({ value: { birthDate: '1954-01-01' } });
    // A nine digit number with year 54 belongs to the 19th century, not to 1954.
    expect(parse(first.slice(0, 9))).toMatchObject({ value: { birthDate: '1854-01-01' } });
  });

  describe('historic exception: first nine digits give remainder 10, last digit 0', () => {
    // 800101004 mod 11 = 10 and 900101003 mod 11 = 10
    const born1980 = '8001010040';
    const born1990 = '9001010030';

    it('is built on numbers that really have remainder 10', () => {
      expect(BigInt(born1980.slice(0, 9)) % 11n).toBe(10n);
      expect(BigInt(born1990.slice(0, 9)) % 11n).toBe(10n);
      expect(BigInt(born1980) % 11n).not.toBe(0n);
    });

    it('is accepted up to 1985 by default and flagged in the result', () => {
      expect(parse(born1980)).toMatchObject({ value: { checksum: 'remainder-10' } });
      expect(parse(born1990)).toMatchObject({ error: { code: 'checksum' } });
    });

    it('can be switched off or extended', () => {
      expect(parse(born1980, { remainder10: 'never' })).toMatchObject({
        error: { code: 'checksum' },
      });
      expect(parse(born1990, { remainder10: 'always' })).toMatchObject({
        value: { checksum: 'remainder-10' },
      });
    });

    it('does not excuse any other mismatch', () => {
      expect(parse('8001010041').ok).toBe(false);
      expect(parse('8001010030').ok).toBe(false);
    });
  });

  it('allows the additional series only in ten digit numbers', () => {
    expect(parse(synthetic('2005-03-04', 20, '001'))).toMatchObject({
      value: { series: 'additional', sex: 'male', birthDate: '2005-03-04' },
    });
    expect(parse(synthetic('1950-03-04', 20, '001'))).toMatchObject({ error: { code: 'date' } });
  });

  it('knows leap years', () => {
    expect(parse(synthetic('2000-02-29', 50, '123')).ok).toBe(true);
    // 1900 was not a leap year
    expect(parse('000229123')).toMatchObject({ error: { code: 'date' } });
    expect(parse(synthetic('2004-02-29', 0, '124')).ok).toBe(true);
    expect(parse('0302291239')).toMatchObject({ error: { code: 'date' } });
  });

  it('rejects dates in the future', () => {
    const number = synthetic('2026-12-29', 0, '003');
    expect(parse(number)).toMatchObject({ error: { code: 'future-date' } });
    expect(parse(number, { asOf: '2026-12-29' }).ok).toBe(true);
    // A pre-1954 number with one digit too many would otherwise read as a birth in 2050.
    expect(parse('5001011230').ok).toBe(false);
  });

  it('names insurance numbers (EČP, day + 40) for what they are', () => {
    expect(parse('8001416001')).toMatchObject({ error: { code: 'insurance-number' } });
  });

  it('accepts the usual spellings and formats back', () => {
    const digits = synthetic('1978-06-15', 50, '321');
    const slashed = `${digits.slice(0, 6)}/${digits.slice(6)}`;
    expect(unwrap(parse(` ${slashed} `)).digits).toBe(digits);
    expect(formatBirthNumber(unwrap(parse(digits)))).toBe(slashed);
  });

  it.each([
    ['', 'format'],
    ['80010/11234', 'format'],
    ['800101-0090', 'format'],
    ['80010112', 'length'],
    ['80010112345', 'length'],
    ['8013010000', 'date'],
    ['8001320000', 'date'],
    ['8000010000', 'date'],
  ])('rejects %j with %s', (input, code) => {
    expect(parse(input)).toMatchObject({ ok: false, error: { code } });
  });

  it('uses the current date when asOf is not given', () => {
    const nextYear = new Date().getUTCFullYear() + 1;
    expect(parseBirthNumber(synthetic(`${nextYear}-12-31`, 0, '007'))).toMatchObject({
      ok: false,
    });
  });
});
