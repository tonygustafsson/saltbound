import { drawText, textWidth } from '../shared/font.ts';
import type { SpriteBank } from '../shared/sprites.ts';
import { sfx } from './audio.ts';
import { GULL_FRAMES, seeded } from './fx/art.ts';
import type { Input } from './input.ts';
import type { Pointer } from './voyage.ts';
import { MAX_W, stageX, stageY, view } from './view.ts';

/** The sky is painted once, as wide as the view can get. */
const SKY_W = MAX_W;
const HORIZON = 104;
/** The menu (shown when there is a saved game), over the open water right of the ship: its centre, first line, and the gap between lines. */
const MENU_X = 226;
const MENU_Y = 148;
const MENU_STEP = 11;
const MAIN_MENU = ['Continue', 'New game'];
const CONFIRM_MENU = ['Keep my game', 'Start over'];

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** A sunset sky in hard bands, dithered where they meet. */
function paintSky(): HTMLCanvasElement {
  const [c, g] = canvas(SKY_W, HORIZON);
  const bands = ['#1c1a48', '#2c2460', '#4a2c74', '#743a80', '#a44a78', '#d0606a', '#ee8a62', '#f8b46a', '#ffd88a'];
  const bh = HORIZON / bands.length;
  for (let y = 0; y < HORIZON; y++) {
    const f = y / bh;
    const i = Math.floor(f);
    for (let x = 0; x < SKY_W; x++) {
      // checkerboard dither in the last third of each band
      const next = f - i > 0.66 && (x + y) % 2 === 0;
      g.fillStyle = bands[Math.min(bands.length - 1, i + (next ? 1 : 0))];
      g.fillRect(x, y, 1, 1);
    }
  }
  // stars in the dark top
  const r = seeded(7);
  for (let k = 0; k < 60; k++) {
    g.fillStyle = r() < 0.3 ? '#ffffff' : '#a8a0d8';
    g.fillRect(Math.floor(r() * SKY_W), Math.floor(r() * HORIZON * 0.35), 1, 1);
  }
  return c;
}

