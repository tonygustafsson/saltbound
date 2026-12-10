/**
 * Generates the starting art and maps for Saltbound.
 *
 *   npm run gen
 *
 * WARNING: this overwrites public/data/sprites.json, tiles.json and the two
 * starter maps. Run it once to bootstrap, then edit everything in the editor.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodeFrame } from '../src/shared/codec.ts';
import { HERO_CUT_ROWS, SWING } from '../src/shared/heroPoses.ts';
import type { Dir, DialogueScript, EnemyKind, Entity, SignProps, MapData, SpriteDef, StampDef, TileData, TileDef } from '../src/shared/types.ts';

// ---------------------------------------------------------------- palette
const palette: string[] = ['transparent'];
const rampOf: number[][] = [];
function ramp(...hex: string[]): number[] {
  const idx = hex.map((h) => palette.push(h) - 1);
  for (const i of idx) rampOf[i] = idx;
  return idx;
}
const INK = ramp('#140c1c')[0];
const GREY = ramp('#262838', '#464a60', '#6e7488', '#9ea4b4', '#d2d6de');
const GRASS = ramp('#16402c', '#1f5e34', '#2f7d3a', '#4d9c3f', '#7cbd4a', '#b4dc6a');
const WATER = ramp('#12224e', '#1b3f82', '#2662b4', '#3b8ad6', '#72bde8', '#c4ecfa');
const DIRT = ramp('#3e2418', '#6a4026', '#9a6638', '#c48f52', '#e2bb7c', '#f4e0aa');
const WOOD = ramp('#2e1a14', '#53301f', '#7d4c2c', '#a8703e', '#cf9a5a');
const RED = ramp('#3e1020', '#7a1c2c', '#b82e34', '#e45a3e', '#ff9c6a');
const SKIN = ramp('#5a2e28', '#a2604a', '#d89470', '#f6c49c');
const BLUE = ramp('#181a44', '#283c86', '#3e62c0', '#6c94ea', '#a8c8ff');
const PLUM = ramp('#2e1438', '#562a66', '#8442a0', '#b46ccc');
const GOLD = ramp('#5a3a0e', '#a0701a', '#e0b030', '#fff07a');
const SLIME = ramp('#2a1040', '#5a2280', '#9a3cb8', '#d070e0', '#f4b8f8');
const TEAL = ramp('#0c2a30', '#14505a', '#1f7a80', '#3cb0a8');
const CREAM = ramp('#8a7a6a', '#c2ae94', '#e6d6ba', '#fbf1dc');
if (palette.length > 65) throw new Error(`Palette too big: ${palette.length - 1}`);

// ---------------------------------------------------------------- helpers
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

class Img {
  d: Uint8Array;
  constructor(public w: number, public h: number) {
    this.d = new Uint8Array(w * h);
  }
  get(x: number, y: number) {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.d[y * this.w + x];
  }
  set(x: number, y: number, c: number) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c;
  }
  /** Wrapping set, for tileable textures. */
  wset(x: number, y: number, c: number) {
    this.set(((x % this.w) + this.w) % this.w, ((y % this.h) + this.h) % this.h, c);
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1) this.set(x, y, c);
      }
  }
  /** Ellipse shaded like a sphere lit from the top left. */
  shade(cx: number, cy: number, rx: number, ry: number, r: number[], bias = 0) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        const d = nx * nx + ny * ny;
        if (d > 1) continue;
        const l = -nx * 0.5 - ny * 0.7 + Math.sqrt(1 - d) * 0.6;
        const t = (l + 0.55) / 1.5 + bias;
        this.set(x, y, r[clamp(Math.floor(t * r.length), 0, r.length - 1)]);
      }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) (err += dy), (x0 += sx);
      if (e2 <= dx) (err += dx), (y0 += sy);
    }
  }
  blit(src: Img, dx: number, dy: number) {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c) this.set(dx + x, dy + y, c);
      }
  }
  clone() {
    const o = new Img(this.w, this.h);
    o.d.set(this.d);
    return o;
  }
  /** Adds a 1px outline around opaque pixels. */
  outline(colour: (neighbour: number) => number = () => INK) {
    const o = this.clone();
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y)) continue;
        const n = this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1);
        if (n) o.set(x, y, colour(n));
      }
    return o;
  }
  flipH() {
    const o = new Img(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) o.set(this.w - 1 - x, y, this.get(x, y));
    return o;
  }
  /** Rotates 90 degrees clockwise (square images only). */
  rot() {
    const o = new Img(this.h, this.w);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) o.set(this.h - 1 - y, x, this.get(x, y));
    return o;
  }
  rows() {
    return encodeFrame(this.d, this.w, this.h);
  }
}

/** Selective outline: darkest shade of the neighbour's ramp. */
const selOut = (n: number) => (rampOf[n]?.[0] === n ? INK : (rampOf[n]?.[0] ?? INK));

// ---------------------------------------------------------------- sprites
const sprites: Record<string, SpriteDef> = {};
function addSprite(name: string, frames: Img[], fps?: number) {
  sprites[name] = { w: frames[0].w, h: frames[0].h, ...(fps ? { fps } : {}), frames: frames.map((f) => f.rows()) };
}

// ---------- textures
function grassTex(seed: number, tufts: number): Img {
  const r = rng(seed);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, GRASS[3]);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const v = r();
      if (v < 0.08) I.set(x, y, GRASS[2]);
      else if (v < 0.13) I.set(x, y, GRASS[4]);
    }
  for (let t = 0; t < tufts; t++) {
    const x = Math.floor(r() * 16);
    const y = Math.floor(r() * 16);
    I.wset(x - 1, y, GRASS[4]);
    I.wset(x + 1, y, GRASS[4]);
    I.wset(x, y + 1, GRASS[5]);
    I.wset(x - 1, y + 1, GRASS[2]);
    I.wset(x + 1, y + 1, GRASS[2]);
    I.wset(x, y + 2, GRASS[2]);
  }
  return I;
}

function dirtTex(seed: number): Img {
  const r = rng(seed);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, DIRT[3]);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const v = r();
      if (v < 0.1) I.set(x, y, DIRT[2]);
      else if (v < 0.17) I.set(x, y, DIRT[4]);
    }
  for (let p = 0; p < 4; p++) {
    const x = Math.floor(r() * 16);
    const y = Math.floor(r() * 16);
    I.wset(x, y, DIRT[4]);
    I.wset(x + 1, y, DIRT[5]);
    I.wset(x, y + 1, DIRT[2]);
    I.wset(x + 1, y + 1, DIRT[1]);
  }
  return I;
}

function waterTex(frame: number): Img {
  const r = rng(77);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, WATER[2]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (r() < 0.05) I.set(x, y, WATER[1]);
  const waves = [
    [1, 2, 4],
    [9, 5, 5],
    [3, 9, 4],
    [11, 12, 4],
    [6, 14, 3],
  ];
  waves.forEach(([x, y, len], i) => {
    const shift = (i % 2 ? frame : -frame) + Math.round(Math.sin((frame + i) * 1.57));
    for (let k = 0; k < len; k++) I.wset(x + k + shift, y, k === 1 || k === 2 ? WATER[4] : WATER[3]);
    I.wset(x + shift + 1, y + 1, WATER[1]);
  });
  const sparkles = [
    [4, 6],
    [13, 3],
    [7, 11],
    [14, 9],
  ];
  const [sx, sy] = sparkles[frame % sparkles.length];
  I.set(sx, sy, WATER[5]);
  return I;
}

function floorTex(variant: number): Img {
  const r = rng(300 + variant);
  const I = new Img(16, 16);
  for (let p = 0; p < 4; p++) {
    const y0 = p * 4;
    I.rect(0, y0, 16, 4, WOOD[3]);
    I.rect(0, y0, 16, 1, WOOD[1]);
    I.rect(0, y0 + 1, 16, 1, WOOD[4]);
    const seam = (p * 7 + variant * 5 + 3) % 16;
    I.rect(seam, y0, 1, 4, WOOD[1]);
    I.set(seam + 1, y0 + 1, WOOD[3]);
    for (let k = 0; k < 3; k++) I.set(Math.floor(r() * 16), y0 + 2 + Math.floor(r() * 2), WOOD[2]);
  }
  return I;
}

// ---------- autotiles
type Piece = 'fill' | 'outer' | 'sides' | 'ends' | 'inner';
const PIECES: Piece[] = ['fill', 'outer', 'sides', 'ends', 'inner'];
const JIT = [0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0];

function pieceMask(p: Piece, w: number, r: number): boolean[] {
  const m: boolean[] = [];
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const dl = x;
      const dr = 15 - x;
      const dt = y;
      const db = 15 - y;
      const openLR = p === 'outer' || p === 'sides';
      const openTB = p === 'outer' || p === 'ends';
      let inside = true;
      if (openLR && Math.min(dl, dr) < w + JIT[y]) inside = false;
      if (openTB && Math.min(dt, db) < w + JIT[x]) inside = false;
      const cx = Math.min(dl, dr);
      const cy = Math.min(dt, db);
      if (p === 'outer' && cx < w + r && cy < w + r) {
        const ax = w + r - cx - 0.5;
        const ay = w + r - cy - 0.5;
        if (ax * ax + ay * ay > r * r) inside = false;
      }
      if (p === 'inner' && cx < w && cy < w && cx + cy < 2 * w - 1) inside = false;
      m.push(inside);
    }
  return m;
}

function distances(mask: boolean[], want: boolean): number[] {
  const out: number[] = [];
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (mask[y * 16 + x] !== want) {
        out.push(-1);
        continue;
      }
      let best = 9;
      for (let j = -4; j <= 4; j++)
        for (let i = -4; i <= 4; i++) {
          const xx = x + i;
          const yy = y + j;
          if (xx < 0 || yy < 0 || xx > 15 || yy > 15) continue;
          if (mask[yy * 16 + xx] !== want) best = Math.min(best, Math.max(Math.abs(i), Math.abs(j)) - 1);
        }
      out.push(best);
    }
  return out;
}

function autotile(opts: {
  frames: number;
  inside: (f: number) => Img;
  outside: Img;
  edgeIn: (depth: number, f: number, x: number, y: number) => number | null;
  edgeOut?: (depth: number) => number | null;
  w?: number;
  r?: number;
}): Img[] {
  const out: Img[] = [];
  const masks = PIECES.map((p) => pieceMask(p, opts.w ?? 3, opts.r ?? 4));
  const dIn = masks.map((m) => distances(m, true));
  const dOut = masks.map((m) => distances(m, false));
  for (let f = 0; f < opts.frames; f++) {
    const inside = opts.inside(f);
    masks.forEach((mask, p) => {
      const I = new Img(16, 16);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const i = y * 16 + x;
          if (mask[i]) I.set(x, y, opts.edgeIn(dIn[p][i], f, x, y) ?? inside.get(x, y));
          else I.set(x, y, opts.edgeOut?.(dOut[p][i]) ?? opts.outside.get(x, y));
        }
      out.push(I);
    });
  }
  return out;
}

// ---------- terrain sprites
for (let v = 0; v < 4; v++) addSprite(`grass${v}`, [grassTex(10 + v, [1, 3, 5, 7][v])]);

function flowers(petal: number[], seed: number): Img[] {
  return [0, 1].map((f) => {
    const I = grassTex(40, 2);
    const r = rng(seed);
    for (let k = 0; k < 4; k++) {
      const x = 2 + Math.floor(r() * 12) + (f && k % 2 ? 1 : 0);
      const y = 2 + Math.floor(r() * 11);
      I.set(x, y + 2, GRASS[1]);
      I.set(x - 1, y, petal[1]);
      I.set(x + 1, y, petal[1]);
      I.set(x, y - 1, petal[2]);
      I.set(x, y + 1, petal[0]);
      I.set(x, y, GOLD[2]);
    }
    return I;
  });
}
addSprite('flowers_white', flowers([CREAM[1], CREAM[2], CREAM[3]], 5), 2);
addSprite('flowers_red', flowers([RED[1], RED[2], RED[3]], 9), 2);

const grassEdge = grassTex(10, 2);
addSprite(
  'path',
  autotile({
    frames: 1,
    inside: () => dirtTex(21),
    outside: grassEdge,
    edgeIn: (d) => (d === 0 ? DIRT[1] : d === 1 ? DIRT[2] : null),
    edgeOut: (d) => (d === 0 ? GRASS[4] : null),
  }),
);

addSprite(
  'water',
  autotile({
    frames: 4,
    inside: waterTex,
    outside: grassEdge,
    edgeIn: (d, f, x, y) => {
      if (d === 0) return DIRT[2];
      if (d === 1) return WATER[1];
      if (d === 2) return (x + y + f) % 4 === 0 ? WATER[5] : WATER[3];
      return null;
    },
    edgeOut: (d) => (d === 0 ? GRASS[2] : null),
  }),
  4,
);

// bridge: vertical boards with rails top and bottom
{
  const I = new Img(16, 16);
  for (let x = 0; x < 16; x++) {
    const board = x % 4;
    I.rect(x, 2, 1, 12, board === 0 ? WOOD[1] : board === 1 ? WOOD[4] : WOOD[3]);
  }
  I.rect(0, 0, 16, 2, WOOD[1]);
  I.rect(0, 0, 16, 1, WOOD[3]);
  I.rect(0, 14, 16, 2, WOOD[0]);
  I.rect(0, 14, 16, 1, WOOD[2]);
  for (const x of [1, 9]) {
    I.set(x, 3, GREY[3]);
    I.set(x, 12, GREY[3]);
  }
  addSprite('bridge', [I]);
}

// bush
{
  const I = new Img(16, 16);
  I.ellipse(8, 13.5, 7, 2.5, GRASS[1]);
  I.shade(5, 9, 4.5, 4, GRASS);
  I.shade(11, 9, 4.5, 4, GRASS);
  I.shade(8, 6.5, 5, 4.5, GRASS, 0.05);
  for (const [x, y] of [
    [5, 8],
    [10, 6],
    [11, 10],
  ])
    I.set(x, y, RED[3]);
  addSprite('bush', [I.outline(selOut)]);
}

// rock
{
  const I = new Img(16, 16);
  I.ellipse(8, 13, 7, 2.5, GRASS[1]);
  I.shade(8, 9, 6.5, 5, GREY, 0.05);
  I.line(6, 7, 8, 10, GREY[1]);
  I.line(8, 10, 7, 12, GREY[1]);
  I.set(5, 6, GREY[4]);
  addSprite('rock', [I.outline(selOut)]);
}

// tree (2x2 tiles)
{
  const I = new Img(32, 32);
  I.ellipse(16, 29, 11, 2.5, GRASS[1]);
  I.rect(13, 19, 6, 10, WOOD[2]);
  I.rect(13, 19, 2, 10, WOOD[3]);
  I.rect(17, 19, 2, 10, WOOD[1]);
  I.rect(11, 28, 2, 1, WOOD[1]);
  I.rect(19, 28, 2, 1, WOOD[1]);
  I.set(15, 24, WOOD[1]);
  I.shade(16, 13, 13.5, 10.5, GRASS, -0.05);
  const r = rng(5);
  const clumps = [
    [9, 9, 6, 5],
    [22, 8, 6, 5],
    [16, 5, 6, 4],
    [8, 16, 5.5, 4],
    [24, 15, 5.5, 4],
    [16, 18, 6, 3.5],
  ];
  for (const [cx, cy, rx, ry] of clumps) I.shade(cx, cy, rx, ry, GRASS, 0.05);
  for (let y = 0; y < 26; y++)
    for (let x = 0; x < 32; x++) {
      const c = I.get(x, y);
      const i = GRASS.indexOf(c);
      if (i > 1 && r() < 0.12) I.set(x, y, GRASS[i - 1]);
    }
  addSprite('tree', [I.outline(() => TEAL[0])]);
}

// house (5x5 tiles)
{
  const I = new Img(80, 80);
  // wall shadow on the ground
  I.rect(4, 78, 72, 2, GRASS[1]);
  // timber-framed walls
  I.rect(6, 44, 68, 34, CREAM[2]);
  for (let y = 44; y < 78; y++) I.set(73, y, CREAM[1]);
  for (const x of [6, 38, 72]) I.rect(x, 44, 2, 34, WOOD[1]);
  for (const x of [6, 38]) I.rect(x, 44, 1, 34, WOOD[2]);
  I.rect(6, 50, 68, 2, WOOD[1]);
  I.rect(6, 50, 68, 1, WOOD[2]);
  // stone foundation
  for (let y = 70; y < 78; y++)
    for (let x = 6; x < 74; x++) {
      const row = Math.floor((y - 70) / 4);
      const edge = (y - 70) % 4 === 0 || (x + row * 4) % 8 === 0;
      I.set(x, y, edge ? GREY[1] : (x + y) % 5 === 0 ? GREY[3] : GREY[2]);
    }
  // windows
  for (const wx of [14, 54]) {
    I.rect(wx - 1, 55, 14, 12, WOOD[1]);
    I.rect(wx, 56, 12, 10, BLUE[2]);
    I.rect(wx, 56, 12, 3, BLUE[3]);
    I.line(wx + 1, 64, wx + 6, 57, BLUE[4]);
    I.rect(wx + 5, 56, 2, 10, WOOD[1]);
    I.rect(wx, 60, 12, 1, WOOD[1]);
    // flower box
    I.rect(wx - 1, 67, 14, 3, WOOD[2]);
    for (let k = 0; k < 6; k++) I.set(wx + k * 2, 66, k % 2 ? RED[3] : GRASS[4]);
  }
  // door (tile column 2, rows 3-4)
  I.rect(33, 54, 14, 24, WOOD[0]);
  I.rect(34, 56, 12, 22, WOOD[2]);
  I.ellipse(40, 57, 6, 3, WOOD[2]);
  for (const x of [37, 40, 43]) I.rect(x, 56, 1, 22, WOOD[1]);
  I.rect(34, 56, 1, 22, WOOD[3]);
  I.set(44, 67, GOLD[3]);
  I.set(44, 68, GOLD[1]);
  I.rect(32, 77, 16, 2, GREY[3]);
  // roof with shingles
  for (let y = 4; y < 46; y++) {
    const inset = Math.max(0, Math.floor((10 - y) / 2));
    for (let x = inset; x < 80 - inset; x++) {
      const row = Math.floor((y - 4) / 5);
      const ly = (y - 4) % 5;
      const shift = row % 2 ? 4 : 0;
      let c = RED[2];
      if (ly === 0) c = RED[3];
      if (ly === 4) c = RED[1];
      if ((x + shift) % 8 === 0 && ly > 0) c = RED[1];
      if (y > 30 && c === RED[2]) c = (x + y) % 3 ? RED[2] : RED[1];
      if (y < 12 && c === RED[2]) c = RED[3];
      I.set(x, y, c);
    }
  }
  I.rect(0, 42, 80, 4, RED[1]);
  I.rect(0, 42, 80, 1, RED[3]);
  I.rect(2, 46, 76, 2, WOOD[0]);
  I.rect(4, 4, 72, 2, RED[4]);
  // chimney
  I.rect(56, 0, 9, 14, GREY[2]);
  I.rect(56, 0, 9, 2, GREY[0]);
  I.rect(56, 2, 2, 12, GREY[3]);
  for (const y of [5, 9]) I.rect(56, y, 9, 1, GREY[1]);
  addSprite('house', [I.outline(selOut)]);
}

// ---------- interior sprites
addSprite('floor0', [floorTex(0)]);
addSprite('floor1', [floorTex(1)]);
addSprite(
  'rug',
  autotile({
    frames: 1,
    inside: () => {
      const I = new Img(16, 16);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const d = Math.abs(((x + 4) % 8) - 4) + Math.abs(((y + 4) % 8) - 4);
          I.set(x, y, d === 3 ? GOLD[1] : d < 2 ? RED[3] : RED[2]);
        }
      return I;
    },
    outside: floorTex(0),
    edgeIn: (d) => (d === 0 ? GOLD[1] : d === 1 ? GOLD[2] : d === 2 ? RED[1] : null),
    edgeOut: (d) => (d === 0 ? WOOD[1] : null),
    w: 2,
    r: 2,
  }),
);

{
  const I = new Img(16, 16);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const row = Math.floor(y / 4);
      const edge = y % 4 === 0 || (x + row * 4) % 8 === 0;
      I.set(x, y, edge ? GREY[0] : (x * 3 + y) % 7 === 0 ? GREY[2] : GREY[1]);
    }
  addSprite('wall_top', [I]);
}

