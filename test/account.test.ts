import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  accountToIban,
  bankCodeEdition,
  bankCodeEditions,
  buildIban,
  findBank,
  formatAccount,
  formatIban,
  ibanToAccount,
  mod97,
  parseAccount,
  parseIban,
  satisfiesAccountCheck,
  unwrap,
} from '../src/index.js';

const SAMPLES: [account: string, iban: string, source: string][] = [
  ['19-2000145399/0800', 'CZ6508000000192000145399', 'ČNB, IBAN page'],
  ['178124-4159/0710', 'CZ6907101781240000004159', 'ČNB, IBAN page'],
  ['1265098001/5500', 'CZ5855000000001265098001', 'SPAYD specification, table 1'],
  ['123/0600', 'CZ9106000000000000000123', 'SPAYD specification, example'],
  ['76327632/0300', 'CZ7603000000000076327632', 'qr-platba.cz validator page'],
  ['19-123/0800', 'CZ2408000000190000000123', 'spayd-java test suite'],
  ['19/5500', 'CZ9755000000000000000019', 'spayd-java test suite'],
];

/** The annex written out literally: S = J x 1 + I x 2 + H x 4 + ... + A x 6. */
function annexSum(part: string): number {
  const [A = 0, B = 0, C = 0, D = 0, E = 0, F = 0, G = 0, H = 0, I = 0, J = 0] = [
    ...part.padStart(10, '0'),
  ].map(Number);
  return J * 1 + I * 2 + H * 4 + G * 8 + F * 5 + E * 10 + D * 9 + C * 7 + B * 3 + A * 6;
}

const validPart = (digits: number, min: number) =>
  fc
    .integer({ min, max: 10 ** digits - 1 })
    .map(String)
    .filter((part) => annexSum(part) % 11 === 0);
const validAccount = fc.record({
  prefix: fc.oneof(fc.constant(''), validPart(6, 1)),
  number: validPart(10, 10),
  bankCode: fc.integer({ min: 0, max: 9999 }).map((n) => String(n).padStart(4, '0')),
});

describe('account number', () => {
  it.each(SAMPLES)('%s <-> %s (%s)', (text, iban) => {
    const account = unwrap(parseAccount(text));
    expect(accountToIban(account)).toBe(iban);
    expect(ibanToAccount(iban)).toEqual({ ok: true, value: account });
    expect(formatAccount(account)).toBe(text);
  });

  it('agrees with the formula in the annex for any digits', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9_999_999_999 }), (n) => {
        expect(satisfiesAccountCheck(String(n))).toBe(annexSum(String(n)) % 11 === 0);
      }),
      { numRuns: 5000 },
    );
  });

  it('survives text -> parts -> IBAN -> parts -> text', () => {
    fc.assert(
      fc.property(validAccount, (account) => {
        const parsed = unwrap(parseAccount(formatAccount(account)));
        expect(parsed).toEqual(account);
        const iban = accountToIban(parsed);
        expect(iban).toMatch(/^CZ\d{22}$/);
        expect(unwrap(ibanToAccount(iban))).toEqual(account);
        expect(unwrap(parseIban(formatIban(iban)))).toBe(iban);
      }),
      { numRuns: 1000 },
    );
  });

  it('ignores leading zeros and spaces', () => {
    expect(unwrap(parseAccount('000019 - 2000145399 / 0800'))).toEqual({
      prefix: '19',
      number: '2000145399',
      bankCode: '0800',
    });
    expect(unwrap(parseAccount('000000-0000000019/5500')).prefix).toBe('');
  });

  it('checks both parts on their own', () => {
    expect(parseAccount('18-2000145399/0800')).toMatchObject({
      error: { code: 'prefix-checksum' },
    });
    expect(parseAccount('19-2000145398/0800')).toMatchObject({
      error: { code: 'number-checksum' },
    });
  });

  it('a number with a single non-zero digit can never pass (decree § 5: at least two)', () => {
    for (let digit = 1; digit <= 9; digit++) {
      for (let zeros = 0; zeros <= 9; zeros++) {
        expect(parseAccount(`${digit}${'0'.repeat(zeros)}/0100`).ok).toBe(false);
      }
    }
  });

  it.each([
    ['', 'format'],
    ['2000145399', 'format'],
    ['2000145399/80', 'format'],
    ['19-/0800', 'format'],
    ['19-19-19/0800', 'format'],
    ['0000019-19/0800', 'prefix-length'],
    ['02000145399/0800', 'number-length'],
    ['0/0800', 'number-length'],
  ])('rejects %j with %s', (input, code) => {
    expect(parseAccount(input)).toMatchObject({ ok: false, error: { code } });
  });
});

