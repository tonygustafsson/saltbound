import { drawText, textWidth } from '../shared/font.ts';
import type { SpriteBank } from '../shared/sprites.ts';
import { sfx } from './audio.ts';
import { GULL_FRAMES, pixels, seeded } from './fx/art.ts';
import type { Input } from './input.ts';
import { hints, panel } from './ui.ts';
import { MAX_W, stageX, stageY, view } from './view.ts';

/** The sea chart is a 320 x 180 sheet, laid in the middle of the view on a table. */
const W = 320;
const H = 180;
/** The table round the chart, on screens wider or taller than it. */
const TABLE = '#3e2418';
const HORIZON = 98;
/** How long the sailing scene lasts, in seconds. */
const SAIL_TIME = 6.5;

/** A place the ship can sail to. x, y: where it sits on the sea chart. */
export interface Port {
  map: string;
  name: string;
  blurb: string;
  x: number;
  y: number;
  /** Which island picture to draw, on the chart and on the horizon. */
  look: 'biscuit' | 'woods';
}

export const PORTS: Port[] = [
  { map: 'island', name: 'Biscuit Island', blurb: 'Sand, palms, crabs and a walrus.', x: 88, y: 100, look: 'biscuit' },
  { map: 'woods', name: 'Tanglewood Isle', blurb: 'Deep woods. Mind the wolves.', x: 228, y: 62, look: 'woods' },
];

/** What the chart asks the game to do. */
export type ChartResult = { sail: Port } | 'close' | null;

/** Where the mouse is over the game, in view pixels. */
export interface Pointer {
  x: number;
  y: number;
  click: boolean;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

const dot = (g: CanvasRenderingContext2D, x: number, y: number, c: string, s = 1) => {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), s, s);
};

// ------------------------------------------------------------ the chart
const INK = '#4a2c18';
const PAPER = '#e8d4a6';

/** True inside a wobbly blob (for coastlines). */
function inBlob(x: number, y: number, cx: number, cy: number, rx: number, ry: number, seed: number) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const a = Math.atan2(dy, dx);
  const wob = 1 + 0.1 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 7 + seed * 2);
  return dx * dx + dy * dy < wob * wob;
}

/** Biscuit Island on the chart: two sandy halves joined by a neck, with palms. */
function chartBiscuit(g: CanvasRenderingContext2D, cx: number, cy: number) {
  const land = (x: number, y: number) =>
    inBlob(x, y, cx - 15, cy, 17, 12, 1) || inBlob(x, y, cx + 17, cy + 1, 17, 12, 4) || (Math.abs(y - cy) < 2 && Math.abs(x - cx) < 6);
  const green = (x: number, y: number) => inBlob(x, y, cx - 14, cy, 10, 7, 2) || inBlob(x, y, cx + 17, cy, 11, 7, 5);
  paintLand(g, cx, cy, 40, land, (x, y) => (green(x, y) ? ((x + y) % 2 ? '#7cbd4a' : '#4d9c3f') : '#e2bb7c'));
  // a few palm glyphs
  for (const [px, py] of [
    [cx - 22, cy - 2],
    [cx - 8, cy + 3],
    [cx + 12, cy - 3],
    [cx + 24, cy + 2],
  ]) {
    dot(g, px, py, '#7d4c2c');
    dot(g, px, py + 1, '#7d4c2c');
    for (const d of [-2, -1, 1, 2]) dot(g, px + d, py - 1 + (Math.abs(d) > 1 ? 1 : 0), '#1f5e34');
  }
  // the tavern, a red roof
  g.fillStyle = '#b82e34';
  g.fillRect(cx - 27, cy + 4, 3, 2);
}

/** Tanglewood Isle on the chart: one round island packed with little pine trees. */
function chartWoods(g: CanvasRenderingContext2D, cx: number, cy: number) {
  const land = (x: number, y: number) => inBlob(x, y, cx, cy, 24, 18, 3);
  paintLand(g, cx, cy, 30, land, (x, y) => (inBlob(x, y, cx, cy, 21, 15, 3) ? ((x * 3 + y) % 5 ? '#2f7d3a' : '#1f5e34') : '#e2bb7c'));
  const r = seeded(5);
  for (let y = cy - 14; y <= cy + 12; y += 4)
    for (let x = cx - 20; x <= cx + 20; x += 4) {
      const tx = x + Math.floor(r() * 3) - 1;
      const ty = y + Math.floor(r() * 2);
      if (!inBlob(tx, ty + 2, cx, cy, 20, 14, 3)) continue;
      // a tiny pine: a dark triangle with a lit left side
      dot(g, tx, ty, '#16402c');
      g.fillStyle = '#16402c';
      g.fillRect(tx - 1, ty + 1, 3, 1);
      g.fillRect(tx - 2, ty + 2, 5, 1);
      dot(g, tx - 1, ty + 1, '#7cbd4a');
      dot(g, tx - 2, ty + 2, '#4d9c3f');
    }
}

