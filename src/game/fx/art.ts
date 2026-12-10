/**
 * Small pictures for the effects, drawn in code once and cached as canvases
 * (gulls, fish, butterflies, smoke puffs, light pools, scorch marks, cloud shadows).
 */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Turns rows of characters into a canvas. '.' is transparent. */
export function pixels(rows: string[], colours: Record<string, string>): HTMLCanvasElement {
  const [c, g] = canvas(rows[0].length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.' || !colours[ch]) return;
      g.fillStyle = colours[ch];
      g.fillRect(x, y, 1, 1);
    }),
  );
  return c;
}

/** A seeded random number generator, so baked art looks the same every time. */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GULL = { w: '#f6f6f0', g: '#9aa0b4', k: '#e8a030' };
export const GULL_FRAMES = [
  pixels(['w.......w', '.w.....w.', '..wwkww..', '....w....'], GULL),
  pixels(['.........', 'gwwwkwwwg', '...www...', '.........'], GULL),
  pixels(['...wkw...', '.ww.w.ww.', 'g.......g', '.........'], GULL),
];

export const FISH = pixels(['.bbbb.t', 'bwbbbtt', '.bbbb.t'], { b: '#8ab4f0', w: '#ffffff', t: '#5a7cc8' });

export const BUTTERFLY = [
  [pixels(['pp.pp', 'ppkpp', '.pkp.'], { p: '#f4b8f8', k: '#2e1438' }), pixels(['.p.p.', '.pkp.', '..k..'], { p: '#f4b8f8', k: '#2e1438' })],
  [pixels(['yy.yy', 'yykyy', '.yky.'], { y: '#fff07a', k: '#5a3a0e' }), pixels(['.y.y.', '.yky.', '..k..'], { y: '#fff07a', k: '#5a3a0e' })],
];

/** Pixel discs of radius 1 to 6, for smoke. */
export const PUFFS = Array.from({ length: 7 }, (_, r) => {
  const s = r * 2 + 1;
  const [c, g] = canvas(s, s);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const d = Math.hypot(x - r, y - r);
      if (d > r + 0.3) continue;
      // lit from the top left
      g.fillStyle = x + y < r * 1.4 ? '#e8e8ee' : d > r - 1 ? '#a4a8b8' : '#c8cad4';
      g.fillRect(x, y, 1, 1);
    }
  return c;
});

/** Flat pixel rings of radius 1 to 8, for splashes (squashed to look like they lie on the ground). */
export const RINGS = Array.from({ length: 9 }, (_, r) => {
  const w = r * 2 + 3;
  const h = Math.max(3, r + 2);
  const [c, g] = canvas(w, h);
  g.fillStyle = '#e4f2ff';
  for (let a = 0; a < 64; a++) {
    const t = (a / 64) * Math.PI * 2;
    g.fillRect(Math.round(w / 2 - 0.5 + Math.cos(t) * (r + 0.5)), Math.round(h / 2 - 0.5 + Math.sin(t) * (h / 2 - 1)), 1, 1);
  }
  return c;
});

/**
 * A pool of light: a radial gradient in a few hard bands (pixel-art style),
 * white in the middle. Coloured by drawing it onto a tinted copy.
 */
export function lightPool(colour: [number, number, number], size = 64, bands = 6): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size);
  const r = size / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r;
      if (d >= 1) continue;
      // a little ordered dither between bands keeps the edges from looking like rings
      const dither = ((x & 1) ^ (y & 1)) * (0.5 / bands);
      const v = Math.min(1, Math.floor((1 - d) * bands + dither) / (bands - 1));
      const k = (i: number) => Math.round(colour[i] * v);
      const o = (y * size + x) * 4;
      img.data[o] = k(0);
      img.data[o + 1] = k(1);
      img.data[o + 2] = k(2);
      img.data[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return c;
}

/** An irregular, dithered dark blotch: what a bomb leaves on the ground. */
export function scorch(seed: number): HTMLCanvasElement {
  const rnd = seeded(seed);
  const W = 34;
  const H = 18;
  const [c, g] = canvas(W, H);
  const lobes = Array.from({ length: 5 }, () => ({ x: W / 2 + (rnd() - 0.5) * 12, y: H / 2 + (rnd() - 0.5) * 5, r: 4 + rnd() * 4 }));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = 0;
      for (const l of lobes) v = Math.max(v, 1 - Math.hypot((x - l.x) / 1.6, y - l.y) / l.r);
      if (v <= 0) continue;
      const dark = v > 0.55 ? 'rgba(20,12,10,0.85)' : v > 0.25 ? 'rgba(40,24,16,0.6)' : (x + y) % 2 ? 'rgba(50,30,20,0.4)' : '';
      if (!dark) continue;
      g.fillStyle = dark;
      g.fillRect(x, y, 1, 1);
    }
  return c;
}

/** A tileable patch of big, soft cloud shadows (dark where a cloud is overhead). */
export function cloudShadowTexture(size = 256): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const rnd = seeded(99);
  const octave = (cells: number) => {
    const lat = Array.from({ length: cells * cells }, rnd);
    const at = (x: number, y: number) => lat[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
    return (x: number, y: number) => {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const sx = (fx - ix) * (fx - ix) * (3 - 2 * (fx - ix));
      const sy = (fy - iy) * (fy - iy) * (3 - 2 * (fy - iy));
      const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
      const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
      return top + (bot - top) * sy;
    };
  };
  const o1 = octave(3);
  const o2 = octave(6);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = o1(x, y) * 0.7 + o2(x, y) * 0.3;
      const dither = ((x & 1) ^ (y & 1)) * 0.03;
      // two levels: the soft edge of a cloud and its dark middle
      const a = v + dither > 0.62 ? 70 : v + dither > 0.56 ? 38 : 0;
      const o = (y * size + x) * 4;
      img.data[o] = 16;
      img.data[o + 1] = 22;
      img.data[o + 2] = 52;
      img.data[o + 3] = a;
    }
  g.putImageData(img, 0, 0);
  return c;
}
