import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  divideRounded,
  formatDecimal,
  formatHundredths,
  parseDecimal,
  parseHundredths,
} from '../src/decimal.js';
import { unwrap } from '../src/result.js';

describe('decimal numbers', () => {
  it.each([
    ['450', 45000n],
    ['450.5', 45050n],
    ['-0.05', -5n],
    ['.5', 50n],
    ['7.', 700n],
    ['+1.10', 110n],
    ['1.500000', 150n],
    // 2^53 + 1 crowns and one haléř: not representable as a double.
    ['9007199254740993.01', 900719925474099301n],
  ])('%s is %s hundredths', (text, expected) => {
    expect(unwrap(parseHundredths(text))).toBe(expected);
  });

  it.each(['', '.', '-', '1,5', '1e3', '0x10', '1 000', '1.2.3', 'NaN'])('rejects %j', (text) => {
    expect(parseDecimal(text)).toMatchObject({ ok: false, error: { code: 'format' } });
  });

  it('refuses to round silently', () => {
    expect(parseHundredths('1.005')).toMatchObject({ ok: false, error: { code: 'precision' } });
  });

  it('survives writing and reading', () => {
    fc.assert(
      fc.property(fc.bigInt(), (hundredths) => {
        expect(unwrap(parseHundredths(formatHundredths(hundredths)))).toBe(hundredths);
      }),
    );
    fc.assert(
      fc.property(fc.bigInt(), fc.integer({ min: 0, max: 12 }), (units, scale) => {
        const again = unwrap(parseDecimal(formatDecimal({ units, scale })));
        expect(again.units * 10n ** BigInt(scale - again.scale)).toBe(units);
      }),
    );
  });

  it('rounds halves away from zero', () => {
    expect([5n, 15n, 14n, -5n, -15n, -14n].map((n) => divideRounded(n, 10n))).toEqual([
      1n,
      2n,
      1n,
      -1n,
      -2n,
      -1n,
    ]);
    expect(divideRounded(5n, -10n)).toBe(-1n);
    expect(() => divideRounded(1n, 0n)).toThrow(RangeError);
  });

  it('is never more than half a unit off', () => {
    fc.assert(
      fc.property(fc.bigInt(), fc.bigInt({ min: 1n, max: 10n ** 12n }), (n, d) => {
        const error = divideRounded(n, d) * d - n;
        expect(2n * (error < 0n ? -error : error) <= d).toBe(true);
      }),
    );
  });
});