/** Fills an island: an inked coastline, a ring of ripples around it and its colours inside. */
function paintLand(g: CanvasRenderingContext2D, cx: number, cy: number, reach: number, land: (x: number, y: number) => boolean, fill: (x: number, y: number) => string) {
  for (let y = cy - reach; y <= cy + reach; y++)
    for (let x = cx - reach - 10; x <= cx + reach + 10; x++) {
      if (land(x, y)) {
        const edge = !land(x - 1, y) || !land(x + 1, y) || !land(x, y - 1) || !land(x, y + 1);
        dot(g, x, y, edge ? INK : fill(x, y));
        continue;
      }
      // coastal ripples: dotted rings just offshore, the classic chart look
      let near = 99;
      for (let d = 1; d <= 6 && near === 99; d++) if (land(x + d, y) || land(x - d, y) || land(x, y + d) || land(x, y - d)) near = d;
      if ((near === 2 || near === 5) && (x + y) % 2 === 0) dot(g, x, y, '#b09a70');
    }
}

function paintChart(): HTMLCanvasElement {
  const [c, g] = canvas(W, H);
  const r = seeded(91);
  // old parchment, darker and burnt at the edges
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      const n = r();
      let col = PAPER;
      if (edge < 2) col = '#6a4026';
      else if (edge < 9 && n < (9 - edge) / 9) col = edge < 5 ? '#a8703e' : '#c49a64';
      else if (n < 0.05) col = '#d8c08c';
      else if (n < 0.09) col = '#f4e6c4';
      dot(g, x, y, col);
    }
  // a faint grid of latitude and longitude
  for (let x = 32; x < W - 8; x += 32) for (let y = 10; y < H - 10; y += 2) dot(g, x, y, '#d6bf90');
  for (let y = 30; y < H - 8; y += 30) for (let x = 10; x < W - 10; x += 2) dot(g, x, y, '#d6bf90');
  // little waves drawn all over the sea
  for (let k = 0; k < 90; k++) {
    const x = 14 + Math.floor(r() * (W - 34));
    const y = 24 + Math.floor(r() * (H - 70));
    if (PORTS.some((p) => Math.hypot(x - p.x, (y - p.y) * 1.3) < 44)) continue;
    for (const [dx, dy] of [
      [0, 0],
      [1, 1],
      [2, 1],
      [3, 0],
      [4, 1],
      [5, 1],
      [6, 0],
    ])
      dot(g, x + dx, y + dy, '#8a9a9a');
  }
  for (const p of PORTS) (p.look === 'woods' ? chartWoods : chartBiscuit)(g, p.x, p.y);
  // a compass rose
  const [kx, ky] = [282, 124];
  for (let d = -11; d <= 11; d++) {
    dot(g, kx + d, ky, '#8a6a4a');
    dot(g, kx, ky + d, '#8a6a4a');
  }
  for (let d = 0; d <= 5; d++) {
    g.fillStyle = d < 3 ? '#b82e34' : INK;
    g.fillRect(kx - (5 - d) / 2, ky - 11 + d, 5 - d || 1, 1);
  }
  drawText(g, 'N', kx - 2, ky - 21, INK);
  // a sea serpent doodle, for authenticity
  for (let k = 0; k < 4; k++) {
    const sx = 150 + k * 9;
    for (let a = 0; a <= 8; a++) dot(g, sx + a, 136 - Math.round(Math.sin((a / 8) * Math.PI) * 4), '#6a5a7a');
  }
  dot(g, 186, 132, '#6a5a7a', 2);
  dot(g, 187, 131, PAPER);
  const title = 'THE BISCUIT SEA';
  drawText(g, title, Math.round((W - textWidth(title)) / 2), 8, INK);
  return c;
}

