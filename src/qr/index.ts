import { KitException } from '../result.js';
import { buildCodewords, isAlphanumeric, segmentBits, type QrMode } from './codewords.js';
import { applyMask, layOut, penalty, type Matrix } from './matrix.js';
import { blockLayout, type EccLevel } from './tables.js';

export type { EccLevel } from './tables.js';
export type { QrMode } from './codewords.js';
export { qrToSvg, qrToTerminal, type SvgOptions, type TerminalOptions } from './render.js';

export interface QrOptions {
  /** Error correction level. Default `M`, the level the QR Platba specification asks for. */
  readonly ecc?: EccLevel;
  /** Smallest version to use, 1 to 40. */
  readonly minVersion?: number;
  /** Largest version to use, 1 to 40. */
  readonly maxVersion?: number;
  /** Forces a mask, 0 to 7. By default the one with the lowest penalty is chosen. */
  readonly mask?: number;
  /** Forces a mode. By default alphanumeric is used whenever the text allows it. */
  readonly mode?: QrMode;
}

export interface QrCode {
  readonly version: number;
  readonly ecc: EccLevel;
  readonly mask: number;
  readonly mode: QrMode;
  /** Modules per side, without the quiet zone. */
  readonly size: number;
  isDark(x: number, y: number): boolean;
}

/**
 * Encodes text or bytes as one QR code segment.
 *
 * Text outside the alphanumeric set is encoded as UTF-8 in byte mode, without an ECI header.
 * Numeric and kanji modes, mixed segments and structured append are not implemented.
 *
 * @throws KitException with code `qr-capacity` when the data does not fit.
 */
export function encodeQr(data: string | Uint8Array, options: QrOptions = {}): QrCode {
  const { ecc = 'M', minVersion = 1, maxVersion = 40 } = options;
  if (
    !Number.isInteger(minVersion) ||
    !Number.isInteger(maxVersion) ||
    minVersion < 1 ||
    maxVersion > 40 ||
    minVersion > maxVersion
  ) {
    throw new KitException('qr-version', 'QR versions go from 1 to 40');
  }
  const { mode, payload } = choosePayload(data, options.mode);

  let version = minVersion;
  while (segmentBits(mode, payload.length, version) > blockLayout(version, ecc).data * 8) {
    if (++version > maxVersion) {
      throw new KitException(
        'qr-capacity',
        `${payload.length} characters do not fit into version ${maxVersion}, level ${ecc}`,
      );
    }
  }

  const layout = layOut(version, buildCodewords(mode, payload, version, ecc));
  let mask = options.mask ?? 0;
  let matrix = applyMask(layout, mask, ecc);
  if (options.mask === undefined) {
    let best = penalty(matrix);
    for (let candidate = 1; candidate < 8; candidate++) {
      const masked = applyMask(layout, candidate, ecc);
      const score = penalty(masked);
      if (score < best) {
        best = score;
        mask = candidate;
        matrix = masked;
      }
    }
  }
  return toQrCode(matrix, { version, ecc, mask, mode });
}

function choosePayload(
  data: string | Uint8Array,
  forced: QrMode | undefined,
): { mode: QrMode; payload: string | Uint8Array } {
  if (typeof data !== 'string') {
    if (forced === 'alphanumeric') {
      throw new KitException('qr-mode', 'bytes cannot be encoded in alphanumeric mode');
    }
    return { mode: 'byte', payload: data };
  }
  const possible = isAlphanumeric(data);
  if (forced === 'alphanumeric' && !possible) {
    throw new KitException('qr-mode', 'the text has characters outside the alphanumeric set');
  }
  if (possible && forced !== 'byte') return { mode: 'alphanumeric', payload: data };
  return { mode: 'byte', payload: new TextEncoder().encode(data) };
}

function toQrCode(matrix: Matrix, info: Omit<QrCode, 'size' | 'isDark'>): QrCode {
  const { size } = matrix;
  return {
    ...info,
    size,
    isDark: (x, y) => x >= 0 && y >= 0 && x < size && y < size && matrix.get(x, y) === 1,
  };
}
