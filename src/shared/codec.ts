/** Palette index <-> character. Index 0 ('.') is transparent. */
export const ALPHABET = '.0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/';
export const MAX_COLOURS = ALPHABET.length - 1;

const LOOKUP: Record<string, number> = {};
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET[i]] = i;

export function decodeFrame(rows: string[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < w; x++) out[y * w + x] = LOOKUP[row[x]] ?? 0;
  }
  return out;
}

export function encodeFrame(px: ArrayLike<number>, w: number, h: number): string[] {
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let s = '';
    for (let x = 0; x < w; x++) s += ALPHABET[px[y * w + x]] ?? '.';
    rows.push(s);
  }
  return rows;
}