const SHIP_GLYPH = pixels(
  ['.....f......', '.....m......', '...wwmww....', '..wwwmwww...', '...wwmww....', 'bbbbbmbbbbb.', '.bbbbbbbbbb.', '..bbbbbbbb..'],
  { f: '#e45a3e', m: '#53301f', w: '#fbf1dc', b: '#7d4c2c' },
);

// ------------------------------------------------------------ the sailing scene
function paintSky(): HTMLCanvasElement {
  const [c, g] = canvas(MAX_W, HORIZON);
  const bands = ['#2e5cb4', '#3a6ac8', '#4a7ad0', '#5a8ad8', '#6c9ce0', '#80aee6', '#96c0ec', '#acd2f0', '#c4e2f4'];
  const bh = HORIZON / bands.length;
  for (let y = 0; y < HORIZON; y++) {
    const f = y / bh;
    const i = Math.floor(f);
    for (let x = 0; x < MAX_W; x++) {
      const next = f - i > 0.66 && (x + y) % 2 === 0;
      dot(g, x, y, bands[Math.min(bands.length - 1, i + (next ? 1 : 0))]);
    }
  }
  // the sun, high up
  for (let y = -10; y <= 10; y++)
    for (let x = -10; x <= 10; x++) {
      const d = Math.hypot(x, y);
      if (d <= 10) dot(g, 262 + x, 24 + y, d < 7 ? '#fffbe0' : '#fff07a');
    }
  return c;
}

function paintCloud(seed: number, w: number): HTMLCanvasElement {
  const h = Math.round(w * 0.35);
  const [c, g] = canvas(w, h);
  const r = seeded(seed);
  const blobs = Array.from({ length: 6 }, () => ({ x: w * (0.15 + r() * 0.7), y: h * (0.5 + r() * 0.2), rx: w * (0.12 + r() * 0.12), ry: h * (0.25 + r() * 0.2) }));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let best = 0;
      for (const b of blobs) best = Math.max(best, 1 - Math.hypot((x - b.x) / b.rx, (y - b.y) / b.ry));
      if (best > 0) dot(g, x, y, y < h * 0.45 ? '#ffffff' : best > 0.4 ? '#e8eef8' : '#c8d4e8');
    }
  return c;
}

function paintWaves(h: number, base: string, light: string, dash: string, seed: number): HTMLCanvasElement {
  const w = 128;
  const [c, g] = canvas(w, h);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const r = seeded(seed);
  for (let y = 1; y < h; y += 3)
    for (let x = 0; x < w; x += 8) {
      if (r() < 0.45) continue;
      g.fillStyle = r() < 0.3 ? dash : light;
      g.fillRect((x + Math.floor(r() * 6)) % w, y, 2 + Math.floor(r() * 5), 1);
    }
  return c;
}

/** An island on the horizon, hazy blue with distance. */
function paintHorizonIsland(look: Port['look']): HTMLCanvasElement {
  const w = 140;
  const h = 40;
  const [c, g] = canvas(w, h);
  if (look === 'woods') {
    // a dark hump crowded with pines
    for (let x = 0; x < w; x++) {
      const hgt = Math.max(0, 16 + 6 * Math.sin(x * 0.05) - (x < 18 ? (18 - x) * 0.9 : 0) - (x > 122 ? (x - 122) * 0.9 : 0));
      g.fillStyle = '#2c4a5a';
      g.fillRect(x, h - Math.round(hgt), 1, Math.round(hgt));
    }
    const r = seeded(13);
    for (let k = 0; k < 26; k++) {
      const px = 14 + Math.floor(r() * 112);
      const top = h - 16 - 6 * Math.sin(px * 0.05) - 4 - Math.floor(r() * 8);
      for (let y = 0; y < 12; y++) {
        const hw = Math.floor(y / 2.4);
        g.fillStyle = y % 4 === 3 ? '#20384a' : '#2c4a5a';
        g.fillRect(px - hw, top + y, hw * 2 + 1, 1);
      }
    }
  } else {
    // a sandy island with palms
    for (let x = 0; x < w; x++) {
      const hgt = Math.max(0, 7 + 5 * Math.sin(x * 0.04 + 0.5) + 3 * Math.sin(x * 0.13) - (x < 20 ? (20 - x) * 0.6 : 0) - (x > 120 ? (x - 120) * 0.6 : 0));
      g.fillStyle = '#7a8aa4';
      g.fillRect(x, h - Math.round(hgt), 1, Math.round(hgt));
      if (hgt > 2) {
        g.fillStyle = '#b4b0a8';
        g.fillRect(x, h - 2, 1, 2);
      }
    }
    for (const [px, top] of [
      [40, 12],
      [52, 15],
      [90, 13],
    ]) {
      g.fillStyle = '#5a6a84';
      for (let y = 0; y < 14; y++) g.fillRect(px + Math.round(y * 0.12), top + 4 + y, 1, 1);
      for (const dir of [-1, 1])
        for (let k = 1; k <= 6; k++) {
          g.fillRect(px + dir * k, top + 3 + Math.round(k * k * 0.12), 1, 1);
          g.fillRect(px + dir * Math.round(k * 0.6), top + 2 - (k < 3 ? 1 : 0) + Math.round(k * k * 0.2), 1, 1);
        }
    }
  }
  return c;
}

