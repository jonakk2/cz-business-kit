# cz-business-kit

A TypeScript library for the data a Czech invoicing or CRM system has to get right. It has no runtime dependencies and runs in
Node 20+ and in browsers.

I am publishing it in parts. What is here so far:

- **IČO, DIČ, birth numbers and data box IDs:** format, check digits, and for birth numbers the date hidden in them
- **Czech account numbers and IBAN**, in both directions
- **Bank codes:** two editions of the list of the Czech National Bank, chosen by date
- **QR payments (QR Platba):** payment strings built and read by the SPAYD specification, with exact decimal amounts
- **A QR encoder** written from scratch, versions 1 to 40, with SVG and terminal output

Still to come: ISDOC invoices, lookups in the ARES register and a command line tool. The names `/isdoc`, `/ares` and `czkit`
are already in `package.json`, but there is nothing behind them yet.

## Quick start

The package is not on npm. Clone it and build it:

```sh
npm ci
npm run build
```

```js
import { parseIco, parseDic, parseAccount, accountToIban, findBank } from './dist/index.js';

parseIco('6947');
// { ok: true, value: '00006947' }

parseIco('27074357');
// { ok: false, error: { code: 'checksum', message: 'IČO 27074357 has a wrong check digit, expected 8' } }

parseDic('CZ27074358');
// { ok: true, value: { kind: 'ico', value: 'CZ27074358', ico: '27074358' } }

const account = parseAccount('19-2000145399/0800');
if (account.ok) {
  accountToIban(account.value); // 'CZ6508000000192000145399'
  findBank(account.value.bankCode)?.name; // 'Česká spořitelna, a.s.'
}
```

A payment code that a banking app can scan:

```js
import { buildSpayd, spaydAccount } from './dist/index.js';
import { encodeQr, qrToSvg, qrToTerminal } from './dist/qr/index.js';

const spayd = buildSpayd({
  account: spaydAccount('19-2000145399/0800'),
  amount: '450.00',
  currency: 'CZK',
  variableSymbol: '2026001',
});
// 'SPD*1.0*ACC:CZ6508000000192000145399*AM:450.00*CC:CZK*X-VS:2026001'

const code = encodeQr(spayd);
qrToSvg(code); // '<svg xmlns=...'
console.log(qrToTerminal(code));
```

Wrong input is a value, not an exception: the `parse*` functions return `{ ok, value }` or `{ ok, error }`. Functions that build
something from your own data throw, because there a bad value is a bug.

Money is never a float. Amounts are read from decimal strings into `bigint` hundredths, and `1.005` is an error for a payment.

The checks are `npm run lint`, `npm run typecheck` and `npm test`.

## Limits

- **Valid does not mean existing.** Check digits catch typing errors. Whether a company exists is a question for ARES, whether
  an account exists only the bank knows.
- **The bank list ages.** The two bundled editions are five weeks apart, and a date before the first one gets the first one. An
  unknown bank code does not make an account number invalid.
- **QR codes** have been tested against another encoder and a decoder, not with the apps of individual banks. There is no numeric
  or kanji mode and no ECI header; text outside ASCII is written as UTF-8.
- **Reading payment strings** is more lenient than the specification in three places: amounts such as `+.5`, any number of
  alternative accounts, and checksums in lower case or without zeros on the left, which get a warning. Building them is strict.
- For IBAN, the length is checked only for Czech accounts, the check digits for all countries.
- The API is not final. The error codes will get longer names (`checksum` becomes `ico-checksum`), so that they stay
  unambiguous when several calls share one handler.

## Where the rules come from

The rules link to their documents in the source files. The bank lists were published by the Czech National Bank (Zdroj: ČNB);
[data/SOURCE.md](data/SOURCE.md) has the conditions of use.

## Licence

[MIT](LICENSE) for the code. The bank lists in `data/` belong to ČNB.
