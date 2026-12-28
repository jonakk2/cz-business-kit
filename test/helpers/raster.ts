import jsQrModule from 'jsqr';
import type { QrCode } from '../../src/qr/index.js';

// jsQR is a CommonJS bundle; under NodeNext its default export arrives wrapped.
const jsQR = jsQrModule as unknown as typeof jsQrModule.default;

export interface Bitmap {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

/** Paints a grid of cells as an RGBA image. This is the only thing the decoder gets to see. */
export function rasterise(
  columns: number,
  rows: number,
  isDark: (x: number, y: number) => boolean,
  scale = 3,
): Bitmap {
  const width = columns * scale;
  const height = rows * scale;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = isDark(Math.floor(x / scale), Math.floor(y / scale)) ? 0 : 255;
      rgba.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

export function rasteriseQr(qr: QrCode, scale?: number): Bitmap {
  const side = qr.size + 8;
  return rasterise(side, side, (x, y) => qr.isDark(x - 4, y - 4), scale);
}

export function decode(image: Bitmap): { bytes: number[]; text: string; version: number } | null {
  const result = jsQR(image.rgba, image.width, image.height, { inversionAttempts: 'dontInvert' });
  return result && { bytes: result.binaryData, text: result.data, version: result.version };
}
