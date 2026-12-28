import fc from 'fast-check';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { encodeQr, qrToSvg, qrToTerminal, type EccLevel, type QrCode } from '../src/qr/index.js';
import { segmentBits } from '../src/qr/codewords.js';
import { penalty, Matrix } from '../src/qr/matrix.js';
import { alignmentCentres, blockLayout } from '../src/qr/tables.js';
import { decode, rasterise, rasteriseQr } from './helpers/raster.js';
import { decodeWithZxing } from './helpers/zxing.js';

const LEVELS: EccLevel[] = ['L', 'M', 'Q', 'H'];
const VERSIONS = Array.from({ length: 40 }, (_, i) => i + 1);
// jsQR 1.4.0 lists 74 instead of 78 among the alignment centres of version 23. It then misplaces some
// data modules, which level L cannot correct. Symbols from other encoders fail the same way (pinned
// in a test below), and with that one number fixed all of them decode. ZXing covers the gap.
const jsQrCanRead = (qr: { version: number; ecc: EccLevel }): boolean =>
  !(qr.version === 23 && qr.ecc === 'L');
const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

/** Small deterministic generator, so that a failure can be repeated. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const randomBytes = (length: number, next: () => number) =>
  Uint8Array.from({ length }, () => Math.floor(next() * 256));
const randomText = (length: number, next: () => number) =>
  Array.from({ length }, () => ALPHANUMERIC[Math.floor(next() * 45)]).join('');

function capacity(mode: 'byte' | 'alphanumeric', version: number, ecc: EccLevel): number {
  const bits = blockLayout(version, ecc).data * 8;
  let length = 0;
  while (segmentBits(mode, length + 1, version) <= bits) length++;
  return length;
}

function toRows(qr: QrCode): string[] {
  return Array.from({ length: qr.size }, (_, y) =>
    Array.from({ length: qr.size }, (_, x) => (qr.isDark(x, y) ? '#' : '.')).join(''),
  );
}

describe('QR encoder', () => {
  it('has the published maximum capacities', () => {
    // Version 40: 4296 alphanumeric characters or 2953 bytes at level L, 1852 or 1273 at level H.
    expect(capacity('alphanumeric', 40, 'L')).toBe(4296);
    expect(capacity('byte', 40, 'L')).toBe(2953);
    expect(capacity('alphanumeric', 40, 'H')).toBe(1852);
    expect(capacity('byte', 40, 'H')).toBe(1273);
    expect(capacity('alphanumeric', 1, 'M')).toBe(20);
    expect(capacity('byte', 1, 'M')).toBe(14);
  });

  describe.each(LEVELS)('level %s, all 40 versions filled to capacity', (ecc) => {
    it('draws the same modules as the qrcode package for all eight masks', () => {
      for (const version of VERSIONS) {
        const next = random(version);
        const bytes = randomBytes(capacity('byte', version, ecc), next);
        const text = randomText(capacity('alphanumeric', version, ecc), next);
        for (const [data, segment] of [
          [bytes, { data: bytes, mode: 'byte' }],
          [text, { data: text, mode: 'alphanumeric' }],
        ] as const) {
          for (let mask = 0; mask < 8; mask++) {
            const ours = encodeQr(data, { ecc, mask });
            const theirs = QRCode.create([segment], {
              errorCorrectionLevel: ecc,
              version,
              maskPattern: mask as QRCode.QRCodeMaskPattern,
            }).modules;
            expect(ours.version).toBe(version);
            expect(toRows(ours).join('')).toBe(
              Array.from(theirs.data, (module) => (module ? '#' : '.')).join(''),
            );
          }
        }
      }
    });

    it('is read back by jsQR and ZXing, bytes and alphanumeric', async () => {
      for (const version of VERSIONS) {
        const next = random(1000 + version);
        const bytes = [...randomBytes(capacity('byte', version, ecc), next)];
        const text = randomText(capacity('alphanumeric', version, ecc), next);
        for (const [data, expected] of [
          [Uint8Array.from(bytes), bytes],
          [text, [...new TextEncoder().encode(text)]],
        ] as const) {
          const qr = encodeQr(data, { ecc });
          const image = rasteriseQr(qr);
          expect(await decodeWithZxing(image)).toEqual(expected);
          if (!jsQrCanRead(qr)) continue;
          const jsqr = decode(image);
          expect(jsqr?.version).toBe(version);
          expect(jsqr?.bytes).toEqual(expected);
        }
      }
    }, 240_000);
  });

  it('is read back by both for random payloads, levels, versions and masks', async () => {
    const payload = fc.oneof(
      fc.string({ minLength: 1, maxLength: 200, unit: 'grapheme' }),
      fc.stringMatching(/^[0-9A-Z $%*+\-./:]{1,300}$/),
    );
    await fc.assert(
      fc.asyncProperty(
        payload,
        fc.constantFrom(...LEVELS),
        fc.integer({ min: 1, max: 40 }),
        fc.option(fc.integer({ min: 0, max: 7 }), { nil: undefined }),
        async (text, ecc, minVersion, mask) => {
          const qr = encodeQr(text, { ecc, minVersion, ...(mask === undefined ? {} : { mask }) });
          expect(qr.version).toBeGreaterThanOrEqual(minVersion);
          const expected = [...new TextEncoder().encode(text)];
          const image = rasteriseQr(qr);
          expect(await decodeWithZxing(image)).toEqual(expected);
          if (jsQrCanRead(qr)) expect(decode(image)?.bytes).toEqual(expected);
        },
      ),
      { numRuns: 250 },
    );
  }, 240_000);

  it('jsQR cannot read version 23, level L, from the qrcode package either', async () => {
    const { modules } = QRCode.create('SAME FAULT', {
      version: 23,
      errorCorrectionLevel: 'L',
    });
    const side = modules.size + 8;
    const image = rasterise(side, side, (x, y) => {
      const inside = x >= 4 && y >= 4 && x < side - 4 && y < side - 4;
      return inside && Boolean(modules.get(y - 4, x - 4));
    });
    expect(decode(image)).toBeNull();
    expect(await decodeWithZxing(image)).toEqual([...new TextEncoder().encode('SAME FAULT')]);
  });

  it('survives damage within the error correction budget', () => {
    const next = random(7);
    const text = 'SPD*1.0*ACC:CZ6508000000192000145399*AM:450.00*CC:CZK';
    const qr = encodeQr(text, { ecc: 'H', minVersion: 6 });
    // Flip about 3 % of the modules outside the finder patterns.
    const damaged = new Set<number>();
    while (damaged.size < Math.floor(qr.size * qr.size * 0.03)) {
      const x = Math.floor(next() * qr.size);
      const y = Math.floor(next() * qr.size);
      if (x > 8 && y > 8 && x < qr.size - 9 && y < qr.size - 9) damaged.add(y * qr.size + x);
    }
    const flipped = {
      ...qr,
      isDark: (x: number, y: number) =>
        qr.isDark(x, y) !== (x >= 0 && x < qr.size && damaged.has(y * qr.size + x)),
    };
    expect(decode(rasteriseQr(flipped))?.text).toBe(text);
  });

  it('picks the smallest version and moves up one character past the capacity', () => {
    for (const version of [1, 9, 10, 26, 27, 39]) {
      const full = 'A'.repeat(capacity('alphanumeric', version, 'M'));
      expect(encodeQr(full).version).toBe(version);
      expect(encodeQr(`${full}A`).version).toBe(version + 1);
    }
  });

  it('chooses the mask with the lowest penalty, the lowest number on a tie', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 60 }), (text) => {
        const scores = Array.from({ length: 8 }, (_, mask) =>
          naivePenalty(encodeQr(text, { mask })),
        );
        expect(encodeQr(text).mask).toBe(scores.indexOf(Math.min(...scores)));
      }),
      { numRuns: 60 },
    );
  });

  it('scores simple patterns as the rules say', () => {
    // 5 x 5, all dark: ten lines of five (3 each), sixteen 2 x 2 blocks (3 each), 100 % dark (100).
    expect(penalty(new Matrix(5, new Uint8Array(25).fill(1)))).toBe(30 + 48 + 100);
  });

  it('reports what it cannot encode', () => {
    expect(() => encodeQr('A'.repeat(4297), { ecc: 'L' })).toThrow(/do not fit/);
    expect(() => encodeQr('ABC', { maxVersion: 1, minVersion: 2 })).toThrow(/1 to 40/);
    expect(() => encodeQr('abc', { mode: 'alphanumeric' })).toThrow(/alphanumeric/);
    expect(() => encodeQr('A'.repeat(30), { maxVersion: 1 })).toThrow(/version 1/);
  });

  it('encodes empty input', () => {
    expect(encodeQr('').version).toBe(1);
  });
});

describe('alignment pattern positions', () => {
  it.each([
    [1, []],
    [2, [6, 18]],
    [7, [6, 22, 38]],
    [14, [6, 26, 46, 66]],
    [32, [6, 34, 60, 86, 112, 138]],
    [36, [6, 24, 50, 76, 102, 128, 154]],
    [39, [6, 26, 54, 82, 110, 138, 166]],
    [40, [6, 30, 58, 86, 114, 142, 170]],
  ])('version %i', (version, expected) => {
    expect(alignmentCentres(version)).toEqual(expected);
  });
});

describe('rendering', () => {
  const text = 'SPD*1.0*ACC:CZ6508000000192000145399*AM:450.00*CC:CZK*MSG:PLATBA ZA ZBOZI';

  it.each([true, false])('terminal output is a scannable code (color: %s)', (color) => {
    for (const version of [3, 4, 10]) {
      const output = qrToTerminal(encodeQr(text, { minVersion: version }), { color });
      // eslint-disable-next-line no-control-regex
      const lines = output.replace(/\u001b\[[0-9;]*m/g, '').split('\n');
      const width = lines[0]?.length ?? 0;
      const image = rasterise(width, lines.length * 2, (x, y) => {
        const char = lines[Math.floor(y / 2)]?.[x] ?? ' ';
        return !(char === '█' || char === (y % 2 === 0 ? '▀' : '▄'));
      });
      expect(decode(image)?.text).toBe(text);
    }
  });

  it('SVG output is a scannable code', () => {
    const svg = qrToSvg(encodeQr(text), { title: 'a < b & c' });
    expect(svg).toContain('<title>a &lt; b &amp; c</title>');
    const side = Number(/viewBox="0 0 (\d+) /.exec(svg)?.[1]);
    const dark = new Set<string>();
    for (const [, x, y, run] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(run); i++) dark.add(`${Number(x) + i},${y ?? ''}`);
    }
    expect(decode(rasterise(side, side, (x, y) => dark.has(`${x},${y}`)))?.text).toBe(text);
  });
});

/** The four rules written again on strings, to compare with the bit-twiddling version. */
function naivePenalty(qr: QrCode): number {
  const rows = toRows(qr);
  const columns = rows.map((_, x) => rows.map((row) => row[x]).join(''));
  let score = 0;
  for (const line of [...rows, ...columns]) {
    for (const [run] of line.matchAll(/#{5,}|\.{5,}/g)) score += run.length - 2;
    for (let i = 0; i + 11 <= line.length; i++) {
      const window = line.slice(i, i + 11);
      if (window === '#.###.#....' || window === '....#.###.#') score += 40;
    }
  }
  for (let y = 0; y + 1 < rows.length; y++) {
    for (let x = 0; x + 1 < rows.length; x++) {
      const block = `${rows[y]?.slice(x, x + 2) ?? ''}${rows[y + 1]?.slice(x, x + 2) ?? ''}`;
      if (block === '####' || block === '....') score += 3;
    }
  }
  const dark = rows.join('').replaceAll('.', '').length / qr.size ** 2;
  return score + Math.floor(Math.abs(dark * 100 - 50) / 5 + 1e-9) * 10;
}