interface Spray {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
}

/**
 * The sea chart (pick where to sail, with the arrow keys or the mouse) and
 * the voyage itself: the ship sailing across open water until the new island
 * rises over the horizon.
 */
export class Voyage {
  private chart: HTMLCanvasElement | null = null;
  private sky: HTMLCanvasElement | null = null;
  private clouds: HTMLCanvasElement[] = [];
  private waves: HTMLCanvasElement[] = [];
  private isles = new Map<Port['look'], HTMLCanvasElement>();
  /** The port the ship is at now, and the one chosen on the chart. */
  private here = 0;
  private pick = 0;
  private t = 0;
  /** The voyage: from, to, and seconds into it. */
  private from = 0;
  private to = 0;
  private sailT = 0;
  private sprays: Spray[] = [];
  private waveSound = 0;
  /** Set while the mouse is over a port, so the game can show a pointing cursor. */
  hover = false;

  /** Pictures are painted the first time the chart is opened. */
  private paint() {
    if (this.chart) return;
    this.chart = paintChart();
    this.sky = paintSky();
    this.clouds = [paintCloud(3, 70), paintCloud(11, 46), paintCloud(23, 90), paintCloud(31, 56)];
    this.waves = [
      paintWaves(10, '#3b8ad6', '#72bde8', '#c4ecfa', 1),
      paintWaves(16, '#2662b4', '#3b8ad6', '#72bde8', 2),
      paintWaves(24, '#1b3f82', '#2662b4', '#72bde8', 3),
      paintWaves(34, '#12224e', '#1b3f82', '#3b8ad6', 4),
    ];
    for (const p of PORTS) this.isles.set(p.look, paintHorizonIsland(p.look));
  }

  openChart(shipAt: string) {
    this.paint();
    this.here = Math.max(0, PORTS.findIndex((p) => p.map === shipAt));
    // start on the other island, since that is the only place worth sailing to
    this.pick = PORTS.findIndex((_, i) => i !== this.here);
    this.t = 0;
  }

  private portAt(x: number, y: number): number {
    return PORTS.findIndex((p) => Math.hypot(x - p.x, (y - p.y) * 1.3) < 30);
  }

  updateChart(input: Input, pointer: Pointer, dt: number): ChartResult {
    this.t += dt;
    const n = PORTS.length;
    const before = this.pick;
    if (input.pressed('right') || input.pressed('down')) this.pick = (this.pick + 1) % n;
    if (input.pressed('left') || input.pressed('up')) this.pick = (this.pick + n - 1) % n;
    const over = this.portAt(pointer.x - stageX(), pointer.y - stageY());
    this.hover = over >= 0;
    if (over >= 0) this.pick = over;
    if (this.pick !== before) sfx.text();
    if (input.pressed('cancel') || input.pressed('inventory') || input.pressed('map')) return 'close';
    const go = input.pressed('interact') || input.pressed('attack') || (pointer.click && over >= 0);
    if (go && this.pick !== this.here) return { sail: PORTS[this.pick] };
    return null;
  }

  startSail(from: string, to: Port) {
    this.from = Math.max(0, PORTS.findIndex((p) => p.map === from));
    this.to = PORTS.indexOf(to);
    this.sailT = 0;
    this.sprays = [];
    this.waveSound = 1;
    this.hover = false;
    sfx.sail();
  }

