/*
 * Constants of QR Code Model 2, versions 1 to 40 (ISO/IEC 18004). The standard is sold by ISO and was
 * not available while this was written. Everything here is therefore checked in test/qr.test.ts
 * against the independent `qrcode` package for all 160 version and level combinations, and by
 * decoding the results with jsQR.
 */

export type EccLevel = 'L' | 'M' | 'Q' | 'H';

// Two entries per version below: error correction codewords per block, number of blocks.
type BlockTable = Readonly<Record<EccLevel, readonly number[]>>;

const ECC_PER_BLOCK: BlockTable = {
  L: [
    7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30,
    26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  M: [
    10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ],
  Q: [
    13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30,
    30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  H: [
    17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
};

const BLOCKS: BlockTable = {
  L: [
    1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15,
    16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
  ],
  M: [
    1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25,
    26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
  ],
  Q: [
    1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34,
    35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  H: [
    1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37,
    40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
};

export interface BlockLayout {
  /** All codewords of the symbol, data and error correction. */
  readonly total: number;
  readonly data: number;
  readonly eccPerBlock: number;
  readonly blocks: number;
}

export function blockLayout(version: number, ecc: EccLevel): BlockLayout {
  const total = totalCodewords(version);
  const eccPerBlock = ECC_PER_BLOCK[ecc][version - 1] ?? 0;
  const blocks = BLOCKS[ecc][version - 1] ?? 0;
  return { total, data: total - eccPerBlock * blocks, eccPerBlock, blocks };
}

export function sizeOf(version: number): number {
  return version * 4 + 17;
}

/** Codewords that fit once all function patterns are subtracted from the square. */
function totalCodewords(version: number): number {
  const size = sizeOf(version);
  const centres = alignmentCentres(version).length;
  let modules = size * size;
  modules -= 3 * 64; // finder patterns with separators
  modules -= 2 * (size - 16); // timing patterns between the finders
  modules -= 31; // two copies of the format information and the dark module
  if (version >= 7) modules -= 36; // two copies of the version information
  if (centres > 0) {
    // All grid positions except the three under finders. Those in row or column 6 share five
    // modules each with a timing pattern.
    modules -= 25 * (centres * centres - 3);
    modules += 5 * 2 * (centres - 2);
  }
  return Math.floor(modules / 8);
}

/** Row and column coordinates of the alignment pattern centres. */
export function alignmentCentres(version: number): readonly number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const last = sizeOf(version) - 7;
  // Evenly spaced from the far edge, rounded up to an even step. Version 32 is the one exception.
  const step = version === 32 ? 26 : Math.ceil((last - 6) / (count - 1) / 2) * 2;
  const centres = [6];
  for (let i = count - 2; i >= 0; i--) centres.push(last - i * step);
  return centres;
}