/** The setting sun, with the classic stripes cut out of its lower half. */
function paintSun(): HTMLCanvasElement {
  const R = 26;
  const [c, g] = canvas(R * 2, R * 2);
  for (let y = 0; y < R * 2; y++) {
    if (y > R && (y - R) % 6 < Math.min(4, 1 + (y - R) / 6)) continue;
    for (let x = 0; x < R * 2; x++) {
      if (Math.hypot(x + 0.5 - R, y + 0.5 - R) > R) continue;
      g.fillStyle = y < R * 0.6 ? '#fff4b0' : y < R * 1.2 ? '#ffd070' : '#ff9a58';
      g.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

/** A soft pink cloud made of overlapping pixel blobs. */
function paintCloud(seed: number, w: number): HTMLCanvasElement {
  const h = Math.round(w * 0.35);
  const [c, g] = canvas(w, h);
  const r = seeded(seed);
  const blobs = Array.from({ length: 6 }, () => ({ x: w * (0.15 + r() * 0.7), y: h * (0.5 + r() * 0.2), rx: w * (0.12 + r() * 0.12), ry: h * (0.25 + r() * 0.2) }));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let best = 0;
      for (const b of blobs) best = Math.max(best, 1 - Math.hypot((x - b.x) / b.rx, (y - b.y) / b.ry));
      if (best <= 0) continue;
      g.fillStyle = y < h * 0.45 ? '#ffd0c0' : best > 0.4 ? '#f0a0a8' : '#c87898';
      g.fillRect(x, y, 1, 1);
    }
  return c;
}

/** A dark distant island with a couple of palms, for the horizon. */
function paintIsland(): HTMLCanvasElement {
  const [c, g] = canvas(150, 30);
  g.fillStyle = '#3a2050';
  for (let x = 0; x < 150; x++) {
    const hgt = Math.max(0, 12 + 9 * Math.sin(x * 0.035) + 4 * Math.sin(x * 0.11 + 1) - (x < 20 ? (20 - x) * 0.8 : 0) - (x > 130 ? (x - 130) * 1.2 : 0));
    g.fillRect(x, 30 - Math.round(hgt), 1, Math.round(hgt));
  }
  for (const [px, top] of [
    [52, 2],
    [62, 5],
    [96, 8],
  ]) {
    // a slightly leaning trunk and drooping fronds
    for (let y = 0; y < 16; y++) g.fillRect(px + Math.round(y * 0.12), top + 4 + y, 1, 1);
    for (const dir of [-1, 1])
      for (let k = 1; k <= 6; k++) {
        g.fillRect(px + dir * k, top + 3 + Math.round(k * k * 0.12), 1, 1);
        g.fillRect(px + dir * Math.round(k * 0.6), top + 2 - (k < 3 ? 1 : 0) + Math.round(k * k * 0.2), 1, 1);
      }
    g.fillRect(px - 1, top + 2, 3, 2);
  }
  return c;
}

/** A strip of sea that tiles sideways: a base colour and broken highlight dashes. */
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

/** The big logo: the pixel font scaled up, with a dark outline and a gold-to-cream sheen. */
function paintLogo(text: string): HTMLCanvasElement {
  const tw = textWidth(text);
  // the letters, gold with a pale top and an orange bottom
  const [letters, l] = canvas(tw + 2, 10);
  drawText(l, text, 1, 1, '#ffd050');
  l.globalCompositeOperation = 'source-atop';
  l.fillStyle = '#fff4c0';
  l.fillRect(0, 0, tw + 2, 3);
  l.fillStyle = '#e07a20';
  l.fillRect(0, 6, tw + 2, 4);
  // a dark outline all round, then the letters on top
  const [small, s] = canvas(tw + 2, 10);
  for (const [dx, dy] of [
    [0, 1],
    [2, 1],
    [1, 0],
    [1, 2],
    [2, 2],
  ])
    drawText(s, text, dx, dy, '#2a1020');
  s.drawImage(letters, 0, 0);
  return small;
}

/**
 * The title screen: the Leaky Teapot II bobbing at sea at sunset, with
 * parallax clouds and waves, gulls, and the logo. Press any key to start.
 */
export class Title {
  t = 0;
  /** Counts up once a key is pressed, while the screen fades out. */
  leaving = -1;
  private sky = paintSky();
  private sun = paintSun();
  private clouds = [paintCloud(3, 70), paintCloud(11, 46), paintCloud(23, 90), paintCloud(31, 56)];
  private island = paintIsland();
  private waves = [
    paintWaves(10, '#5a3a78', '#c87898', '#ffd0a0', 1),
    paintWaves(16, '#3a3a80', '#7a6ab0', '#f0a0a8', 2),
    paintWaves(22, '#24306e', '#4a5aa8', '#a090d0', 3),
    paintWaves(30, '#182458', '#2e4090', '#6a7cc8', 4),
  ];
  private logo = paintLogo('SALTBOUND');
  /** A few stars for the extra sky above the scene on tall screens. */
  private topStars = (() => {
    const r = seeded(17);
    return Array.from({ length: 30 }, () => [Math.floor(r() * MAX_W), Math.floor(r() * 50)]);
  })();
  /** The menu lines, or null for plain "Press any key" (no saved game). */
  private options: string[] | null = null;
  /** The highlighted menu line. */
  choice = 0;
  /** Asking "are you sure?" before a new game wipes the saved one. */
  private confirming = false;

  /** Shows Continue / New game when there is a saved game. */
  setSaved(has: boolean) {
    this.options = has ? MAIN_MENU : null;
    this.choice = 0;
    this.confirming = false;
  }

  /**
   * Reads keys and taps for the title screen. Returns what the player chose,
   * once they have: carry on with the saved game, or start a new one.
   */
  choose(input: Input, pointer: Pointer): 'continue' | 'new' | null {
    if (this.leaving >= 0) return null;
    if (!this.options) {
      pointer.click = false;
      return input.anyPressed() ? 'new' : null;
    }
    const n = this.options.length;
    if (input.pressed('up') || input.pressed('down')) {
      this.choice = (this.choice + (input.pressed('up') ? n - 1 : 1)) % n;
      sfx.text();
    }
    let go = input.pressed('interact') || input.pressed('attack');
    if (pointer.click) {
      pointer.click = false;
      // (the scene sits lower on tall screens: see draw)
      const line = Math.floor((pointer.y - Math.max(0, stageY()) - MENU_Y + 2) / MENU_STEP);
      if (line >= 0 && line < n && pointer.x > stageX() + MENU_X - 80) {
        this.choice = line;
        go = true;
      }
    }
    if (!go) return null;
    if (this.confirming) {
      if (this.choice === 1) return 'new';
      this.setSaved(true);
      sfx.text();
      return null;
    }
    if (this.choice === 0) return 'continue';
    this.confirming = true;
    this.options = CONFIRM_MENU;
    this.choice = 0;
    sfx.text();
    return null;
  }

  update(dt: number) {
    this.t += dt;
    if (this.leaving >= 0) this.leaving += dt;
  }

  get done() {
    return this.leaving >= 0.6;
  }

  draw(ctx: CanvasRenderingContext2D, bank: SpriteBank) {
    const t = this.t;
    // the sky, clouds and sea fill the whole view; the sun, island, ship and words sit in the middle
    const W = view.w;
    const ox = stageX();
    // on a tall screen the scene moves down to the middle, with more night sky above it
    const oy = Math.max(0, stageY());
    const H = view.h - oy;
    ctx.fillStyle = '#1c1a48';
    ctx.fillRect(0, 0, W, oy);
    for (const [sx, sy] of this.topStars) if (sy < oy) {
      ctx.fillStyle = '#a8a0d8';
      ctx.fillRect(sx % W, sy, 1, 1);
    }
    ctx.save();
    ctx.translate(0, oy);
    ctx.drawImage(this.sky, 0, 0);
    ctx.drawImage(this.sun, ox + 214, HORIZON - 34);
    // clouds drift at different speeds (nearer ones faster)
    const cloudRows: [number, number, number][] = [
      [0, 18, 3],
      [1, 34, 5],
      [2, 8, 2],
      [3, 52, 7],
    ];
    for (const [i, y, speed] of cloudRows) {
      const img = this.clouds[i];
      const span = W + img.width;
      const x = W - (((t * speed + i * 97) % span) + span) % span;
      ctx.drawImage(img, Math.round(x), y);
    }
    ctx.drawImage(this.island, ox + Math.round(20 - ((t * 0.8) % 40)), HORIZON - 30);

    // the sea: four bands, each scrolling at its own speed
    let y = HORIZON;
    this.waves.forEach((img, i) => {
      const off = -Math.round((t * (4 + i * 7)) % img.width);
      for (let x = off; x < W; x += img.width) ctx.drawImage(img, x, y);
      y += img.height;
      if (i === 1) {
        // a shimmering path of sunlight on the water, under the sun
        ctx.fillStyle = '#ffd890';
        for (let k = 0; k < 9; k++) {
          const wy = HORIZON + 2 + k * 3;
          const ww = 4 + k * 2 + Math.round(Math.sin(t * 3 + k) * 3);
          ctx.fillRect(ox + 240 - ww / 2 + Math.round(Math.sin(t * 2 + k * 1.7) * 2), wy, ww, 1);
        }
      }
    });
    if (y < H) {
      ctx.fillStyle = '#121a44';
      ctx.fillRect(0, y, W, H - y);
    }

    // the Leaky Teapot II, bobbing. Kept on whole pixels and never rotated:
    // rotating pixel art at native resolution makes rows snap one at a time.
    const ship = bank.frame('ship', 0);
    if (ship) {
      const bob = Math.round(Math.sin(t * 1.6) * 2.5);
      ctx.drawImage(ship, ox + Math.round(92 - ship.width / 2), 150 + bob - ship.height + 8);
      // the waves in front of her hull
      const front = this.waves[3];
      const off = -Math.round((t * 30) % front.width);
      ctx.globalAlpha = 0.85;
      for (let x = off; x < W; x += front.width) ctx.drawImage(front, x, 152, front.width, 12);
      ctx.globalAlpha = 1;
    }

    // three gulls wheeling
    for (let k = 0; k < 3; k++) {
      const gx = ((t * (18 + k * 6) + k * 120) % 380) - 30;
      const gy = 46 + k * 14 + Math.sin(t * 1.5 + k) * 5;
      const f = [0, 1, 2, 1][Math.floor(t * 7 + k * 2) % 4];
      ctx.drawImage(GULL_FRAMES[f], ox + Math.round(gx), Math.round(gy));
    }

    // logo, gently bobbing
    const lw = this.logo.width * 3;
    const ly = 16 + Math.round(Math.sin(t * 2) * 1.5);
    ctx.drawImage(this.logo, Math.round((W - lw) / 2), ly, lw, this.logo.height * 3);
    const sub = 'A tiny pirate adventure on Biscuit Island';
    drawText(ctx, sub, Math.round((W - textWidth(sub)) / 2), ly + 34, '#ffe8c8', '#2a1020');
    if (this.options && this.leaving < 0) {
      if (this.confirming)
        ['Start over?', 'Your saved game will be lost.'].forEach((ask, i) =>
          drawText(ctx, ask, ox + Math.round(MENU_X - textWidth(ask) / 2), MENU_Y - 26 + i * 11, '#ffe8c8', '#2a1020'),
        );
      this.options.forEach((line, i) => {
        const on = i === this.choice;
        const x = ox + Math.round(MENU_X - textWidth(line) / 2);
        const y = MENU_Y + i * MENU_STEP;
        drawText(ctx, line, x, y, on ? '#ffd050' : '#c8c0e0', '#0b0b18');
        if (on && Math.floor(t * 3) % 2 === 0) drawText(ctx, '>', x - 9, y, '#ffd050', '#0b0b18');
      });
    } else if (Math.floor(t * 2) % 2 === 0 && this.leaving < 0) {
      const press = 'Press any key';
      drawText(ctx, press, Math.round((W - textWidth(press)) / 2), 166, '#ffffff', '#0b0b18');
    }

    ctx.restore();
    if (this.leaving >= 0) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, this.leaving / 0.6)})`;
      ctx.fillRect(0, 0, W, view.h);
    }
  }
}