  /** Returns true once the voyage is over (the screen has faded to black). */
  updateSail(input: Input, dt: number): boolean {
    this.sailT += dt;
    // a key skips ahead to the arrival
    if (this.sailT > 1 && this.sailT < SAIL_TIME - 0.7 && (input.pressed('interact') || input.pressed('cancel') || input.pressed('attack'))) this.sailT = SAIL_TIME - 0.7;
    this.waveSound -= dt;
    if (this.waveSound <= 0) {
      sfx.waves();
      this.waveSound = 1.8;
    }
    // spray off the bow
    for (const s of this.sprays) {
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 160 * dt;
    }
    this.sprays = this.sprays.filter((s) => s.t < 0.6);
    if (Math.random() < dt * 22) this.sprays.push({ x: 0, y: 0, vx: -20 - Math.random() * 40, vy: -30 - Math.random() * 40, t: 0 });
    return this.sailT >= SAIL_TIME;
  }

  // ------------------------------------------------------------ drawing
  drawChart(ctx: CanvasRenderingContext2D) {
    const t = this.t;
    ctx.fillStyle = TABLE;
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.save();
    ctx.translate(stageX(), stageY());
    ctx.drawImage(this.chart!, 0, 0);
    const here = PORTS[this.here];
    const pick = PORTS[this.pick];
    // names under the islands
    for (const p of PORTS) {
      const w = textWidth(p.name);
      drawText(ctx, p.name, Math.round(p.x - w / 2), p.y + 22, p === pick ? '#b82e34' : INK);
    }
    // the route, a dotted line that marches towards the destination
    if (pick !== here) {
      const mx = (here.x + pick.x) / 2;
      const my = (here.y + pick.y) / 2 - 26;
      const steps = 60;
      for (let i = 0; i <= steps; i++) {
        const k = i / steps;
        if ((i + Math.floor(t * 8)) % 3 !== 0) continue;
        const x = (1 - k) * (1 - k) * here.x + 2 * (1 - k) * k * mx + k * k * pick.x;
        const y = (1 - k) * (1 - k) * (here.y - 14) + 2 * (1 - k) * k * my + k * k * (pick.y - 14);
        dot(ctx, x, y, '#b82e34', 2);
      }
      // a big red X on the destination
      const xs = pick.x;
      const ys = pick.y - 14;
      for (let d = -3; d <= 3; d++) {
        dot(ctx, xs + d, ys + d, '#b82e34', 2);
        dot(ctx, xs + d, ys - d, '#b82e34', 2);
      }
    }
    // a dashed ring, slowly turning, round the chosen island
    const rad = 30 + Math.sin(t * 5) * 1.5;
    for (let a = 0; a < 64; a++) {
      if ((a + Math.floor(t * 10)) % 4 > 1) continue;
      const ang = (a / 64) * Math.PI * 2;
      dot(ctx, pick.x + Math.cos(ang) * rad, pick.y + Math.sin(ang) * rad * 0.75, '#b82e34');
    }
    // the ship, bobbing where she is moored
    ctx.drawImage(SHIP_GLYPH, Math.round(here.x - 30), Math.round(here.y + 8 + Math.sin(t * 3) * 1));
    // what's chosen, and how to choose
    panel(ctx, 8, 146, 304, 26, true);
    const line1 = pick === here ? `${pick.name}: you are here.` : `${pick.name}: ${pick.blurb}`;
    drawText(ctx, line1, 14, 150, '#fff4d0', '#2a1020');
    const line2 = hints.touch
      ? pick === here
        ? 'Tap another island. Back: put the chart away.'
        : 'Tap an island to set sail. Back: stay here.'
      : pick === here
        ? 'Choose another island. Esc: put the chart away.'
        : 'Arrows or click: choose. E or click: set sail!';
    drawText(ctx, line2, 14, 161, '#e8c890', '#2a1020');
    ctx.restore();
  }

