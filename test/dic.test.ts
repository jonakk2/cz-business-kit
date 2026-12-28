import { describe, expect, it } from 'vitest';
import { isValidDic, parseDic } from '../src/index.js';

/*
 * VAT group numbers (field dicSkDph) that ARES returned on 2026-12-28 for banks, insurers and
 * investment companies. They are the only public evidence for the unofficial check digit rule.
 */
const GROUP_NUMBERS = [
  'CZ699000098',
  'CZ699000619',
  'CZ699000761',
  'CZ699000797',
  'CZ699000955',
  'CZ699001133',
  'CZ699001182',
  'CZ699001236',
  'CZ699001261',
  'CZ699001273',
  'CZ699003117',
  'CZ699003142',
  'CZ699003154',
  'CZ699003166',
  'CZ699003373',
  'CZ699004195',
  'CZ699004649',
  'CZ699004730',
  'CZ699004845',
  'CZ699005368',
  'CZ699005655',
  'CZ699006817',
];

describe('DIČ', () => {
  it('reads an IČO based number', () => {
    expect(parseDic('cz 270 74358')).toEqual({
      ok: true,
      value: { kind: 'ico', value: 'CZ27074358', ico: '27074358' },
    });
  });

  it('keeps leading zeros and does not pad, unlike parseIco', () => {
    expect(parseDic('CZ00006947')).toMatchObject({ value: { ico: '00006947' } });
    expect(parseDic('CZ6947')).toMatchObject({ error: { code: 'length' } });
  });

  it('reads a birth number based number (synthetic)', () => {
    // 780615123 mod 11 = 6; made up, see birth-number.test.ts
    const check = Number(780615123n % 11n);
    expect(parseDic(`CZ780615123${check}`, { asOf: '2026-12-28' })).toMatchObject({
      value: { kind: 'birth-number', birthNumber: { birthDate: '1978-06-15', sex: 'male' } },
    });
    expect(parseDic(`CZ780615123${(check + 1) % 10}`)).toMatchObject({
      error: { code: 'birth-number' },
    });
  });

  it.each(GROUP_NUMBERS)('the unofficial check digit rule agrees with %s', (value) => {
    expect(parseDic(value)).toEqual({
      ok: true,
      value: { kind: 'tax-office', value, unofficialChecksum: 'match' },
    });
  });

  it('reports an unofficial checksum mismatch without rejecting the number', () => {
    expect(parseDic('CZ699001183')).toMatchObject({
      ok: true,
      value: { kind: 'tax-office', unofficialChecksum: 'mismatch' },
    });
  });

  it.each([
    ['27074358', 'prefix'],
    ['SK2020317068', 'prefix'],
    ['CZ', 'format'],
    ['CZ2707435X', 'format'],
    ['CZ1234567', 'length'],
    ['CZ12345678901', 'length'],
    ['CZ27074359', 'checksum'],
  ])('rejects %j with %s', (input, code) => {
    expect(parseDic(input)).toMatchObject({ ok: false, error: { code } });
  });

  it('can accept a missing prefix', () => {
    expect(isValidDic('27074358')).toBe(false);
    expect(isValidDic('27074358', { allowMissingPrefix: true })).toBe(true);
  });
});
