import { fail, ok, type Result } from './result.js';

/** An exact decimal number: `units / 10 ** scale`. */
export interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

/**
 * Reads a decimal number in the lexical form of `xs:decimal`: optional sign, digits, optional dot.
 * No exponent, no thousands separators, no decimal comma.
 */
export function parseDecimal(text: string): Result<Decimal, 'format'> {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
  const whole = match?.[2] ?? '';
  const fraction = (match?.[3] ?? '').replace(/0+$/, '');
  if (!match || (whole === '' && (match[3] ?? '') === '')) {
    return fail('format', `"${text}" is not a decimal number`);
  }
  const units = BigInt(`${whole}${fraction}` || '0');
  return ok({ units: match[1] === '-' ? -units : units, scale: fraction.length });
}

export function formatDecimal({ units, scale }: Decimal): string {
  const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, '0');
  const sign = units < 0n ? '-' : '';
  if (scale === 0) return sign + digits;
  return `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** Integer division rounded to the nearest, halves away from zero, so that -x mirrors x. */
export function divideRounded(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('division by zero');
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const rounded = (2n * n + d) / (2n * d);
  return negative ? -rounded : rounded;
}

/**
 * Reads an amount of money as an integer number of hundredths: `"450.5"` is `45050n`.
 * More than two significant decimal places are an error, not something to round silently.
 */
export function parseHundredths(text: string): Result<bigint, 'format' | 'precision'> {
  const decimal = parseDecimal(text);
  if (!decimal.ok) return decimal;
  const { units, scale } = decimal.value;
  if (scale > 2) return fail('precision', `"${text}" has more than two decimal places`);
  return ok(units * 10n ** BigInt(2 - scale));
}

/** Writes hundredths with exactly two decimal places: `-5n` is `"-0.05"`. */
export function formatHundredths(hundredths: bigint): string {
  return formatDecimal({ units: hundredths, scale: 2 });
}
