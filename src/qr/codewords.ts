import { errorCorrection } from './reed-solomon.js';
import { blockLayout, type EccLevel } from './tables.js';

export type QrMode = 'alphanumeric' | 'byte';

// The position is the value. Two characters are packed into 11 bits, a single one into 6.
const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

export function isAlphanumeric(text: string): boolean {
  return /^[0-9A-Z $%*+\-./:]*$/.test(text);
}

class BitWriter {
  readonly bytes: Uint8Array;
  length = 0;

  constructor(capacity: number) {
    this.bytes = new Uint8Array(capacity);
  }

  write(value: number, bits: number): void {
    for (let i = bits - 1; i >= 0; i--) {
      if ((value >>> i) & 1) {
        const index = this.length >>> 3;
        this.bytes[index] = (this.bytes[index] ?? 0) | (0x80 >>> (this.length & 7));
      }
      this.length++;
    }
  }
}

function countBits(mode: QrMode, version: number): number {
  if (mode === 'byte') return version < 10 ? 8 : 16;
  return version < 10 ? 9 : version < 27 ? 11 : 13;
}

/** Number of bits a segment takes, including the mode indicator and the character count. */
export function segmentBits(mode: QrMode, length: number, version: number): number {
  const payload = mode === 'byte' ? length * 8 : Math.floor(length / 2) * 11 + (length % 2) * 6;
  return 4 + countBits(mode, version) + payload;
}

/** Builds the final codeword sequence: segment, terminator, padding, error correction, interleave. */
export function buildCodewords(
  mode: QrMode,
  data: Uint8Array | string,
  version: number,
  ecc: EccLevel,
): Uint8Array {
  const layout = blockLayout(version, ecc);
  const bits = new BitWriter(layout.data);

  if (typeof data === 'string') {
    bits.write(0b0010, 4);
    bits.write(data.length, countBits(mode, version));
    for (let i = 0; i < data.length; i += 2) {
      const first = ALPHANUMERIC.indexOf(data.charAt(i));
      if (i + 1 < data.length) {
        bits.write(first * 45 + ALPHANUMERIC.indexOf(data.charAt(i + 1)), 11);
      } else {
        bits.write(first, 6);
      }
    }
  } else {
    bits.write(0b0100, 4);
    bits.write(data.length, countBits(mode, version));
    for (const byte of data) bits.write(byte, 8);
  }

  const capacity = layout.data * 8;
  bits.write(0, Math.min(4, capacity - bits.length));
  bits.write(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) bits.write(pad, 8);

  return interleave(bits.bytes, layout.blocks, layout.eccPerBlock);
}

/** Splits the data into blocks (the shorter ones first) and reads them column by column. */
function interleave(data: Uint8Array, blockCount: number, eccPerBlock: number): Uint8Array {
  const shortLength = Math.floor(data.length / blockCount);
  const shortBlocks = blockCount - (data.length % blockCount);
  const blocks: { data: Uint8Array; ecc: Uint8Array }[] = [];
  for (let i = 0, offset = 0; i < blockCount; i++) {
    const length = shortLength + (i < shortBlocks ? 0 : 1);
    const block = data.subarray(offset, offset + length);
    blocks.push({ data: block, ecc: errorCorrection(block, eccPerBlock) });
    offset += length;
  }

  const result = new Uint8Array(data.length + blockCount * eccPerBlock);
  let position = 0;
  for (let i = 0; i <= shortLength; i++) {
    for (const block of blocks) {
      const byte = block.data[i];
      if (byte !== undefined) result[position++] = byte;
    }
  }
  for (let i = 0; i < eccPerBlock; i++) {
    for (const block of blocks) result[position++] = block.ecc[i] ?? 0;
  }
  return result;
}
