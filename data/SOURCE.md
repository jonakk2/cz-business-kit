The bank code lists of the Czech National Bank ("Číselník kódů platebního styku v ČR"), byte for byte as published.
Zdroj: ČNB. Address, date of retrieval and first day of validity of each edition are in `bank-code-editions.json`.

`src/data/bank-codes.ts` is generated from them. It holds the same codes, names, BICs and CERTIS flags without stray spaces.

## Conditions of use

[Podmínky užívání internetových stránek ČNB][terms], section 3, read on 2026-12-28:

> Naše internetové informace můžete ukládat, předávat dále a rozmnožovat s výjimkou autorských textů [...] ČNB musí být vždy
> uvedena jako zdroj informací (Zdroj: ČNB), soubor nesmí být obsahově ani jinak pozměňován [...] Pokud je použit výňatek z
> textu, rozdělení na více textů nebo spojení více textů, nesmí dojít ke změně faktů a smyslu textu.

In short: the information may be stored, passed on and copied, ČNB has to be named as the source, a file must not be altered and
an excerpt must not change the facts. Texts with a named author are excepted; the lists name none.

[terms]: https://www.cnb.cz/cs/ochrana-osobnich-udaju-a-pravni-ujednani/podminky-uzivani-internetovych-stranek-cnb/
