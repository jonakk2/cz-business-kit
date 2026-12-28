import { alignmentCentres, sizeOf, type EccLevel } from './tables.js';

/** A square of modules, 1 = dark. Coordinates are x (column) and y (row) from the top left. */
export class Matrix {
  readonly size: number;
  readonly modules: Uint8Array;

  constructor(size: number, modules = new Uint8Array(size * size)) {
    this.size = size;
    this.modules = modules;
  }

  get(x: number, y: number): number {
    return this.modules[y * this.size + x] ?? 0;
  }

  set(x: number, y: number, dark: number | boolean): void {
    this.modules[y * this.size + x] = dark ? 1 : 0;
  }

  clone(): Matrix {
    return new Matrix(this.size, this.modules.slice());
  }
}

/** The symbol without a mask, plus a map of the modules that must not be masked. */
export interface Layout {
  readonly matrix: Matrix;
  readonly reserved: Matrix;
}

export function layOut(version: number, codewords: Uint8Array): Layout {
  const size = sizeOf(version);
  const matrix = new Matrix(size);
  const reserved = new Matrix(size);
  const put = (x: number, y: number, dark: boolean): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    matrix.set(x, y, dark);
    reserved.set(x, y, 1);
  };

  // Timing patterns. Finders and alignment patterns are drawn over them.
  for (let i = 0; i < size; i++) {
    put(i, 6, i % 2 === 0);
    put(6, i, i % 2 === 0);
  }

  // Finder patterns with their light separators: concentric squares around (3, 3).
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        put(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }

  const centres = alignmentCentres(version);
  for (const cy of centres) {
    for (const cx of centres) {
      const underFinder =
        (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6);
      if (underFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          put(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // Reserve the format areas; the bits depend on the mask and come later.
  for (let bit = 0; bit < 15; bit++) {
    for (const [x, y] of formatPositions(bit, size)) put(x, y, false);
  }
  put(8, size - 8, true); // the dark module

  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      put(a, b, dark);
      put(b, a, dark);
    }
  }

  placeData(matrix, reserved, codewords);
  return { matrix, reserved };
}

/** Zigzag through pairs of columns from the bottom right, skipping the vertical timing pattern. */
function placeData(matrix: Matrix, reserved: Matrix, codewords: Uint8Array): void {
  const size = matrix.size;
  let bit = 0;
  let upwards = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const y = upwards ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (reserved.get(x, y)) continue;
        // Up to seven remainder modules after the last codeword stay light.
        matrix.set(x, y, ((codewords[bit >>> 3] ?? 0) >>> (7 - (bit & 7))) & 1);
        bit++;
      }
    }
    upwards = !upwards;
  }
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Returns a copy with the mask and the matching format information applied. */
export function applyMask(layout: Layout, mask: number, ecc: EccLevel): Matrix {
  const matrix = layout.matrix.clone();
  const { size } = matrix;
  const condition = MASKS[mask];
  if (!condition) throw new RangeError('mask must be 0 to 7');
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!layout.reserved.get(x, y) && condition(x, y)) matrix.set(x, y, !matrix.get(x, y));
    }
  }
  const bits = formatBits(ecc, mask);
  for (let bit = 0; bit < 15; bit++) {
    for (const [x, y] of formatPositions(bit, size)) matrix.set(x, y, (bits >>> bit) & 1);
  }
  return matrix;
}

/** Both places where bit `bit` (0 = least significant) of the format information is drawn. */
function formatPositions(bit: number, size: number): readonly (readonly [number, number])[] {
  const nearTopLeft: readonly [number, number] =
    bit < 6
      ? [8, bit]
      : bit === 6
        ? [8, 7]
        : bit === 7
          ? [8, 8]
          : bit === 8
            ? [7, 8]
            : [14 - bit, 8];
  const split: readonly [number, number] = bit < 8 ? [size - 1 - bit, 8] : [8, size - 15 + bit];
  return [nearTopLeft, split];
}

const ECC_INDICATOR: Readonly<Record<EccLevel, number>> = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };

/** BCH (15, 5) code of level and mask, XORed so that it is never all zero. */
export function formatBits(ecc: EccLevel, mask: number): number {
  const data = (ECC_INDICATOR[ecc] << 3) | mask;
  return ((data << 10) | bchRemainder(data, 10, 0b10100110111)) ^ 0b101010000010010;
}

/** BCH (18, 6) code of the version number, drawn from version 7 up. */
export function versionBits(version: number): number {
  return (version << 12) | bchRemainder(version, 12, 0b1111100100101);
}

function bchRemainder(data: number, degree: number, generator: number): number {
  let value = data << degree;
  for (let bit = 31 - Math.clz32(value); bit >= degree; bit--) {
    if ((value >>> bit) & 1) value ^= generator << (bit - degree);
  }
  return value;
}

/** Penalty score used to choose the mask. Lower is better. */
export function penalty(matrix: Matrix): number {
  const { size } = matrix;
  let score = 0;
  let dark = 0;

  for (let line = 0; line < size; line++) {
    for (const vertical of [false, true]) {
      let run = 0;
      let previous = -1;
      let window = 0;
      for (let i = 0; i < size; i++) {
        const module = vertical ? matrix.get(line, i) : matrix.get(i, line);
        // Rule 1: five or more modules of the same colour in a line.
        run = module === previous ? run + 1 : 1;
        previous = module;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
        // Rule 3: a finder-like 1:1:3:1:1 sequence with four light modules on one side.
        window = ((window << 1) | module) & 0x7ff;
        if (i >= 10 && (window === 0b10111010000 || window === 0b00001011101)) score += 40;
        if (!vertical) dark += module;
      }
    }
  }

  // Rule 2: every 2 x 2 block of one colour.
  for (let y = 1; y < size; y++) {
    for (let x = 1; x < size; x++) {
      const module = matrix.get(x, y);
      if (
        module === matrix.get(x - 1, y) &&
        module === matrix.get(x, y - 1) &&
        module === matrix.get(x - 1, y - 1)
      ) {
        score += 3;
      }
    }
  }

  // Rule 4: ten points for each full 5 % by which the dark share differs from one half.
  // |dark / total - 1/2| / (1/20) = |20 dark - 10 total| / total
  const total = size * size;
  return score + Math.floor(Math.abs(20 * dark - 10 * total) / total) * 10;
}