describe('IBAN', () => {
  it('computes modulo 97 like BigInt does', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9A-Z]{1,40}$/), (text) => {
        const digits = [...text].map((char) => parseInt(char, 36)).join('');
        expect(mod97(text)).toBe(Number(BigInt(digits) % 97n));
      }),
    );
  });

  it('builds IBANs that validate, for any national part', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9A-Z]{11,30}$/), (bban) => {
        expect(parseIban(buildIban('XX', bban)).ok).toBe(true);
      }),
    );
  });

  it('rejects a valid IBAN whose account number fails the decree', () => {
    const iban = buildIban('CZ', '08000000192000145398');
    expect(parseIban(iban).ok).toBe(true);
    expect(ibanToAccount(iban)).toMatchObject({ error: { code: 'number-checksum' } });
  });

  it.each([
    ['CZ6508000000192000145398', 'checksum'],
    ['CZ65080000001920001453', 'length'],
    ['CZ65080000001920001453991', 'length'],
    ['CZ6508000000192000A45399', 'format'],
    ['6508000000192000145399', 'format'],
  ])('rejects %s with %s', (input, code) => {
    expect(parseIban(input)).toMatchObject({ ok: false, error: { code } });
  });

  it('rejects check digits outside 02 to 98 even when modulo 97 agrees', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^\d{20}$/), (bban) => {
        const good = buildIban('CZ', bban);
        const check = Number(good.slice(2, 4));
        for (const alias of [check - 97, check + 97]) {
          if (alias < 0 || alias > 99) continue;
          const iban = `CZ${String(alias).padStart(2, '0')}${bban}`;
          expect(mod97(iban.slice(4) + iban.slice(0, 4))).toBe(1);
          expect(parseIban(iban).ok).toBe(false);
        }
      }),
      { numRuns: 5000 },
    );
  });

  it('reads a foreign IBAN but does not turn it into a Czech account', () => {
    const slovak = 'SK3112000000198742637541';
    expect(parseIban(slovak).ok).toBe(true);
    expect(ibanToAccount(slovak)).toMatchObject({ error: { code: 'country' } });
  });
});

describe('bank code list', () => {
  it('picks the edition by date', () => {
    expect(bankCodeEdition('2026-12-28').edition).toBe(256);
    expect(bankCodeEdition('2027-01-03').edition).toBe(256);
    expect(bankCodeEdition('2027-01-04').edition).toBe(257);
    expect(bankCodeEdition('2020-01-01').edition).toBe(256);
  });

  it('shows the one entry that changes on 4 January 2027', () => {
    expect(findBank('6600', '2027-01-03')).toMatchObject({ bic: null, certis: false });
    expect(findBank('6600', '2027-01-04')).toMatchObject({ bic: 'BCIRCZ22XXX', certis: true });
  });

  it('finds a bank and returns undefined for an unknown code', () => {
    expect(findBank('0800')?.name).toBe('Česká spořitelna, a.s.');
    expect(findBank('9999')).toBeUndefined();
  });

  it('has clean, unique, sorted data', () => {
    for (const { banks } of bankCodeEditions) {
      const codes = banks.map((bank) => bank.code);
      expect(new Set(codes).size).toBe(codes.length);
      expect([...codes].sort()).toEqual(codes);
      for (const bank of banks) expect(bank.name).toBe(bank.name.trim());
    }
  });
});
