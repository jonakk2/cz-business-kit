import { editions } from './data/bank-codes.js';

export interface Bank {
  /** Four digit payment system code (kód platebního styku). */
  readonly code: string;
  readonly name: string;
  readonly bic: string | null;
  /** Direct participant in CERTIS, the ČNB interbank payment system. */
  readonly certis: boolean;
}

/** One published edition of the ČNB code list ("Číselník kódů platebního styku v ČR"). */
export interface BankCodeEdition {
  readonly edition: number;
  /** ISO date from which the edition applies. */
  readonly validFrom: string;
  readonly source: string;
  readonly retrieved: string;
  readonly banks: readonly Bank[];
}

/**
 * The bundled editions, oldest first.
 *
 * Source: https://www.cnb.cz/cs/platebni-styk/ucty-kody-bank/index.html
 */
export const bankCodeEditions: readonly BankCodeEdition[] = editions;

/**
 * Returns the edition in force on a given ISO date (default: today, UTC). Dates before the first
 * bundled edition get the first one, because older editions are not bundled.
 */
export function bankCodeEdition(on: string = today()): BankCodeEdition {
  let found = editions[0];
  for (const edition of editions) if (edition.validFrom <= on) found = edition;
  if (!found) throw new Error('no bank code edition is bundled');
  return found;
}

/**
 * Looks up a bank by its code. `undefined` means "not in this edition", which is not the same as
 * an invalid account: codes disappear when banks merge or lose their licence, and new ones appear
 * several times a year.
 */
export function findBank(code: string, on?: string): Bank | undefined {
  return bankCodeEdition(on).banks.find((bank) => bank.code === code);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}