function wallUpper(): Img {
  const I = new Img(16, 16);
  const r = rng(61);
  I.rect(0, 0, 16, 16, CREAM[2]);
  for (let y = 4; y < 16; y++) for (let x = 0; x < 16; x++) if (r() < 0.06) I.set(x, y, CREAM[1]);
  I.rect(0, 0, 16, 3, WOOD[1]);
  I.rect(0, 3, 16, 1, WOOD[0]);
  I.rect(0, 0, 16, 1, WOOD[2]);
  return I;
}
addSprite('wall_upper', [wallUpper()]);
{
  const I = wallUpper();
  I.rect(2, 5, 12, 10, WOOD[1]);
  I.rect(3, 6, 10, 8, BLUE[3]);
  I.rect(3, 6, 10, 3, BLUE[4]);
  I.rect(7, 6, 2, 8, WOOD[1]);
  I.rect(3, 6, 2, 8, RED[2]);
  I.rect(11, 6, 2, 8, RED[2]);
  I.rect(3, 6, 1, 8, RED[3]);
  addSprite('wall_window', [I]);
}
{
  const I = wallUpper();
  I.rect(1, 12, 14, 2, WOOD[2]);
  I.rect(1, 12, 14, 1, WOOD[3]);
  I.rect(1, 14, 14, 1, WOOD[0]);
  const bottles: [number, number[]][] = [
    [2, BLUE],
    [5, GOLD],
    [8, RED],
    [11, GRASS],
  ];
  for (const [x, c] of bottles) {
    I.rect(x, 8, 3, 4, c[2]);
    I.rect(x, 8, 1, 4, c[3]);
    I.rect(x + 1, 6, 1, 2, c[1]);
  }
  addSprite('wall_shelf', [I]);
}
{
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 6, CREAM[2]);
  I.rect(0, 6, 16, 2, WOOD[3]);
  I.rect(0, 6, 16, 1, WOOD[4]);
  I.rect(0, 8, 16, 7, WOOD[2]);
  for (const x of [0, 8]) I.rect(x, 8, 1, 7, WOOD[1]);
  for (const x of [1, 9]) I.rect(x, 9, 6, 1, WOOD[3]);
  I.rect(0, 15, 16, 1, WOOD[0]);
  addSprite('wall_lower', [I]);
}
{
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 3, WOOD[4]);
  I.rect(0, 3, 16, 1, WOOD[1]);
  I.rect(0, 4, 16, 12, WOOD[2]);
  for (const x of [3, 11]) {
    I.rect(x, 6, 4, 7, WOOD[1]);
    I.rect(x + 1, 7, 2, 5, WOOD[3]);
  }
  I.rect(0, 14, 16, 2, WOOD[0]);
  addSprite('counter', [I]);
}
{
  const I = new Img(16, 16);
  I.rect(0, 10, 16, 6, WOOD[3]);
  I.rect(0, 10, 16, 1, WOOD[4]);
  I.rect(0, 13, 16, 1, WOOD[4]);
  addSprite('counter_top', [I]);
}
{
  const I = floorTex(0);
  I.rect(1, 3, 14, 10, RED[1]);
  I.rect(2, 4, 12, 8, RED[2]);
  for (const y of [6, 9]) I.rect(2, y, 12, 1, GOLD[2]);
  addSprite('doormat', [I]);
}
{
  const I = new Img(16, 16);
  I.ellipse(8, 14, 6, 2, WOOD[1]);
  I.shade(8, 9.5, 5.5, 5, DIRT.slice(1));
  I.rect(5, 3, 6, 2, DIRT[2]);
  I.rect(5, 3, 6, 1, DIRT[4]);
  I.rect(4, 9, 8, 1, DIRT[1]);
  addSprite('pot', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.ellipse(8, 14.5, 6, 1.5, WOOD[1]);
  I.rect(3, 4, 10, 11, WOOD[2]);
  I.rect(3, 4, 3, 11, WOOD[3]);
  I.rect(11, 4, 2, 11, WOOD[1]);
  for (const y of [6, 12]) I.rect(3, y, 10, 1, GREY[2]);
  I.ellipse(8, 3.5, 5, 2, WOOD[3]);
  I.ellipse(8, 3.5, 3.5, 1.2, WOOD[1]);
  addSprite('barrel', [I.outline(selOut)]);
}

// ---------- player: Wren, a small young pirate in a tricorn hat
const HAIR = WOOD.slice(0, 4);
const HAT = [INK, GREY[0], GREY[1], GREY[2]];

function arm(I: Img, sx: number, sy: number, hx: number, hy: number) {
  I.line(sx, sy, hx, hy, BLUE[2]);
  I.rect(hx, hy, 2, 2, SKIN[2]);
  I.set(hx, hy, SKIN[3]);
}

function tricorn(I: Img, cx: number, b: number, front: boolean, side: boolean) {
  I.shade(cx + (side ? 0.5 : 0), 4.8 + b, side ? 4.2 : 4.6, 2.6, HAT);
  I.shade(cx, 7.2 + b, side ? 6.8 : 7.3, 1.9, HAT, 0.1);
  for (let x = Math.ceil(cx - 5); x <= Math.floor(cx + 5); x++) if (I.get(x, 6 + b)) I.set(x, 6 + b, GOLD[2]);
  if (side) {
    I.set(1, 6 + b, HAT[2]);
    I.set(15, 6 + b, HAT[2]);
  }
  if (front) {
    I.rect(7, 3 + b, 2, 2, CREAM[3]);
    I.set(7, 4 + b, INK);
  }
}

function eyes(I: Img, xs: number[], y: number) {
  for (const ex of xs) {
    I.rect(ex, y, 2, 1, INK);
    I.rect(ex, y + 1, 2, 2, WOOD[2]);
    I.set(ex + 1, y + 2, WOOD[1]);
    I.set(ex, y + 1, CREAM[3]);
  }
}

function heroFront(I: Img, back: boolean, step: number, bob: number, pose: string, phase: number, dir: Dir) {
  const b = bob;
  // legs + boots
  for (const [x, lift] of [
    [5, step === 1 ? -1 : 0],
    [9, step === 3 ? -1 : 0],
  ]) {
    I.rect(x, 19 + lift, 2, 2, BLUE[1]);
    I.rect(x, 21 + lift, 2, 2, WOOD[0]);
    I.set(x, 21 + lift, WOOD[1]);
  }
  // coat, shirt, sash
  I.rect(4, 14 + b, 8, 6, BLUE[2]);
  I.rect(4, 14 + b, 1, 6, BLUE[3]);
  I.rect(11, 14 + b, 1, 6, BLUE[1]);
  I.rect(4, 19 + b, 8, 1, BLUE[1]);
  if (!back) {
    I.rect(6, 14 + b, 4, 5, CREAM[3]);
    I.rect(9, 14 + b, 1, 5, CREAM[2]);
    I.set(5, 15 + b, GOLD[2]);
    I.set(10, 15 + b, GOLD[2]);
  }
  I.rect(4, 17 + b, 8, 1, RED[2]);
  I.rect(4, 17 + b, 3, 1, RED[3]);
  if (!back) {
    I.set(10, 18 + b, RED[2]);
    I.set(11, 19 + b, RED[1]);
  }
  // arms
  if (pose === 'get') {
    arm(I, 4, 15, 2, 9);
    arm(I, 11, 15, 12, 9);
  } else {
    const swing = step === 1 ? -1 : step === 3 ? 1 : 0;
    const hand = pose === 'attack' ? SWING[dir].hand[phase] : null;
    const leftAttack = hand && hand[0] < 8;
    if (!(hand && leftAttack)) {
      I.rect(3, 15 + b + swing, 1, 3, BLUE[3]);
      I.set(3, 18 + b + swing, SKIN[2]);
    }
    if (!(hand && !leftAttack)) {
      I.rect(12, 15 + b - swing, 1, 3, BLUE[1]);
      I.set(12, 18 + b - swing, SKIN[2]);
    }
    if (hand) arm(I, leftAttack ? 4 : 11, 15 + b, hand[0] - (leftAttack ? 0 : 1), hand[1] - 1);
  }
  // head
  if (back) {
    I.shade(8, 10 + b, 5.4, 4.8, HAIR);
    I.rect(7, 14 + b, 2, 4, HAIR[1]);
    I.set(8, 14 + b, HAIR[2]);
    I.rect(7, 13 + b, 2, 1, RED[3]);
  } else {
    I.shade(8, 10 + b, 5.6, 5, HAIR);
    I.rect(2, 10 + b, 2, 4, HAIR[1]);
    I.rect(12, 10 + b, 2, 4, HAIR[1]);
    I.shade(8, 11.2 + b, 4.4, 3.6, SKIN.slice(1), 0.1);
    I.rect(4, 8 + b, 8, 1, HAIR[2]);
    for (const x of [4, 5, 7, 10, 11]) I.set(x, 9 + b, HAIR[2]);
    eyes(I, [5, 9], 10 + b);
    I.set(4, 10 + b, INK);
    I.set(11, 10 + b, INK);
    I.set(4, 13 + b, RED[4]);
    I.set(11, 13 + b, RED[4]);
    I.rect(7, 13 + b, 2, 1, RED[1]);
    I.set(3, 14 + b, GOLD[3]);
  }
  tricorn(I, 8, b, !back, false);
}

function heroSide(I: Img, step: number, bob: number, pose: string, phase: number) {
  const b = bob;
  const stride = step % 2 === 1;
  const legs: [number, number][][] = stride
    ? [
        [
          [8, 19],
          [9, 20],
          [10, 21],
        ],
        [
          [6, 19],
          [5, 20],
          [4, 21],
        ],
      ]
    : [
        [
          [8, 19],
          [8, 20],
          [8, 21],
        ],
        [
          [6, 19],
          [6, 20],
          [6, 21],
        ],
      ];
  const order = step === 3 ? [legs[1], legs[0]] : legs;
  order.forEach((leg, li) => {
    leg.forEach(([x, y], i) => I.rect(x, y, 2, 1, i < 2 ? BLUE[li ? 2 : 1] : WOOD[li ? 1 : 0]));
    const [fx, fy] = leg[2];
    I.rect(fx - 1, fy + 1, 3, 1, WOOD[li ? 1 : 0]);
  });
  // coat with the shirt showing at the front
  I.rect(5, 14 + b, 6, 6, BLUE[2]);
  I.rect(10, 14 + b, 1, 6, BLUE[1]);
  I.rect(5, 14 + b, 2, 4, CREAM[3]);
  I.rect(5, 19 + b, 6, 1, BLUE[1]);
  I.rect(5, 17 + b, 6, 1, RED[2]);
  I.rect(10, 17 + b, 2, 1, RED[2]);
  I.set(12, 18 + b, RED[1]);
  // ponytail swinging behind
  const sway = step === 1 ? 1 : step === 3 ? -1 : 0;
  I.rect(12, 9 + b, 2, 2, HAIR[1]);
  I.rect(13 + (sway > 0 ? 1 : 0), 11 + b, 2, 4, HAIR[1]);
  I.set(13, 11 + b, HAIR[2]);
  I.set(12, 9 + b, RED[3]);
  // head
  I.shade(8.6, 10 + b, 5, 4.8, HAIR);
  I.shade(6.2, 11.3 + b, 3.6, 3.4, SKIN.slice(1), 0.1);
  I.rect(3, 8 + b, 5, 1, HAIR[2]);
  I.set(3, 9 + b, HAIR[2]);
  I.set(6, 9 + b, HAIR[2]);
  eyes(I, [4], 10 + b);
  I.set(2, 11 + b, SKIN[2]);
  I.set(3, 13 + b, RED[1]);
  I.set(5, 13 + b, RED[4]);
  I.set(9, 12 + b, GOLD[3]);
  // arm
  if (pose === 'attack') {
    const [hx, hy] = SWING.left.hand[phase];
    arm(I, 8, 15 + b, hx, hy - 1);
  } else {
    const hx = step === 1 ? 5 : step === 3 ? 9 : 7;
    I.line(8, 15 + b, hx, 17 + b, BLUE[3]);
    I.rect(hx, 18 + b, 2, 1, SKIN[2]);
  }
  tricorn(I, 8, b, false, true);
}

function hero(dir: Dir, step: number, pose: 'walk' | 'attack' | 'get' = 'walk', phase = 0): Img {
  const I = new Img(16, 24);
  const bob = pose === 'walk' && step % 2 === 1 ? -1 : 0;
  if (dir === 'left' || dir === 'right') heroSide(I, step, bob, pose, phase);
  else heroFront(I, dir === 'up', step, bob, pose, phase, dir);
  const out = squashRows(I).outline();
  return dir === 'right' ? out.flipH() : out;
}

/** Takes out HERO_CUT_ROWS to make Wren shorter. She stays standing on the bottom row. */
function squashRows(I: Img): Img {
  const o = new Img(I.w, I.h);
  let dy = I.h - 1;
  for (let y = I.h - 1; y >= 0; y--) {
    if (HERO_CUT_ROWS.includes(y)) continue;
    for (let x = 0; x < I.w; x++) o.set(x, dy, I.get(x, y));
    dy--;
  }
  return o;
}

const DIRS: Dir[] = ['down', 'up', 'left', 'right'];
for (const d of DIRS) {
  addSprite(`hero_${d}`, [0, 1, 2, 3].map((f) => hero(d, f)), 8);
  addSprite(`hero_attack_${d}`, [0, 1, 2].map((p) => hero(d, 0, 'attack', p)));
}
addSprite('hero_get', [hero('down', 0, 'get')]);

// shopkeeper
function woman(blink: boolean): Img {
  const I = new Img(16, 24);
  // long hair behind
  I.shade(8, 9, 6, 6, RED.slice(1));
  I.rect(2, 9, 3, 7, RED[1]);
  I.rect(11, 9, 3, 7, RED[1]);
  I.rect(2, 9, 1, 6, RED[2]);
  // dress and apron
  I.rect(4, 12, 8, 11, PLUM[2]);
  I.rect(4, 12, 1, 11, PLUM[3]);
  I.rect(11, 12, 1, 11, PLUM[1]);
  I.rect(3, 19, 10, 4, PLUM[2]);
  I.rect(5, 14, 6, 8, CREAM[3]);
  I.rect(10, 14, 1, 8, CREAM[1]);
  I.rect(5, 14, 6, 1, CREAM[2]);
  // arms resting forward
  I.rect(3, 13, 1, 3, PLUM[3]);
  I.rect(12, 13, 1, 3, PLUM[1]);
  I.rect(4, 16, 2, 1, SKIN[2]);
  I.rect(10, 16, 2, 1, SKIN[2]);
  // collar
  I.rect(6, 12, 4, 1, CREAM[3]);
  // head
  I.shade(8, 8.6, 4.4, 4.2, SKIN.slice(1));
  I.shade(8, 5.6, 5.3, 3.4, RED.slice(1));
  I.rect(3, 6, 2, 6, RED[2]);
  I.rect(11, 6, 2, 6, RED[1]);
  for (const x of [5, 7, 10]) I.set(x, 7, RED[2]);
  I.rect(5, 4, 6, 1, GOLD[2]);
  I.set(6, 4, GOLD[3]);
  if (blink) {
    I.rect(5, 10, 2, 1, SKIN[0]);
    I.rect(9, 10, 2, 1, SKIN[0]);
  } else {
    I.rect(6, 9, 1, 2, INK);
    I.rect(9, 9, 1, 2, INK);
    I.set(5, 9, INK);
    I.set(10, 9, INK);
  }
  I.rect(7, 12, 2, 1, RED[2]);
  I.set(5, 11, RED[4]);
  I.set(10, 11, RED[4]);
  return I.outline();
}
addSprite('woman', [woman(false), woman(true)]);

{
  const I = new Img(32, 32);
  I.shade(16, 15, 12, 12, RED.slice(1));
  I.rect(4, 14, 5, 18, RED[1]);
  I.rect(23, 14, 5, 18, RED[1]);
  I.rect(4, 14, 2, 16, RED[2]);
  I.shade(16, 34, 13, 8, PLUM.slice(1));
  I.rect(13, 23, 6, 4, SKIN[1]);
  I.rect(12, 27, 8, 2, CREAM[3]);
  I.shade(16, 16, 8.5, 9.5, SKIN.slice(1), 0.05);
  I.shade(16, 8.5, 10, 5.5, RED.slice(1));
  for (let x = 9; x <= 23; x += 3) {
    I.rect(x, 12, 2, 2, RED[2]);
    I.set(x, 14, RED[1]);
  }
  I.rect(7, 6, 18, 2, GOLD[2]);
  I.rect(7, 6, 18, 1, GOLD[3]);
  for (const ex of [11, 19]) {
    I.rect(ex, 16, 2, 1, INK);
    I.rect(ex, 17, 2, 2, BLUE[2]);
    I.set(ex + 1, 18, BLUE[1]);
    I.set(ex, 17, CREAM[3]);
    I.rect(ex - 1, 14, 3, 1, RED[1]);
  }
  I.set(10, 16, INK);
  I.set(21, 16, INK);
  I.set(16, 20, SKIN[1]);
  I.rect(15, 23, 3, 1, RED[2]);
  I.set(14, 22, RED[1]);
  I.set(18, 22, RED[1]);
  I.rect(10, 21, 2, 1, RED[4]);
  I.rect(21, 21, 2, 1, RED[4]);
  addSprite('woman_portrait', [I.outline(selOut)]);
}

// blob enemy: idle, breathe, stretch, squash
addSprite(
  'blob',
  [
    [6.5, 5],
    [7, 4.5],
    [5.2, 6.6],
    [7.5, 3.8],
  ].map(([rx, ry]) => {
    const I = new Img(16, 16);
    const cx = 8;
    const cy = 15 - ry;
    I.shade(cx, cy, rx, ry, SLIME);
    I.set(Math.round(cx - rx * 0.5), Math.round(cy - ry * 0.55), SLIME[4]);
    I.set(Math.round(cx - rx * 0.5) + 1, Math.round(cy - ry * 0.55), SLIME[4]);
    const ey = Math.round(cy - ry * 0.15);
    for (const ex of [cx - 3, cx + 1]) {
      I.rect(ex, ey, 2, 2, INK);
      I.set(ex, ey, CREAM[3]);
    }
    return I.outline(selOut);
  }),
  4,
);

// beetle enemy, drawn facing up then rotated
function beetle(f: number): Img {
  const I = new Img(16, 16);
  for (let i = 0; i < 3; i++) {
    const ly = 7 + i * 3;
    const off = (i + f) % 2 ? -1 : 1;
    I.set(3, ly, GREY[0]);
    I.set(2, ly + off, GREY[0]);
    I.set(13, ly, GREY[0]);
    I.set(14, ly - off, GREY[0]);
  }
  I.shade(8.5, 9.5, 4.6, 5.3, TEAL);
  I.rect(8, 5, 1, 10, TEAL[0]);
  for (const [x, y] of [
    [6, 9],
    [10, 9],
    [6, 12],
    [10, 12],
  ])
    I.set(x, y, GOLD[2]);
  I.shade(8.5, 4, 2.7, 2.1, GREY);
  I.set(7, 4, RED[3]);
  I.set(9, 4, RED[3]);
  I.set(7, 1, INK);
  I.set(6, 0, INK);
  I.set(10, 1, INK);
  I.set(11, 0, INK);
  return I.outline();
}
{
  const up = [0, 1].map(beetle);
  const right = up.map((i) => i.rot());
  const down = right.map((i) => i.rot());
  const left = down.map((i) => i.rot());
  addSprite('beetle_up', up, 6);
  addSprite('beetle_right', right, 6);
  addSprite('beetle_down', down, 6);
  addSprite('beetle_left', left, 6);
}

// sword: 8 directions, hilt at the centre of a 24x24 image
const V = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];
function sword(size: number, ax: number, ay: number, dirIndex: number, lenOrth: number, lenDiag: number, curved = true): Img {
  const I = new Img(size, size);
  const [dx, dy] = V[dirIndex];
  const diag = dx !== 0 && dy !== 0;
  const len = diag ? lenDiag : lenOrth;
  const [px, py] = [-dy, dx];
  for (let k = 2; k <= len; k++) {
    // a cutlass blade bows out towards the tip
    const bend = curved && k > len * 0.55 ? 1 : 0;
    const x = ax + dx * k + px * bend;
    const y = ay + dy * k + py * bend;
    I.set(x, y, GREY[4]);
    if (k < len) {
      if (diag) I.set(x - dx, y, GREY[2]);
      else I.set(x - px, y - py, GREY[3]);
      if (curved && k > 3 && k < len - 1) I.set(x - px * 2 + (diag ? -dx : 0), y - py * 2, GREY[2]);
    }
  }
  for (let m = -2; m <= 2; m++) I.set(ax + dx + px * m, ay + dy + py * m, Math.abs(m) === 2 ? GOLD[1] : GOLD[2]);
  if (curved) {
    // knuckle bow from the guard back to the pommel
    I.set(ax + px * 2, ay + py * 2, GOLD[2]);
    I.set(ax - dx + px * 2, ay - dy + py * 2, GOLD[1]);
    I.set(ax - dx * 2 + px, ay - dy * 2 + py, GOLD[1]);
  }
  I.set(ax, ay, WOOD[2]);
  I.set(ax - dx, ay - dy, WOOD[1]);
  I.set(ax - dx * 2, ay - dy * 2, GOLD[3]);
  return I.outline();
}
addSprite(
  'sword',
  V.map((_, i) => sword(24, 12, 12, i, 11, 8)),
);
addSprite('cutlass_icon', [sword(16, 4, 11, 1, 10, 7)]);
addSprite('sword_icon', [sword(16, 4, 11, 1, 10, 7, false)]);

// hearts: full, half, empty
{
  const shape = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
  const frames = [0, 1, 2].map((kind) => {
    const I = new Img(9, 8);
    shape.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch !== '#') return;
        const filled = kind === 0 || (kind === 1 && x <= 3);
        let c = filled ? RED[2] : GREY[1];
        if (filled && (y === 0 || (y === 1 && x < 3))) c = RED[3];
        if (filled && y >= 3 && x >= 4) c = RED[1];
        if (!filled && y === 0) c = GREY[2];
        I.set(x + 1, y + 1, c);
      }),
    );
    if (kind !== 2) I.set(2, 2, RED[4]);
    return I.outline();
  });
  addSprite('heart', frames);
}

// poof cloud used when enemies are defeated
addSprite(
  'poof',
  [0, 1, 2, 3].map((k) => {
    const I = new Img(16, 16);
    const r = 2 + k * 1.8;
    const s = 3 - k * 0.55;
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2 + k * 0.3;
      I.shade(8 + Math.cos(ang) * r, 8 + Math.sin(ang) * r, s, s, CREAM.slice(1));
    }
    if (k === 0) I.shade(8, 8, 3, 3, CREAM.slice(1));
    return I.outline(() => CREAM[0]);
  }),
  12,
);

// ================================================================ pirate island
function sandTex(seed: number, shells: number): Img {
  const r = rng(seed);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, DIRT[4]);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const v = r();
      if (v < 0.09) I.set(x, y, DIRT[3]);
      else if (v < 0.16) I.set(x, y, DIRT[5]);
    }
  for (let k = 0; k < shells; k++) {
    const x = 2 + Math.floor(r() * 12);
    const y = 2 + Math.floor(r() * 12);
    if (k % 2) {
      I.set(x, y, CREAM[3]);
      I.set(x + 1, y, RED[4]);
      I.set(x, y + 1, DIRT[3]);
    } else {
      I.set(x, y, GREY[3]);
      I.set(x + 1, y, GREY[2]);
    }
  }
  return I;
}
addSprite('sand0', [sandTex(501, 0)]);
addSprite('sand1', [sandTex(502, 3)]);

addSprite(
  'sea',
  autotile({
    frames: 4,
    inside: waterTex,
    outside: sandTex(501, 0),
    edgeIn: (d, f, x, y) => {
      if (d === 0) return (x * 3 + y + f * 2) % 5 < 3 ? CREAM[3] : WATER[5];
      if (d === 1) return (x + y + f) % 4 === 0 ? WATER[5] : WATER[4];
      if (d === 2) return WATER[3];
      return null;
    },
    edgeOut: (d) => (d === 0 ? DIRT[3] : null),
  }),
  3,
);

addSprite(
  'jungle',
  autotile({
    frames: 1,
    inside: () => grassTex(12, 3),
    outside: sandTex(501, 0),
    edgeIn: (d) => (d === 0 ? GRASS[2] : null),
    edgeOut: (d) => (d === 0 ? DIRT[3] : null),
  }),
);

// dock: horizontal planks, walkable over the sea
{
  const I = new Img(16, 16);
  for (let p = 0; p < 4; p++) {
    const y0 = p * 4;
    I.rect(0, y0, 16, 4, WOOD[3]);
    I.rect(0, y0, 16, 1, WOOD[4]);
    I.rect(0, y0 + 3, 16, 1, WOOD[1]);
    I.set(2, y0 + 1, GREY[3]);
    I.set(13, y0 + 1, GREY[3]);
    I.set(4 + ((p * 5) % 8), y0 + 2, WOOD[2]);
  }
  I.rect(0, 0, 1, 16, WOOD[0]);
  I.rect(15, 0, 1, 16, WOOD[0]);
  addSprite('dock', [I]);
}
{
  const I = new Img(16, 16);
  I.ellipse(8, 14, 5, 2, WATER[1]);
  I.rect(5, 3, 6, 11, WOOD[2]);
  I.rect(5, 3, 2, 11, WOOD[3]);
  I.rect(10, 3, 1, 11, WOOD[1]);
  I.ellipse(8, 3, 3, 1.5, WOOD[4]);
  I.rect(5, 7, 6, 1, DIRT[1]);
  I.rect(4, 12, 8, 1, CREAM[3]);
  addSprite('dock_post', [I.outline(selOut)]);
}

// palm tree, 2x3 tiles
{
  const I = new Img(32, 48);
  I.ellipse(16, 45, 9, 2.5, DIRT[3]);
  // leaning, ringed trunk
  for (let y = 45; y >= 14; y--) {
    const t = (45 - y) / 31;
    const cx = 15 + Math.sin(t * 1.6) * 4;
    const ring = Math.floor(y / 3) % 2;
    for (let x = Math.round(cx - 2); x <= Math.round(cx + 1); x++) {
      const edge = x === Math.round(cx - 2) ? DIRT[3] : x === Math.round(cx + 1) ? DIRT[1] : ring ? DIRT[2] : DIRT[3];
      I.set(x, y, edge);
    }
  }
  // fronds
  const crownX = 19;
  const crownY = 13;
  const leaves = [
    [-2.7, 13, 0.9],
    [-2.1, 12, 0.5],
    [-0.6, 14, 0.7],
    [-1.4, 9, 0.2],
    [0.3, 12, 1],
    [3.0, 11, 1],
  ];
  for (const [a, len, droop] of leaves) {
    for (let s = 0; s <= 1; s += 0.05) {
      const x = crownX + Math.cos(a) * s * len;
      const y = crownY + Math.sin(a) * s * len + droop * s * s * len * 0.7;
      const r = 2.4 * (1 - Math.abs(s - 0.35)) + 0.3;
      I.shade(x, y, r, r * 0.8, GRASS.slice(1), 0.05);
    }
  }
  for (const [x, y] of [
    [17, 15],
    [20, 16],
    [18, 17],
  ])
    I.shade(x, y, 1.8, 1.8, WOOD.slice(0, 4));
  addSprite('palm', [I.outline(() => TEAL[0])]);
}

{
  const I = new Img(16, 16);
  I.ellipse(8, 14, 7, 2, DIRT[3]);
  I.rect(2, 4, 12, 10, WOOD[3]);
  I.rect(2, 4, 12, 1, WOOD[4]);
  I.rect(2, 8, 12, 1, WOOD[2]);
  I.line(2, 4, 13, 13, WOOD[1]);
  I.rect(2, 4, 1, 10, WOOD[1]);
  I.rect(13, 4, 1, 10, WOOD[1]);
  I.rect(2, 13, 12, 1, WOOD[1]);
  addSprite('crate', [I.outline(selOut)]);
}

{
  const I = new Img(16, 16);
  I.ellipse(8, 13, 7, 2.5, DIRT[3]);
  I.shade(8, 8.5, 6.5, 5.5, GREY, 0.05);
  I.rect(4, 7, 3, 3, GREY[0]);
  I.rect(9, 7, 3, 3, GREY[0]);
  I.set(8, 10, GREY[1]);
  for (const x of [5, 7, 9, 11]) I.set(x, 12, GREY[0]);
  addSprite('skull_rock', [I.outline(selOut)]);
}

{
  const I = sandTex(503, 0);
  for (let k = 0; k < 10; k++) {
    for (const [x, y] of [
      [3 + k, 3 + k],
      [12 - k, 3 + k],
    ]) {
      I.set(x, y, RED[2]);
      I.set(x + 1, y, RED[1]);
    }
  }
  addSprite('xmark', [I]);
}

// rowboat, 2x1 tiles
{
  const I = new Img(32, 16);
  I.ellipse(16, 13, 14, 2.5, DIRT[3]);
  I.ellipse(16, 8, 14, 5.5, WOOD[1]);
  I.ellipse(16, 7.5, 12.5, 4, WOOD[3]);
  I.ellipse(16, 8, 10.5, 2.8, WOOD[1]);
  I.rect(9, 5, 2, 7, WOOD[2]);
  I.rect(21, 5, 2, 7, WOOD[2]);
  I.rect(24, 9, 4, 3, INK);
  I.line(4, 3, 26, 14, WOOD[4]);
  addSprite('rowboat', [I.outline(selOut)]);
}

// signpost (used by sign entities)
{
  const I = new Img(16, 16);
  I.rect(7, 8, 2, 7, WOOD[1]);
  I.rect(1, 2, 14, 7, WOOD[3]);
  I.rect(1, 2, 14, 1, WOOD[4]);
  I.rect(1, 8, 14, 1, WOOD[1]);
  for (const y of [4, 6]) I.rect(3, y, 10, 1, WOOD[1]);
  addSprite('signpost', [I.outline(selOut)]);
}

// The Soggy Biscuit tavern (5x5 tiles)
{
  const I = new Img(80, 80);
  I.rect(4, 78, 72, 2, DIRT[3]);
  // plank walls
  for (let y = 44; y < 78; y++)
    for (let x = 6; x < 74; x++) {
      const ly = (y - 44) % 4;
      const seam = (x + Math.floor((y - 44) / 4) * 11) % 23 === 0;
      I.set(x, y, ly === 3 || seam ? WOOD[1] : ly === 0 ? WOOD[3] : WOOD[2]);
    }
  for (const x of [6, 72]) I.rect(x, 44, 2, 34, WOOD[0]);
  I.rect(6, 74, 68, 4, WOOD[1]);
  // portholes
  for (const [cx, cy] of [
    [19, 60],
    [63, 60],
  ]) {
    I.ellipse(cx, cy, 6, 6, GOLD[1]);
    I.ellipse(cx, cy, 5, 5, GOLD[2]);
    I.ellipse(cx, cy, 3.6, 3.6, BLUE[2]);
    I.ellipse(cx - 1, cy - 1, 1.6, 1.6, BLUE[4]);
  }
  // door with iron bands
  I.rect(33, 54, 14, 24, WOOD[0]);
  I.rect(34, 56, 12, 22, WOOD[2]);
  I.ellipse(40, 57, 6, 3, WOOD[2]);
  for (const x of [37, 40, 43]) I.rect(x, 56, 1, 22, WOOD[1]);
  for (const y of [60, 71]) I.rect(34, y, 12, 1, GREY[1]);
  I.set(44, 66, GOLD[3]);
  I.rect(32, 77, 16, 2, WOOD[3]);
  // hanging sign with a mug
  I.rect(47, 50, 8, 1, GREY[0]);
  I.rect(48, 51, 1, 2, GREY[0]);
  I.rect(54, 51, 1, 2, GREY[0]);
  I.rect(46, 53, 11, 8, WOOD[3]);
  I.rect(46, 53, 11, 1, WOOD[4]);
  I.rect(49, 55, 4, 4, GOLD[2]);
  I.rect(49, 55, 4, 1, CREAM[3]);
  I.rect(53, 56, 1, 2, GOLD[1]);
  // teal shingle roof with a patch
  for (let y = 4; y < 46; y++) {
    const inset = Math.max(0, Math.floor((10 - y) / 2));
    for (let x = inset; x < 80 - inset; x++) {
      const row = Math.floor((y - 4) / 5);
      const ly = (y - 4) % 5;
      const shift = row % 2 ? 4 : 0;
      let c = TEAL[2];
      if (ly === 0) c = TEAL[3];
      if (ly === 4 || ((x + shift) % 8 === 0 && ly > 0)) c = TEAL[1];
      if (y > 32 && c === TEAL[2] && (x + y) % 3 === 0) c = TEAL[1];
      I.set(x, y, c);
    }
  }
  I.rect(14, 20, 14, 10, WOOD[2]);
  for (const y of [22, 25, 28]) I.rect(14, y, 14, 1, WOOD[1]);
  I.rect(0, 42, 80, 4, TEAL[0]);
  I.rect(0, 42, 80, 1, TEAL[2]);
  I.rect(2, 46, 76, 2, WOOD[0]);
  I.rect(4, 4, 72, 2, TEAL[3]);
  // crooked stovepipe
  I.rect(60, 2, 4, 12, GREY[1]);
  I.rect(60, 2, 1, 12, GREY[3]);
  I.rect(58, 0, 8, 3, GREY[0]);
  // jolly flag
  I.rect(8, 0, 1, 14, WOOD[1]);
  I.rect(9, 1, 9, 6, INK);
  I.rect(12, 2, 3, 2, CREAM[3]);
  I.set(12, 3, INK);
  I.set(14, 3, INK);
  I.rect(12, 5, 3, 1, CREAM[3]);
  addSprite('tavern', [I.outline(selOut)]);
}

