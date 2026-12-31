import fc from 'fast-check';
import { crc32 as zlibCrc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../src/crc32.js';
import {
  buildIban,
  buildSpayd,
  parseSpayd,
  spaydAccount,
  unwrap,
  type SpaydPayment,
} from '../src/index.js';
import { isAlphanumeric } from '../src/qr/codewords.js';
import { encodeQr } from '../src/qr/index.js';

const ACCOUNT = { iban: 'CZ5855000000001265098001' };
const ACC = 'ACC:CZ5855000000001265098001';

describe('SPAYD against published strings', () => {
  it('builds the example of the specification', () => {
    expect(
      buildSpayd({
        account: spaydAccount('123/0600'),
        amount: '450',
        currency: 'CZK',
        message: 'PLATBA ZA ZBOZI',
        variableSymbol: '1234567890',
      })
        .split('*')
        .sort(),
    ).toEqual(
      'SPD*1.0*ACC:CZ9106000000000000000123*AM:450.00*CC:CZK*MSG:PLATBA ZA ZBOZI*X-VS:1234567890'
        .split('*')
        .sort(),
    );
  });

  it('parses the example of the validator page', () => {
    const text =
      'SPD*1.0*ACC:CZ7603000000000076327632*AM:200.00*CC:CZK*X-VS:1234567890*MSG:CLOVEK V TISNI';
    expect(unwrap(parseSpayd(text))).toEqual({
      version: '1.0',
      payment: {
        account: { iban: 'CZ7603000000000076327632' },
        amount: '200.00',
        currency: 'CZK',
        variableSymbol: '1234567890',
        message: 'CLOVEK V TISNI',
      },
      crc: 'absent',
      warnings: [],
    });
  });

  it('matches the vectors of the reference implementation (spayd-java)', () => {
    expect(buildSpayd({ account: spaydAccount('19-123/0800') })).toBe(
      'SPD*1.0*ACC:CZ2408000000190000000123',
    );
    expect(
      buildSpayd({
        account: spaydAccount('19-123/0800'),
        alternativeAccounts: [spaydAccount('19/5500'), spaydAccount('19/0100')],
      }),
    ).toBe(
      'SPD*1.0*ACC:CZ2408000000190000000123' +
        '*ALT-ACC:CZ9755000000000000000019,CZ7301000000000000000019',
    );
    const message = 'abc  123\u2665\u2620**123  abc-+ěščřžýáíé---%20';
    expect(buildSpayd({ account: ACCOUNT, message })).toBe(
      `SPD*1.0*${ACC}*MSG:abc  123%E2%99%A5%E2%98%A0%2A%2A123  ` +
        'abc-%2B%C4%9B%C5%A1%C4%8D%C5%99%C5%BE%C3%BD%C3%A1%C3%AD%C3%A9---%2520',
    );
  });

  it('computes the published CRC32 example', () => {
    // https://en.wikipedia.org/wiki/Short_Payment_Descriptor
    const text = `SPD*1.0*${ACC}*AM:100.00*CC:CZK*CRC32:AAD80227`;
    expect(buildSpayd({ account: ACCOUNT, amount: '100', currency: 'CZK' }, { crc: true })).toBe(
      text,
    );
    expect(unwrap(parseSpayd(text)).crc).toBe('match');
    expect(unwrap(parseSpayd(`${text}*`)).crc).toBe('match');
    // Attribute order does not matter, content does.
    expect(unwrap(parseSpayd(`SPD*1.0*CC:CZK*CRC32:AAD80227*AM:100.00*${ACC}`)).crc).toBe('match');
    expect(unwrap(parseSpayd(text.replace('100.00', '100.01'))).crc).toBe('mismatch');
  });

  it('reads a checksum in lower case or without zeros on the left, and warns', () => {
    const warnings = ['CRC32 is not eight characters 0-9 and A-F'];
    const lower = `SPD*1.0*${ACC}*AM:100.00*CC:CZK*CRC32:aad80227`;
    expect(unwrap(parseSpayd(lower))).toMatchObject({ crc: 'match', warnings });
    expect(unwrap(parseSpayd(lower.replace('100.00', '100.01')))).toMatchObject({
      crc: 'mismatch',
      warnings,
    });
    // The correct checksum is 05296924.
    const short =
      'SPD*1.0*ACC:CZ4101000000001234567901+KOMBCZPP*AM:1200.00*CC:CZK*X-VS:123456789*CRC32:5296924';
    expect(unwrap(parseSpayd(short))).toMatchObject({ crc: 'match', warnings });
    expect(unwrap(parseSpayd(lower.toUpperCase()))).toMatchObject({ crc: 'match', warnings: [] });
  });

  it('has a CRC-32 equal to the one in zlib', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
        expect(crc32(bytes)).toBe(zlibCrc32(bytes));
      }),
    );
  });
});

