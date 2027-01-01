import type { QrCode } from './index.js';

export interface SvgOptions {
  /** Width of the light border in modules. The standard asks for 4. */
  readonly margin?: number;
  /** Width and height attributes in CSS pixels. Without it the image fills its container. */
  readonly size?: number;
  /** Accessible name of the image. */
  readonly title?: string;
}

/** Draws the code as one SVG path, black on white. */
export function qrToSvg(qr: QrCode, options: SvgOptions = {}): string {
  const { margin = 4, size, title } = options;
  const side = qr.size + 2 * margin;
  let path = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.isDark(x, y)) continue;
      const start = x;
      while (qr.isDark(x + 1, y)) x++;
      // One rectangle per horizontal run keeps hairline gaps out of rasterised output.
      path += `M${start + margin} ${y + margin}h${x - start + 1}v1h${start - x - 1}z`;
    }
  }
  const dimensions = size === undefined ? '' : ` width="${size}" height="${size}"`;
  const name = title === undefined ? '' : `<title>${escapeXml(title)}</title>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}"${dimensions}` +
    ` shape-rendering="crispEdges" role="img">${name}` +
    `<path fill="#fff" d="M0 0h${side}v${side}H0z"/><path fill="#000" d="${path}"/></svg>`
  );
}

export interface TerminalOptions {
  /** Width of the light border in modules. Default 4, the width the standard asks for. */
  readonly margin?: number;
  /**
   * `true` (default): explicit black and white ANSI colours, readable on any theme.
   * `false`: plain characters that assume light text on a dark background.
   */
  readonly color?: boolean;
}

/** Draws the code with half block characters, two rows of modules per line of text. */
export function qrToTerminal(qr: QrCode, options: TerminalOptions = {}): string {
  const { margin = 4, color = true } = options;
  const lines: string[] = [];
  for (let y = -margin; y < qr.size + margin; y += 2) {
    let line = '';
    for (let x = -margin; x < qr.size + margin; x++) {
      const upper = !qr.isDark(x, y);
      // Below the last row of an odd-sized symbol only the half that belongs to it is painted.
      const lower = y + 1 < qr.size + margin && !qr.isDark(x, y + 1);
      line += upper ? (lower ? '█' : '▀') : lower ? '▄' : ' ';
    }
    // Light modules are the foreground: 231 is white and 16 black in the fixed 256 colour cube.
    lines.push(color ? `\u001b[38;5;231;48;5;16m${line}\u001b[0m` : line);
  }
  return lines.join('\n');
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