// interior extras
function wallWith(draw: (I: Img) => void): Img {
  const I = wallUpper();
  draw(I);
  return I;
}
addSprite('wall_porthole', [
  wallWith((I) => {
    I.ellipse(8, 9, 5.5, 5.5, GOLD[1]);
    I.ellipse(8, 9, 4.5, 4.5, GOLD[2]);
    I.ellipse(8, 9, 3.2, 3.2, WATER[3]);
    I.ellipse(7, 8, 1.4, 1.4, WATER[5]);
  }),
]);
addSprite('wall_map', [
  wallWith((I) => {
    I.rect(2, 5, 12, 9, CREAM[3]);
    I.rect(2, 5, 12, 1, CREAM[1]);
    I.rect(4, 8, 4, 3, GRASS[3]);
    I.rect(9, 7, 3, 2, GRASS[3]);
    I.rect(3, 12, 10, 1, WATER[3]);
    I.set(10, 10, RED[2]);
    I.set(11, 11, RED[2]);
    I.set(11, 10, RED[2]);
    I.set(10, 11, RED[2]);
    I.set(8, 4, RED[3]);
  }),
]);
addSprite('wall_anchor', [
  wallWith((I) => {
    I.ellipse(8, 5.5, 1.6, 1.6, GREY[1]);
    I.rect(7, 7, 2, 7, GREY[2]);
    I.rect(5, 8, 6, 1, GREY[2]);
    I.line(3, 11, 6, 14, GREY[2]);
    I.line(13, 11, 10, 14, GREY[2]);
    I.rect(6, 14, 4, 1, GREY[2]);
    I.set(7, 7, GREY[4]);
  }),
]);
{
  const I = new Img(16, 16);
  I.ellipse(8, 14, 6, 1.5, WOOD[0]);
  I.rect(7, 8, 2, 6, WOOD[1]);
  I.ellipse(8, 6, 7, 4, WOOD[1]);
  I.ellipse(8, 5.5, 6.5, 3.4, WOOD[3]);
  I.ellipse(6, 4.5, 2, 1, WOOD[4]);
  I.rect(10, 3, 3, 3, GOLD[2]);
  I.rect(10, 3, 3, 1, CREAM[3]);
  addSprite('table', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.rect(5, 9, 1, 5, WOOD[1]);
  I.rect(10, 9, 1, 5, WOOD[1]);
  I.ellipse(8, 8, 4, 2, WOOD[3]);
  I.ellipse(7, 7.5, 2, 1, WOOD[4]);
  addSprite('stool', [I.outline(selOut)]);
}

// ---------- crab: scuttle x2, claws up, snap
addSprite(
  'crab',
  [0, 1, 2, 3].map((f) => {
    const I = new Img(16, 16);
    for (let i = 0; i < 3; i++) {
      const off = (i + f) % 2;
      I.line(4, 10 + i, 1, 12 + i + off, RED[1]);
      I.line(11, 10 + i, 14, 12 + i + (1 - off), RED[1]);
    }
    I.shade(8, 10.5, 5.5, 3.6, RED.slice(1));
    // claws
    const claws: [number, number][] =
      f === 2
        ? [
            [2, 4],
            [13, 4],
          ]
        : f === 3
          ? [
              [4, 6],
              [11, 6],
            ]
          : [
              [2, 8],
              [13, 8],
            ];
    for (const [cx, cy] of claws) {
      I.shade(cx, cy, 2.4, 2, RED.slice(2));
      if (f === 2) I.set(cx, cy - 1, INK);
    }
    // eyes on stalks
    for (const ex of [6, 10]) {
      I.set(ex, 7, RED[2]);
      I.rect(ex - 1, 4, 2, 2, CREAM[3]);
      I.set(ex - (ex < 8 ? 0 : 1), 5, INK);
    }
    I.rect(7, 12, 2, 1, RED[0]);
    I.set(4, 11, RED[4]);
    return I.outline();
  }),
);

// ---------- ghost jelly: pulsing bell with wavy tentacles
addSprite(
  'jelly',
  [0, 1, 2, 3].map((f) => {
    const I = new Img(16, 16);
    for (const tx of [5, 7, 9, 11]) {
      for (let y = 9; y < 16; y++) {
        const x = tx + Math.round(Math.sin((y + f * 2 + tx) / 1.8) * 0.9);
        I.set(x, y, y % 2 ? WATER[3] : SLIME[3]);
      }
    }
    const [rx, ry] = [
      [5.5, 4.5],
      [6, 4],
      [5.5, 4.5],
      [5, 5],
    ][f];
    I.shade(8, 7, rx, ry, [WATER[3], WATER[4], WATER[5], CREAM[3]]);
    for (let x = 3; x <= 13; x++) if (I.get(x, 10)) I.set(x, 10, x % 2 ? WATER[4] : 0);
    I.rect(6, 7, 1, 2, INK);
    I.rect(10, 7, 1, 2, INK);
    I.set(8, 9, INK);
    I.set(5, 9, SLIME[3]);
    I.set(11, 9, SLIME[3]);
    return I.outline(() => WATER[2]);
  }),
  6,
);

// ---------- Gus the walrus barkeep
function walrus(blink: boolean): Img {
  const I = new Img(16, 24);
  I.shade(8, 16, 7.2, 7.5, DIRT.slice(0, 4), -0.05);
  // bandana
  I.rect(3, 9, 10, 2, BLUE[2]);
  I.rect(3, 9, 10, 1, BLUE[3]);
  for (const x of [4, 7, 10]) I.set(x, 10, CREAM[3]);
  I.rect(12, 11, 2, 2, BLUE[2]);
  // face
  if (blink) {
    I.rect(5, 13, 2, 1, DIRT[0]);
    I.rect(10, 13, 2, 1, DIRT[0]);
  } else {
    I.rect(5, 12, 2, 2, INK);
    I.rect(10, 12, 2, 2, INK);
    I.set(5, 12, CREAM[3]);
    I.set(10, 12, CREAM[3]);
  }
  I.shade(6.5, 16, 2.4, 2, CREAM.slice(1));
  I.shade(9.5, 16, 2.4, 2, CREAM.slice(1));
  I.rect(7, 14, 2, 1, INK);
  for (const [x, y] of [
    [5, 16],
    [6, 17],
    [10, 16],
    [9, 17],
  ])
    I.set(x, y, DIRT[2]);
  I.rect(6, 18, 1, 3, CREAM[3]);
  I.rect(9, 18, 1, 3, CREAM[3]);
  // bow tie
  I.rect(6, 21, 4, 1, RED[2]);
  I.set(7, 22, RED[1]);
  I.set(8, 22, RED[1]);
  // flippers on the bar
  I.ellipse(2.5, 20, 1.8, 1.4, DIRT[1]);
  I.ellipse(13.5, 20, 1.8, 1.4, DIRT[1]);
  return I.outline();
}
addSprite('walrus', [walrus(false), walrus(true)]);
{
  const I = new Img(32, 32);
  I.shade(16, 20, 14, 12, DIRT.slice(0, 4), -0.05);
  I.rect(4, 7, 24, 4, BLUE[2]);
  I.rect(4, 7, 24, 1, BLUE[3]);
  for (const x of [7, 12, 17, 22]) I.rect(x, 8, 2, 2, CREAM[3]);
  for (const ex of [9, 21]) {
    I.rect(ex, 13, 3, 3, INK);
    I.set(ex, 13, CREAM[3]);
    I.rect(ex - 1, 11, 5, 1, DIRT[0]);
  }
  I.shade(12.5, 22, 4.5, 3.4, CREAM.slice(1));
  I.shade(19.5, 22, 4.5, 3.4, CREAM.slice(1));
  I.shade(16, 18.5, 2.8, 1.8, GREY.slice(0, 3));
  for (const [x, y] of [
    [10, 21],
    [12, 23],
    [9, 23],
    [22, 21],
    [20, 23],
    [23, 23],
  ])
    I.set(x, y, DIRT[2]);
  I.rect(12, 25, 2, 6, CREAM[3]);
  I.rect(18, 25, 2, 6, CREAM[3]);
  I.rect(12, 25, 1, 6, CREAM[2]);
  addSprite('walrus_portrait', [I.outline(selOut)]);
}

// ---------- Captain Squawk the parrot, on his perch
function parrot(bob: number): Img {
  const I = new Img(16, 24);
  I.rect(7, 17, 2, 7, WOOD[2]);
  I.rect(7, 17, 1, 7, WOOD[3]);
  I.rect(3, 16, 10, 2, WOOD[3]);
  I.rect(3, 17, 10, 1, WOOD[1]);
  // tail
  I.rect(9, 14, 2, 6, BLUE[2]);
  I.set(10, 19, GOLD[2]);
  // body + wing
  I.shade(8, 11.5 + bob, 3.6, 4.4, RED.slice(1));
  I.shade(9.5, 12 + bob, 2.2, 3.5, BLUE.slice(1));
  I.set(10, 15 + bob, GOLD[2]);
  I.rect(7, 16, 1, 1, GREY[1]);
  I.rect(9, 16, 1, 1, GREY[1]);
  // head
  I.shade(7.5, 6.5 + bob, 3.2, 3, RED.slice(1));
  I.rect(6, 5 + bob, 2, 2, CREAM[3]);
  I.set(6, 6 + bob, INK);
  I.set(4, 6 + bob, GREY[4]);
  I.set(4, 7 + bob, GREY[3]);
  I.set(5, 8 + bob, GREY[2]);
  I.set(3, 7 + bob, GREY[2]);
  // tiny tricorn
  I.rect(4, 3 + bob, 8, 1, INK);
  I.rect(5, 1 + bob, 6, 2, GREY[0]);
  I.rect(5, 3 + bob, 6, 1, GOLD[2]);
  return I.outline();
}
addSprite('parrot', [parrot(0), parrot(1)]);
{
  const I = new Img(32, 32);
  I.shade(21, 30, 9, 6, BLUE.slice(1));
  I.shade(16, 19, 11, 11, RED.slice(1));
  I.shade(19, 17, 4.5, 4.5, CREAM.slice(1));
  I.rect(18, 15, 3, 3, INK);
  I.set(18, 15, CREAM[3]);
  I.shade(7.5, 20, 4.5, 4, GREY.slice(1));
  I.rect(4, 22, 6, 2, GREY[0]);
  I.set(4, 21, GREY[1]);
  I.rect(3, 9, 26, 2, INK);
  I.shade(16, 6, 8, 4, HAT);
  I.rect(4, 8, 24, 1, GOLD[2]);
  I.rect(14, 4, 3, 2, CREAM[3]);
  addSprite('parrot_portrait', [I.outline(selOut)]);
}

// ---------- items and coins
{
  const I = new Img(16, 16);
  I.rect(3, 3, 10, 10, DIRT[3]);
  I.rect(4, 2, 8, 12, DIRT[3]);
  I.rect(2, 4, 12, 8, DIRT[3]);
  I.rect(3, 3, 9, 1, DIRT[4]);
  I.rect(3, 3, 1, 9, DIRT[4]);
  for (const [x, y] of [
    [5, 5],
    [8, 5],
    [11, 5],
    [5, 8],
    [8, 8],
    [11, 8],
    [5, 11],
    [8, 11],
    [11, 11],
  ])
    I.set(x - 1, y - 1, DIRT[1]);
  addSprite('cracker_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.rect(2, 3, 12, 10, CREAM[3]);
  I.rect(2, 3, 12, 1, CREAM[1]);
  I.rect(1, 2, 2, 12, CREAM[2]);
  I.rect(13, 2, 2, 12, CREAM[2]);
  for (const [x, y] of [
    [4, 11],
    [6, 10],
    [7, 8],
    [9, 7],
  ])
    I.set(x, y, DIRT[1]);
  for (let k = 0; k < 3; k++) {
    I.set(10 + k, 4 + k, RED[2]);
    I.set(12 - k, 4 + k, RED[2]);
  }
  addSprite('map_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.line(11, 2, 6, 9, WOOD[3]);
  I.line(12, 2, 7, 9, WOOD[2]);
  I.rect(10, 1, 4, 1, WOOD[1]);
  I.ellipse(4.5, 11.5, 3.2, 3.6, GREY[3]);
  I.ellipse(4, 11, 1.6, 2, GREY[4]);
  addSprite('shovel_icon', [I.outline()]);
}
{
  const I = new Img(16, 16);
  I.rect(2, 7, 12, 7, WOOD[2]);
  I.ellipse(8, 7, 6, 3.5, WOOD[3]);
  I.rect(2, 7, 12, 1, WOOD[1]);
  for (const x of [4, 11]) I.rect(x, 4, 1, 10, GOLD[2]);
  I.rect(7, 8, 2, 3, GOLD[3]);
  I.set(7, 9, INK);
  I.rect(4, 3, 3, 1, GOLD[3]);
  addSprite('chest_icon', [I.outline(selOut)]);
}
addSprite(
  'coin',
  [3, 2, 1, 2].map((rx, f) => {
    const I = new Img(8, 8);
    I.ellipse(4, 4, rx + 0.4, 3.4, GOLD[1]);
    I.ellipse(4 - (f === 3 ? 0.5 : 0), 4, Math.max(0.6, rx - 0.6), 2.6, GOLD[2]);
    if (rx > 1) I.set(3, 2, GOLD[3]);
    return I.outline(() => GOLD[0]);
  }),
  10,
);


// ---------- food, sticks, gems and bombs
{
  const I = new Img(16, 16);
  I.shade(8, 9, 6, 5.6, WOOD.slice(0, 4), -0.05);
  for (let k = 0; k < 7; k++) I.set(4 + k, 6 + (k % 2), WOOD[1]);
  for (const x of [6, 8, 10]) I.rect(x, 3, 1, 1, WOOD[0]);
  I.rect(6, 4, 1, 1, WOOD[0]);
  I.rect(10, 4, 1, 1, WOOD[0]);
  I.set(5, 6, WOOD[4]);
  addSprite('coconut_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.shade(7, 8, 5.5, 3.2, [BLUE[1], BLUE[2], BLUE[3], BLUE[4]], 0.05);
  I.ellipse(7, 9.5, 4.2, 1.2, CREAM[2]);
  for (let k = 0; k < 4; k++) I.line(12, 8, 15, 5 + k * 2, BLUE[2]);
  I.line(13, 8, 15, 4, BLUE[3]);
  I.rect(3, 6, 2, 2, INK);
  I.set(3, 6, CREAM[3]);
  I.line(6, 5, 7, 11, BLUE[1]);
  I.line(5, 4, 9, 4, BLUE[3]);
  addSprite('fish_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.ellipse(8, 9, 6.5, 2.4, WOOD[0]);
  I.ellipse(8, 8.8, 5.8, 1.8, RED[3]);
  I.set(5, 9, CREAM[3]);
  I.set(9, 8, CREAM[3]);
  I.set(11, 9, GRASS[4]);
  I.set(7, 8, GOLD[2]);
  for (let y = 10; y <= 13; y++) I.rect(2 + (y - 10), y, 12 - 2 * (y - 10), 1, y === 10 ? WOOD[3] : WOOD[2]);
  I.rect(4, 11, 3, 1, WOOD[4]);
  for (const [x, y] of [
    [5, 5],
    [6, 4],
    [5, 3],
    [10, 5],
    [11, 4],
    [10, 2],
  ])
    I.set(x, y, CREAM[3]);
  addSprite('stew_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  I.line(2, 13, 13, 3, WOOD[2]);
  I.line(3, 13, 14, 3, WOOD[3]);
  I.line(7, 9, 6, 5, WOOD[2]);
  I.set(5, 4, GRASS[3]);
  I.set(6, 4, GRASS[4]);
  I.set(14, 2, GRASS[3]);
  addSprite('stick_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  for (let y = 0; y < 12; y++) {
    const half = y < 4 ? 3 + y : Math.max(0, 7 - Math.round((y - 4) * 0.9));
    for (let x = -half; x <= half; x++) {
      const c = y < 4 ? (x < 0 ? SLIME[4] : SLIME[3]) : x < -1 ? SLIME[3] : x > 1 ? SLIME[1] : SLIME[2];
      I.set(8 + x, 2 + y, c);
    }
  }
  I.rect(5, 4, 6, 1, SLIME[4]);
  I.set(6, 3, CREAM[3]);
  I.set(5, 4, CREAM[3]);
  addSprite('gem_icon', [I.outline(() => SLIME[0])]);
}
function bombImg(hot: boolean): Img {
  const I = new Img(16, 16);
  I.shade(7.5, 10, 5.2, 5, hot ? RED.slice(0, 4) : GREY.slice(0, 4), -0.05);
  I.rect(6, 4, 4, 2, GREY[2]);
  I.rect(6, 4, 4, 1, GREY[3]);
  I.line(9, 3, 11, 1, WOOD[3]);
  I.set(12, 1, GOLD[3]);
  I.set(12, 0, RED[3]);
  I.set(13, 1, RED[3]);
  I.rect(5, 7, 2, 2, hot ? RED[4] : GREY[4]);
  return I.outline();
}
addSprite('bomb_icon', [bombImg(false)]);
addSprite('bomb', [bombImg(false), bombImg(true)]);
{
  const I = new Img(16, 16);
  I.shade(8, 10, 5.5, 4.5, DIRT.slice(1, 5));
  I.rect(5, 5, 6, 2, DIRT[2]);
  I.rect(4, 4, 8, 1, DIRT[3]);
  I.rect(6, 6, 4, 1, RED[2]);
  I.ellipse(11.5, 4.5, 2.2, 2.2, GOLD[2]);
  I.set(11, 4, GOLD[3]);
  I.set(6, 9, DIRT[4]);
  addSprite('purse_icon', [I.outline(selOut)]);
}
addSprite(
  'boom',
  [5, 9, 13, 15].map((r, f) => {
    const I = new Img(32, 32);
    if (f < 3) {
      I.ellipse(16, 16, r, r, f === 2 ? RED[2] : RED[3]);
      I.ellipse(16, 16, r * 0.75, r * 0.75, GOLD[2]);
      I.ellipse(15, 15, r * 0.45, r * 0.45, f === 0 ? CREAM[3] : GOLD[3]);
    } else {
      const R = rng(9);
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        I.ellipse(16 + Math.cos(a) * 11, 16 + Math.sin(a) * 11, 2.5 + R() * 1.5, 2.5 + R() * 1.5, k % 2 ? GREY[2] : GREY[3]);
      }
    }
    return I;
  }),
  14,
);

// ---------- campfire, lit and unlit
function fireRing(I: Img) {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    I.shade(8 + Math.cos(a) * 5.5, 12 + Math.sin(a) * 2.6, 1.8, 1.4, GREY.slice(1, 5));
  }
  I.line(4, 12, 11, 10, WOOD[1]);
  I.line(4, 11, 11, 9, WOOD[2]);
  I.line(5, 10, 12, 12, WOOD[2]);
  I.line(5, 9, 12, 11, WOOD[3]);
}
{
  const I = new Img(16, 16);
  fireRing(I);
  addSprite('campfire_unlit', [I.outline(selOut)]);
}
addSprite(
  'campfire',
  [0, 1, 2, 3].map((f) => {
    const I = new Img(16, 16);
    fireRing(I);
    const sway = [0, 1, 0, -1][f];
    const tall = [7, 8, 6.5, 7.5][f];
    I.ellipse(8 + sway * 0.5, 10 - tall / 2, 3.6, tall / 2 + 0.5, RED[3]);
    I.ellipse(8 + sway, 10.5 - tall / 2.6, 2.4, tall / 2.8, GOLD[2]);
    I.ellipse(8 + sway, 10.5 - tall / 4, 1.2, tall / 5, GOLD[3]);
    I.set(8 + sway * 2, Math.round(10 - tall - 1), RED[3]);
    I.set(5 - sway, Math.round(9 - tall / 2), GOLD[2]);
    return I.outline((n) => (n === RED[3] || n === GOLD[2] ? RED[1] : selOut(n)));
  }),
  8,
);

// ---------- a cracked boulder that bombs can break
{
  const I = new Img(16, 16);
  I.ellipse(8, 13.5, 7.5, 2.3, DIRT[2]);
  I.shade(8, 9, 7.4, 6.4, GREY, 0.08);
  I.line(8, 3, 7, 7, GREY[0]);
  I.line(7, 7, 9, 10, GREY[0]);
  I.line(9, 10, 8, 14, GREY[0]);
  I.line(7, 7, 4, 9, GREY[0]);
  I.line(9, 10, 12, 9, GREY[0]);
  I.set(9, 4, GREY[4]);
  I.set(10, 7, GREY[4]);
  I.set(4, 5, GREY[4]);
  addSprite('cracked_rock', [I.outline(selOut)]);
}

// ---------- a round boulder you can push, with a bit of moss on top
{
  const I = new Img(16, 16);
  I.ellipse(8, 13.6, 7.6, 2.2, DIRT[2]);
  I.shade(8, 8.6, 7.3, 6.6, GREY, 0.14);
  for (const [x, y] of [[5, 3], [6, 3], [7, 2], [8, 2], [9, 3], [6, 4], [10, 3], [4, 4]]) I.set(x, y, GRASS[3]);
  for (const [x, y] of [[7, 3], [8, 3], [5, 4]]) I.set(x, y, GRASS[4]);
  I.set(11, 6, GREY[1]);
  I.set(12, 7, GREY[1]);
  I.set(4, 9, GREY[2]);
  I.set(10, 11, GREY[1]);
  addSprite('boulder', [I.outline(selOut)]);
}
// ---------- a hole in the ground with the top of a ladder sticking out
{
  const I = new Img(16, 16);
  I.ellipse(8, 9, 7, 5.6, DIRT[1]);
  I.ellipse(8, 9.4, 6, 4.8, INK);
  I.ellipse(8, 8, 5.4, 3.4, GREY[0]);
  I.ellipse(8, 7.4, 4.6, 2.4, INK);
  for (const x of [5, 10]) for (let y = 3; y <= 13; y++) I.set(x, y, y < 5 ? WOOD[4] : WOOD[3]);
  for (const y of [5, 8, 11]) for (let x = 6; x <= 9; x++) I.set(x, y, WOOD[2]);
  I.set(5, 3, WOOD[4]);
  I.set(10, 3, WOOD[4]);
  addSprite('ladder_hole', [I.outline(selOut)]);
}
// ---------- the smugglers' cave
function caveFloor(seed: number, pebbles: number): Img {
  const r = rng(seed);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, DIRT[1]);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const v = r();
      if (v < 0.1) I.set(x, y, DIRT[0]);
      else if (v < 0.16) I.set(x, y, WOOD[2]);
    }
  for (let k = 0; k < pebbles; k++) {
    const x = 2 + Math.floor(r() * 12);
    const y = 2 + Math.floor(r() * 12);
    I.set(x, y, GREY[2]);
    I.set(x + 1, y, GREY[1]);
    I.set(x, y - 1, GREY[3]);
  }
  return I;
}
addSprite('cave_floor', [caveFloor(801, 0)]);
addSprite('cave_floor1', [caveFloor(802, 3)]);
{
  const r = rng(803);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, WOOD[1]);
  // lumpy rock faces
  for (const [cx, cy, rx, ry] of [[4, 4, 5, 4], [12, 3, 5, 4], [8, 10, 6, 4], [1, 12, 4, 4], [15, 12, 4, 4]]) {
    I.ellipse(cx, cy, rx, ry, WOOD[0]);
    I.ellipse(cx, cy - 0.6, rx - 1, ry - 1, WOOD[1]);
    I.ellipse(cx - 1, cy - 1.4, rx - 2.4, ry - 2.4, WOOD[2]);
  }
  for (let k = 0; k < 10; k++) I.set(Math.floor(r() * 16), Math.floor(r() * 16), GREY[1]);
  addSprite('cave_wall', [I]);
}
{
  const I = new Img(16, 16);
  I.ellipse(8, 9, 7.5, 6.5, DIRT[2]);
  I.ellipse(8, 9, 5.5, 4.5, DIRT[3]);
  for (const x of [4, 11]) for (let y = 0; y <= 14; y++) I.set(x, y, y > 11 ? WOOD[2] : WOOD[3]);
  for (const y of [2, 5, 8, 11]) for (let x = 5; x <= 10; x++) I.set(x, y, WOOD[2]);
  addSprite('ladder_up', [I]);
}
// ---------- fruit
{
  const I = new Img(16, 16);
  I.shade(8, 9.5, 5.4, 4.6, [RED[1], RED[2], RED[3], GOLD[2], GOLD[3]], 0.05);
  I.line(8, 5, 9, 3, WOOD[1]);
  I.ellipse(11, 3.6, 2.4, 1.2, GRASS[3]);
  I.set(11, 3, GRASS[4]);
  I.set(6, 7, GOLD[3]);
  addSprite('mango_icon', [I.outline(selOut)]);
}
{
  const I = new Img(16, 16);
  for (const off of [0, 3]) {
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI * 0.75 + 0.4;
      const x = 8 + Math.cos(a) * 6 - off * 0.6;
      const y = 4 + Math.sin(a) * 8 + off * 0.3;
      I.ellipse(x, y, 1.6, 1.6, GOLD[2]);
      I.set(Math.round(x) - 1, Math.round(y) - 1, GOLD[3]);
    }
  }
  I.rect(13, 2, 2, 3, GRASS[2]);
  I.set(13, 2, WOOD[1]);
  addSprite('banana_icon', [I.outline(selOut)]);
}

// ---------- Shelby, an old gem-collecting turtle with spectacles
function turtle(blink: boolean): Img {
  const I = new Img(16, 24);
  // shell
  I.shade(8, 17, 7.2, 6, GRASS.slice(0, 5));
  for (const [x, y] of [
    [8, 14],
    [5, 17],
    [11, 17],
    [8, 20],
  ])
    I.ellipse(x, y, 1.6, 1.3, GRASS[4]);
  I.rect(1, 21, 14, 2, GOLD[1]);
  I.rect(1, 21, 14, 1, GOLD[2]);
  // head
  I.shade(8, 8, 4.6, 4.2, [TEAL[1], TEAL[2], TEAL[3], GRASS[4]]);
  // spectacles
  for (const ex of [5.5, 10.5]) {
    I.ellipse(ex, 8, 1.9, 1.9, GOLD[2]);
    I.ellipse(ex, 8, 1.1, 1.1, CREAM[3]);
  }
  I.rect(7, 8, 2, 1, GOLD[2]);
  if (blink) {
    I.rect(5, 8, 2, 1, TEAL[0]);
    I.rect(10, 8, 2, 1, TEAL[0]);
  } else {
    I.set(5, 8, INK);
    I.set(10, 8, INK);
  }
  I.rect(7, 11, 3, 1, TEAL[0]);
  // a tuft of white eyebrow hair
  I.rect(4, 5, 3, 1, CREAM[3]);
  I.rect(9, 5, 3, 1, CREAM[3]);
  // little feet
  I.ellipse(3, 22.5, 1.8, 1.2, TEAL[2]);
  I.ellipse(13, 22.5, 1.8, 1.2, TEAL[2]);
  return I.outline();
}
addSprite('turtle', [turtle(false), turtle(true)]);
{
  const I = new Img(32, 32);
  I.shade(16, 30, 15, 9, GRASS.slice(0, 5));
  I.ellipse(10, 27, 3, 2, GRASS[4]);
  I.ellipse(22, 27, 3, 2, GRASS[4]);
  I.shade(16, 15, 10, 9.5, [TEAL[1], TEAL[2], TEAL[3], GRASS[4]]);
  for (const ex of [11, 21]) {
    I.ellipse(ex, 14, 4, 4, GOLD[2]);
    I.ellipse(ex, 14, 3, 3, CREAM[3]);
    I.rect(ex - 1, 13, 2, 2, INK);
    I.set(ex - 1, 13, CREAM[3]);
  }
  I.rect(15, 14, 2, 1, GOLD[2]);
  I.rect(7, 8, 6, 2, CREAM[3]);
  I.rect(19, 8, 6, 2, CREAM[3]);
  I.rect(13, 20, 6, 1, TEAL[0]);
  I.set(12, 19, TEAL[0]);
  I.set(19, 19, TEAL[0]);
  addSprite('turtle_portrait', [I.outline(selOut)]);
}

