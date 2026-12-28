import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dataBoxCheckChar, isValidDataBoxId, parseDataBoxId } from '../src/index.js';

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const sixChars = fc
  .array(fc.constantFrom(...ALPHABET), { minLength: 6, maxLength: 6 })
  .map((chars) => chars.join(''));

describe('data box ID', () => {
  it('reproduces the worked example of the ISDS documentation', () => {
    expect(dataBoxCheckChar('aydaad')).toBe('k');
    expect(parseDataBoxId('AYDAADK')).toEqual({ ok: true, value: 'aydaadk' });
  });

  it('gives "a" when the sum is a multiple of 32', () => {
    expect(dataBoxCheckChar('aaaaaa')).toBe('a');
  });

  it('accepts exactly one check character', () => {
    fc.assert(
      fc.property(sixChars, (six) => {
        const accepted = [...ALPHABET].filter((char) => isValidDataBoxId(six + char));
        expect(accepted).toEqual([dataBoxCheckChar(six)]);
      }),
    );
  });

  it('detects every single wrong character', () => {
    fc.assert(
      fc.property(
        sixChars,
        fc.integer({ min: 0, max: 6 }),
        fc.constantFrom(...ALPHABET),
        (six, position, replacement) => {
          const id = six + dataBoxCheckChar(six);
          fc.pre(id[position] !== replacement);
          const wrong = id.slice(0, position) + replacement + id.slice(position + 1);
          expect(isValidDataBoxId(wrong)).toBe(false);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it.each([
    ['aydaad', 'length'],
    ['aydaadkk', 'length'],
    ['aydaad0', 'format'],
    ['aydaodk', 'format'],
    ['aydaadl', 'format'],
    ['aydaadm', 'checksum'],
  ])('rejects %j with %s', (input, code) => {
    expect(parseDataBoxId(input)).toMatchObject({ ok: false, error: { code } });
  });
});
