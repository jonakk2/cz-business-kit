import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { icoCheckDigit, isValidIco, parseIco } from '../src/index.js';

// Real numbers of public institutions and large companies, looked up in ARES on 2026-12-28.
// One for every remainder of the weighted sum modulo 11.
const BY_REMAINDER: [remainder: number, ico: string, name: string][] = [
  [0, '49240901', 'Raiffeisenbank a.s.'],
  [0, '25788001', 'Vodafone Czech Republic a.s.'],
  [1, '27082440', 'Alza.cz a.s.'],
  [1, '48136450', 'Česká národní banka'],
  [2, '45274649', 'ČEZ, a. s.'],
  [3, '27074358', 'Asseco Central Europe, a.s.'],
  [4, '00006947', 'Ministerstvo financí'],
  [5, '25702556', 'ČEPS, a.s.'],
  [6, '26168685', 'Seznam.cz, a.s.'],
  [7, '45317054', 'Komerční banka, a.s.'],
  [8, '47114983', 'Česká pošta, s.p.'],
  [9, '45244782', 'Česká spořitelna, a.s.'],
  [10, '00024341', 'Ministerstvo zdravotnictví'],
  [10, '70883521', 'Univerzita Tomáše Bati ve Zlíně'],
];

const weightedSum = (ico: string): number =>
  8 * Number(ico[0]) +
  7 * Number(ico[1]) +
  6 * Number(ico[2]) +
  5 * Number(ico[3]) +
  4 * Number(ico[4]) +
  3 * Number(ico[5]) +
  2 * Number(ico[6]);

describe('IČO', () => {
  it.each(BY_REMAINDER)('remainder %i: accepts %s (%s)', (remainder, ico) => {
    expect(weightedSum(ico) % 11).toBe(remainder);
    expect(parseIco(ico)).toEqual({ ok: true, value: ico });
  });

  it('covers all eleven remainders above', () => {
    expect(new Set(BY_REMAINDER.map(([remainder]) => remainder)).size).toBe(11);
  });

  it('accepts exactly one check digit for any seven digits', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9_999_999 }), (n) => {
        const seven = String(n).padStart(7, '0');
        const accepted = [...'0123456789'].filter((d) => isValidIco(seven + d));
        expect(accepted).toEqual([String(icoCheckDigit(seven))]);
      }),
    );
  });

  // An article in Kriminalistika 3/1999 (published by the Ministry of the Interior) describes the
  // check as "the sum including the check digit, 0 counted as 10, is a multiple of 11". That holds
  // for every remainder except 0, where the assigned digit is 1.
  it('agrees with the "sum is a multiple of 11" shortcut except at remainder 0', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9_999_999 }), (n) => {
        const seven = String(n).padStart(7, '0');
        const check = icoCheckDigit(seven);
        const shortcut = (weightedSum(seven) + (check === 0 ? 10 : check)) % 11 === 0;
        expect(shortcut).toBe(weightedSum(seven) % 11 !== 0);
      }),
    );
  });

  it('pads numbers that lost their leading zeros', () => {
    expect(parseIco('6947')).toEqual({ ok: true, value: '00006947' });
    expect(parseIco('6947', { pad: false })).toMatchObject({ error: { code: 'length' } });
    expect(parseIco(' 270 74 358 ')).toEqual({ ok: true, value: '27074358' });
  });

  it('covers the bounds the catalogue gives, 00000001 to 99999994', () => {
    expect(isValidIco('99999994')).toBe(true);
    expect(isValidIco('00000001')).toBe(true);
    expect(isValidIco('00000000')).toBe(false);
  });

  it.each([
    ['', 'format'],
    ['2707435a', 'format'],
    ['CZ27074358', 'format'],
    ['-7074358', 'format'],
    ['٢٧٠٧٤٣٥٨', 'format'],
    ['270743580', 'length'],
    ['27074359', 'checksum'],
  ])('rejects %j with %s', (input, code) => {
    expect(parseIco(input)).toMatchObject({ ok: false, error: { code } });
  });
});