// ---------- Pip, an octopus shopkeeper with a tiny bowler hat (eight arms, zero refunds)
function octopus(blink: boolean): Img {
  const I = new Img(16, 24);
  // arms, curling out at the bottom
  const arm = PLUM.slice(1, 4);
  for (const [x0, dir] of [
    [2, -1],
    [5, -1],
    [10, 1],
    [13, 1],
  ] as const) {
    for (let y = 15; y < 22; y++) I.rect(x0 + Math.round(Math.sin((y - 15) * 0.7) * dir), y, 2, 1, arm[1]);
    I.set(x0 + dir * 2, 22, arm[2]);
    I.set(x0 + dir, 22, arm[1]);
  }
  for (const x of [7, 8]) for (let y = 15; y < 22; y++) I.set(x, y, arm[0]);
  // suckers
  for (const [x, y] of [
    [3, 18],
    [6, 20],
    [10, 19],
    [13, 17],
  ])
    I.set(x, y, CREAM[2]);
  // head
  I.shade(8, 10, 6.5, 6.5, PLUM);
  I.ellipse(5.5, 7, 1.2, 1, PLUM[3]);
  // eyes
  for (const ex of [5, 10]) {
    if (blink) I.rect(ex, 11, 2, 1, PLUM[0]);
    else {
      I.rect(ex, 10, 2, 2, CREAM[3]);
      I.set(ex + 1, 11, INK);
    }
  }
  I.rect(7, 14, 3, 1, PLUM[0]);
  // bowler hat
  I.rect(4, 3, 9, 1, INK);
  I.rect(6, 0, 5, 3, GREY[0]);
  I.rect(6, 2, 5, 1, RED[2]);
  return I.outline(selOut);
}
addSprite('octopus', [octopus(false), octopus(true)]);
{
  const I = new Img(32, 32);
  for (let k = 0; k < 5; k++) {
    const x0 = 4 + k * 6;
    for (let y = 22; y < 32; y++) I.rect(x0 + Math.round(Math.sin(y * 0.6 + k) * 1.5), y, 3, 1, PLUM[1 + (k % 2)]);
  }
  I.shade(16, 17, 12, 11, PLUM);
  I.ellipse(11, 11, 2.5, 2, PLUM[3]);
  for (const ex of [11, 21]) {
    I.ellipse(ex, 18, 3, 3, CREAM[3]);
    I.rect(ex, 18, 2, 2, INK);
  }
  I.rect(14, 24, 5, 1, PLUM[0]);
  I.rect(15, 25, 3, 1, RED[3]);
  I.rect(6, 7, 21, 2, INK);
  I.rect(10, 1, 13, 6, GREY[0]);
  I.rect(10, 1, 13, 1, GREY[1]);
  I.rect(10, 5, 13, 1, RED[2]);
  addSprite('octopus_portrait', [I.outline(selOut)]);
}

// shop items
{
  // Barnacle tonic: a corked green bottle with a barnacle on it
  const I = new Img(16, 16);
  I.rect(7, 1, 3, 3, WOOD[3]);
  I.rect(6, 4, 5, 2, TEAL[1]);
  I.shade(8.5, 10.5, 5, 5, [TEAL[0], TEAL[1], TEAL[2], TEAL[3]]);
  I.rect(5, 9, 2, 3, GRASS[5]);
  I.ellipse(11, 12, 1.5, 1.2, CREAM[2]);
  I.set(11, 12, CREAM[0]);
  addSprite('tonic_icon', [I.outline(selOut)]);
}
{
  // Lantern: brass frame, warm glass
  const I = new Img(16, 16);
  I.rect(7, 0, 3, 1, GOLD[1]);
  I.rect(6, 1, 1, 2, GOLD[1]);
  I.rect(10, 1, 1, 2, GOLD[1]);
  I.rect(4, 3, 9, 2, GOLD[2]);
  I.rect(5, 5, 7, 7, GOLD[3]);
  I.rect(7, 6, 3, 5, CREAM[3]);
  I.rect(8, 7, 1, 3, RED[4]);
  for (const x of [5, 11]) I.rect(x, 5, 1, 7, GOLD[1]);
  I.rect(4, 12, 9, 2, GOLD[1]);
  I.rect(4, 12, 9, 1, GOLD[2]);
  addSprite('lantern_icon', [I.outline(selOut)]);
}
{
  // Heart locket on a chain
  const I = new Img(16, 16);
  for (let k = 0; k < 6; k++) {
    I.set(3 + k, 1 + Math.round(k * 0.6), GOLD[2]);
    I.set(12 - k, 1 + Math.round(k * 0.6), GOLD[2]);
  }
  I.ellipse(6, 8, 3, 3, RED[2]);
  I.ellipse(10, 8, 3, 3, RED[2]);
  for (let y = 9; y < 15; y++) I.rect(3 + (y - 9), y, 11 - (y - 9) * 2, 1, RED[2]);
  I.ellipse(5.5, 7, 1.2, 1, RED[4]);
  for (let y = 9; y < 14; y++) I.set(8 + ((y - 9) % 2), y, GOLD[3]);
  addSprite('locket_icon', [I.outline(selOut)]);
}

// Pip's Provisions (5x5 tiles): a sandy-floored shop with a striped awning
{
  const I = new Img(80, 80);
  I.rect(4, 78, 72, 2, DIRT[3]);
  // plank walls
  I.rect(6, 44, 68, 34, WOOD[3]);
  for (let y = 44; y < 78; y += 4) I.rect(6, y, 68, 1, WOOD[2]);
  for (const x of [6, 72]) I.rect(x, 44, 2, 34, WOOD[1]);
  I.rect(6, 74, 68, 4, WOOD[1]);
  // display windows full of goods
  for (const wx of [12, 52]) {
    I.rect(wx - 1, 55, 18, 14, WOOD[0]);
    I.rect(wx, 56, 16, 12, BLUE[1]);
    I.rect(wx, 56, 16, 2, BLUE[2]);
    // a bomb, a bottle and a coin pile in the window
    I.shade(wx + 4, 64, 2.5, 2.5, GREY.slice(0, 3));
    I.rect(wx + 8, 60, 2, 6, TEAL[2]);
    I.rect(wx + 8, 59, 2, 1, WOOD[3]);
    I.ellipse(wx + 13, 66, 2.5, 1.5, GOLD[2]);
    I.set(wx + 13, 65, GOLD[3]);
    I.rect(wx - 1, 69, 18, 2, WOOD[1]);
  }
  // door
  I.rect(33, 54, 14, 24, WOOD[0]);
  I.rect(34, 56, 12, 22, TEAL[1]);
  for (const y of [60, 66, 72]) I.rect(34, y, 12, 1, TEAL[0]);
  I.rect(34, 56, 1, 22, TEAL[2]);
  I.set(44, 67, GOLD[3]);
  I.rect(32, 77, 16, 2, WOOD[3]);
  // striped awning over the front
  for (let y = 46; y < 53; y++)
    for (let x = 4; x < 76; x++) I.set(x, y, Math.floor(x / 6) % 2 ? CREAM[3] : RED[2]);
  for (let x = 4; x < 76; x += 6) {
    I.set(x + 1, 53, Math.floor(x / 6) % 2 ? CREAM[3] : RED[2]);
    I.set(x + 2, 53, Math.floor(x / 6) % 2 ? CREAM[3] : RED[2]);
  }
  I.rect(4, 46, 72, 1, RED[1]);
  // roof: blue-green shingles
  for (let y = 4; y < 46; y++) {
    const inset = Math.max(0, Math.floor((10 - y) / 2));
    for (let x = inset; x < 80 - inset; x++) {
      const row = Math.floor((y - 4) / 5);
      const ly = (y - 4) % 5;
      const shift = row % 2 ? 4 : 0;
      let c = TEAL[2];
      if (ly === 0) c = TEAL[3];
      if (ly === 4) c = TEAL[1];
      if ((x + shift) % 8 === 0 && ly > 0) c = TEAL[1];
      I.set(x, y, c);
    }
  }
  I.rect(4, 4, 72, 2, TEAL[3]);
  // hanging sign with a big doubloon
  I.rect(26, 14, 28, 18, WOOD[1]);
  I.rect(27, 15, 26, 16, WOOD[3]);
  I.shade(40, 23, 6, 6, GOLD);
  I.rect(39, 20, 2, 6, GOLD[1]);
  I.rect(30, 12, 1, 3, GREY[1]);
  I.rect(49, 12, 1, 3, GREY[1]);
  // chimney
  I.rect(12, 0, 8, 12, GREY[2]);
  I.rect(12, 0, 8, 2, GREY[0]);
  I.rect(12, 2, 2, 10, GREY[3]);
  addSprite('shop', [I.outline(selOut)]);
}

// ---------- jungle snake: two slither frames and a rear-up, facing left (then flipped)
function snake(f: number): Img {
  const I = new Img(16, 16);
  const body = GRASS.slice(1, 5);
  if (f < 2) {
    // a wavy S along the ground
    const w = f === 0 ? 1 : -1;
    for (let x = 3; x <= 14; x++) {
      const y = 12 + Math.round(Math.sin((x + f * 2) * 0.9) * 1.5 * w);
      I.shade(x, y, 1.8, 1.7, body);
    }
    I.shade(3, 11 + w, 2.8, 2.3, body);
    I.set(15, 12, GRASS[1]);
    for (let x = 6; x <= 13; x += 3) I.set(x, 12 + Math.round(Math.sin((x + f * 2) * 0.9) * 1.5 * w), GOLD[2]);
    I.rect(1, 10 + w, 1, 1, INK);
    I.set(2, 10 + w, GOLD[3]);
    I.set(0, 12 + w, RED[3]);
  } else {
    // coiled and rearing up, ready to strike
    I.shade(9, 12.5, 5, 2.6, body);
    I.shade(9, 11.8, 2.8, 1.4, body.slice(1));
    for (let y = 4; y <= 11; y++) I.shade(5 + (y < 7 ? 0 : (y - 7) * 0.6), y, 1.9, 1.3, body);
    I.shade(4.5, 4, 3, 2.4, body);
    I.rect(3, 3, 1, 1, INK);
    I.set(4, 3, GOLD[3]);
    I.line(0, 5, 1, 5, RED[3]);
    I.set(0, 6, RED[3]);
    for (const [x, y] of [
      [6, 8],
      [7, 10],
      [11, 12],
    ])
      I.set(x, y, GOLD[2]);
  }
  return I.outline(selOut);
}
{
  const left = [0, 1, 2].map(snake);
  addSprite('snake', [...left, ...left.map((i) => i.flipH())]);
}

// ---------- more bushes
{
  // fern: a fan of pointed fronds
  const I = new Img(16, 16);
  I.ellipse(8, 13.5, 6.5, 2, GRASS[0]);
  for (const [a, len] of [
    [-2.6, 7],
    [-2.0, 8],
    [-1.57, 8],
    [-1.1, 8],
    [-0.5, 7],
  ]) {
    for (let t = 0; t <= len; t++) {
      const x = 8 + Math.cos(a) * t;
      const y = 13 + Math.sin(a) * t;
      I.set(x, y, t < len - 1 ? GRASS[2] : GRASS[3]);
      if (t > 1 && t < len - 1) {
        I.set(x - Math.sin(a), y + Math.cos(a) * 0.5, GRASS[3]);
        I.set(x + Math.sin(a), y - Math.cos(a) * 0.5, GRASS[1]);
      }
    }
  }
  addSprite('fern', [I.outline(selOut)]);
}
{
  // hibiscus: a round bush dotted with big red and pink flowers
  const I = new Img(16, 16);
  I.ellipse(8, 13.5, 7, 2.2, GRASS[0]);
  I.shade(8, 9, 7, 5.6, GRASS.slice(0, 4));
  for (const [x, y, c] of [
    [4, 7, RED[3]],
    [10, 5, PLUM[3]],
    [11, 10, RED[3]],
    [6, 11, PLUM[3]],
  ] as const) {
    I.rect(x - 1, y, 3, 1, c);
    I.rect(x, y - 1, 1, 3, c);
    I.set(x, y, GOLD[3]);
  }
  addSprite('hibiscus', [I.outline(selOut)]);
}
{
  // tall grass you can walk through (and cut)
  const I = new Img(16, 16);
  const R = rng(321);
  for (let k = 0; k < 9; k++) {
    const x = 1 + Math.floor(R() * 14);
    const h = 5 + Math.floor(R() * 5);
    const lean = R() < 0.5 ? -1 : 1;
    for (let t = 0; t < h; t++) I.set(x + (t > h / 2 ? lean : 0), 15 - t, t < 2 ? GRASS[1] : t < h - 2 ? GRASS[3] : GRASS[4]);
  }
  addSprite('tall_grass', [I.outline(() => GRASS[0])]);
}

// ---------- more trees (32x32, the bottom row is the trunk)
{
  // mango tree: round leafy crown with orange fruit
  const I = new Img(32, 32);
  I.ellipse(16, 29.5, 9, 2.5, GRASS[0]);
  I.rect(14, 18, 4, 12, WOOD[2]);
  I.rect(14, 18, 1, 12, WOOD[3]);
  I.rect(17, 18, 1, 12, WOOD[1]);
  I.line(12, 29, 14, 27, WOOD[1]);
  I.line(20, 29, 18, 27, WOOD[1]);
  I.shade(9, 13, 7, 6, GRASS.slice(0, 5));
  I.shade(23, 13, 7, 6, GRASS.slice(0, 5));
  I.shade(16, 9, 10, 7.5, GRASS.slice(0, 5), 0.05);
  for (const [x, y] of [
    [8, 15],
    [14, 12],
    [22, 9],
    [25, 15],
    [18, 16],
    [11, 7],
  ]) {
    I.ellipse(x, y, 1.6, 1.9, RED[3]);
    I.set(x - 1, y - 1, GOLD[3]);
  }
  addSprite('mango_tree', [I.outline(selOut)]);
}
{
  // banana plant: big drooping paddle leaves and a bunch of bananas
  const I = new Img(32, 32);
  I.ellipse(16, 29.5, 7, 2.2, GRASS[0]);
  I.rect(14, 14, 4, 16, GRASS[2]);
  I.rect(14, 14, 1, 16, GRASS[3]);
  I.rect(17, 14, 1, 16, GRASS[1]);
  for (let y = 16; y < 30; y += 3) I.rect(14, y, 4, 1, GRASS[1]);
  const leaf = (dir: number, lift: number) => {
    for (let t = 0; t <= 13; t++) {
      const x = 16 + dir * t;
      const y = 13 - lift + (t * t) / 16 + (lift ? 0 : 0);
      const half = t < 2 ? 1 : t > 11 ? 1 : 2.4;
      for (let k = -half; k <= half; k++) I.set(x, y + k, k < 0 ? GRASS[4] : k > 0.5 ? GRASS[2] : GRASS[3]);
      I.set(x, y, GRASS[1]);
    }
  };
  leaf(-1, 6);
  leaf(1, 6);
  leaf(-1, 1);
  leaf(1, 1);
  for (let y = 1; y <= 13; y++) {
    I.rect(15 - (y < 4 ? 1 : 0), y, 3 + (y < 4 ? 2 : 0), 1, y < 4 ? GRASS[4] : GRASS[3]);
    I.set(16, y, GRASS[1]);
  }
  for (const [x, y] of [
    [19, 16],
    [20, 18],
    [19, 20],
  ]) {
    I.rect(x, y, 3, 2, GOLD[2]);
    I.set(x, y, GOLD[3]);
  }
  addSprite('banana_tree', [I.outline(selOut)]);
}
{
  // dead driftwood tree for the beach
  const I = new Img(32, 32);
  I.ellipse(16, 29.5, 6, 2, DIRT[2]);
  I.rect(14, 12, 4, 18, CREAM[0]);
  I.rect(14, 12, 1, 18, CREAM[1]);
  I.rect(17, 12, 1, 18, WOOD[1]);
  const branch = (x0: number, y0: number, x1: number, y1: number) => {
    I.line(x0, y0, x1, y1, CREAM[0]);
    I.line(x0, y0 - 1, x1, y1 - 1, CREAM[1]);
  };
  branch(15, 16, 6, 8);
  branch(9, 11, 5, 4);
  branch(17, 14, 26, 7);
  branch(23, 9, 27, 3);
  branch(16, 12, 15, 2);
  I.set(20, 20, WOOD[1]);
  I.set(15, 24, WOOD[1]);
  addSprite('dead_tree', [I.outline(selOut)]);
}

// ---------- the Leaky Teapot II, moored by the beach (80x64, bow to the left)
{
  const I = new Img(80, 64);
  // hull: planks curving up at both ends, narrower at the waterline
  for (let y = 34; y <= 58; y++) {
    const t = (y - 34) / 24;
    const left = Math.round(3 + t * t * 10 - (y < 40 ? (40 - y) * 0.6 : 0));
    const right = Math.round(77 - t * t * 8);
    for (let x = left; x <= right; x++) {
      const plank = Math.floor((y - 34) / 3) % 2;
      I.set(x, y, y === 34 ? WOOD[4] : plank ? WOOD[2] : WOOD[3]);
      if ((x + Math.floor((y - 34) / 3) * 7) % 19 === 0) I.set(x, y, WOOD[1]);
    }
  }
  // gold trim and a red stripe
  for (let x = 4; x <= 76; x++) {
    I.set(x, 37, GOLD[2]);
    if (I.get(x, 44)) I.set(x, 44, RED[2]);
    if (I.get(x, 45)) I.set(x, 45, RED[1]);
  }
  // waterline shading
  for (let x = 0; x < 80; x++) for (let y = 55; y <= 58; y++) if (I.get(x, y)) I.set(x, y, WOOD[1]);
  // portholes
  for (const px of [16, 28, 40]) {
    I.ellipse(px, 49, 2.4, 2.4, GOLD[1]);
    I.ellipse(px, 49, 1.5, 1.5, BLUE[1]);
    I.set(px - 1, 48, BLUE[3]);
  }
  // the leak: a hole stuffed with a striped sock
  I.ellipse(52, 51, 3.2, 2.4, INK);
  I.rect(50, 50, 4, 2, RED[3]);
  I.rect(51, 50, 1, 2, CREAM[3]);
  I.rect(53, 50, 1, 2, CREAM[3]);
  I.set(54, 52, BLUE[4]);
  I.set(55, 53, BLUE[4]);
  // deck seen from above
  for (let y = 29; y <= 34; y++)
    for (let x = 6 + Math.max(0, 33 - y); x <= 74; x++) I.set(x, y, (x >> 2) % 2 ? DIRT[3] : DIRT[4]);
  I.rect(6, 28, 69, 1, WOOD[1]);
  // bowsprit
  I.line(2, 30, 0, 26, WOOD[1]);
  I.line(3, 30, 1, 26, WOOD[2]);
  // stern cabin with its door (the way in)
  I.rect(58, 18, 20, 16, WOOD[2]);
  I.rect(58, 18, 20, 2, WOOD[4]);
  I.rect(57, 16, 22, 3, RED[2]);
  I.rect(57, 16, 22, 1, RED[3]);
  I.rect(64, 23, 9, 11, WOOD[0]);
  I.rect(65, 24, 7, 10, WOOD[1]);
  I.set(70, 29, GOLD[3]);
  I.ellipse(60.5, 24, 1.4, 1.6, BLUE[3]);
  I.ellipse(75.5, 24, 1.4, 1.6, BLUE[3]);
  // mast, sail with a patch, and a little flag
  I.rect(33, 2, 3, 30, WOOD[1]);
  I.rect(33, 2, 1, 30, WOOD[3]);
  I.rect(20, 8, 29, 2, WOOD[2]);
  for (let y = 10; y <= 24; y++) {
    const bulge = Math.round(Math.sin(((y - 10) / 14) * Math.PI) * 3);
    for (let x = 21 - bulge; x <= 48 + bulge; x++) I.set(x, y, x < 28 ? CREAM[2] : CREAM[3]);
  }
  for (let x = 21; x <= 48; x++) I.set(x, 24, CREAM[1]);
  I.rect(38, 14, 6, 5, DIRT[3]);
  for (const [x, y] of [
    [38, 14],
    [43, 14],
    [38, 18],
    [43, 18],
  ])
    I.set(x, y, WOOD[1]);
  // a teapot painted on the sail
  I.ellipse(29, 17, 3.2, 2.6, BLUE[2]);
  I.rect(28, 13, 2, 2, BLUE[2]);
  I.line(32, 17, 35, 14, BLUE[2]);
  I.line(26, 16, 25, 19, BLUE[2]);
  // flag
  I.rect(36, 1, 8, 5, RED[2]);
  I.rect(36, 1, 8, 1, RED[3]);
  I.set(43, 5, RED[1]);
  // ropes to bow and stern
  I.line(34, 3, 4, 28, GREY[1]);
  I.line(35, 3, 62, 16, GREY[1]);
  addSprite('ship', [I.outline(selOut)]);
}
{
  // a ship's wheel on a little stand
  const I = new Img(16, 16);
  I.rect(7, 10, 2, 6, WOOD[1]);
  I.ellipse(8, 7, 5.5, 5.5, WOOD[2]);
  I.ellipse(8, 7, 4, 4, 0);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    I.line(8, 7, Math.round(8 + Math.cos(a) * 7), Math.round(7 + Math.sin(a) * 7), WOOD[3]);
  }
  I.ellipse(8, 7, 1.5, 1.5, GOLD[2]);
  addSprite('ship_wheel', [I.outline(selOut)]);
}
{
  // a hammock strung between two posts
  const I = new Img(16, 16);
  I.rect(0, 4, 2, 10, WOOD[1]);
  I.rect(14, 4, 2, 10, WOOD[1]);
  for (let x = 2; x <= 13; x++) {
    const sag = Math.round(Math.sin(((x - 2) / 11) * Math.PI) * 3);
    I.rect(x, 6 + sag, 1, 3, (x >> 1) % 2 ? RED[2] : CREAM[3]);
  }
  addSprite('hammock', [I.outline(selOut)]);
}

{
  // slingshot: a forked stick with a red band
  const I = new Img(16, 16);
  I.line(8, 15, 8, 9, WOOD[2]);
  I.line(9, 15, 9, 9, WOOD[3]);
  I.line(8, 9, 4, 3, WOOD[2]);
  I.line(9, 9, 13, 3, WOOD[3]);
  I.line(4, 4, 13, 4, RED[3]);
  I.line(5, 5, 12, 5, RED[2]);
  I.rect(7, 5, 3, 2, DIRT[1]);
  I.rect(8, 12, 2, 2, DIRT[1]);
  addSprite('slingshot_icon', [I.outline(selOut)]);
}

// ================================================================ Tanglewood Isle (the woods)
/** Treetops seen from above, packed tight: clumps of leaves that wrap round the tile edges. */
function canopyTex(seed: number): Img {
  const r = rng(seed);
  const I = new Img(16, 16);
  I.rect(0, 0, 16, 16, TEAL[0]);
  const shades = [GRASS[1], GRASS[2], GRASS[3], GRASS[4]];
  const clumps: [number, number, number][] = [
    [3, 3, 4.6],
    [11, 2, 4.2],
    [7, 9, 5],
    [14, 10, 4.4],
    [1, 12, 3.8],
    [10, 15, 3.6],
  ];
  for (const [cx0, cy0, rad] of clumps) {
    const cx = cx0 + Math.floor(r() * 2);
    const cy = cy0 + Math.floor(r() * 2);
    // a dark rim first, so the clumps read as separate bunches of leaves
    for (let dy = -Math.ceil(rad) - 1; dy <= Math.ceil(rad) + 1; dy++)
      for (let dx = -Math.ceil(rad) - 1; dx <= Math.ceil(rad) + 1; dx++) {
        const d = Math.hypot(dx, dy) / rad;
        if (d > 1.15) continue;
        if (d > 1) {
          I.wset(cx + dx, cy + dy, GRASS[0]);
          continue;
        }
        const nx = dx / rad;
        const ny = dy / rad;
        const t = (-nx * 0.5 - ny * 0.7 + Math.sqrt(Math.max(0, 1 - d * d)) * 0.6 + 0.55) / 1.5;
        I.wset(cx + dx, cy + dy, shades[clamp(Math.floor(t * 4), 0, 3)]);
      }
  }
  for (let k = 0; k < 10; k++) {
    const x = Math.floor(r() * 16);
    const y = Math.floor(r() * 16);
    const c = I.get(x, y);
    if (c === GRASS[3] || c === GRASS[4]) I.set(x, y, r() < 0.5 ? GRASS[5] : GRASS[2]);
  }
  return I;
}
addSprite(
  'thicket',
  autotile({
    frames: 1,
    inside: () => canopyTex(901),
    outside: grassEdge,
    edgeIn: (d) => (d === 0 ? TEAL[0] : d === 1 ? GRASS[0] : null),
    // a soft shadow cast on the forest floor
    edgeOut: (d) => (d === 0 ? GRASS[1] : d === 1 ? GRASS[2] : null),
  }),
);

// the same treetops where the woods run down to the sea, with a thin strip of sand
addSprite(
  'thicket_shore',
  autotile({
    frames: 1,
    inside: () => canopyTex(901),
    outside: sandTex(501, 0),
    edgeIn: (d) => (d === 0 ? TEAL[0] : d === 1 ? GRASS[0] : null),
    edgeOut: (d) => (d === 0 ? DIRT[2] : d === 1 ? DIRT[3] : null),
  }),
);

// forest floor scattered with fallen leaves
{
  const I = grassTex(14, 1);
  const r = rng(902);
  for (let k = 0; k < 7; k++) {
    const x = 1 + Math.floor(r() * 13);
    const y = 1 + Math.floor(r() * 13);
    const c = [DIRT[3], RED[3], GOLD[2], DIRT[2]][k % 4];
    I.set(x, y, c);
    I.set(x + 1, y, c);
    I.set(x, y + 1, DIRT[1]);
  }
  addSprite('leaves', [I]);
}

// a little cluster of red-capped mushrooms you can walk over
{
  const I = grassTex(15, 1);
  for (const [x, y, s] of [
    [4, 6, 2],
    [10, 4, 1],
    [11, 11, 2],
    [5, 12, 1],
  ]) {
    I.rect(x, y + 1, 1, s + 1, CREAM[2]);
    I.rect(x - s, y, s * 2 + 1, 1, RED[2]);
    I.rect(x - s + 1, y - 1, s * 2 - 1 || 1, 1, RED[3]);
    I.set(x, y - 1, CREAM[3]);
    I.set(x + 1, y + s + 2, GRASS[1]);
  }
  addSprite('mushrooms', [I]);
}

// pine tree (2x3 tiles): four tiers of dark needles, the bottom row is the trunk
{
  const I = new Img(32, 48);
  I.ellipse(16, 45.5, 9, 2.5, GRASS[0]);
  I.rect(14, 36, 4, 11, WOOD[1]);
  I.rect(15, 36, 1, 11, WOOD[2]);
  I.line(12, 46, 14, 44, WOOD[1]);
  I.line(19, 46, 17, 44, WOOD[1]);
  const r = rng(903);
  const tiers: [number, number, number][] = [
    [22, 39, 14.5],
    [15, 31, 11.5],
    [8, 23, 8.5],
    [1, 15, 5.5],
  ];
  for (const [top, bottom, w] of tiers)
    for (let y = top; y <= bottom; y++) {
      const f = (y - top) / (bottom - top);
      const hw = 0.8 + f * w;
      for (let x = Math.floor(16 - hw); x <= Math.ceil(15 + hw); x++) {
        const rel = (x + 0.5 - 16) / hw;
        if (Math.abs(rel) > 1) continue;
        // a jagged hem of needle tips along the bottom of each tier
        if (y >= bottom - 1 && (x + (y === bottom ? 0 : 1)) % 3 === 0) continue;
        let c = rel < -0.45 ? GRASS[3] : rel < 0.25 ? GRASS[2] : GRASS[1];
        if (y >= bottom - 2) c = rel < -0.3 ? GRASS[2] : GRASS[1];
        if (c === GRASS[3] && r() < 0.18) c = GRASS[4];
        if (c === GRASS[2] && r() < 0.1) c = TEAL[1];
        I.set(x, y, c);
      }
    }
  addSprite('pine', [I.outline(() => TEAL[0])]);
}

// a tree stump with growth rings
{
  const I = new Img(16, 16);
  I.ellipse(8, 13.5, 7, 2.2, GRASS[0]);
  I.rect(3, 7, 10, 7, WOOD[2]);
  I.rect(3, 7, 3, 7, WOOD[3]);
  I.rect(11, 7, 2, 7, WOOD[1]);
  for (const x of [5, 9]) I.rect(x, 9, 1, 4, WOOD[1]);
  I.ellipse(8, 7, 5, 2.6, DIRT[4]);
  I.ellipse(8, 7, 3.4, 1.7, DIRT[3]);
  I.ellipse(8, 7, 1.6, 0.9, DIRT[4]);
  I.set(8, 7, DIRT[2]);
  I.rect(2, 13, 2, 1, WOOD[1]);
  I.rect(12, 13, 2, 1, WOOD[1]);
  I.set(4, 10, GRASS[4]);
  I.set(4, 11, GRASS[3]);
  addSprite('stump', [I.outline(selOut)]);
}

