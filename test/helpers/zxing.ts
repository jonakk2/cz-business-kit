import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import type { Bitmap } from './raster.js';

// The package fetches its wasm file from a CDN unless it is handed the local copy.
const path = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
const wasm = readFileSync(path);
prepareZXingModule({
  overrides: {
    wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength),
  },
});

/** Reads a QR code with ZXing-C++, the second decoder. */
export async function decodeWithZxing(image: Bitmap): Promise<number[] | null> {
  const [result] = await readBarcodes(
    { data: image.rgba, width: image.width, height: image.height, colorSpace: 'srgb' } as ImageData,
    { formats: ['QRCode'], tryHarder: true },
  );
  return result?.isValid ? [...result.bytes] : null;
}
