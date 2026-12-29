# cz-business-kit

A TypeScript library for the data a Czech invoicing or CRM system has to get right. It has no runtime dependencies and runs in
Node 20+ and in browsers.

I am publishing it in parts. This first one covers identifiers and bank accounts:

- **IČO, DIČ, birth numbers and data box IDs:** format, check digits, and for birth numbers the date hidden in them
- **Czech account numbers and IBAN**, in both directions
- **Bank codes:** two editions of the list of the Czech National Bank, chosen by date

Still to come: QR payments with a QR encoder, ISDOC invoices, lookups in the ARES register and a command line tool. The names
`/qr`, `/isdoc`, `/ares` and `czkit` are already in `package.json`, but there is nothing behind them yet.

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

Wrong input is a value, not an exception: the `parse*` functions return `{ ok, value }` or `{ ok, error }`.

The checks are `npm run lint`, `npm run typecheck` and `npm test`.

## Limits

- **Valid does not mean existing.** Check digits catch typing errors. Whether a company exists is a question for ARES, whether
  an account exists only the bank knows.
- **The bank list ages.** The two bundled editions are five weeks apart, and a date before the first one gets the first one. An
  unknown bank code does not make an account number invalid.
- For IBAN, the length is checked only for Czech accounts, the check digits for all countries.
- The API is not final. The error codes will get longer names (`checksum` becomes `ico-checksum`), so that they stay
  unambiguous when several calls share one handler.

## Where the rules come from

The rules link to their documents in the source files. The bank lists were published by the Czech National Bank (Zdroj: ČNB);
[data/SOURCE.md](data/SOURCE.md) has the conditions of use.

## Licence

[MIT](LICENSE) for the code. The bank lists in `data/` belong to ČNB.