// a fallen, mossy log (2x1 tiles)
{
  const I = new Img(32, 16);
  I.ellipse(16, 13.5, 15, 2, GRASS[0]);
  for (let x = 3; x <= 28; x++) {
    I.rect(x, 5, 1, 8, WOOD[2]);
    I.set(x, 5, WOOD[3]);
    I.set(x, 6, WOOD[3]);
    I.set(x, 12, WOOD[1]);
    if (x % 5 === 0) I.rect(x, 7, 1, 4, WOOD[1]);
  }
  // moss along the top
  for (let x = 6; x <= 26; x++) if ((x * 7) % 5 < 3) I.rect(x, 4 + ((x * 3) % 2), 1, 2, GRASS[(x % 3) + 2]);
  // the cut end, with rings
  I.ellipse(28.5, 8.5, 3, 4, DIRT[4]);
  I.ellipse(28.5, 8.5, 1.8, 2.6, DIRT[3]);
  I.set(28, 8, DIRT[2]);
  I.ellipse(3, 8.5, 2.5, 4, WOOD[1]);
  addSprite('log', [I.outline(selOut)]);
}

// ---------- the thornwolf: prowls, circles, crouches and pounces (24x16, facing left, then flipped)
function wolf(pose: 'walk0' | 'walk1' | 'crouch' | 'leap'): Img {
  const I = new Img(24, 16);
  const fur = GREY.slice(0, 4);
  const low = pose === 'crouch' ? 2 : pose === 'leap' ? -2 : 0;
  // legs first, so the body covers their tops
  const legs: [number, number][] =
    pose === 'leap'
      ? [
          [3, 1],
          [6, 0],
          [17, -1],
          [20, -2],
        ]
      : pose === 'crouch'
        ? [
            [5, 0],
            [8, 0],
            [16, 0],
            [19, 0],
          ]
        : [
            [7 + (pose === 'walk0' ? -1 : 1), 0],
            [9 + (pose === 'walk0' ? 1 : -1), 0],
            [16 + (pose === 'walk0' ? 1 : -1), 0],
            [18 + (pose === 'walk0' ? -1 : 1), 0],
          ];
  legs.forEach(([x, dx], i) => {
    const top = 10 + low;
    const len = pose === 'crouch' ? 3 : 4;
    I.line(x, top, x + dx, top + len, i % 2 ? GREY[1] : GREY[2]);
    I.set(x + dx - 1, top + len, GREY[1]);
  });
  // bushy tail with a pale tip
  const tailUp = pose === 'crouch' ? 1 : pose === 'leap' ? 3 : 0;
  I.line(19, 8 + low, 22, 5 + low - tailUp + 2, GREY[2]);
  I.line(20, 8 + low, 23, 5 + low - tailUp + 2, GREY[1]);
  I.set(23, 4 + low - tailUp + 2, GREY[4]);
  // body: dark back, pale belly
  I.shade(13, 8.5 + low, pose === 'leap' ? 8.5 : 7, 3.4, fur);
  I.rect(8, 10 + low, 10, 1, GREY[3]);
  for (let x = 9; x <= 17; x += 3) I.set(x, 5 + low, GREY[0]);
  // head and snout
  const hy = pose === 'crouch' ? 9 : 6;
  I.shade(5.5, hy + 1 + low * 0.5, 3.6, 3, fur);
  I.rect(1, hy + 2, 4, 2, GREY[2]);
  I.rect(1, hy + 3, 3, 1, GREY[3]);
  I.set(0, hy + 2, INK);
  // ears
  I.set(6, hy - 2, GREY[1]);
  I.set(7, hy - 2, GREY[1]);
  I.rect(6, hy - 1, 3, 1, GREY[1]);
  I.set(7, hy - 3, GREY[0]);
  // glowing eye, and teeth when it pounces
  I.set(4, hy, GOLD[3]);
  I.set(3, hy, pose === 'crouch' || pose === 'leap' ? RED[3] : GOLD[2]);
  if (pose === 'leap' || pose === 'crouch') {
    I.set(1, hy + 4, CREAM[3]);
    I.set(3, hy + 4, CREAM[3]);
  }
  return I.outline(selOut);
}
{
  const left = (['walk0', 'walk1', 'crouch', 'leap'] as const).map(wolf);
  addSprite('wolf', [...left, ...left.map((i) => i.flipH())]);
}

// ---------- the toadstool: a mushroom that is only pretending to be a mushroom
function toadstool(pose: 'hidden' | 'pop' | 'walk0' | 'walk1' | 'puff'): Img {
  const I = new Img(16, 16);
  const lift = pose === 'hidden' ? 5 : pose === 'pop' ? 2 : pose === 'puff' ? 1 : 0;
  // stem with a face (not when hidden)
  if (pose !== 'hidden') {
    const step = pose === 'walk0' ? 1 : pose === 'walk1' ? -1 : 0;
    I.rect(5 + step, 13, 2, 2, CREAM[1]);
    I.rect(9 - step, 13, 2, 2, CREAM[1]);
    I.shade(8, 10 + lift * 0.5, 3.6, 3.8, CREAM.slice(0, 4));
    // cross little eyes and a cross little mouth
    I.set(6, 9 + lift, INK);
    I.set(9, 9 + lift, INK);
    I.set(5, 8 + lift, INK);
    I.set(10, 8 + lift, INK);
    I.rect(7, 11 + lift, 2, 1, RED[1]);
  } else {
    I.rect(7, 12, 2, 3, CREAM[2]);
    I.set(7, 12, CREAM[3]);
  }
  // the cap, squashed flat while it puffs
  const cy = 5 + lift;
  const ry = pose === 'puff' ? 2.4 : 3.4;
  const rx = pose === 'puff' ? 7.4 : 6.4;
  I.shade(8, cy, rx, ry, RED.slice(1));
  I.rect(Math.round(8 - rx) + 1, Math.round(cy + ry) - 1, Math.round(rx * 2) - 1, 1, RED[1]);
  for (const [x, y] of [
    [5, -1],
    [9, -2],
    [11, 0],
    [7, 1],
  ])
    if (I.get(x, cy + y)) {
      I.set(x, cy + y, CREAM[3]);
      I.set(x + 1, cy + y, CREAM[2]);
    }
  if (pose === 'puff')
    for (const [x, y] of [
      [2, 1],
      [13, 0],
      [8, 0],
      [4, 0],
    ])
      I.set(x, y, GRASS[5]);
  return I.outline(selOut);
}
addSprite('toadstool', (['hidden', 'pop', 'walk0', 'walk1', 'puff'] as const).map(toadstool));

// spore cloud the toadstool puffs at you
addSprite(
  'spore',
  [0, 1].map((f) => {
    const I = new Img(8, 8);
    I.shade(4, 4, 3.2 - f * 0.4, 3 - f * 0.4, [GRASS[2], GRASS[3], GRASS[4], GRASS[5]]);
    I.set(2 + f, 2, GOLD[3]);
    I.set(5 - f, 5, GOLD[3]);
    return I.outline(() => GRASS[0]);
  }),
  6,
);

// ---------- Granny Hoot, the old owl of Tanglewood, on a stump
function owl(blink: boolean): Img {
  const I = new Img(16, 24);
  // the stump she sits on
  I.rect(3, 18, 10, 6, WOOD[2]);
  I.rect(3, 18, 3, 6, WOOD[3]);
  I.rect(11, 18, 2, 6, WOOD[1]);
  I.ellipse(8, 18, 5, 1.5, DIRT[4]);
  // body and folded wings
  I.shade(8, 12, 5.4, 6, WOOD.slice(0, 5));
  I.shade(8, 13.5, 3, 4, CREAM.slice(0, 4));
  for (const [x, y] of [
    [7, 12],
    [9, 13],
    [7, 15],
    [9, 16],
  ])
    I.set(x, y, CREAM[0]);
  I.rect(3, 10, 2, 7, WOOD[1]);
  I.rect(11, 10, 2, 7, WOOD[1]);
  // talons
  I.rect(6, 17, 1, 1, GOLD[2]);
  I.rect(9, 17, 1, 1, GOLD[2]);
  // head with ear tufts
  I.shade(8, 6, 5.2, 4.2, WOOD.slice(0, 5));
  I.set(3, 1, WOOD[2]);
  I.set(4, 2, WOOD[2]);
  I.set(12, 1, WOOD[2]);
  I.set(11, 2, WOOD[2]);
  // the facial disc and big eyes
  I.ellipse(5.5, 6, 2.4, 2.4, CREAM[3]);
  I.ellipse(10.5, 6, 2.4, 2.4, CREAM[3]);
  if (blink) {
    I.rect(4, 6, 3, 1, WOOD[1]);
    I.rect(9, 6, 3, 1, WOOD[1]);
  } else {
    I.rect(5, 5, 2, 2, GOLD[2]);
    I.rect(10, 5, 2, 2, GOLD[2]);
    I.set(5, 5, INK);
    I.set(11, 5, INK);
  }
  I.set(8, 8, GOLD[1]);
  I.set(8, 9, GOLD[2]);
  return I.outline();
}
addSprite('owl', [owl(false), owl(true)]);
{
  const I = new Img(32, 32);
  I.shade(16, 30, 12, 9, WOOD.slice(0, 5));
  I.shade(16, 31, 6, 6, CREAM.slice(0, 4));
  I.shade(16, 15, 13, 11, WOOD.slice(0, 5));
  for (const dir of [-1, 1]) {
    I.line(16 + dir * 9, 6, 16 + dir * 12, 1, WOOD[2]);
    I.line(16 + dir * 8, 6, 16 + dir * 11, 1, WOOD[3]);
  }
  for (const ex of [10, 22]) {
    I.ellipse(ex, 15, 5.5, 5.5, CREAM[3]);
    I.ellipse(ex, 15, 3.4, 3.4, GOLD[2]);
    I.ellipse(ex, 15, 1.8, 1.8, INK);
    I.set(ex - 1, 14, CREAM[3]);
  }
  I.line(14, 19, 16, 23, GOLD[1]);
  I.line(18, 19, 16, 23, GOLD[2]);
  I.rect(15, 19, 3, 2, GOLD[2]);
  addSprite('owl_portrait', [I.outline(selOut)]);
}

// Granny Hoot's lost spectacles
{
  const I = new Img(16, 16);
  for (const ex of [4.5, 11.5]) {
    I.ellipse(ex, 8, 3.4, 3.4, GOLD[1]);
    I.ellipse(ex, 8, 2.4, 2.4, BLUE[4]);
    I.set(Math.floor(ex) - 1, 7, CREAM[3]);
  }
  I.rect(7, 7, 2, 1, GOLD[2]);
  I.line(1, 7, 0, 4, GOLD[1]);
  I.line(14, 7, 15, 4, GOLD[1]);
  addSprite('specs_icon', [I.outline(selOut)]);
}

// ---------------------------------------------------------------- tiles
const tiles: TileDef[] = [{ name: 'empty', sprite: '', layer: 'ground', category: 'Terrain' }];
const tile = (t: TileDef) => tiles.push(t) - 1;

for (let v = 0; v < 4; v++) tile({ name: `grass${v}`, sprite: `grass${v}`, group: 'jungle', layer: 'ground', category: 'Terrain' });
tile({ name: 'flowers_white', sprite: 'flowers_white', group: 'jungle', layer: 'ground', category: 'Terrain' });
tile({ name: 'flowers_red', sprite: 'flowers_red', group: 'jungle', layer: 'ground', category: 'Terrain' });
tile({ name: 'path', sprite: 'path', autotile: true, layer: 'ground', category: 'Terrain' });
tile({ name: 'water', sprite: 'water', autotile: true, solid: true, layer: 'ground', category: 'Terrain' });
tile({ name: 'bridge', sprite: 'bridge', group: 'water', layer: 'ground', category: 'Terrain' });
tile({ name: 'bush', sprite: 'bush', under: 'grass0', group: 'jungle', solid: true, cutTo: 'grass0', layer: 'ground', category: 'Nature' });
tile({ name: 'rock', sprite: 'rock', under: 'grass0', solid: true, layer: 'ground', category: 'Nature' });
for (let sy = 0; sy < 2; sy++)
  for (let sx = 0; sx < 2; sx++)
    tile({
      name: `tree_${sx}_${sy}`,
      group: 'jungle',
      sprite: 'tree',
      sx,
      sy,
      ...(sy === 1 ? { under: 'grass0', solid: true, shake: 'stick' } : {}),
      layer: sy === 0 ? 'overlay' : 'ground',
      category: 'Nature',
    });
for (let sy = 0; sy < 5; sy++)
  for (let sx = 0; sx < 5; sx++)
    tile({
      name: `house_${sx}_${sy}`,
      sprite: 'house',
      sx,
      sy,
      ...(sy > 0 ? { under: 'grass0', solid: !(sx === 2 && sy === 4) } : {}),
      layer: sy === 0 ? 'overlay' : 'ground',
      category: 'Buildings',
    });
tile({ name: 'floor0', sprite: 'floor0', layer: 'ground', category: 'Interior' });
tile({ name: 'floor1', sprite: 'floor1', layer: 'ground', category: 'Interior' });
tile({ name: 'rug', sprite: 'rug', autotile: true, layer: 'ground', category: 'Interior' });
tile({ name: 'doormat', sprite: 'doormat', layer: 'ground', category: 'Interior' });
tile({ name: 'wall_top', sprite: 'wall_top', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'wall_upper', sprite: 'wall_upper', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'wall_window', sprite: 'wall_window', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'wall_shelf', sprite: 'wall_shelf', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'wall_lower', sprite: 'wall_lower', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'counter', sprite: 'counter', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'counter_top', sprite: 'counter_top', layer: 'overlay', category: 'Interior' });
tile({ name: 'pot', sprite: 'pot', under: 'floor0', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'barrel', sprite: 'barrel', under: 'floor0', solid: true, layer: 'ground', category: 'Interior' });
// pirate tiles: appended so existing tile ids (and maps) stay valid
tile({ name: 'sand0', sprite: 'sand0', layer: 'ground', category: 'Beach' });
tile({ name: 'sand1', sprite: 'sand1', layer: 'ground', category: 'Beach' });
tile({ name: 'sea', sprite: 'sea', autotile: true, solid: true, layer: 'ground', category: 'Beach' });
tile({ name: 'jungle', sprite: 'jungle', autotile: true, layer: 'ground', category: 'Beach' });
tile({ name: 'dock', sprite: 'dock', group: 'sea', layer: 'ground', category: 'Beach' });
tile({ name: 'dock_post', sprite: 'dock_post', under: 'sea', group: 'sea', solid: true, layer: 'ground', category: 'Beach' });
tile({ name: 'xmark', sprite: 'xmark', layer: 'ground', category: 'Beach' });
tile({ name: 'crate', sprite: 'crate', under: 'sand0', solid: true, layer: 'ground', category: 'Beach' });
tile({ name: 'barrel_sand', sprite: 'barrel', under: 'sand0', solid: true, layer: 'ground', category: 'Beach' });
tile({ name: 'skull_rock', sprite: 'skull_rock', under: 'sand0', solid: true, layer: 'ground', category: 'Beach' });
tile({ name: 'rock_sand', sprite: 'rock', under: 'sand0', solid: true, layer: 'ground', category: 'Beach' });
tile({ name: 'bush_sand', sprite: 'bush', under: 'sand0', solid: true, cutTo: 'sand0', layer: 'ground', category: 'Beach' });
for (let sx = 0; sx < 2; sx++) tile({ name: `rowboat_${sx}`, sprite: 'rowboat', sx, sy: 0, under: 'sand0', solid: true, layer: 'ground', category: 'Beach' });
for (let sy = 0; sy < 3; sy++)
  for (let sx = 0; sx < 2; sx++)
    tile({
      name: `palm_${sx}_${sy}`,
      sprite: 'palm',
      sx,
      sy,
      ...(sy === 2 ? { under: 'sand0', solid: true, shake: 'coconut' } : {}),
      layer: sy < 2 ? 'overlay' : 'ground',
      category: 'Palms',
    });
for (let sy = 0; sy < 5; sy++)
  for (let sx = 0; sx < 5; sx++)
    tile({
      name: `tavern_${sx}_${sy}`,
      sprite: 'tavern',
      sx,
      sy,
      ...(sy > 0 ? { under: 'sand0', solid: !(sx === 2 && sy === 4) } : {}),
      layer: sy === 0 ? 'overlay' : 'ground',
      category: 'Buildings',
    });
tile({ name: 'wall_porthole', sprite: 'wall_porthole', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'wall_map', sprite: 'wall_map', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'wall_anchor', sprite: 'wall_anchor', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'table', sprite: 'table', under: 'floor0', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'stool', sprite: 'stool', under: 'floor0', layer: 'ground', category: 'Interior' });
tile({ name: 'cracked_rock', sprite: 'cracked_rock', under: 'sand0', solid: true, breakTo: 'sand0', layer: 'ground', category: 'Beach' });
tile({ name: 'fern', sprite: 'fern', under: 'grass0', group: 'jungle', solid: true, cutTo: 'grass0', layer: 'ground', category: 'Nature' });
tile({ name: 'hibiscus', sprite: 'hibiscus', under: 'grass0', group: 'jungle', solid: true, cutTo: 'grass0', layer: 'ground', category: 'Nature' });
tile({ name: 'tall_grass', sprite: 'tall_grass', under: 'grass0', group: 'jungle', cutTo: 'grass0', layer: 'ground', category: 'Nature' });
for (const [name, sprite, under] of [
  ['mango', 'mango_tree', 'grass0'],
  ['banana', 'banana_tree', 'grass0'],
  ['deadtree', 'dead_tree', 'sand0'],
])
  for (let sy = 0; sy < 2; sy++)
    for (let sx = 0; sx < 2; sx++)
      tile({
        name: `${name}_${sx}_${sy}`,
        sprite,
        sx,
        sy,
        ...(sy === 1 ? { under, solid: true, ...(under === 'grass0' ? { group: 'jungle' } : {}), ...(name === 'deadtree' ? {} : { shake: name }) } : {}),
        layer: sy === 0 ? 'overlay' : 'ground',
        category: 'Trees',
      });
for (let sy = 0; sy < 4; sy++)
  for (let sx = 0; sx < 5; sx++)
    tile({
      name: `ship_${sx}_${sy}`,
      sprite: 'ship',
      sx,
      sy,
      under: 'sea',
      group: 'sea',
      ...(sx === 4 && sy === 2 ? {} : { solid: true }),
      layer: 'ground',
      category: 'Ship',
    });
tile({ name: 'hammock', sprite: 'hammock', under: 'floor0', solid: true, layer: 'ground', category: 'Interior' });
tile({ name: 'cracked_rock_grass', sprite: 'cracked_rock', under: 'grass0', solid: true, breakTo: 'grass0', layer: 'ground', category: 'Nature' });
// boulders you can push by walking into them (pushLeave is what's left behind)
tile({ name: 'boulder', sprite: 'boulder', under: 'sand0', solid: true, pushLeave: 'sand0', pushAs: 'boulder', layer: 'ground', category: 'Beach' });
tile({ name: 'boulder_hole', sprite: 'boulder', under: 'sand0', solid: true, pushLeave: 'ladder_hole', pushAs: 'boulder', layer: 'ground', category: 'Beach' });
tile({ name: 'ladder_hole', sprite: 'ladder_hole', under: 'sand0', layer: 'ground', category: 'Beach' });
tile({ name: 'boulder_grass', sprite: 'boulder', under: 'grass0', group: 'jungle', solid: true, pushLeave: 'grass0', pushAs: 'boulder_grass', layer: 'ground', category: 'Nature' });
tile({ name: 'cave_floor', sprite: 'cave_floor', layer: 'ground', category: 'Cave' });
tile({ name: 'cave_floor1', sprite: 'cave_floor1', layer: 'ground', category: 'Cave' });
tile({ name: 'cave_wall', sprite: 'cave_wall', solid: true, layer: 'ground', category: 'Cave' });
tile({ name: 'cave_rock', sprite: 'rock', under: 'cave_floor', solid: true, layer: 'ground', category: 'Cave' });
tile({ name: 'cave_boulder', sprite: 'boulder', under: 'cave_floor', solid: true, pushLeave: 'cave_floor', pushAs: 'cave_boulder', layer: 'ground', category: 'Cave' });
tile({ name: 'ladder_up', sprite: 'ladder_up', under: 'cave_floor', layer: 'ground', category: 'Cave' });
for (let sy = 0; sy < 5; sy++)
  for (let sx = 0; sx < 5; sx++)
    tile({
      name: `shop_${sx}_${sy}`,
      sprite: 'shop',
      sx,
      sy,
      ...(sy > 0 ? { under: 'sand0', solid: !(sx === 2 && sy === 4) } : {}),
      layer: sy === 0 ? 'overlay' : 'ground',
      category: 'Buildings',
    });

// Tanglewood Isle: dense woods
tile({ name: 'thicket', sprite: 'thicket', autotile: true, solid: true, layer: 'ground', category: 'Woods' });
tile({ name: 'thicket_shore', sprite: 'thicket_shore', group: 'thicket', autotile: true, solid: true, layer: 'ground', category: 'Woods' });
tile({ name: 'leaves', sprite: 'leaves', group: 'jungle', layer: 'ground', category: 'Woods' });
tile({ name: 'mushrooms', sprite: 'mushrooms', group: 'jungle', layer: 'ground', category: 'Woods' });
tile({ name: 'stump', sprite: 'stump', under: 'grass0', group: 'jungle', solid: true, layer: 'ground', category: 'Woods' });
for (let sx = 0; sx < 2; sx++) tile({ name: `log_${sx}`, sprite: 'log', sx, sy: 0, under: 'grass0', group: 'jungle', solid: true, layer: 'ground', category: 'Woods' });
for (let sy = 0; sy < 3; sy++)
  for (let sx = 0; sx < 2; sx++)
    tile({
      name: `pine_${sx}_${sy}`,
      sprite: 'pine',
      sx,
      sy,
      ...(sy === 2 ? { under: 'grass0', group: 'jungle', solid: true, shake: 'stick' } : {}),
      layer: sy < 2 ? 'overlay' : 'ground',
      category: 'Woods',
    });

const stamps: StampDef[] = [
  {
    name: 'Tree',
    w: 2,
    h: 2,
    ground: [null, null, 'tree_0_1', 'tree_1_1'],
    overlay: ['tree_0_0', 'tree_1_0', null, null],
  },
  {
    name: 'House',
    w: 5,
    h: 5,
    ground: Array.from({ length: 25 }, (_, i) => (i < 5 ? null : `house_${i % 5}_${Math.floor(i / 5)}`)),
    overlay: Array.from({ length: 25 }, (_, i) => (i < 5 ? `house_${i}_0` : null)),
  },
  {
    name: 'Palm',
    w: 2,
    h: 3,
    ground: [null, null, null, null, 'palm_0_2', 'palm_1_2'],
    overlay: ['palm_0_0', 'palm_1_0', 'palm_0_1', 'palm_1_1', null, null],
  },
  {
    name: 'Tavern',
    w: 5,
    h: 5,
    ground: Array.from({ length: 25 }, (_, i) => (i < 5 ? null : `tavern_${i % 5}_${Math.floor(i / 5)}`)),
    overlay: Array.from({ length: 25 }, (_, i) => (i < 5 ? `tavern_${i}_0` : null)),
  },
  {
    name: 'Shop',
    w: 5,
    h: 5,
    ground: Array.from({ length: 25 }, (_, i) => (i < 5 ? null : `shop_${i % 5}_${Math.floor(i / 5)}`)),
    overlay: Array.from({ length: 25 }, (_, i) => (i < 5 ? `shop_${i}_0` : null)),
  },
  {
    name: 'Ship',
    w: 5,
    h: 4,
    ground: Array.from({ length: 20 }, (_, i) => `ship_${i % 5}_${Math.floor(i / 5)}`),
    overlay: Array.from({ length: 20 }, () => null),
  },
  { name: 'Rowboat', w: 2, h: 1, ground: ['rowboat_0', 'rowboat_1'], overlay: [null, null] },
  {
    name: 'Pine',
    w: 2,
    h: 3,
    ground: [null, null, null, null, 'pine_0_2', 'pine_1_2'],
    overlay: ['pine_0_0', 'pine_1_0', 'pine_0_1', 'pine_1_1', null, null],
  },
  { name: 'Log', w: 2, h: 1, ground: ['log_0', 'log_1'], overlay: [null, null] },
  ...[
    ['Mango tree', 'mango'],
    ['Banana plant', 'banana'],
    ['Dead tree', 'deadtree'],
  ].map(([label, n]) => ({
    name: label,
    w: 2,
    h: 2,
    ground: [null, null, `${n}_0_1`, `${n}_1_1`],
    overlay: [`${n}_0_0`, `${n}_1_0`, null, null],
  })),
];

const T = (name: string) => {
  const i = tiles.findIndex((t) => t.name === name);
  if (i < 0) throw new Error(`No tile ${name}`);
  return i;
};

// ---------------------------------------------------------------- maps
function newMap(id: string, name: string, w: number, h: number, fill: () => string): MapData {
  return {
    id,
    name,
    width: w,
    height: h,
    ground: Array.from({ length: w * h }, () => T(fill())),
    overlay: new Array(w * h).fill(0),
    entities: [],
  };
}
const inMap = (m: MapData, x: number, y: number) => x >= 0 && y >= 0 && x < m.width && y < m.height;
const setG = (m: MapData, x: number, y: number, n: string) => inMap(m, x, y) && (m.ground[y * m.width + x] = T(n));
const setO = (m: MapData, x: number, y: number, n: string) => inMap(m, x, y) && (m.overlay[y * m.width + x] = T(n));
const getG = (m: MapData, x: number, y: number) => (inMap(m, x, y) ? tiles[m.ground[y * m.width + x]].name : '');
function stamp(m: MapData, name: string, x: number, y: number) {
  const s = stamps.find((s) => s.name === name)!;
  for (let j = 0; j < s.h; j++)
    for (let i = 0; i < s.w; i++) {
      const g = s.ground[j * s.w + i];
      const o = s.overlay[j * s.w + i];
      if (g) setG(m, x + i, y + j, g);
      if (o) setO(m, x + i, y + j, o);
    }
}

// --- Biscuit Island
const D = (start: DialogueScript['start'], nodes: DialogueScript['nodes']): DialogueScript => ({ start, nodes });

/** Where you step off the ship onto the gangplank (set while building the island). */
const shipDock = { x: 0, y: 0 };
/** Door positions on the island, so the interiors can send you back out (set while building it). */
const isle = {
  tavern: { x: 0, y: 0 },
  coco: { x: 0, y: 0 },
  shelby: { x: 0, y: 0 },
  marrow: { x: 0, y: 0 },
  cave: { x: 0, y: 0 },
  shop: { x: 0, y: 0 },
};

/**
 * Biscuit Island comes in two halves, joined by a narrow rocky neck that a
 * rockslide has blocked. The west half has everything you need to earn a bag
 * of bombs (cutlass, coconut, fish, sticks, fire, stew). The east half, past
 * the rockslide, has Shelby, Marrowbone's hut and the real treasure.
 */