  drawSail(ctx: CanvasRenderingContext2D, bank: SpriteBank) {
    const t = this.sailT;
    const k = Math.min(1, t / SAIL_TIME);
    // the sky and sea fill the whole view; the islands, ship and banner sit in the middle
    const W = view.w;
    const H = view.h;
    const ox = stageX();
    ctx.drawImage(this.sky!, 0, 0);
    // clouds blow past (the ship sails left, so the world drifts right)
    const rows: [number, number, number][] = [
      [0, 14, 6],
      [1, 32, 10],
      [2, 6, 4],
      [3, 50, 14],
    ];
    for (const [i, y, speed] of rows) {
      const img = this.clouds[i];
      const span = W + img.width;
      const x = ((t * speed + i * 97) % span) - img.width;
      ctx.drawImage(img, Math.round(x), y);
    }
    // the island we left slips away to the right, the new one rises on the left
    const left = this.isles.get(PORTS[this.from].look)!;
    const ahead = this.isles.get(PORTS[this.to].look)!;
    const lx = ox + 190 + k * 220;
    if (lx < W) ctx.drawImage(left, Math.round(lx), HORIZON - left.height + 2);
    const a = Math.max(0, (k - 0.35) / 0.65);
    if (a > 0) {
      const s = 0.55 + 0.6 * a;
      const aw = ahead.width * s;
      const ah = ahead.height * s;
      // it comes in from the edge of the view and ends up where it would on a 320-wide screen
      ctx.drawImage(ahead, Math.round(-aw + a * (aw + 30 + ox)), Math.round(HORIZON - ah + 2), Math.round(aw), Math.round(ah));
    }
    // the sea: bands scrolling right, nearer ones faster
    let y = HORIZON;
    this.waves.forEach((img, i) => {
      const off = Math.round((t * (8 + i * 16)) % img.width) - img.width;
      for (let x = off; x < W; x += img.width) ctx.drawImage(img, x, y);
      y += img.height;
    });
    if (y < H) {
      ctx.fillStyle = '#0c1838';
      ctx.fillRect(0, y, W, H - y);
    }
    // the Leaky Teapot II, under full sail
    const ship = bank.frame('ship', 0);
    const sx = ox + 172 - k * 24;
    const sy = 154 + Math.sin(t * 2.2) * 2.5;
    if (ship) {
      // her wake, trailing off behind the stern
      for (let i = 0; i < 14; i++) {
        const wx = sx + 34 + i * 9 + ((t * 40) % 9);
        const wy = sy - 4 + Math.sin(i * 1.3 + t * 3) * 2 + i * 0.4;
        ctx.globalAlpha = Math.max(0, 0.8 - i * 0.055);
        dot(ctx, wx, wy, '#c4ecfa', 1);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(wx), Math.round(wy), 4 + (i % 3), 1);
      }
      ctx.globalAlpha = 1;
      // drawn on whole pixels and never rotated, so the sprite moves as one piece
      ctx.drawImage(ship, Math.round(sx - ship.width / 2), Math.round(sy) - ship.height + 8);
      // spray thrown up by the bow
      for (const s of this.sprays) {
        ctx.globalAlpha = 1 - s.t / 0.6;
        dot(ctx, sx - 38 + s.x, sy - 6 + s.y, s.t < 0.2 ? '#ffffff' : '#c4ecfa', 2);
      }
      ctx.globalAlpha = 1;
      // the nearest waves in front of the hull
      const front = this.waves[3];
      const off = Math.round((t * 70) % front.width) - front.width;
      ctx.globalAlpha = 0.85;
      for (let x = off; x < W; x += front.width) ctx.drawImage(front, x, 160, front.width, 20);
      ctx.globalAlpha = 1;
    }
    // gulls follow the ship
    for (let g = 0; g < 3; g++) {
      const gx = sx - 60 + g * 50 + Math.sin(t * 0.8 + g * 2) * 20;
      const gy = 52 + g * 9 + Math.sin(t * 1.5 + g) * 5;
      ctx.drawImage(GULL_FRAMES[[0, 1, 2, 1][Math.floor(t * 7 + g * 2) % 4]], Math.round(gx), Math.round(gy));
    }

    // where we are going, and how far along
    const title = `Sailing to ${PORTS[this.to].name}...`;
    panel(ctx, ox + 70, 6, 180, 26, true);
    drawText(ctx, title, Math.round((W - textWidth(title)) / 2), 10, '#fff4d0', '#2a1020');
    for (let x = 84; x <= 236; x += 4) dot(ctx, ox + x, 25, '#c49a64');
    dot(ctx, ox + 236 - 1, 23, '#e45a3e', 3);
    ctx.drawImage(SHIP_GLYPH, Math.round(ox + 84 + k * 140 - 6), 18);

    // fade in at the start, out at the end
    const fade = t < 0.4 ? 1 - t / 0.4 : t > SAIL_TIME - 0.7 ? Math.min(1, (t - (SAIL_TIME - 0.7)) / 0.6) : 0;
    if (fade > 0) {
      ctx.fillStyle = `rgba(0,0,0,${fade})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
}