const digits = (max: number) => fc.stringMatching(new RegExp(`^\\d{1,${max}}$`));
const text = (max: number) =>
  fc
    .string({ unit: 'binary', minLength: 1, maxLength: max })
    .map((value) => value.trim())
    .filter((value) => value !== '');
const account = fc.record(
  {
    iban: fc.stringMatching(/^\d{20}$/).map((bban) => buildIban('CZ', bban)),
    bic: fc.constantFrom('GIBACZPX', 'RZBCCZPPXXX'),
  },
  { requiredKeys: ['iban'] },
);
const payments: fc.Arbitrary<SpaydPayment> = fc.record(
  {
    account,
    alternativeAccounts: fc.array(account, { minLength: 1, maxLength: 2 }),
    amount: fc
      .integer({ min: 0, max: 999_999_999 })
      .map((n) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`),
    currency: fc.constantFrom('CZK', 'EUR'),
    reference: digits(16),
    recipientName: text(35),
    dueDate: fc
      .date({ min: new Date('2000-01-01'), max: new Date('2099-12-31'), noInvalidDate: true })
      .map((date) => date.toISOString().slice(0, 10)),
    paymentType: fc.constant('IP'),
    message: text(60),
    notify: fc.constantFrom<NonNullable<SpaydPayment['notify']>>(
      { channel: 'phone', address: '+420123456789' },
      { channel: 'phone', address: '00420123456789' },
      { channel: 'email', address: 'a+b*c%d@example.com' },
    ),
    retryDays: fc.integer({ min: 0, max: 30 }),
    variableSymbol: digits(10),
    specificSymbol: digits(10),
    constantSymbol: digits(10),
    payerId: text(20),
    url: fc.webUrl({ withQueryParameters: true }).filter((url) => url.length <= 140),
    extra: fc.array(fc.record({ key: fc.constantFrom('X-A', 'X-NOTE'), value: text(30) }), {
      minLength: 1,
      maxLength: 3,
    }),
  },
  { requiredKeys: ['account'] },
);

describe('SPAYD properties', () => {
  it('parse is the inverse of build, for any text', () => {
    fc.assert(
      fc.property(payments, fc.boolean(), (payment, crc) => {
        const built = buildSpayd(payment, { crc });
        expect(built).toMatch(/^[\x20-\x7e]+$/);
        const parsed = unwrap(parseSpayd(built));
        expect(parsed).toEqual({
          version: '1.0',
          payment,
          crc: crc ? 'match' : 'absent',
          warnings: [],
        });
      }),
      { numRuns: 1000 },
    );
  });

  it('simplified text always fits the alphanumeric QR mode', () => {
    fc.assert(
      fc.property(text(35), (message) => {
        const built = buildSpayd({ account: ACCOUNT, message }, { simplifyText: true });
        expect(isAlphanumeric(built)).toBe(true);
      }),
    );
    const payment = { account: ACCOUNT, message: 'Příliš žluťoučký kůň, Łódź' };
    const simple = buildSpayd(payment, { simplifyText: true });
    expect(simple).toBe(`SPD*1.0*${ACC}*MSG:PRILIS ZLUTOUCKY KUN LODZ`);
    expect(encodeQr(simple).size).toBeLessThan(encodeQr(buildSpayd(payment)).size);
  });

  it('never throws on arbitrary input', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (tail) => {
        expect(typeof parseSpayd(`SPD*1.0*${ACC}*${tail}`).ok).toBe('boolean');
        expect(parseSpayd(tail).ok).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('SPAYD limits', () => {
  it.each<[string, Partial<SpaydPayment>]>([
    ['AM', { amount: '10000000' }],
    ['AM', { amount: '-1' }],
    ['AM', { amount: '1.005' }],
    ['AM', { amount: '1,50' }],
    ['CC', { currency: 'czk' }],
    ['RF', { reference: '1'.repeat(17) }],
    ['RN', { recipientName: 'x'.repeat(36) }],
    ['DT', { dueDate: '2026-02-29' }],
    ['DT', { dueDate: '20260201' }],
    ['PT', { paymentType: 'ABCD' }],
    ['MSG', { message: 'ž'.repeat(61) }],
    ['X-VS', { variableSymbol: '12345678901' }],
    ['X-VS', { variableSymbol: '12a' }],
    ['X-PER', { retryDays: 31 }],
    ['X-ID', { payerId: 'x'.repeat(21) }],
    ['X-URL', { url: 'x'.repeat(141) }],
    ['NTA', { notify: { channel: 'phone', address: '+420 123' } }],
    ['ALT-ACC', { alternativeAccounts: [ACCOUNT, ACCOUNT, ACCOUNT] }],
    ['X-VS', { extra: [{ key: 'X-VS', value: '1' }] }],
    ['ACC', { account: { iban: 'CZ0000000000000000000000' } }],
    ['ACC', { account: { ...ACCOUNT, bic: 'NOPE' } }],
  ])('build refuses a bad %s: %j', (key, change) => {
    expect(() => buildSpayd({ account: ACCOUNT, ...change })).toThrow(new RegExp(`^${key}: `));
  });

  it('accepts values exactly at the limit, counted before encoding', () => {
    const built = buildSpayd({
      account: ACCOUNT,
      amount: '9999999.99',
      message: 'ž'.repeat(60),
      recipientName: '*'.repeat(35),
    });
    expect(unwrap(parseSpayd(built)).payment.message).toBe('ž'.repeat(60));
  });

  it('cuts long free text when parsing and says so', () => {
    const parsed = unwrap(parseSpayd(`SPD*1.0*${ACC}*MSG:${'x'.repeat(61)}*FOO:1`));
    expect(parsed.payment.message).toBe('x'.repeat(60));
    expect(parsed.warnings).toEqual(['unknown key FOO', 'MSG was cut to 60 characters']);
  });

  it.each([
    ['', 'header'],
    ['SPD*1.0', 'header'],
    ['SID*1.0*ACC:X', 'header'],
    ['SPD*1.0*AM:1.00', 'missing-account'],
    [`SPD*1.0*${ACC}*${ACC}`, 'duplicate'],
    [`SPD*1.0*${ACC}*MSG`, 'syntax'],
    [`SPD*1.0*${ACC}**CC:CZK`, 'syntax'],
    [`SPD*1.0*${ACC}*MSG: x`, 'syntax'],
    [`SPD*1.0*${ACC}*MSG:%C5`, 'encoding'],
    [`SPD*1.0*${ACC}*MSG:100%`, 'encoding'],
    [`SPD*1.0*${ACC}*X-VS:12345678901`, 'value'],
    [`SPD*1.0*${ACC}*DT:20260229`, 'value'],
    [`SPD*1.0*${ACC}*NT:P`, 'value'],
    ['SPD*1.0*ACC:CZ5855000000001265098002', 'value'],
  ])('parse rejects %j with %s', (input, code) => {
    expect(parseSpayd(input)).toMatchObject({ ok: false, error: { code } });
  });
});