const island = (() => {
  const r = rng(77);
  const W = 150;
  const H = 64;
  const m = newMap('island', 'Biscuit Island', W, H, () => 'sea');
  m.background = '#1b3f82';
  const blob = (x: number, y: number, cx: number, cy: number, rx: number, ry: number, seed = 0) => {
    const dx = (x + 0.5 - cx) / rx;
    const dy = (y + 0.5 - cy) / ry;
    const a = Math.atan2(dy, dx);
    const wob = 1 + 0.07 * Math.sin(a * 3 + 0.5 + seed) + 0.05 * Math.sin(a * 5 + 2 + seed) + 0.025 * Math.sin(a * 11 + seed);
    return dx * dx + dy * dy < wob * wob;
  };
  const used = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;
  const reserve = (x: number, y: number, rad = 1) => {
    for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) used.add(key(x + i, y + j));
  };
  const isSand = (x: number, y: number) => getG(m, x, y).startsWith('sand');
  const land = (x: number, y: number) => {
    const g = getG(m, x, y);
    if (!g || g === 'sea') throw new Error(`Island layout: (${x}, ${y}) is in the sea`);
  };

  // the two halves
  const WEST = { cx: 38, cy: 32, rx: 33, ry: 27 };
  const EAST = { cx: 113, cy: 32, rx: 33, ry: 27 };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (blob(x, y, WEST.cx, WEST.cy, WEST.rx, WEST.ry, 0) || blob(x, y, EAST.cx, EAST.cy, EAST.rx, EAST.ry, 3)) setG(m, x, y, r() < 0.15 ? 'sand1' : 'sand0');
  // a strait of sea between them, crossed only by the rocky neck
  const STRAIT = { x0: 72, x1: 81 };
  const NECK = { y0: 29, y1: 35 };
  const PASS = { y0: 31, y1: 33 };
  for (let y = 0; y < H; y++)
    for (let x = STRAIT.x0; x <= STRAIT.x1; x++) {
      if (y < NECK.y0 || y > NECK.y1) setG(m, x, y, 'sea');
      else if (y < PASS.y0 || y > PASS.y1) setG(m, x, y, (x + y) % 5 === 0 ? 'skull_rock' : 'rock_sand');
      else setG(m, x, y, 'sand0');
    }
  // the rockslide: bomb it to get through
  const slideX = 77;
  for (let y = PASS.y0; y <= PASS.y1; y++) setG(m, slideX, y, 'cracked_rock');
  for (let x = STRAIT.x0 - 6; x <= STRAIT.x1 + 6; x++) for (let y = PASS.y0 - 1; y <= PASS.y1 + 1; y++) used.add(key(x, y));

  // patches of jungle, with sandy glades cut out of them
  const jungle = new Set<string>();
  const grow = (cx: number, cy: number, rx: number, ry: number, seed: number) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob(x, y, cx, cy, rx, ry, seed)) jungle.add(key(x, y));
  };
  const glade = (cx: number, cy: number, rx: number, ry: number) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob(x, y, cx, cy, rx, ry, 1)) jungle.delete(key(x, y));
  };
  const clear = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jungle.delete(key(x, y));
  };
  grow(40, 29, 19, 13, 0); // west jungle
  grow(22, 15, 8, 6, 2); // around Coco's
  grow(112, 30, 22, 14, 4); // east jungle, deeper
  grow(126, 46, 9, 6, 6); // around Shelby's
  grow(101, 15, 9, 6, 8); // around Marrowbone's

  // the Leaky Teapot II, moored in the south-west bay, with a gangplank to the beach
  // the first row down the west coast with room for her
  const coastAt = (y: number) => {
    let x = 0;
    while (getG(m, x, y) === 'sea') x++;
    return x;
  };
  const fits = (row: number) => {
    const sx = coastAt(row) - 7;
    for (let j = -2; j <= 1; j++) for (let i = -1; i <= 5; i++) if (getG(m, sx + i, row + j) !== 'sea') return false;
    return true;
  };
  let shipRow = 42;
  while (!fits(shipRow)) if (++shipRow > 54) throw new Error('Island layout: no room for the ship on the west coast');
  const coastX = coastAt(shipRow);
  const shipX = coastX - 7;
  const start = { x: coastX + 1, y: shipRow };

  // the tavern, a short walk up the beach from the ship
  const tavernAt = { x: coastX + 5, y: shipRow - 9 };
  const tavernDoor = { x: tavernAt.x + 2, y: tavernAt.y + 4 };
  glade(tavernDoor.x, tavernDoor.y - 1, 6, 5);
  clear(start.x, tavernDoor.y + 1, tavernDoor.x + 1, shipRow + 1);

  // three huts, each door at (x + 2, y + 4)
  const houses = { coco: { x: 15, y: 15 }, shelby: { x: 124, y: 43 }, marrow: { x: 100, y: 12 } };
  for (const h of Object.values(houses)) glade(h.x + 2.5, h.y + 3, 4.5, 4);
  // Pip's Provisions, on the south beach of the west side (further from the ship than the tavern)
  const shopAt = { x: 40, y: 42 };
  const shopDoor = { x: shopAt.x + 2, y: shopAt.y + 4 };
  glade(shopAt.x + 2.5, shopAt.y + 3, 4.5, 4);
  // paths through the jungle
  clear(12, PASS.y0, STRAIT.x0, PASS.y0 + 1); // west, along the middle to the neck
  clear(STRAIT.x1, PASS.y0, 135, PASS.y0 + 1); // east, from the neck to the far beach
  clear(34, PASS.y0, 35, H); // south to the dock
  clear(houses.coco.x + 2, houses.coco.y + 5, houses.coco.x + 2, PASS.y0); // down from Coco's
  clear(houses.marrow.x + 2, houses.marrow.y + 6, houses.marrow.x + 2, PASS.y0); // down from Marrowbone's
  clear(houses.shelby.x + 2, PASS.y0, houses.shelby.x + 2, houses.shelby.y + 5); // up from Shelby's
  const realX = { x: 136, y: 31 };
  glade(realX.x, realX.y - 1, 7, 7); // the three palms

  for (const k of jungle) {
    const [x, y] = k.split(',').map(Number);
    if (getG(m, x, y) === 'sea' || !isSand(x, y)) continue;
    let rim = false;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!jungle.has(key(x + i, y + j)) || getG(m, x + i, y + j) === 'sea') rim = true;
    const v = r();
    setG(m, x, y, rim ? 'jungle' : v < 0.55 ? 'grass0' : v < 0.7 ? 'grass1' : v < 0.85 ? 'grass2' : v < 0.93 ? 'grass3' : 'flowers_red');
  }

  // buildings
  for (let j = 0; j < 6; j++) for (let i = 0; i < 5; i++) land(tavernAt.x + i, tavernAt.y + j);
  stamp(m, 'Tavern', tavernAt.x, tavernAt.y);
  for (let y = tavernAt.y - 1; y <= tavernAt.y + 6; y++) for (let x = tavernAt.x - 1; x <= tavernAt.x + 5; x++) used.add(key(x, y));
  for (let j = 0; j < 6; j++) for (let i = 0; i < 5; i++) land(shopAt.x + i, shopAt.y + j);
  stamp(m, 'Shop', shopAt.x, shopAt.y);
  for (let y = shopAt.y - 1; y <= shopAt.y + 6; y++) for (let x = shopAt.x - 1; x <= shopAt.x + 5; x++) used.add(key(x, y));
  isle.shop = { x: shopDoor.x, y: shopDoor.y + 1 };
  for (const h of Object.values(houses)) {
    for (let j = 0; j < 6; j++) for (let i = 0; i < 5; i++) land(h.x + i, h.y + j);
    stamp(m, 'House', h.x, h.y);
    for (let y = h.y - 1; y <= h.y + 6; y++) for (let x = h.x - 1; x <= h.x + 5; x++) used.add(key(x, y));
  }
  const door = (h: { x: number; y: number }) => ({ x: h.x + 2, y: h.y + 4 });
  // Marrowbone's door is blocked by a cracked boulder
  const marrowDoor = door(houses.marrow);
  setG(m, marrowDoor.x, marrowDoor.y + 1, 'cracked_rock_grass');
  isle.tavern = { x: tavernDoor.x, y: tavernDoor.y + 1 };
  isle.coco = { x: door(houses.coco).x, y: door(houses.coco).y + 1 };
  isle.shelby = { x: door(houses.shelby).x, y: door(houses.shelby).y + 1 };
  isle.marrow = { x: marrowDoor.x, y: marrowDoor.y + 1 };

  // the ship and its gangplank
  stamp(m, 'Ship', shipX, shipRow - 2);
  for (let x = shipX + 5; x < coastX; x++) setG(m, x, shipRow, 'dock');
  shipDock.x = shipX + 5;
  shipDock.y = shipRow;
  reserve(start.x, start.y, 2);
  for (let x = start.x; x <= tavernDoor.x + 1; x++) for (let y = tavernDoor.y + 1; y <= shipRow + 1; y++) used.add(key(x, y));

  // Squawk's dock, running south from the end of the path
  const dockX = 34;
  let coast = PASS.y0 + 2;
  while (getG(m, dockX, coast) !== 'sea') coast++;
  const dockEnd = Math.min(H - 2, coast + 4);
  for (let y = coast; y <= dockEnd; y++) {
    setG(m, dockX, y, 'dock');
    setG(m, dockX + 1, y, 'dock');
  }
  for (const y of [coast, dockEnd]) {
    setG(m, dockX - 1, y, 'dock_post');
    setG(m, dockX + 2, y, 'dock_post');
  }
  for (let y = PASS.y0; y < coast; y++) for (const x of [dockX - 1, dockX, dockX + 1, dockX + 2]) used.add(key(x, y));
  for (let x = 12; x <= 135; x++) for (const y of [PASS.y0, PASS.y0 + 1]) used.add(key(x, y));
  for (const h of [houses.coco, houses.marrow]) for (let y = h.y + 5; y <= PASS.y0; y++) used.add(key(h.x + 2, y));
  for (let y = PASS.y0; y <= houses.shelby.y + 5; y++) used.add(key(houses.shelby.x + 2, y));

  // the old rowboat, retired on the west beach
  const rowboat = { x: 9, y: 31 };
  land(rowboat.x, rowboat.y);
  land(rowboat.x + 1, rowboat.y);
  stamp(m, 'Rowboat', rowboat.x, rowboat.y);
  setG(m, 9, 27, 'crate');
  setG(m, 10, 26, 'barrel_sand');
  for (const [x, y] of [
    [rowboat.x, rowboat.y],
    [rowboat.x + 1, rowboat.y],
    [9, 27],
    [10, 26],
  ])
    reserve(x, y, 1);

  // the smugglers' cave: a mossy boulder on the north beach hides a ladder
  const caveAt = { x: 44, y: 8 };
  land(caveAt.x, caveAt.y);
  setG(m, caveAt.x, caveAt.y, 'boulder_hole');
  isle.cave = caveAt;
  for (const [x, y] of [
    [41, 9],
    [47, 9],
    [43, 11],
  ]) {
    land(x, y);
    setG(m, x, y, 'boulder');
  }
  for (let y = caveAt.y - 2; y <= caveAt.y + 4; y++) for (let x = caveAt.x - 5; x <= caveAt.x + 5; x++) used.add(key(x, y));

  // spots that must stay clear
  const spots = {
    welcome: { x: coastX + 2, y: shipRow - 2 },
    tavernSign: { x: tavernDoor.x - 3, y: tavernDoor.y + 1 },
    campfire: { x: 25, y: 52 },
    stick1: { x: 30, y: 24 },
    stick2: { x: 50, y: 38 },
    stick3: { x: 22, y: 36 },
    gemWest: { x: 42, y: 25 },
    gemEast: { x: 118, y: 54 },
    rockslideSign: { x: 69, y: 29 },
    keepOut: { x: marrowDoor.x + 3, y: marrowDoor.y + 1 },
    cocoSign: { x: door(houses.coco).x + 3, y: door(houses.coco).y + 1 },
    shelbySign: { x: door(houses.shelby).x - 3, y: door(houses.shelby).y + 1 },
    shopSign: { x: shopDoor.x - 3, y: shopDoor.y + 1 },
  };
  for (const p of Object.values(spots)) {
    land(p.x, p.y);
    reserve(p.x, p.y, 1);
  }
  for (const h of Object.values(houses)) reserve(door(h).x, door(h).y + 1, 1);
  reserve(shopDoor.x, shopDoor.y + 1, 1);

  // cracked boulders: some hide things, some are just in the way
  const cracked = {
    gemWest: { x: 60, y: 44 },
    purseWest: { x: 13, y: 22 },
    gemNorthEast: { x: 88, y: 21 },
    gemEast: { x: 139, y: 44 },
    purseEast: { x: 106, y: 54 },
  };
  for (const p of Object.values(cracked)) {
    land(p.x, p.y);
    setG(m, p.x, p.y, isSand(p.x, p.y) ? 'cracked_rock' : 'cracked_rock_grass');
    reserve(p.x, p.y, 1);
  }
  for (const [x, y] of [
    [30, 7],
    [63, 20],
    [96, 44],
    [128, 14],
  ]) {
    land(x, y);
    setG(m, x, y, isSand(x, y) ? 'cracked_rock' : 'cracked_rock_grass');
    reserve(x, y, 1);
  }

  // the X marks: one real, two liars
  const liar1 = { x: 47, y: 53 };
  const liar2 = { x: 97, y: 51 };
  for (const p of [realX, liar1, liar2]) {
    land(p.x, p.y);
    setG(m, p.x, p.y, 'xmark');
    reserve(p.x, p.y, 1);
  }

  // palms: three gossiping around the real X, more along both beaches
  const palm = (x: number, y: number) => {
    for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) if (!isSand(x + i, y + j) || used.has(key(x + i, y + j))) return false;
    stamp(m, 'Palm', x, y);
    for (let j = -1; j < 4; j++) for (let i = -1; i < 3; i++) used.add(key(x + i, y + j));
    return true;
  };
  for (const [x, y] of [
    [realX.x - 4, realX.y - 5],
    [realX.x + 2, realX.y - 5],
    [realX.x - 1, realX.y + 2],
  ])
    if (!palm(x, y)) throw new Error(`Island layout: no room for a gossiping palm at ${x}, ${y}`);
  // keep the gossiping trio on their own so the clue stands out
  for (let y = realX.y - 8; y <= realX.y + 7; y++) for (let x = realX.x - 8; x <= realX.x + 9; x++) used.add(key(x, y));
  // two palms by the ship and the campfire, so there's always a coconut nearby
  palm(start.x + 3, shipRow + 3) || palm(start.x + 4, shipRow + 4);
  palm(spots.campfire.x + 3, spots.campfire.y - 2) || palm(spots.campfire.x - 4, spots.campfire.y - 1);
  for (const half of [WEST, EAST])
    for (let k = 0; k < 1400; k++) {
      const a = r() * Math.PI * 2;
      const d = 0.72 + r() * 0.22;
      palm(Math.round(half.cx + Math.cos(a) * half.rx * d) - 1, Math.round(half.cy + Math.sin(a) * half.ry * d) - 2);
    }
  // spots that matter (paths, doors, items), before trees reserve room around themselves
  const keep = new Set(used);
  // trees in the jungle: round trees, mangoes and bananas, at least one tile apart
  const grassy = (x: number, y: number) => /^(grass|flowers)/.test(getG(m, x, y)) && !m.overlay[y * m.width + x];
  const sandy = (x: number, y: number) => isSand(x, y) && !m.overlay[y * m.width + x];
  const tree = (name: string, x: number, y: number, ok: (x: number, y: number) => boolean) => {
    for (let j = 0; j <= 1; j++) for (let i = 0; i <= 1; i++) if (used.has(key(x + i, y + j))) return false;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (!ok(x + i, y + j)) return false;
    stamp(m, name, x, y);
    for (let j = -1; j <= 2; j++) for (let i = -1; i <= 2; i++) used.add(key(x + i, y + j));
    return true;
  };
  const treeKinds = ['Tree', 'Mango tree', 'Banana plant'];
  for (let k = 0; k < 4500; k++) tree(treeKinds[k % 3], Math.floor(r() * W), Math.floor(r() * H), grassy);
  for (let k = 0, n = 0; k < 600 && n < 18; k++)
    if (tree('Dead tree', Math.floor(r() * W), Math.floor(r() * H), (x, y) => sandy(x, y) && sandy(x, y + 2) && sandy(x, y - 1))) n++;

  // patches of tall grass in the jungle
  for (let k = 0; k < 320; k++) {
    const cx = Math.floor(r() * W);
    const cy = Math.floor(r() * H);
    if (!grassy(cx, cy)) continue;
    for (let j = -1; j <= 1; j++)
      for (let i = -2; i <= 2; i++) {
        const x = cx + i;
        const y = cy + j;
        if (grassy(x, y) && !keep.has(key(x, y)) && r() < 0.7) setG(m, x, y, 'tall_grass');
      }
  }

  // shrubs between the trees: bushes, ferns and hibiscus. All can be cut, and none
  // touches another solid tile, so they never wall off a path.
  const solidAt = (x: number, y: number) => !inMap(m, x, y) || tiles[m.ground[y * m.width + x]].solid || !!m.overlay[y * m.width + x];
  for (let k = 0, n = 0; k < 12000 && n < 230; k++) {
    const x = Math.floor(r() * W);
    const y = Math.floor(r() * H);
    if (!grassy(x, y) || keep.has(key(x, y))) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solidAt(x + dx, y + dy))) continue;
    setG(m, x, y, ['bush', 'fern', 'hibiscus', 'fern'][n % 4]);
    n++;
  }

  // rocks, bushes, skulls and the odd boulder
  for (let k = 0; k < 1000; k++) {
    const x = Math.floor(r() * W);
    const y = Math.floor(r() * H);
    if (used.has(key(x, y))) continue;
    const g = getG(m, x, y);
    const nb = [getG(m, x, y - 1), getG(m, x, y + 1), getG(m, x - 1, y), getG(m, x + 1, y)];
    if (nb.some((n) => n === 'sea' || n === 'dock' || n === 'xmark' || n.startsWith('cracked') || n.startsWith('boulder'))) continue;
    if (g.startsWith('sand')) setG(m, x, y, k % 9 === 0 ? 'skull_rock' : k % 13 === 0 ? 'boulder' : k % 3 === 0 ? 'bush_sand' : 'rock_sand');
    else if (g.startsWith('grass')) setG(m, x, y, k % 11 === 0 ? 'boulder_grass' : ['bush', 'fern', 'hibiscus', 'bush', 'fern'][k % 5]);
    reserve(x, y, 1);
  }

  m.playerStart = start;
  m.fog = true;
  m.mooring = { x: shipX, y: shipRow - 2, w: 5, h: 4, ashore: { x: shipDock.x + 1, y: shipDock.y, facing: 'right' } };

  let id = 0;
  const ent = (e: Omit<Entity, 'id'>) => m.entities.push({ id: `i${++id}`, ...e } as Entity);
  const item = (p: { x: number; y: number }, it: string, n?: number) => ent({ type: 'item', x: p.x, y: p.y, props: n ? { item: it, n } : { item: it } });
  const look = (x: number, y: number, lines: string[], extra: Partial<SignProps> = {}) => ent({ type: 'sign', x, y, props: { lines, ...extra } });
  const signpost = (p: { x: number; y: number }, lines: string[]) => look(p.x, p.y, lines, { name: 'Sign', sprite: 'signpost' });

  // doors
  ent({ type: 'door', ...tavernDoor, props: { targetMap: 'tavern', targetX: 7, targetY: 8, facing: 'up' } });
  ent({ type: 'door', ...door(houses.coco), props: { targetMap: 'coco_hut', targetX: 6, targetY: 8, facing: 'up' } });
  ent({ type: 'door', ...door(houses.shelby), props: { targetMap: 'shelby_hut', targetX: 6, targetY: 8, facing: 'up' } });
  ent({ type: 'door', ...marrowDoor, props: { targetMap: 'marrow_hut', targetX: 6, targetY: 8, facing: 'up' } });
  ent({ type: 'door', ...shopDoor, props: { targetMap: 'shop', targetX: 6, targetY: 8, facing: 'up' } });
  ent({ type: 'door', x: shipX + 4, y: shipRow, props: { targetMap: 'ship', targetX: 6, targetY: 7, facing: 'up' } });
  // the ladder under the boulder (only usable once the boulder is pushed away)
  ent({ type: 'door', ...caveAt, props: { targetMap: 'cave', targetX: 3, targetY: 9, facing: 'up' } });

  // signs and look spots
  signpost(spots.welcome, [
    'BISCUIT ISLAND. Population: 5 and a parrot.',
    'Tavern: just up the beach. Please do not feed the crabs. They bite the hand. Then the rest of you.',
  ]);
  signpost(spots.tavernSign, ['THE SOGGY BISCUIT. Grog, crackers and questionable advice.']);
  signpost(spots.cocoSign, ["COCO'S KITCHEN. Hot food, warm hugs, no crabs allowed."]);
  signpost(spots.shopSign, ["PIP'S PROVISIONS. Bombs, tonics, lanterns and lockets. Eight arms, zero refunds."]);
  signpost(spots.shelbySign, ["SHELBY'S. Collector of shiny things. Please knock slowly. I am a turtle."]);
  signpost(spots.keepOut, ['KEEP OUT. This means you. Yes, YOU. Signed, Captain Marrowbone.', 'Someone has wedged a big cracked boulder in front of the door. It looks... fragile.']);
  signpost(spots.rockslideSign, [
    'ROAD TO THE EAST SIDE: CLOSED. Rockslide. Again.',
    'Those rocks look cracked and crumbly. Something with a big BANG would shift them.',
  ]);
  look(rowboat.x, rowboat.y, ['The Leaky Teapot. The first one. She retired here after a long career of sinking.']);
  look(rowboat.x + 1, rowboat.y, ['Someone has planted flowers in her. She seems happy.']);

  // the campfire
  ent({
    type: 'sign',
    x: spots.campfire.x,
    y: spots.campfire.y,
    props: {
      name: 'Campfire',
      sprite: 'campfire_unlit',
      spriteIf: { flag: 'fire_lit', sprite: 'campfire' },
      solid: true,
      lines: [],
      dialogue: D(
        [
          { if: { notFlag: 'fire_lit', count: { stick: 3 } }, goto: 'light' },
          { if: { notFlag: 'fire_lit' }, goto: 'cold' },
          { if: { has: ['coconut', 'fish'] }, goto: 'cook' },
          { goto: 'burning' },
        ],
        {
          cold: { say: ['An old campfire ring. The ashes are stone cold.', 'Three dry sticks would get it going. You have {stick}.'] },
          light: {
            say: ['You stack three sticks and strike a spark...', 'FWOOMPH! A cosy fire crackles to life.'],
            do: [{ take: 'stick', n: 3 }, { set: 'fire_lit' }],
          },
          cook: {
            say: ['You drop a coconut and the fish into the old pot and stir...', 'Bubble, bubble... it smells amazing!'],
            do: [{ take: 'coconut' }, { take: 'fish' }, { give: 'stew' }],
          },
          burning: { say: ['The fire crackles happily. Perfect for cooking something.', 'Coco would know a good recipe.'] },
        },
      ),
    },
  });

  // the parrot at the end of the dock, guarding a fish
  ent({
    type: 'npc',
    x: dockX + 1,
    y: dockEnd,
    props: {
      name: 'Captain Squawk',
      sprite: 'parrot',
      portrait: 'parrot_portrait',
      lines: ['SQUAWK!'],
      dialogue: D([{ if: { has: 'map' }, goto: 'after' }, { if: { notFlag: 'met_squawk' }, goto: 'intro' }, { goto: 'ask' }], {
        intro: {
          say: [
            'SQUAWK! Who goes there? State your name, rank and snack!',
            'I am Captain Squawk: keeper of secrets, guardian of the dock, terror of the seven puddles.',
          ],
          do: [{ set: 'met_squawk' }],
          goto: 'ask',
        },
        ask: {
          say: ['Secrets cost crackers. SQUAWK.'],
          choices: [
            { text: 'Here, have a cracker.', goto: 'trade', if: { has: 'cracker' } },
            { text: 'What secrets?', goto: 'secrets' },
            { text: 'Why are you guarding a fish?', goto: 'fish' },
            { text: 'Polly want a...', goto: 'polly' },
            { text: 'Never mind.', goto: 'bye' },
          ],
        },
        secrets: {
          say: ["Treasure! Gold! The resting place of Captain Marrowbone's loot!", 'Also where I left my other sock. Crackers first.'],
          goto: 'ask',
        },
        fish: { say: ["Guarding? I'm not guarding it. I just don't like it. Take it, it keeps staring at me."], goto: 'ask' },
        polly: { say: ["DON'T. Just don't. It's CAPTAIN Squawk to you."], goto: 'ask' },
        trade: {
          say: [
            'CRACKER! Oh, joyous crunch!',
            "A deal's a deal. Here's Marrowbone's map. Don't tell her I gave it to you. She's been dead for eighty years, but still.",
          ],
          do: [{ take: 'cracker' }, { give: 'map' }],
          goto: 'hint',
        },
        hint: {
          say: [
            'Three palms gossip around the true X, on the far east beach. The other X marks are liars. LIARS, I say!',
            "But a rockslide blocks the way east. You'll need something that goes BANG.",
            "And a shovel. Marrowbone's crew kept one in their smugglers' cave, under the big mossy boulder on the north beach. Give it a shove!",
          ],
        },
        after: { say: ['Shovel under the north boulder, bombs for the rockslide, three palms on the east beach. SQUAWK. I am busy digesting.'] },
        bye: { say: ["Come back with crackers! Or don't. I'm a parrot, not your mum."] },
      }),
    },
  });

  // things to pick up
  item({ x: dockX, y: dockEnd }, 'fish');
  item(spots.stick1, 'stick');
  item(spots.stick2, 'stick');
  item(spots.stick3, 'stick');
  item(spots.gemWest, 'gem');
  item(spots.gemEast, 'gem');
  // hidden under cracked boulders
  item(cracked.gemWest, 'gem');
  item(cracked.gemNorthEast, 'gem');
  item(cracked.gemEast, 'gem');
  item(cracked.purseWest, 'purse');
  item(cracked.purseEast, 'purse');

  // dig spots
  ent({
    type: 'sign',
    x: realX.x,
    y: realX.y,
    props: {
      lines: [],
      dialogue: D([{ if: { flag: 'dug_treasure' }, goto: 'empty' }, { if: { has: 'shovel' }, goto: 'dig' }, { goto: 'look' }], {
        look: { say: ['A big red X, painted right on the sand. Very subtle.', 'If only you had something to dig with.'] },
        dig: {
          say: ['You dig... and dig... CLUNK!', "Captain Marrowbone's treasure chest!"],
          do: [{ give: 'treasure' }, { coins: 100 }, { set: 'dug_treasure' }],
          goto: 'end',
        },
        end: {
          say: [
            "You've found the treasure of Biscuit Island! Enough to patch up the Leaky Teapot II, and buy her a new sock.",
            'There may still be gems to find, and a turtle who would love to see them...',
          ],
        },
        empty: { say: ['Just a hole now. A very satisfying hole.'] },
      }),
    },
  });
  ent({
    type: 'sign',
    x: liar1.x,
    y: liar1.y,
    props: {
      lines: [],
      dialogue: D([{ if: { flag: 'dug_liar1' }, goto: 'empty' }, { if: { has: 'shovel' }, goto: 'dig' }, { goto: 'look' }], {
        look: { say: ['A red X. It looks... a bit shifty.'] },
        dig: {
          say: ['You dig a deep hole and find... a smaller X, drawn at the bottom.', 'Someone on this island has a terrible sense of humour.'],
          do: [{ set: 'dug_liar1' }],
        },
        empty: { say: ['A hole containing a smaller X. Rude.'] },
      }),
    },
  });
  ent({
    type: 'sign',
    x: liar2.x,
    y: liar2.y,
    props: {
      lines: [],
      dialogue: D([{ if: { flag: 'dug_liar2' }, goto: 'empty' }, { if: { has: 'shovel' }, goto: 'dig' }, { goto: 'look' }], {
        look: { say: ['Another X. This island has more X marks than a game of noughts and crosses.'] },
        dig: { say: ['You dig up... an old boot! There are three doubloons in it. And a toe. No, wait, a pebble. Phew.'], do: [{ coins: 3 }, { set: 'dug_liar2' }] },
        empty: { say: ['The boot hole. Not to be confused with the treasure hole.'] },
      }),
    },
  });

  // enemies: gentler on the west side, nastier past the rockslide
  const walkable = (x: number, y: number) => inMap(m, x, y) && !tiles[m.ground[y * m.width + x]].solid && !m.overlay[y * m.width + x];
  const farFromStart = (x: number, y: number) => Math.hypot(x - start.x, y - start.y) > 14 && Math.hypot(x - tavernDoor.x, y - tavernDoor.y) > 6;
  const westSide = (x: number) => x < STRAIT.x0;
  const eastSide = (x: number) => x > STRAIT.x1;
  const scatter = (kind: EnemyKind, n: number, ok: (x: number, y: number) => boolean) => {
    for (let k = 0, placed = 0; k < 6000 && placed < n; k++) {
      const x = Math.floor(r() * W);
      const y = Math.floor(r() * H);
      // at least 5 tiles from any other enemy, so they don't gang up in one spot
      if (!ok(x, y) || !farFromStart(x, y) || m.entities.some((e) => Math.abs(e.x - x) < (e.type === 'enemy' ? 5 : 3) && Math.abs(e.y - y) < (e.type === 'enemy' ? 5 : 3))) continue;
      ent({ type: 'enemy', x, y, props: { kind } });
      placed++;
    }
  };
  const jungly = (x: number, y: number) => walkable(x, y) && /^(grass|flowers|tall)/.test(getG(m, x, y));
  const beachy = (x: number, y: number) => walkable(x, y) && isSand(x, y);
  // 54 in all (20% fewer than there used to be)
  scatter('crab', 8, (x, y) => westSide(x) && beachy(x, y));
  scatter('snake', 6, (x, y) => westSide(x) && jungly(x, y));
  scatter('crab', 11, (x, y) => eastSide(x) && beachy(x, y));
  scatter('snake', 11, (x, y) => eastSide(x) && jungly(x, y));
  scatter('beetle', 7, (x, y) => eastSide(x) && jungly(x, y));
  const nearShore = (x: number, y: number) => {
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (isSand(x + i, y + j)) return true;
    return false;
  };
  scatter('jelly', 11, (x, y) => getG(m, x, y) === 'sea' && nearShore(x, y) && Math.hypot(x - start.x, y - start.y) > 22);

  // Reachability. mode 0: walking only. 1: with the cutlass (bushes). 2: with bombs too.
  const reach = (mode: number) => {
    const open = (x: number, y: number) => {
      if (!inMap(m, x, y)) return false;
      const g = tiles[m.ground[y * m.width + x]];
      const o = m.overlay[y * m.width + x];
      if (o && tiles[o].solid) return false;
      if (!g.solid) return true;
      if (g.cutTo) return mode >= 1;
      if (g.breakTo) return mode >= 2;
      return false;
    };
    const seen = new Set<string>([key(start.x, start.y)]);
    const queue = [[start.x, start.y]];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const k = key(x + dx, y + dy);
        if (!seen.has(k) && open(x + dx, y + dy)) {
          seen.add(k);
          queue.push([x + dx, y + dy]);
        }
      }
    }
    return (x: number, y: number) => [key(x, y), key(x + 1, y), key(x - 1, y), key(x, y + 1), key(x, y - 1)].some((k) => seen.has(k));
  };
  const walk = reach(0);
  const cut = reach(1);
  const all = reach(2);
  const fail = (what: string, es: Entity[]) => {
    if (es.length) throw new Error(`Island layout: ${what} ${es.map((e) => `${e.type} ${e.id} at ${e.x},${e.y}`).join('; ')}`);
  };
  const things = m.entities.filter((e) => e.type !== 'enemy');
  fail("can't walk to the tavern:", walk(tavernDoor.x, tavernDoor.y) ? [] : things.filter((e) => e.x === tavernDoor.x && e.y === tavernDoor.y));
  fail("can't walk to the shop:", walk(shopDoor.x, shopDoor.y) ? [] : things.filter((e) => e.x === shopDoor.x && e.y === shopDoor.y));
  // the tavern must stay the closest building to the ship
  if (Math.hypot(shopDoor.x - start.x, shopDoor.y - start.y) <= Math.hypot(tavernDoor.x - start.x, tavernDoor.y - start.y))
    throw new Error('Island layout: the shop is closer to the ship than the tavern');
  fail('west side needs bombs for', things.filter((e) => westSide(e.x) && !cut(e.x, e.y)));
  fail("can't reach", things.filter((e) => !all(e.x, e.y)));
  fail('the rockslide leaks, reachable without bombs:', things.filter((e) => eastSide(e.x) && cut(e.x, e.y)));
  return m;
})();

