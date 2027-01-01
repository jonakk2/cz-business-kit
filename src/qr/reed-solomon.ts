// GF(256) with the reducing polynomial x^8 + x^4 + x^3 + x^2 + 1 and generator element 2.
const EXP = new Uint8Array(255);
const LOG = new Uint8Array(256);
for (let i = 0, value = 1; i < 255; i++) {
  EXP[i] = value;
  LOG[value] = i;
  value <<= 1;
  if (value > 255) value ^= 0x11d;
}

function multiply(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[((LOG[a] ?? 0) + (LOG[b] ?? 0)) % 255] ?? 0;
}

const generators = new Map<number, Uint8Array>();

/** Coefficients of (x - 2^0)(x - 2^1)...(x - 2^(degree-1)) without the leading 1. */
function generator(degree: number): Uint8Array {
  const cached = generators.get(degree);
  if (cached) return cached;
  let poly = Uint8Array.of(1);
  for (let i = 0; i < degree; i++) {
    const root = EXP[i] ?? 0;
    const next = new Uint8Array(poly.length + 1);
    poly.forEach((coefficient, j) => {
      next[j] = (next[j] ?? 0) ^ coefficient;
      next[j + 1] = multiply(coefficient, root);
    });
    poly = next;
  }
  const result = poly.slice(1);
  generators.set(degree, result);
  return result;
}

/** Remainder of data(x) * x^degree divided by the generator polynomial. */
export function errorCorrection(data: Uint8Array, degree: number): Uint8Array {
  const divisor = generator(degree);
  const remainder = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ (remainder[0] ?? 0);
    remainder.copyWithin(0, 1);
    remainder[degree - 1] = 0;
    divisor.forEach((coefficient, i) => {
      remainder[i] = (remainder[i] ?? 0) ^ multiply(coefficient, factor);
    });
  }
  return remainder;
}