// --- below deck on the Leaky Teapot II, where the game starts
const shipCabin = (() => {
  const r = rng(88);
  const W = 12;
  const H = 9;
  const m = newMap('ship', 'The Leaky Teapot II', W, H, () => (r() < 0.7 ? 'floor0' : 'floor1'));
  m.background = '#000000';
  for (let x = 0; x < W; x++) {
    setG(m, x, 0, 'wall_top');
    setG(m, x, H - 1, 'wall_top');
  }
  for (let y = 0; y < H; y++) {
    setG(m, 0, y, 'wall_top');
    setG(m, W - 1, y, 'wall_top');
  }
  const upper = ['wall_porthole', 'wall_upper', 'wall_map', 'wall_upper', 'wall_porthole', 'wall_upper', 'wall_anchor', 'wall_upper', 'wall_shelf', 'wall_porthole'];
  for (let x = 1; x < W - 1; x++) {
    setG(m, x, 1, upper[x - 1]);
    setG(m, x, 2, 'wall_lower');
  }
  setG(m, 1, 3, 'hammock');
  setG(m, 2, 3, 'hammock');
  setG(m, 10, 3, 'barrel');
  setG(m, 10, 4, 'barrel');
  setG(m, 9, 3, 'pot');
  setG(m, 5, 4, 'table');
  setG(m, 4, 4, 'stool');
  for (let y = 5; y <= 6; y++) for (let x = 5; x <= 8; x++) setG(m, x, y, 'rug');
  setG(m, 6, H - 1, 'doormat');
  m.playerStart = { x: 6, y: 5 };
  m.intro = [
    'Land ho! After forty days at sea, your little ship, the Leaky Teapot II, has finally reached Biscuit Island.',
    "Well, most of her has. She sprang a leak on the way in, and she won't sail again until she's properly patched.",
    "You're Wren, the smallest pirate on the seven seas. Patches cost doubloons, and they say there's treasure on this island...",
    'Walk up to things and press E to talk or look. Press I to look in your bag. The door at the bottom takes you ashore.',
  ];
  let n = 0;
  const ent = (e: Omit<Entity, 'id'>) => m.entities.push({ id: `ship_${++n}`, ...e } as Entity);
  // the way ashore depends on where she is moored (see Mooring)
  ent({ type: 'door', x: 6, y: H - 1, props: { targetMap: 'island', targetX: shipDock.x + 1, targetY: shipDock.y, facing: 'right', ashore: true } });
  ent({
    type: 'sign',
    x: 7,
    y: 3,
    props: {
      name: "Ship's wheel",
      sprite: 'ship_wheel',
      lines: [],
      dialogue: D([{ if: { flag: 'ship_patched' }, goto: 'helm' }, { if: { has: 'treasure' }, goto: 'patch' }, { goto: 'stuck' }], {
        stuck: {
          say: [
            'You give the wheel a hopeful spin. The Leaky Teapot II gurgles sadly.',
            "She's not going anywhere until that hole is patched. And patches cost doubloons. Lots of them. Treasure-chest amounts.",
          ],
        },
        patch: {
          say: [
            "With Marrowbone's gold you can patch her up properly.",
            'You spend an afternoon hammering, tarring and muttering. Mostly muttering. The old sock is retired with full honours.',
            'The Leaky Teapot II is seaworthy again! Well. Less leaky.',
          ],
          do: [{ set: 'ship_patched' }],
          goto: 'helm',
        },
        helm: {
          say: ['Where to, Captain?'],
          choices: [
            { text: 'Open the sea chart.', goto: 'chart' },
            { text: 'Stay here for now.', goto: 'stay' },
          ],
        },
        chart: { say: ['You unroll the sea chart across the table.'], do: [{ chart: true }] },
        stay: { say: ['The wheel creaks patiently. The sea will wait.'] },
      }),
    },
  });
  ent({ type: 'sign', x: 1, y: 3, props: { lines: ['Your hammock. It smells of seaweed and adventure. Mostly seaweed.'] } });
  ent({ type: 'sign', x: 5, y: 4, props: { lines: ['A sea chart of Biscuit Island. Someone has drawn a little crab wearing a hat in one corner. It was you.'] } });
  ent({ type: 'sign', x: 3, y: 1, props: { lines: ['Your map collection. All of them say "HERE BE TREASURE". None of them were right. Yet.'] } });
  ent({ type: 'sign', x: 10, y: 3, props: { lines: ['A barrel of ship\'s biscuits. Empty, apart from one very determined weevil.'] } });
  return m;
})();

// --- small hut interiors
function hut(id: string, name: string, seed: number, back: { x: number; y: number }, upper: string[]) {
  const r = rng(seed);
  const W = 12;
  const H = 10;
  const m = newMap(id, name, W, H, () => (r() < 0.7 ? 'floor0' : 'floor1'));
  m.background = '#000000';
  for (let x = 0; x < W; x++) {
    setG(m, x, 0, 'wall_top');
    setG(m, x, H - 1, 'wall_top');
  }
  for (let y = 0; y < H; y++) {
    setG(m, 0, y, 'wall_top');
    setG(m, W - 1, y, 'wall_top');
  }
  for (let x = 1; x < W - 1; x++) {
    setG(m, x, 1, upper[x - 1] ?? 'wall_upper');
    setG(m, x, 2, 'wall_lower');
  }
  setG(m, 6, H - 1, 'doormat');
  m.playerStart = { x: 6, y: 8 };
  m.entities.push({ id: 'door_out', type: 'door', x: 6, y: H - 1, props: { targetMap: 'island', targetX: back.x, targetY: back.y, facing: 'down' } });
  let n = 0;
  const ent = (e: Omit<Entity, 'id'>) => m.entities.push({ id: `${id}_${++n}`, ...e } as Entity);
  return { m, ent };
}

// Coco's kitchen
const cocoHut = (() => {
  const { m, ent } = hut('coco_hut', "Coco's Kitchen", 31, isle.coco, [
    'wall_upper',
    'wall_shelf',
    'wall_porthole',
    'wall_upper',
    'wall_shelf',
    'wall_upper',
    'wall_porthole',
    'wall_shelf',
    'wall_upper',
    'wall_upper',
  ]);
  for (let x = 1; x <= 10; x++) {
    setO(m, x, 3, 'counter_top');
    setG(m, x, 4, 'counter');
  }
  for (let y = 6; y <= 7; y++) for (let x = 4; x <= 8; x++) setG(m, x, y, 'rug');
  setG(m, 1, 5, 'pot');
  setG(m, 10, 5, 'barrel');
  setG(m, 1, 8, 'barrel');
  setG(m, 10, 8, 'pot');
  ent({ type: 'sign', x: 3, y: 1, props: { lines: ['Jars of spices. One label just says "DANGER: TASTY".'] } });
  ent({ type: 'sign', x: 1, y: 5, props: { lines: ['A pot of something bubbling. It bubbles back at you.'] } });
  ent({
    type: 'npc',
    x: 6,
    y: 3,
    props: {
      name: 'Coco',
      sprite: 'woman',
      portrait: 'woman_portrait',
      lines: ['Hello, sweetie!'],
      dialogue: D([{ if: { has: 'stew' }, goto: 'stew' }, { if: { notFlag: 'met_coco' }, goto: 'intro' }, { goto: 'hub' }], {
        intro: {
          say: [
            "Oh! A customer! Welcome to Coco's Kitchen. Well, it's a hut. With a pot in it.",
            "I'm Coco, finest cook on Biscuit Island. Also the only cook. Gus burns water.",
          ],
          do: [{ set: 'met_coco' }],
          goto: 'hub',
        },
        hub: {
          say: ['Hungry, sweetie?'],
          choices: [
            { text: 'Teach me a recipe!', goto: 'recipe' },
            { text: "What's with the cracked rocks?", goto: 'rocks' },
            { text: 'Bye, Coco.', goto: 'bye' },
          ],
        },
        recipe: {
          say: [
            'My famous Coconut Fish Stew! One coconut and one fresh fish, cooked over a proper fire.',
            "For a coconut, give a palm tree a good shake: stand by the trunk and press E. And that noisy parrot on the dock has a fish he won't stop complaining about.",
            'The old campfire on the south beach needs three dry sticks. Look around the jungle, or shake a few trees.',
            'Gus would sell his own flippers for a bowl. Just saying.',
          ],
          goto: 'hub',
        },
        rocks: {
          say: [
            "Cracked boulders? Marrowbone's crew used to hide things under them.",
            "You'd need something explosive to look underneath. Same for that rockslide on the way east. Gus keeps blasting powder behind the bar, I'm sure of it.",
          ],
          goto: 'hub',
        },
        stew: {
          say: ['Is that... my Coconut Fish Stew? Made by YOU? I could cry into it. That would ruin the seasoning, though.', 'Take it to Gus before it goes cold.'],
        },
        bye: { say: ['Mind the crabs! They are terribly rude.'] },
      }),
    },
  });
  return m;
})();

// Shelby's shell-and-gem shop
const shelbyHut = (() => {
  const { m, ent } = hut('shelby_hut', "Shelby's", 47, isle.shelby, [
    'wall_shelf',
    'wall_shelf',
    'wall_upper',
    'wall_map',
    'wall_upper',
    'wall_upper',
    'wall_anchor',
    'wall_upper',
    'wall_shelf',
    'wall_shelf',
  ]);
  for (let y = 5; y <= 7; y++) for (let x = 3; x <= 8; x++) setG(m, x, y, 'rug');
  setG(m, 1, 3, 'pot');
  setG(m, 10, 3, 'pot');
  setG(m, 1, 7, 'table');
  setG(m, 10, 7, 'table');
  ent({ type: 'sign', x: 1, y: 1, props: { lines: ['Rows of shells, sorted by size, colour and how much they remind Shelby of his aunt.'] } });
  ent({ type: 'sign', x: 4, y: 1, props: { lines: ['A map of Biscuit Island. Eight little circles have been drawn on it, then rubbed out. Sneaky.'] } });
  ent({ type: 'sign', x: 1, y: 7, props: { lines: ['A velvet cushion with eight little dents in it. Waiting.'] } });
  ent({
    type: 'npc',
    x: 6,
    y: 4,
    props: {
      name: 'Shelby',
      sprite: 'turtle',
      portrait: 'turtle_portrait',
      lines: ['Hello.'],
      dialogue: D(
        [
          { if: { flag: 'shelby_done' }, goto: 'done' },
          { if: { count: { gem: 8 } }, goto: 'reward' },
          { if: { notFlag: 'met_shelby' }, goto: 'intro' },
          { goto: 'hub' },
        ],
        {
          intro: {
            say: [
              'Eh? Oh, a visitor. Do come in. Mind the shells.',
              "I'm Shelby. I've lived on this island for one hundred and twelve years, and I collect gems.",
              'Eight of them are hidden around Biscuit Island. Some sparkle in plain sight. Some hide under cracked rocks. One or two are... elsewhere.',
            ],
            do: [{ set: 'met_shelby' }],
            goto: 'hub',
          },
          hub: {
            say: ["You have {gem} of 8 gems. Bring me all eight and I'll make it worth your while."],
            choices: [
              { text: 'Any hints?', goto: 'hints' },
              { text: 'Bye, Shelby.', goto: 'bye' },
            ],
          },
          hints: {
            say: [
              "Look in the jungles, on the southern sands, in the old smugglers' cave on the west side, and under anything cracked.",
              "And Marrowbone's old hut up north was always locked tight. Perhaps try a louder knock?",
            ],
            goto: 'hub',
          },
          reward: {
            say: [
              'Eight gems! All of them! In a hundred and twelve years nobody has ever... well, I never asked anybody.',
              'Here. A turtle\'s blessing: a sturdier heart for a brave little pirate.',
            ],
            do: [{ take: 'gem', n: 8 }, { maxHp: 2 }, { heal: true }, { set: 'shelby_done' }],
          },
          done: { say: ['My collection is complete. I shall stare at it for the next fifty years. Thank you, Wren.'] },
          bye: { say: ['Take your time. I always do.'] },
        },
      ),
    },
  });
  return m;
})();

// Marrowbone's old hut, behind the cracked boulder
const marrowHut = (() => {
  const { m, ent } = hut('marrow_hut', "Marrowbone's Hideout", 63, isle.marrow, [
    'wall_upper',
    'wall_anchor',
    'wall_upper',
    'wall_porthole',
    'wall_map',
    'wall_upper',
    'wall_porthole',
    'wall_upper',
    'wall_anchor',
    'wall_upper',
  ]);
  setG(m, 1, 3, 'barrel');
  setG(m, 2, 3, 'barrel');
  setG(m, 10, 3, 'barrel');
  setG(m, 1, 8, 'pot');
  setG(m, 10, 8, 'pot');
  setG(m, 6, 5, 'table');
  setG(m, 5, 5, 'stool');
  ent({ type: 'item', x: 3, y: 6, props: { item: 'gem' } });
  ent({ type: 'item', x: 9, y: 6, props: { item: 'gem' } });
  ent({ type: 'item', x: 6, y: 3, props: { item: 'purse' } });
  ent({ type: 'item', x: 8, y: 3, props: { item: 'bomb', n: 2 } });
  ent({ type: 'item', x: 3, y: 3, props: { item: 'slingshot' } });
  ent({
    type: 'sign',
    x: 6,
    y: 5,
    props: {
      lines: [
        'A dusty note on the table: "If you are reading this, you found my spare stash. Well done, you nosy little barnacle."',
        '"The REAL treasure is buried where three palms gossip. Signed, Captain Marrowbone."',
      ],
    },
  });
  ent({ type: 'sign', x: 5, y: 1, props: { lines: ['A map with a big red circle around Biscuit Island and the words "MINE. ALL MINE."'] } });
  return m;
})();

// --- inside the Soggy Biscuit
const tavernMap = (() => {
  const r = rng(12);
  const W = 14;
  const H = 10;
  const m = newMap('tavern', 'The Soggy Biscuit', W, H, () => (r() < 0.7 ? 'floor0' : 'floor1'));
  m.background = '#000000';
  for (let x = 0; x < W; x++) {
    setG(m, x, 0, 'wall_top');
    setG(m, x, H - 1, 'wall_top');
  }
  for (let y = 0; y < H; y++) {
    setG(m, 0, y, 'wall_top');
    setG(m, W - 1, y, 'wall_top');
  }
  const upper = ['wall_upper', 'wall_porthole', 'wall_shelf', 'wall_upper', 'wall_anchor', 'wall_shelf', 'wall_upper', 'wall_porthole', 'wall_upper', 'wall_map', 'wall_upper', 'wall_porthole'];
  for (let x = 1; x < W - 1; x++) {
    setG(m, x, 1, upper[x - 1]);
    setG(m, x, 2, 'wall_lower');
  }
  for (let x = 1; x <= 6; x++) {
    setO(m, x, 3, 'counter_top');
    setG(m, x, 4, 'counter');
  }
  setG(m, 7, 3, 'barrel');
  setG(m, 7, 4, 'barrel');
  for (let y = 6; y <= 7; y++) for (let x = 2; x <= 6; x++) setG(m, x, y, 'rug');
  for (const y of [5, 7]) {
    setG(m, 10, y, 'table');
    setG(m, 9, y, 'stool');
    setG(m, 11, y, 'stool');
  }
  setG(m, 12, 3, 'barrel');
  setG(m, 12, 8, 'barrel');
  setG(m, 1, 8, 'pot');
  setG(m, 7, H - 1, 'doormat');
  m.playerStart = { x: 7, y: 8 };
  let id = 0;
  const ent = (e: Omit<Entity, 'id'>) => m.entities.push({ id: `t${++id}`, ...e } as Entity);
  ent({ type: 'door', x: 7, y: H - 1, props: { targetMap: 'island', targetX: isle.tavern.x, targetY: isle.tavern.y, facing: 'down' } });
  ent({ type: 'sign', x: 10, y: 1, props: { lines: ['A map of the seven seas. Someone has drawn a moustache on the kraken.'] } });
  ent({ type: 'sign', x: 5, y: 1, props: { lines: ['A decorative anchor. It is very heavy and very decorative.'] } });
  ent({ type: 'sign', x: 12, y: 3, props: { lines: ['A barrel of grog. It smells of pineapples and poor decisions.'] } });
  ent({ type: 'sign', x: 10, y: 5, props: { lines: ['Someone carved "MARROWBONE WOZ ERE" into the table. With a cutlass. Recently?'] } });
  ent({
    type: 'npc',
    x: 3,
    y: 3,
    props: {
      name: 'Gus',
      sprite: 'walrus',
      portrait: 'walrus_portrait',
      lines: ['Ahoy!'],
      dialogue: D([{ if: { notFlag: 'met_gus' }, goto: 'intro' }, { goto: 'hub' }], {
        intro: {
          say: [
            'Ahoy, soggy stranger! Welcome to the Soggy Biscuit, finest tavern on Biscuit Island.',
            "Also the only tavern. Also the only building. I'm Gus.",
          ],
          do: [{ set: 'met_gus' }],
          goto: 'hub',
        },
        hub: {
          say: ["What'll it be, matey?"],
          choices: [
            { text: 'I need a weapon.', goto: 'weapon', if: { notHas: 'cutlass' } },
            { text: 'Got any crackers?', goto: 'cracker', if: { notFlag: 'got_cracker' } },
            { text: 'Grog, please! (5 doubloons)', goto: 'grog', if: { coins: 5 } },
            { text: 'Grog, please! (5 doubloons)', goto: 'broke', if: { coinsBelow: 5 } },
            { text: 'Fancy some stew?', goto: 'stew', if: { has: 'stew' } },
            { text: 'Bombs, please! (3 for 10 doubloons)', goto: 'buyBombs', if: { flag: 'got_bombs', coins: 10 } },
            { text: 'Heard any rumours?', goto: 'rumour' },
            { text: 'Know anything about gems?', goto: 'gems' },
            { text: 'Bye, Gus.', goto: 'bye' },
          ],
        },
        weapon: {
          say: [
            'A weapon? I keep me old cutlass under the bar for emergencies.',
            'But I only hand it to a REAL pirate. Answer me this: what is a pirate\'s favourite letter?',
          ],
          choices: [
            { text: 'R!', goto: 'wrongR' },
            { text: 'The C!', goto: 'right' },
            { text: 'Lowercase q, obviously.', goto: 'wrongQ' },
          ],
        },
        wrongR: { say: ["Har! That's what every landlubber says. Think wetter."], goto: 'hub' },
        wrongQ: { say: ["...I'm going to pretend you didn't say that."], goto: 'hub' },
        right: {
          say: ["The C! Haaar! Ye've got salt in yer veins after all.", 'Here. Mind the pointy end. Both ends, really.'],
          do: [{ give: 'cutlass' }],
          goto: 'hub',
        },
        cracker: {
          say: [
            "Crackers? For that noisy parrot on the dock, I'll wager.",
            'Take one. Mind yer teeth. Mind HIS teeth. Does he have teeth? Never checked.',
          ],
          do: [{ give: 'cracker' }, { set: 'got_cracker' }],
          goto: 'hub',
        },
        grog: {
          say: ['One grog, extra froth!', '(You drink it. Your hair curls slightly. You feel completely restored.)'],
          do: [{ coins: -5 }, { heal: true }],
          goto: 'hub',
        },
        broke: { say: ["No doubloons, no grog. Bonk a few crabs. They're always carrying loose change."], goto: 'hub' },
        stew: {
          say: [
            "Is that... COCO'S STEW?! Me nose is tingling! Me whiskers are quivering!",
            'Slurrrp. Oh, that is the stuff. I owe ye one, lass.',
            "Here, take me old bag of bombs. Found it in the cellar. Don't tell the cellar.",
          ],
          do: [{ take: 'stew' }, { give: 'bomb', n: 5 }, { set: 'got_bombs' }],
          goto: 'hub',
        },
        buyBombs: { say: ['Three bombs, freshly packed. Try not to blow up me tavern.'], do: [{ coins: -10 }, { give: 'bomb', n: 3 }], goto: 'hub' },
        gems: {
          say: ["Shelby the turtle collects 'em. Lives on the east side, past the rockslide. Says there are eight on this island.", 'He has been saying that for sixty years, mind.'],
          goto: 'hub',
        },
        rumour: {
          say: [
            'They say old Captain Marrowbone buried her treasure on this very island.',
            "The parrot on the dock knows where. He won't tell a soul... unless that soul has snacks.",
            "And a storm brought half a cliff down on the road east. Nobody's been over since, except Shelby. He was already there. He's a turtle, he doesn't hurry.",
          ],
          goto: 'hub',
        },
        bye: { say: ["Fair winds! Wipe yer feet on the way out. Actually, it's all sand. Never mind."] },
      }),
    },
  });
  return m;
})();



// --- Pip's Provisions: a shop on the west side, so you can buy your way past the rockslide
const shopMap = (() => {
  const { m, ent } = hut('shop', "Pip's Provisions", 71, isle.shop, [
    'wall_shelf',
    'wall_shelf',
    'wall_porthole',
    'wall_shelf',
    'wall_upper',
    'wall_upper',
    'wall_shelf',
    'wall_porthole',
    'wall_shelf',
    'wall_shelf',
  ]);
  for (let x = 2; x <= 9; x++) {
    setO(m, x, 3, 'counter_top');
    setG(m, x, 4, 'counter');
  }
  for (let y = 6; y <= 7; y++) for (let x = 4; x <= 8; x++) setG(m, x, y, 'rug');
  setG(m, 1, 3, 'barrel');
  setG(m, 10, 3, 'barrel');
  setG(m, 1, 8, 'pot');
  setG(m, 10, 8, 'crate');
  ent({ type: 'sign', x: 1, y: 1, props: { lines: ['Shelves of bombs, sorted by grumpiness. A label says "DO NOT SHAKE. DO NOT STARE. DO NOT ASK."'] } });
  ent({ type: 'sign', x: 4, y: 1, props: { lines: ['Bottles of Barnacle tonic, glowing faintly green. One of them waves at you.'] } });
  ent({ type: 'sign', x: 9, y: 1, props: { lines: ['Brass lanterns and heart-shaped lockets, polished to a shine by eight very busy arms.'] } });
  ent({ type: 'sign', x: 10, y: 3, props: { lines: ['A barrel labelled "LOOSE CHANGE". It is empty. Pip is thorough.'] } });
  const price = { bombs: 15, tonic: 8, lantern: 25, locket: 60 };
  ent({
    type: 'npc',
    x: 6,
    y: 3,
    props: {
      name: 'Pip',
      sprite: 'octopus',
      portrait: 'octopus_portrait',
      lines: ['Welcome!'],
      dialogue: D([{ if: { notFlag: 'met_pip' }, goto: 'intro' }, { goto: 'hub' }], {
        intro: {
          say: [
            "A customer! Welcome to Pip's Provisions. I'm Pip. Eight arms, zero refunds.",
            'Bombs for the rockslide, tonic for your bruises, a lantern for the dark and a locket for your heart. Literally.',
            'Doubloons only. Crabs carry loose change, bushes hide it, and I hear the cracked rocks are full of it.',
          ],
          do: [{ set: 'met_pip' }],
          goto: 'hub',
        },
        hub: {
          say: ['What can I wrap up for you? You have {coins} doubloons.'],
          choices: [
            { text: `Bombs (3 for ${price.bombs})`, goto: 'bombs', if: { coins: price.bombs } },
            { text: `Bombs (3 for ${price.bombs})`, goto: 'broke', if: { coinsBelow: price.bombs } },
            { text: `Barnacle tonic (${price.tonic})`, goto: 'tonic', if: { coins: price.tonic } },
            { text: `Barnacle tonic (${price.tonic})`, goto: 'broke', if: { coinsBelow: price.tonic } },
            { text: `Lantern (${price.lantern})`, goto: 'lantern', if: { notHas: 'lantern', coins: price.lantern } },
            { text: `Lantern (${price.lantern})`, goto: 'broke', if: { notHas: 'lantern', coinsBelow: price.lantern } },
            { text: `Heart locket (${price.locket})`, goto: 'locket', if: { notFlag: 'bought_locket', coins: price.locket } },
            { text: `Heart locket (${price.locket})`, goto: 'broke', if: { notFlag: 'bought_locket', coinsBelow: price.locket } },
            { text: 'Just looking, Pip.', goto: 'bye' },
          ],
        },
        bombs: {
          say: ['Three bombs, wrapped in yesterday\'s newspaper. Point them at rocks, not at Pip.'],
          do: [{ coins: -price.bombs }, { give: 'bomb', n: 3 }],
          goto: 'hub',
        },
        tonic: {
          say: ["One Barnacle tonic! Drink it from your bag when you're feeling bashed. Tastes of seaweed and victory."],
          do: [{ coins: -price.tonic }, { give: 'tonic' }],
          goto: 'hub',
        },
        lantern: {
          say: ['A fine brass lantern. It lights up a much bigger circle around you when the sun goes down.'],
          do: [{ coins: -price.lantern }, { give: 'lantern' }],
          goto: 'hub',
        },
        locket: {
          say: ['The heart locket! Wear it close and your heart grows sturdier. Only one in stock, and now it is yours.'],
          do: [{ coins: -price.locket }, { give: 'locket' }, { maxHp: 2 }, { heal: true }, { set: 'bought_locket' }],
          goto: 'hub',
        },
        broke: { say: ["Ooh, not quite enough doubloons. Come back when your purse is heavier. I'll be here. I'm always here."], goto: 'hub' },
        bye: { say: ['Mind the door, it sticks. So do I, occasionally.'] },
      }),
    },
  });
  return m;
})();

// --- the smugglers' cave, under the mossy boulder on the north beach
const caveMap = (() => {
  const r = rng(404);
  const W = 18;
  const H = 12;
  const m = newMap('cave', "Smugglers' Cave", W, H, () => (r() < 0.75 ? 'cave_floor' : 'cave_floor1'));
  m.background = '#000000';
  // a lumpy cave: walls round the edge, bulging in at random
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge === 0 || (edge === 1 && r() < 0.45) || (y === 2 && r() < 0.3)) setG(m, x, y, 'cave_wall');
    }
  for (let x = 1; x < W - 1; x++) setG(m, x, 1, 'cave_wall');
  // keep the way from the ladder to the back of the cave open
  for (let x = 2; x <= W - 3; x++) for (let y = 3; y <= H - 3; y++) if (getG(m, x, y) === 'cave_wall') setG(m, x, y, 'cave_floor');
  setG(m, 3, 9, 'ladder_up');
  // rocks and a few boulders to shove about
  for (const [x, y, t] of [
    [7, 4, 'cave_rock'],
    [8, 8, 'cave_rock'],
    [12, 6, 'cave_rock'],
    [10, 4, 'cave_boulder'],
    [13, 9, 'cave_boulder'],
    [5, 6, 'cave_boulder'],
    [15, 5, 'cave_rock'],
  ] as const)
    setG(m, x, y, t);
  m.playerStart = { x: 3, y: 9 };
  m.intro = ["It's dark and damp down here, and it smells of old rope. Something squelches in the corner."];
  let n = 0;
  const ent = (e: Omit<Entity, 'id'>) => m.entities.push({ id: `cave_${++n}`, ...e } as Entity);
  ent({ type: 'door', x: 3, y: 9, props: { targetMap: 'island', targetX: isle.cave.x, targetY: isle.cave.y, facing: 'down' } });
  ent({ type: 'item', x: 14, y: 3, props: { item: 'shovel' } });
  ent({ type: 'item', x: 11, y: 9, props: { item: 'gem' } });
  ent({ type: 'item', x: 15, y: 9, props: { item: 'purse' } });
  ent({ type: 'sign', x: 9, y: 1, props: { lines: ['Scratched into the rock: "M WOZ ERE. So was her shovel. Put it BACK."'] } });
  ent({ type: 'sign', x: 15, y: 5, props: { lines: ['A heap of empty rum bottles. Somebody had a very good party down here. In about 1650.'] } });
  ent({ type: 'enemy', x: 9, y: 6, props: { kind: 'blob' } });
  ent({ type: 'enemy', x: 13, y: 7, props: { kind: 'blob' } });
  return m;
})();

// --- Tanglewood Isle: a small island almost entirely covered in deep woods
/**
 * The woods are a solid wall of treetops (the thicket) with winding trails and
 * a handful of clearings cut out of it, so you only ever see a little way ahead.
 * The ship moors in a cove on the west coast. Granny Hoot the owl lives in the
 * north-east and lost her spectacles by the wolf den in the north-west.
 */
const woodsMap = (() => {
  const r = rng(2024);
  const W = 96;
  const H = 72;
  const m = newMap('woods', 'Tanglewood Isle', W, H, () => 'sea');
  m.background = '#1b3f82';
  const key = (x: number, y: number) => `${x},${y}`;
  const blob = (x: number, y: number, cx: number, cy: number, rx: number, ry: number, seed = 0, amp = 1) => {
    const dx = (x + 0.5 - cx) / rx;
    const dy = (y + 0.5 - cy) / ry;
    const a = Math.atan2(dy, dx);
    const wob = 1 + amp * (0.07 * Math.sin(a * 3 + 0.5 + seed) + 0.05 * Math.sin(a * 5 + 2 + seed) + 0.03 * Math.sin(a * 9 + seed));
    return dx * dx + dy * dy < wob * wob;
  };
  const ISLE = { cx: 49, cy: 36, rx: 45, ry: 33 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob(x, y, ISLE.cx, ISLE.cy, ISLE.rx, ISLE.ry, 0, 0.6)) setG(m, x, y, r() < 0.15 ? 'sand1' : 'sand0');
  const isSand = (x: number, y: number) => getG(m, x, y).startsWith('sand');

  // the cove: the first row down the west coast with room for the ship
  const coastAt = (y: number) => {
    let x = 0;
    while (getG(m, x, y) === 'sea' && x < W - 1) x++;
    return x;
  };
  const fits = (row: number) => {
    const sx = coastAt(row) - 7;
    if (sx < 1) return false;
    for (let j = -2; j <= 1; j++) for (let i = -1; i <= 5; i++) if (getG(m, sx + i, row + j) !== 'sea') return false;
    return true;
  };
  let shipRow = 46;
  while (!fits(shipRow)) if (++shipRow > 60) throw new Error('Woods layout: no room for the ship on the west coast');
  const coastX = coastAt(shipRow);
  const shipX = coastX - 7;
  const start = { x: coastX + 1, y: shipRow };

  // only the cove by the jetty is beach: everywhere else the woods run down to the sea
  const cove = { x: coastX + 1, y: shipRow, rx: 4.5, ry: 6 };
  const floor = new Set<string>();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (isSand(x, y) && !blob(x, y, cove.x, cove.y, cove.rx, cove.ry, 4)) floor.add(key(x, y));
  const seaNear = (x: number, y: number, rad: number) => {
    for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) if (getG(m, x + i, y + j) === 'sea') return true;
    return false;
  };

  // clearings and the trails between them
  const clearings = {
    landing: { x: coastX + 6, y: shipRow - 1, rx: 5, ry: 4 },
    heart: { x: 48, y: 36, rx: 9, ry: 7 },
    owl: { x: 70, y: 18, rx: 7, ry: 5 },
    den: { x: 25, y: 20, rx: 7, ry: 5 },
    ring: { x: 70, y: 54, rx: 7, ry: 5.5 },
    north: { x: 43, y: 12, rx: 4, ry: 3 },
    east: { x: 84, y: 36, rx: 3.5, ry: 3.5 },
    south: { x: 32, y: 58, rx: 4, ry: 3 },
  };
  const open = new Set<string>();
  const trail = new Set<string>();
  for (const c of Object.values(clearings))
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob(x, y, c.x, c.y, c.rx, c.ry, c.x)) open.add(key(x, y));
  /** A winding trail through the given points, three tiles wide with a dirt path down the middle. */
  const carve = (pts: [number, number][], seed: number, dirt = true) => {
    for (let p = 0; p < pts.length - 1; p++) {
      const [x0, y0] = pts[p];
      const [x1, y1] = pts[p + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const nx = -(y1 - y0) / len;
      const ny = (x1 - x0) / len;
      for (let s = 0; s <= len * 4; s++) {
        const t = s / (len * 4);
        // wiggle sideways, but not at the ends, so trails meet their clearings
        const wob = Math.sin(t * Math.PI) * Math.sin(t * len * 0.35 + seed + p) * 2.2;
        const cx = x0 + (x1 - x0) * t + nx * wob;
        const cy = y0 + (y1 - y0) * t + ny * wob;
        for (let j = -2; j <= 2; j++)
          for (let i = -2; i <= 2; i++) {
            const x = Math.round(cx) + i;
            const y = Math.round(cy) + j;
            const d = Math.hypot(x - cx, y - cy);
            if (d <= 1.6) open.add(key(x, y));
            if (dirt && d <= 0.6) trail.add(key(x, y));
          }
      }
    }
  };
  const L = clearings;
  carve([[start.x, start.y], [L.landing.x, L.landing.y], [26, 47], [34, 42], [41, 39], [L.heart.x, L.heart.y]], 1);
  carve([[L.heart.x, L.heart.y], [40, 30], [33, 27], [L.den.x, L.den.y]], 2);
  carve([[L.heart.x, L.heart.y], [56, 29], [62, 23], [L.owl.x, L.owl.y]], 3);
  carve([[L.heart.x, L.heart.y], [55, 43], [62, 49], [L.ring.x, L.ring.y]], 4);
  carve([[L.den.x, L.den.y], [31, 14], [37, 12], [L.north.x, L.north.y]], 5, false);
  carve([[L.ring.x, L.ring.y], [78, 48], [82, 42], [L.east.x, L.east.y]], 6, false);
  carve([[26, 47], [28, 53], [L.south.x, L.south.y]], 7, false);

  // grass where it's open (never right by the sea), a wall of treetops everywhere else
  const grassAt = () => {
    const v = r();
    return v < 0.45 ? 'grass0' : v < 0.6 ? 'grass1' : v < 0.72 ? 'grass2' : v < 0.8 ? 'grass3' : v < 0.93 ? 'leaves' : 'flowers_white';
  };
  for (const k of floor) {
    const [x, y] = k.split(',').map(Number);
    if (!open.has(k) || seaNear(x, y, 1)) setG(m, x, y, 'thicket');
    else setG(m, x, y, trail.has(k) ? 'path' : grassAt());
  }
  // the forest floor meets the cove's sand with a grassy edge
  for (const k of floor) {
    const [x, y] = k.split(',').map(Number);
    const g = getG(m, x, y);
    if (g === 'thicket') continue;
    let rim = false;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (isSand(x + i, y + j)) rim = true;
    if (rim) setG(m, x, y, 'jungle');
  }
  // treetops by the sand or the sea show a strip of sand at their edge
  for (const k of floor) {
    const [x, y] = k.split(',').map(Number);
    if (getG(m, x, y) !== 'thicket') continue;
    let shore = false;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (isSand(x + i, y + j) || getG(m, x + i, y + j) === 'sea') shore = true;
    if (shore) setG(m, x, y, 'thicket_shore');
  }

  // a pond in the heart of the woods
  const pond = { x: 51, y: 34, rx: 3.6, ry: 2.6 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob(x, y, pond.x, pond.y, pond.rx, pond.ry, 2)) setG(m, x, y, 'water');

  // the ship and her jetty
  stamp(m, 'Ship', shipX, shipRow - 2);
  for (let x = shipX + 5; x < coastX; x++) setG(m, x, shipRow, 'dock');
  setG(m, shipX + 5, shipRow - 1, 'dock_post');
  setG(m, shipX + 5, shipRow + 1, 'dock_post');
  m.mooring = { x: shipX, y: shipRow - 2, w: 5, h: 4, ashore: { x: start.x, y: start.y, facing: 'right' } };
  m.playerStart = start;
  m.fog = true;
  m.intro = [
    'Tanglewood Isle. The trees grow so close together that the sunlight has to queue to get in.',
    'Somewhere in there, something howls. Then something else giggles. You are not sure which is worse.',
  ];

  // spots that must stay clear, and the trails
  const keep = new Set<string>();
  const reserve = (x: number, y: number, rad = 1) => {
    for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) keep.add(key(x + i, y + j));
  };
  for (const k of open) {
    const [x, y] = k.split(',').map(Number);
    // the middle of every trail, not the clearings
    if (trail.has(k) || [...Object.values(clearings)].every((c) => !blob(x, y, c.x, c.y, c.rx, c.ry, c.x))) keep.add(k);
  }
  for (let x = start.x - 1; x <= coastX + 4; x++) for (let y = shipRow - 2; y <= shipRow + 2; y++) keep.add(key(x, y));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob(x, y, pond.x, pond.y, pond.rx + 1.5, pond.ry + 1.5, 2)) keep.add(key(x, y));
  const spots = {
    welcome: { x: coastX + 3, y: shipRow - 2 },
    owl: { x: L.owl.x, y: L.owl.y - 1 },
    hollow: { x: L.owl.x + 3, y: L.owl.y - 2 },
    specs: { x: L.den.x - 3, y: L.den.y - 1 },
    bones: { x: L.den.x + 2, y: L.den.y - 2 },
    ringSign: { x: L.ring.x - 5, y: L.ring.y - 2 },
    pondLook: { x: pond.x - 4, y: pond.y + 2 },
    purseNorth: { x: L.north.x + 1, y: L.north.y },
    tonicEast: { x: L.east.x, y: L.east.y },
    purseSouth: { x: L.south.x + 1, y: L.south.y },
    stick: { x: L.heart.x - 6, y: L.heart.y + 3 },
  };
  for (const p of Object.values(spots)) {
    const g = getG(m, p.x, p.y);
    if (!/^(grass|leaves|flowers|path|jungle|sand)/.test(g)) throw new Error(`Woods layout: spot at ${p.x},${p.y} is ${g}`);
    reserve(p.x, p.y, 1);
  }

  const grassy = (x: number, y: number) => /^(grass|leaves|flowers)/.test(getG(m, x, y)) && !m.overlay[y * m.width + x];
  const solidAt = (x: number, y: number) => !inMap(m, x, y) || tiles[m.ground[y * m.width + x]].solid || !!m.overlay[y * m.width + x];
  const used = new Set<string>(keep);

  // pines crowd the edges of every clearing, their tops leaning over the thicket
  const nearThicket = (x: number, y: number) => {
    for (let j = -2; j <= 1; j++) for (let i = -1; i <= 2; i++) if (getG(m, x + i, y + j) === 'thicket') return true;
    return false;
  };
  const pine = (x: number, y: number) => {
    // trunk row on open grass, the canopy on grass or thicket
    for (let i = 0; i < 2; i++) {
      if (!grassy(x + i, y + 2) || used.has(key(x + i, y + 2))) return false;
      for (let j = 0; j < 2; j++) {
        const g = getG(m, x + i, y + j);
        if (m.overlay[(y + j) * m.width + x + i] || !(g === 'thicket' || grassy(x + i, y + j)) || keep.has(key(x + i, y + j))) return false;
      }
    }
    stamp(m, 'Pine', x, y);
    for (let j = 1; j <= 3; j++) for (let i = -1; i <= 2; i++) used.add(key(x + i, y + j));
    return true;
  };
  for (let k = 0; k < 9000; k++) {
    const x = Math.floor(r() * W);
    const y = Math.floor(r() * H);
    if (nearThicket(x, y + 2) || r() < 0.25) pine(x, y);
  }
  // a few round trees in the bigger clearings
  const tree = (name: string, x: number, y: number) => {
    for (let j = -1; j <= 2; j++) for (let i = -1; i <= 2; i++) if (used.has(key(x + i, y + j))) return false;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (!grassy(x + i, y + j)) return false;
    stamp(m, name, x, y);
    for (let j = -1; j <= 2; j++) for (let i = -1; i <= 2; i++) used.add(key(x + i, y + j));
    return true;
  };
  for (let k = 0, n = 0; k < 3000 && n < 10; k++) if (tree(k % 3 ? 'Tree' : 'Mango tree', Math.floor(r() * W), Math.floor(r() * H))) n++;

  // fallen logs, stumps, rocks and shrubs, none touching another solid tile
  const lonely = (x: number, y: number) => !used.has(key(x, y)) && grassy(x, y) && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solidAt(x + dx, y + dy));
  for (let k = 0, n = 0; k < 4000 && n < 7; k++) {
    const x = Math.floor(r() * W);
    const y = Math.floor(r() * H);
    if (!lonely(x, y) || !lonely(x + 1, y) || used.has(key(x - 1, y)) || used.has(key(x + 2, y))) continue;
    stamp(m, 'Log', x, y);
    reserve(x, y, 1);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 2; i++) used.add(key(x + i, y + j));
    n++;
  }
  for (let k = 0, n = 0; k < 9000 && n < 90; k++) {
    const x = Math.floor(r() * W);
    const y = Math.floor(r() * H);
    if (!lonely(x, y)) continue;
    setG(m, x, y, ['fern', 'stump', 'bush', 'fern', 'rock', 'fern', 'boulder_grass'][n % 7]);
    used.add(key(x, y));
    n++;
  }
  // mushrooms and tall grass, which you can walk through
  for (let k = 0; k < 140; k++) {
    const cx = Math.floor(r() * W);
    const cy = Math.floor(r() * H);
    if (!grassy(cx, cy)) continue;
    const kind = k % 3 === 0 ? 'mushrooms' : 'tall_grass';
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) if (grassy(cx + i, cy + j) && !keep.has(key(cx + i, cy + j)) && r() < (kind === 'mushrooms' ? 0.35 : 0.6)) setG(m, cx + i, cy + j, kind);
  }
  // a fairy ring of mushrooms in the south-east glade (the toadstools' home)
  for (let a = 0; a < 16; a++) {
    const x = Math.round(L.ring.x + Math.cos((a / 16) * Math.PI * 2) * 3.5);
    const y = Math.round(L.ring.y + Math.sin((a / 16) * Math.PI * 2) * 2.5);
    if (grassy(x, y) || getG(m, x, y) === 'tall_grass') setG(m, x, y, 'mushrooms');
  }
  // bushes block the side trail to the south pocket (bring a cutlass)
  for (const [x, y] of [
    [27, 53],
    [28, 55],
  ]) {
    for (let i = -2; i <= 2; i++) if (/^(grass|leaves|flowers|path|tall|mush)/.test(getG(m, x + i, y))) setG(m, x + i, y, 'bush');
  }

  let id = 0;
  const ent = (e: Omit<Entity, 'id'>) => m.entities.push({ id: `w${++id}`, ...e } as Entity);
  const item = (p: { x: number; y: number }, it: string, n?: number) => ent({ type: 'item', x: p.x, y: p.y, props: n ? { item: it, n } : { item: it } });
  const look = (p: { x: number; y: number }, lines: string[], extra: Partial<SignProps> = {}) => ent({ type: 'sign', x: p.x, y: p.y, props: { lines, ...extra } });

  ent({ type: 'door', x: shipX + 4, y: shipRow, props: { targetMap: 'ship', targetX: 6, targetY: 7, facing: 'up' } });
  look(spots.welcome, ['TANGLEWOOD ISLE. Stay on the path. The path will not always stay on you.', 'Beware of the wolves. And the mushrooms. Especially the mushrooms.'], { name: 'Sign', sprite: 'signpost' });
  look(spots.ringSign, ['FAIRY RING. Do NOT eat the mushrooms.', 'Do NOT let the mushrooms eat you.'], { name: 'Sign', sprite: 'signpost' });
  look(spots.bones, ['A heap of gnawed bones, and a scratched note: "NO OWLS. NO EXCEPTIONS."', 'The wolves have terrible handwriting.']);
  look(spots.hollow, ['A huge hollow oak. Inside: a cosy nest, a stack of books and a teacup with "WORLD\'S OKAYEST OWL" on it.']);
  look(spots.pondLook, ['A still, dark pond. Your reflection looks braver than you feel. Good for it.']);
  ent({
    type: 'npc',
    x: spots.owl.x,
    y: spots.owl.y,
    props: {
      name: 'Granny Hoot',
      sprite: 'owl',
      portrait: 'owl_portrait',
      lines: ['Hoo?'],
      dialogue: D(
        [
          { if: { flag: 'owl_done' }, goto: 'after' },
          { if: { has: 'specs' }, goto: 'give' },
          { if: { flag: 'met_owl' }, goto: 'ask' },
          { goto: 'intro' },
        ],
        {
          intro: {
            say: [
              "Hoo? Hoo goes there? Speak up, dearie, I can't see a thing.",
              "I'm Granny Hoot. I've kept watch over Tanglewood for ninety winters. Well, I did, until I lost my spectacles.",
            ],
            do: [{ set: 'met_owl' }],
            goto: 'ask',
          },
          ask: {
            say: ['Now, where did I put them...'],
            choices: [
              { text: 'Where did you lose them?', goto: 'where' },
              { text: 'What lives in these woods?', goto: 'woods' },
              { text: 'Bye, Granny.', goto: 'bye' },
            ],
          },
          where: {
            say: [
              'I was out one night, chasing a mouse. Lovely mouse. Then the WOLVES turned up.',
              'I dropped my specs somewhere near their den, in the north-west of the woods. Mind how you go, dearie.',
            ],
            goto: 'ask',
          },
          woods: {
            say: [
              'Thornwolves. They circle round you, then crouch and pounce. Step aside when you see one crouch!',
              'And the toadstools. They pretend to be ordinary mushrooms, the rascals. If a mushroom gets up, run.',
              'Their spores sting, but a cutlass pops them nicely.',
            ],
            goto: 'ask',
          },
          give: {
            say: [
              "Are those... MY SPECTACLES? Hoo hoo! I can see! You're much smaller than I thought.",
              "Take this acorn charm. It's older than I am, and it'll make your heart a little sturdier. And a few doubloons for your trouble.",
            ],
            do: [{ take: 'specs' }, { maxHp: 2 }, { coins: 30 }, { set: 'owl_done' }],
          },
          after: { say: ['Hoo! I can see every leaf again. Mind the toadstools on your way out, dearie.'] },
          bye: { say: ['Mind how you go. Stay on the path.'] },
        },
      ),
    },
  });
  item(spots.specs, 'specs');
  item(spots.purseNorth, 'purse');
  item(spots.purseSouth, 'purse');
  item(spots.tonicEast, 'tonic');
  item(spots.stick, 'stick');

  // enemies: wolves prowl the trails and clearings, toadstools hide among the mushrooms
  const walkable = (x: number, y: number) => inMap(m, x, y) && !tiles[m.ground[y * m.width + x]].solid && !m.overlay[y * m.width + x];
  const floorish = (x: number, y: number) => walkable(x, y) && /^(grass|leaves|flowers|path|tall|mush)/.test(getG(m, x, y));
  const scatter = (kind: EnemyKind, n: number, ok: (x: number, y: number) => boolean) => {
    for (let k = 0, placed = 0; k < 8000 && placed < n; k++) {
      const x = Math.floor(r() * W);
      const y = Math.floor(r() * H);
      if (!ok(x, y) || Math.hypot(x - start.x, y - start.y) < 14) continue;
      if (m.entities.some((e) => Math.abs(e.x - x) < (e.type === 'enemy' ? 5 : 3) && Math.abs(e.y - y) < (e.type === 'enemy' ? 5 : 3))) continue;
      ent({ type: 'enemy', x, y, props: { kind } });
      placed++;
    }
  };
  const inClearing = (c: { x: number; y: number; rx: number; ry: number }) => (x: number, y: number) => blob(x, y, c.x, c.y, c.rx - 1, c.ry - 1, c.x);
  scatter('wolf', 3, (x, y) => floorish(x, y) && inClearing(L.den)(x, y));
  scatter('toadstool', 4, (x, y) => floorish(x, y) && inClearing(L.ring)(x, y));
  scatter('wolf', 4, (x, y) => floorish(x, y));
  scatter('toadstool', 6, (x, y) => floorish(x, y) && !inClearing(L.owl)(x, y));
  scatter('snake', 3, floorish);
  scatter('beetle', 3, floorish);

  // everything must be reachable from the jetty with a cutlass
  const reach = (mode: number) => {
    const openTile = (x: number, y: number) => {
      if (!inMap(m, x, y)) return false;
      const g = tiles[m.ground[y * m.width + x]];
      const o = m.overlay[y * m.width + x];
      if (o && tiles[o].solid) return false;
      if (!g.solid) return true;
      return !!g.cutTo && mode >= 1;
    };
    const seen = new Set<string>([key(start.x, start.y)]);
    const queue = [[start.x, start.y]];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const k = key(x + dx, y + dy);
        if (!seen.has(k) && openTile(x + dx, y + dy)) {
          seen.add(k);
          queue.push([x + dx, y + dy]);
        }
      }
    }
    return (x: number, y: number) => [key(x, y), key(x + 1, y), key(x - 1, y), key(x, y + 1), key(x, y - 1)].some((k) => seen.has(k));
  };
  const cut = reach(1);
  const lost = m.entities.filter((e) => e.type !== 'enemy' && !cut(e.x, e.y));
  if (lost.length) throw new Error(`Woods layout: can't reach ${lost.map((e) => `${e.type} ${e.id} at ${e.x},${e.y}`).join('; ')}`);
  return m;
})();

// ---------------------------------------------------------------- write
const out = resolve(import.meta.dirname, '..', 'public', 'data');
if (process.argv.includes('--only-hero')) {
  // Replace only the player sprites, keeping everything else you have edited.
  const file = resolve(out, 'sprites.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (JSON.stringify(data.palette) !== JSON.stringify(palette))
    throw new Error('The palette in sprites.json has been edited, so the hero colours would be wrong. Aborting.');
  for (const [name, def] of Object.entries(sprites)) if (name.startsWith('hero_')) data.sprites[name] = def;
  writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
  console.log('Updated hero sprites only.');
  process.exit(0);
}
mkdirSync(resolve(out, 'maps'), { recursive: true });
const write = (p: string, data: unknown) => writeFileSync(resolve(out, p), JSON.stringify(data, null, 1) + '\n');
// If sprites.json or tiles.json differ from what we generate (hand edits in the editor),
// keep a .bak.json copy before replacing them.
const fresh: [string, unknown][] = [
  ['sprites.json', { palette, sprites }],
  ['tiles.json', { tiles, stamps } satisfies TileData],
];
for (const [p, data] of fresh) {
  const file = resolve(out, p);
  if (existsSync(file) && readFileSync(file, 'utf8') !== JSON.stringify(data, null, 1) + '\n')
    copyFileSync(file, file.replace('.json', '.bak.json'));
  write(p, data);
}
const maps: [string, MapData][] = [
  ['island', island],
  ['tavern', tavernMap],
  ['coco_hut', cocoHut],
  ['shelby_hut', shelbyHut],
  ['marrow_hut', marrowHut],
  ['ship', shipCabin],
  ['cave', caveMap],
  ['shop', shopMap],
  ['woods', woodsMap],
];
const force = process.argv.includes('--force-maps');
// These maps belong to the generator and are always rebuilt.
const GENERATED = ['island', 'ship', 'tavern', 'coco_hut', 'shelby_hut', 'marrow_hut', 'cave', 'shop', 'woods'];
const written: string[] = [];
for (const [id, map] of maps) {
  const file = `maps/${id}.json`;
  // Never overwrite a map you have edited, unless asked to.
  if (existsSync(resolve(out, file)) && !force && !GENERATED.includes(id)) continue;
  write(file, map);
  written.push(id);
}
console.log(`Wrote ${Object.keys(sprites).length} sprites, ${tiles.length} tiles, maps: ${written.join(', ')}.`);
