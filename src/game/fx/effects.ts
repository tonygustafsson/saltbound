import type { MapData } from '../../shared/types.ts';
import { TILE } from '../../shared/types.ts';
import { Crab, type Enemy } from '../actors.ts';
import { sfx } from '../audio.ts';
import type { Game } from '../game.ts';
import { BUTTERFLY, cloudShadowTexture, FISH, GULL_FRAMES, PUFFS, RINGS, scorch } from './art.ts';
import { Env, Lighting, type Light } from './env.ts';
import { FX, timed } from './settings.ts';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A fixed pseudo-random number in [0, 1) for a tile and a time slot. */
function hash(x: number, y: number, z = 0) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Shore bits: which sides of a sea tile touch land. */
const N = 1;
const S = 2;
const W = 4;
const E = 8;

/** Where, inside each kind of building's picture, its chimney and its lit windows are (pixels). */
const BUILDINGS: Record<string, { chimney: [number, number]; windows: [number, number, Light['kind'], number][] }> = {
  house: { chimney: [60, 0], windows: [[20, 61, 'warm', 20], [60, 61, 'warm', 20]] },
  tavern: { chimney: [62, 1], windows: [[51, 57, 'fire', 28]] },
  shop: { chimney: [16, 0], windows: [[20, 62, 'warm', 22], [60, 62, 'warm', 22]] },
};

interface Building {
  kind: string;
  x: number;
  y: number;
}
interface Print {
  x: number;
  y: number;
  t: number;
  wide: boolean;
  big: boolean;
}
interface Puff {
  x: number;
  y: number;
  t: number;
  life: number;
  vx: number;
}
interface Gull {
  x: number;
  y: number;
  vx: number;
  seed: number;
}
interface Jump {
  x: number;
  y: number;
  dir: number;
  t: number;
}
interface Ring {
  x: number;
  y: number;
  t: number;
  life: number;
  r: number;
}
interface Fly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
  phase: number;
}
interface Butterfly {
  x: number;
  y: number;
  t: number;
  vx: number;
  kind: number;
}
interface Drop {
  x: number;
  y: number;
  vy: number;
  stop: number;
  len: number;
}

/**
 * All the graphical extras. Game calls the draw* hooks at the right moments in
 * its own drawing, and each extra checks its own switch in FX.
 */
export class Effects {
  env = new Env();
  /** The benchmark forces the busiest case: night, a storm and plenty of wildlife. */
  force = { night: false, storm: false, life: false };
  private lighting: Lighting;
  private shadowTex: HTMLCanvasElement | null = null;
  private scorchArt = [1, 2, 3, 4].map(scorch);

  private map: MapData | null = null;
  private outdoor = false;
  private shore = new Uint8Array(0);
  private seaId = 0;
  private sand = new Uint8Array(0);
  private jungle = new Uint8Array(0);
  private tallId = 0;
  private fernId = 0;
  private grassId = 0;
  private buildings: Building[] = [];

  private prints: Print[] = [];
  private lastStep = { x: NaN, y: NaN, side: 1 };
  private crabSteps = new WeakMap<Enemy, { x: number; y: number }>();
  private scorches: { x: number; y: number; t: number; art: number }[] = [];
  private bends = new Map<number, { o: number; v: number; touched: boolean }>();
  private grassTile = -1;

  private gulls: Gull[] = [];
  private gullT = 2;
  private jumps: Jump[] = [];
  private fishT = 1;
  private rings: Ring[] = [];
  private flies: Fly[] = [];
  private puffs: Puff[] = [];
  private smokeT = 0;
  private butterflies: Butterfly[] = [];
  private drops: Drop[] = [];
  private shocks: { x: number; y: number; t: number }[] = [];
  private flashT = 0;
  private boomLights: { x: number; y: number; t: number }[] = [];

  constructor(
    private viewW: number,
    private viewH: number,
  ) {
    this.lighting = new Lighting(viewW, viewH);
  }

  /** Follows the view when the window changes size. */
  resize(w: number, h: number) {
    this.viewW = w;
    this.viewH = h;
    this.lighting.resize(w, h);
  }

  // ------------------------------------------------------------ map setup
  /** Works out what each new map needs: its shoreline, buildings and which tiles are sand. */
  enter(g: Game, map: MapData) {
    this.map = map;
    this.outdoor = !!map.fog;
    const tiles = g.tiles;
    const n = tiles.data.tiles.length;
    this.sand = new Uint8Array(n);
    this.jungle = new Uint8Array(n);
    tiles.data.tiles.forEach((t, i) => {
      if (!t) return;
      if (t.name.startsWith('sand') || t.name === 'xmark' || t.name === 'ladder_hole') this.sand[i] = 1;
      if (tiles.group(i) === 'jungle') this.jungle[i] = 1;
    });
    this.seaId = tiles.id('sea');
    this.tallId = tiles.id('tall_grass');
    this.fernId = tiles.id('fern');
    this.grassId = tiles.id('grass0');

    const { width: w, height: h, ground } = map;
    this.shore = new Uint8Array(w * h);
    const land = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && tiles.group(ground[y * w + x]) !== 'sea';
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (ground[y * w + x] !== this.seaId) continue;
        this.shore[y * w + x] = 16 | (land(x, y - 1) ? N : 0) | (land(x, y + 1) ? S : 0) | (land(x - 1, y) ? W : 0) | (land(x + 1, y) ? E : 0);
      }

    this.buildings = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const name = tiles.def(ground[y * w + x])?.name;
        const kind = name?.match(/^(house|tavern|shop)_0_1$/)?.[1];
        if (kind) this.buildings.push({ kind, x: x * TILE, y: (y - 1) * TILE });
      }

    this.prints = [];
    this.scorches = [];
    this.bends.clear();
    this.gulls = [];
    this.jumps = [];
    this.rings = [];
    this.flies = [];
    this.puffs = [];
    this.butterflies = [];
    this.shocks = [];
    this.boomLights = [];
    this.flashT = 0;
    this.lastStep = { x: NaN, y: NaN, side: 1 };
  }

  // ------------------------------------------------------------ events
  onExplode(x: number, y: number) {
    this.boomLights.push({ x, y, t: 0 });
    if (!FX.shockwave) return;
    this.shocks.push({ x, y, t: 0 });
    this.flashT = 0.14;
    this.scorches.push({ x, y: y + 8, t: 0, art: Math.floor(Math.random() * this.scorchArt.length) });
    if (this.scorches.length > 12) this.scorches.shift();
  }

  // ------------------------------------------------------------ update
  update(g: Game, dt: number) {
    const map = this.map;
    if (!map) return;
    const env = this.env;
    env.update(dt, this.outdoor, FX.dayNight, FX.weather);
    if (this.force.night && FX.dayNight) env.dayT = 0.9;
    if (this.force.storm && FX.weather) env.setWeather('storm', true);

    for (const s of this.shocks) s.t += dt;
    this.shocks = this.shocks.filter((s) => s.t < 0.4);
    for (const b of this.boomLights) b.t += dt;
    this.boomLights = this.boomLights.filter((b) => b.t < 0.5);
    if (this.flashT > 0) this.flashT -= dt;
    for (const s of this.scorches) s.t += dt;
    this.scorches = this.scorches.filter((s) => s.t < 14);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.life);

    if (FX.footprints) timed('footprints', () => this.updatePrints(g, dt));
    else this.prints.length = 0;
    if (FX.grass) timed('grass', () => this.updateGrass(g, dt));
    if (FX.weather && this.outdoor) timed('weather', () => this.updateRain(g, dt));
    else this.drops.length = 0;
    if (FX.ambient) timed('ambient', () => this.updateLife(g, dt));
    else {
      this.gulls.length = 0;
      this.jumps.length = 0;
      this.flies.length = 0;
      this.puffs.length = 0;
      this.butterflies.length = 0;
    }
  }

  private feetTile(g: Game, x: number, y: number) {
    const map = this.map!;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor((y - 2) / TILE);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return -1;
    return ty * map.width + tx;
  }

  private updatePrints(g: Game, dt: number) {
    // rain washes them away faster
    const wash = 1 + this.env.rain * 4;
    for (const p of this.prints) p.t += dt * wash;
    if (this.prints.length && this.prints[0].t > 9) this.prints = this.prints.filter((p) => p.t < 9);
    const ground = this.map!.ground;
    const step = (x: number, y: number, last: { x: number; y: number }, gap: number, big: boolean, side: number) => {
      const dx = x - last.x;
      const dy = y - last.y;
      const d = Math.hypot(dx, dy);
      if (!(d >= gap)) {
        if (Number.isNaN(d)) {
          last.x = x;
          last.y = y;
        }
        return false;
      }
      last.x = x;
      last.y = y;
      if (d > 40) return false; // a jump (door, respawn), not a step
      const i = this.feetTile(g, x, y);
      if (i < 0 || !this.sand[ground[i]]) return false;
      const px = (-dy / d) * side * 2;
      const py = (dx / d) * side * 1.5;
      this.prints.push({ x: x + px, y: y - 1 + py, t: 0, wide: Math.abs(dx) > Math.abs(dy), big });
      if (this.prints.length > 400) this.prints.shift();
      return true;
    };
    const p = g.player;
    if (step(p.x, p.y, this.lastStep, 6, true, this.lastStep.side)) this.lastStep.side = -this.lastStep.side;
    for (const e of g.enemies) {
      // only crabs near the screen: prints nobody will see would crowd out Wren's
      if (!(e instanceof Crab) || Math.abs(e.x - g.camX - this.viewW / 2) > this.viewW || Math.abs(e.y - g.camY - this.viewH / 2) > this.viewH) continue;
      let last = this.crabSteps.get(e);
      if (!last) this.crabSteps.set(e, (last = { x: e.x, y: e.y }));
      step(e.x, e.y, last, 4, false, Math.random() < 0.5 ? -1 : 1);
    }
  }

  private updateGrass(g: Game, dt: number) {
    const map = this.map!;
    for (const b of this.bends.values()) b.touched = false;
    const push = (x: number, y: number) => {
      const i = this.feetTile(g, x, y);
      if (i < 0 || map.ground[i] !== this.tallId) return i;
      let b = this.bends.get(i);
      if (!b) this.bends.set(i, (b = { o: 0, v: 0, touched: false }));
      const cx = (i % map.width) * TILE + TILE / 2;
      const target = Math.max(-4, Math.min(4, ((cx - x) / 8) * 4 || 3));
      b.o += (target - b.o) * Math.min(1, dt * 18);
      b.v = 0;
      b.touched = true;
      return i;
    };
    const p = g.player;
    const here = push(p.x, p.y);
    if (here !== this.grassTile) {
      this.grassTile = here;
      if (here >= 0 && map.ground[here] === this.tallId && FX.ambient && Math.random() < 0.15) this.spawnButterfly(p.x, p.y - 8);
    }
    for (const e of g.enemies) if (!e.ghost) push(e.x, e.y);
    // springs back with a little wobble
    for (const [i, b] of this.bends) {
      if (b.touched) continue;
      b.v += (-160 * b.o - 9 * b.v) * dt;
      b.o += b.v * dt;
      if (Math.abs(b.o) < 0.05 && Math.abs(b.v) < 0.05) this.bends.delete(i);
    }
  }

  private updateRain(g: Game, dt: number) {
    const want = Math.round(170 * this.env.rain);
    while (this.drops.length < want) this.drops.push(this.newDrop(true));
    if (this.drops.length > want) this.drops.length = want;
    for (const d of this.drops) {
      d.y += d.vy * dt;
      d.x -= d.vy * 0.25 * dt;
      if (d.y >= d.stop) {
        if (Math.random() < 0.5) this.rings.push({ x: d.x + g.camX, y: d.y + g.camY, t: 0, life: 0.25, r: 1.5 });
        Object.assign(d, this.newDrop(false));
      }
    }
  }

  private newDrop(anywhere: boolean): Drop {
    const stop = rand(8, this.viewH);
    return { x: rand(0, this.viewW + 50), y: anywhere ? rand(-20, stop) : rand(-30, -5), vy: rand(260, 340), stop, len: rand(4, 7) };
  }

  private spawnButterfly(x: number, y: number) {
    this.butterflies.push({ x, y, t: 0, vx: rand(-14, 14), kind: Math.random() < 0.5 ? 0 : 1 });
  }

  private updateLife(g: Game, dt: number) {
    const map = this.map!;
    const cx = g.camX;
    const cy = g.camY;
    const sun = this.env.sun(FX.dayNight);
    const rain = this.env.rain;
    const all = this.force.life;

    // seagulls, by day, outdoors, when it isn't pouring
    if (this.outdoor && (all || (sun > 0.4 && rain < 0.4))) {
      this.gullT -= dt;
      if (this.gullT <= 0 && this.gulls.length < 3) {
        this.gullT = all ? rand(0.5, 1.5) : rand(3, 9);
        const right = Math.random() < 0.5;
        this.gulls.push({ x: right ? cx + this.viewW + 30 : cx - 30, y: cy + rand(20, this.viewH + 30), vx: (right ? -1 : 1) * rand(30, 46), seed: rand(0, 100) });
      }
    }
    for (const b of this.gulls) {
      b.x += b.vx * dt;
      b.y += Math.sin(g.time * 1.3 + b.seed) * 6 * dt;
    }
    this.gulls = this.gulls.filter((b) => b.x > cx - 80 && b.x < cx + this.viewW + 80);

    // fish leaping out of the open sea
    if (this.outdoor) {
      this.fishT -= dt;
      if (this.fishT <= 0) {
        this.fishT = all ? rand(0.3, 0.8) : rand(1.5, 4);
        for (let k = 0; k < 12; k++) {
          const tx = Math.floor((cx + rand(0, this.viewW)) / TILE);
          const ty = Math.floor((cy + rand(0, this.viewH)) / TILE);
          if (tx < 1 || ty < 1 || tx >= map.width - 1 || ty >= map.height - 1 || this.shore[ty * map.width + tx] !== 16) continue;
          const x = tx * TILE + 8;
          const y = ty * TILE + 10;
          const dir = Math.random() < 0.5 ? -1 : 1;
          this.jumps.push({ x, y, dir, t: 0 });
          this.rings.push({ x, y, t: 0, life: 0.5, r: 5 });
          break;
        }
      }
    }
    for (const j of this.jumps) {
      j.t += dt;
      if (j.t >= 0.9) {
        this.rings.push({ x: j.x + j.dir * 20, y: j.y, t: 0, life: 0.6, r: 6 });
        if (Math.abs(j.x - g.player.x) < 120 && Math.abs(j.y - g.player.y) < 80) sfx.splash();
      }
    }
    this.jumps = this.jumps.filter((j) => j.t < 0.9);

    // fireflies over the jungle at night
    const wantFlies = this.outdoor && (all || (sun < 0.35 && rain < 0.3)) ? 24 : 0;
    for (let k = 0; k < 4 && this.flies.length < wantFlies; k++) {
      const x = cx + rand(-20, this.viewW + 20);
      const y = cy + rand(-20, this.viewH + 20);
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height || !this.jungle[map.ground[ty * map.width + tx]]) continue;
      this.flies.push({ x, y, vx: 0, vy: 0, t: 0, life: rand(8, 18), phase: rand(0, 6) });
    }
    for (const f of this.flies) {
      f.t += dt;
      f.vx = Math.max(-9, Math.min(9, f.vx + rand(-40, 40) * dt));
      f.vy = Math.max(-9, Math.min(9, f.vy + rand(-40, 40) * dt));
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
    this.flies = this.flies.filter((f) => f.t < f.life && (wantFlies || f.t < 1) && f.x > cx - 60 && f.x < cx + this.viewW + 60 && f.y > cy - 60 && f.y < cy + this.viewH + 60);
    if (!wantFlies) this.flies.length = 0;

    // smoke from chimneys and a lit campfire
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.3;
      const emit = (x: number, y: number) => {
        if (x < cx - 40 || x > cx + this.viewW + 40 || y < cy - 20 || y > cy + this.viewH + 80) return;
        this.puffs.push({ x: x + rand(-1, 1), y, t: 0, life: rand(2.4, 3.4), vx: rand(-2, 2) });
      };
      for (const b of this.buildings) {
        const c = BUILDINGS[b.kind].chimney;
        emit(b.x + c[0], b.y + c[1]);
      }
      for (const s of g.signs) if (s.sprite(g) === 'campfire') emit(s.x, s.y - 12);
    }
    const wind = 5 + rain * 14;
    for (const p of this.puffs) {
      p.t += dt;
      p.x += (p.vx + wind * Math.min(1, p.t)) * dt;
      p.y -= 10 * dt;
    }
    this.puffs = this.puffs.filter((p) => p.t < p.life);

    for (const b of this.butterflies) {
      b.t += dt;
      b.x += (b.vx + Math.sin(b.t * 5) * 12) * dt;
      b.y -= (14 + Math.sin(b.t * 9) * 10) * dt;
    }
    this.butterflies = this.butterflies.filter((b) => b.t < 4);
  }

  // ------------------------------------------------------------ drawing
  /** Over the ground layer, under everything standing on it. */
  drawGround(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const map = this.map;
    if (!map) return;
    const x0 = Math.max(0, Math.floor(cx / TILE));
    const y0 = Math.max(0, Math.floor(cy / TILE));
    const x1 = Math.min(map.width - 1, Math.floor((cx + this.viewW) / TILE));
    const y1 = Math.min(map.height - 1, Math.floor((cy + this.viewH) / TILE));

    if (FX.shoreline && this.outdoor) timed('shoreline', () => this.drawShore(ctx, g, cx, cy, x0, y0, x1, y1));

    if (FX.footprints && this.prints.length) timed('footprints', () => {
      // Prints are kept oldest first, so their fade only ever goes one way along the list.
      // Fading in 5 steps lets one path per step draw them all, instead of one call each.
      ctx.fillStyle = '#6a3c1c';
      let level = -1;
      const flush = () => {
        if (level < 0) return;
        ctx.globalAlpha = (0.55 * (level + 1)) / 5;
        ctx.fill();
      };
      for (const p of this.prints) {
        const x = Math.round(p.x - cx);
        const y = Math.round(p.y - cy);
        if (x < -2 || y < -2 || x > this.viewW || y > this.viewH) continue;
        const l = Math.max(0, Math.min(4, Math.ceil(Math.min(1, (9 - p.t) / 4) * 5) - 1));
        if (l !== level) {
          flush();
          level = l;
          ctx.beginPath();
        }
        // a boot print: a little oval, longer the way she walked
        if (p.big) ctx.rect(x, y, p.wide ? 3 : 2, p.wide ? 2 : 3);
        else ctx.rect(x, y, 1, 1);
      }
      flush();
      ctx.globalAlpha = 1;
    });

    if (FX.shockwave && this.scorches.length)
      timed('shockwave', () => {
        for (const s of this.scorches) {
          const art = this.scorchArt[s.art];
          ctx.globalAlpha = Math.min(1, (14 - s.t) / 5);
          ctx.drawImage(art, Math.round(s.x - cx - art.width / 2), Math.round(s.y - cy - art.height / 2));
        }
        ctx.globalAlpha = 1;
      });

    if (FX.grass) timed('grass', () => this.drawGrass(ctx, g, cx, cy, x0, y0, x1, y1));

    // splashes lie on the water and the ground (rain drops and leaping fish make them)
    if (this.rings.length)
      timed('splashes', () => {
        for (const r of this.rings) {
          const k = r.t / r.life;
          const ring = RINGS[Math.max(1, Math.min(8, Math.round(r.r * (0.4 + k))))];
          ctx.globalAlpha = 0.8 * (1 - k);
          ctx.drawImage(ring, Math.round(r.x - cx - ring.width / 2), Math.round(r.y - cy - ring.height / 2));
        }
        ctx.globalAlpha = 1;
      });
  }

  private drawShore(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number, x0: number, y0: number, x1: number, y1: number) {
    const map = this.map!;
    const t = g.time;
    ctx.fillStyle = '#ffffff';
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const bits = this.shore[ty * map.width + tx];
        if (!bits) continue;
        const sx = tx * TILE - cx;
        const sy = ty * TILE - cy;
        if (bits === 16) {
          // open sea: now and then a glint of sun
          const slot = t * 1.1 + hash(tx, ty) * 9;
          if (hash(tx, ty, Math.floor(slot)) > 0.05) continue;
          const ph = slot % 1;
          const px = sx + 2 + Math.floor(hash(ty, tx, 3) * 12);
          const py = sy + 2 + Math.floor(hash(tx, ty, 5) * 12);
          ctx.globalAlpha = 0.9;
          ctx.fillRect(px, py, 1, 1);
          if (ph > 0.25 && ph < 0.75) {
            ctx.fillRect(px - 1, py, 3, 1);
            ctx.fillRect(px, py - 1, 1, 3);
          }
          continue;
        }
        // foam that washes in and out along the beach, in four short pieces per edge
        for (let k = 0; k < 4; k++) {
          const along = k * 4;
          const wave = Math.sin(t * 1.4 + (tx * 16 + along) * 0.09 + (ty * 16) * 0.05);
          const len = 3 + Math.round(hash(tx * 4 + k, ty) * 2);
          // a bright line riding in on the wave, and a fainter one further out
          for (const [extra, alpha] of [
            [0, 0.5 + 0.4 * (1 - (wave + 1) / 2)],
            [3, 0.3],
          ]) {
            const off = Math.round(4 + wave * 3) + extra;
            ctx.globalAlpha = alpha;
            if (bits & N) ctx.fillRect(sx + along, sy + off, len, 1);
            if (bits & S) ctx.fillRect(sx + along, sy + TILE - 1 - off, len, 1);
            if (bits & W) ctx.fillRect(sx + off, sy + along, 1, len);
            if (bits & E) ctx.fillRect(sx + TILE - 1 - off, sy + along, 1, len);
          }
        }
      }
    ctx.globalAlpha = 1;
  }

  private drawGrass(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number, x0: number, y0: number, x1: number, y1: number) {
    const map = this.map!;
    const tiles = g.tiles;
    const t = g.time;
    const strength = 0.6 + 1.9 * this.env.rain;
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const i = ty * map.width + tx;
        const id = map.ground[i];
        if (id !== this.tallId && id !== this.fernId) continue;
        const gust = Math.sin(t * 0.7 + tx * 0.13) * 0.5 + 0.5;
        const wind = Math.sin(t * 2.2 + tx * 0.55 + ty * 0.35) * strength * gust;
        const off = wind + (id === this.tallId ? (this.bends.get(i)?.o ?? 0) : 0);
        const top = Math.round(off);
        if (!top) continue;
        const def = tiles.def(id)!;
        const img = g.bank.frame(def.sprite, 0);
        if (!img) continue;
        const sx = tx * TILE - cx;
        const sy = ty * TILE - cy;
        tiles.draw(ctx, this.grassId, sx, sy, t);
        // the top bends most, the roots not at all
        for (let band = 0; band < 4; band++) {
          const o = Math.round(off * (1 - band / 3));
          ctx.drawImage(img, 0, band * 4, TILE, 4, sx + o, sy + band * 4, TILE, 4);
        }
      }
  }

  /** Over the tree tops: cloud shadows, smoke and birds. */
  drawSky(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const sun = this.env.sun(FX.dayNight);
    if (FX.cloudShadows && this.outdoor) timed('cloudShadows', () => this.drawCloudShadows(ctx, g, cx, cy, sun));
    if (FX.ambient) timed('ambient', () => this.drawLife(ctx, g, cx, cy));
  }

  private drawCloudShadows(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number, sun: number) {
    {
      const a = sun * (1 - 0.7 * this.env.rain);
      if (a > 0.02) {
        this.shadowTex ??= cloudShadowTexture();
        const size = this.shadowTex.width;
        const ox = -((((cx + g.time * 7) % size) + size) % size);
        const oy = -((((cy + g.time * 3) % size) + size) % size);
        ctx.globalAlpha = a;
        for (let y = Math.round(oy); y < this.viewH; y += size)
          for (let x = Math.round(ox); x < this.viewW; x += size) ctx.drawImage(this.shadowTex, x, y);
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawLife(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    for (const p of this.puffs) {
      const r = Math.min(6, 1 + Math.floor(p.t * 1.8));
      ctx.globalAlpha = 0.6 * (1 - p.t / p.life);
      ctx.drawImage(PUFFS[r], Math.round(p.x - cx - r), Math.round(p.y - cy - r));
    }
    for (const j of this.jumps) {
      const k = j.t / 0.9;
      const x = j.x + j.dir * 20 * k - cx;
      const y = j.y - Math.sin(Math.PI * k) * 14 - cy;
      const vx = j.dir * 20;
      const vy = -14 * Math.PI * Math.cos(Math.PI * k);
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      if (vx > 0) {
        ctx.rotate(Math.atan2(vy, vx));
        ctx.scale(-1, 1);
      } else ctx.rotate(Math.atan2(vy, vx) - Math.PI);
      ctx.drawImage(FISH, -3, -1);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    for (const b of this.butterflies) {
      ctx.globalAlpha = Math.min(1, 4 - b.t);
      ctx.drawImage(BUTTERFLY[b.kind][Math.floor(b.t * 10) % 2], Math.round(b.x - cx - 2), Math.round(b.y - cy - 1));
    }
    ctx.globalAlpha = 1;
    for (const b of this.gulls) {
      ctx.fillStyle = 'rgba(10,10,30,0.22)';
      ctx.fillRect(Math.round(b.x - cx - 2), Math.round(b.y - cy), 5, 2);
    }
    for (const b of this.gulls) {
      const f = [0, 1, 2, 1][Math.floor(g.time * 7 + b.seed) % 4];
      // glide now and then
      const frame = Math.sin(g.time * 0.8 + b.seed) > 0.6 ? 1 : f;
      const img = GULL_FRAMES[frame];
      if (b.vx > 0) ctx.drawImage(img, Math.round(b.x - cx - 4), Math.round(b.y - cy - 44));
      else {
        ctx.save();
        ctx.scale(-1, 1);
        ctx.drawImage(img, -Math.round(b.x - cx + 5), Math.round(b.y - cy - 44));
        ctx.restore();
      }
    }
  }

  /** Night and rain clouds: multiplies the picture by the light map. */
  drawLighting(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    if (!this.outdoor || (!FX.dayNight && !FX.weather)) return;
    const env = this.env;
    const ambient = env.ambient(FX.dayNight, FX.weather);
    if (ambient.every((v) => v >= 254)) return;
    const dark = 1 - Math.min(...ambient) / 255;
    const lights: Light[] = [];
    if (FX.dayNight) {
      const t = g.time;
      const flicker = (s: number) => 1 + Math.sin(t * 11 + s) * 0.04 + Math.sin(t * 23 + s * 2) * 0.03;
      const p = g.player;
      const lantern = g.count('lantern') > 0;
      lights.push({ x: p.x, y: p.y - 10, r: (lantern ? 70 : 30) * flicker(1), a: (lantern ? 1 : 0.6) * dark * 1.4, kind: 'warm' });
      for (const s of g.signs) if (s.sprite(g) === 'campfire') lights.push({ x: s.x, y: s.y - 6, r: 58 * flicker(s.x), a: dark * 1.5, kind: 'fire' });
      const night = 1 - env.sun(true);
      if (night > 0.05)
        for (const b of this.buildings)
          for (const [wx, wy, kind, r] of BUILDINGS[b.kind].windows)
            lights.push({ x: b.x + wx, y: b.y + wy, r: r * flicker(b.x + wx), a: night * 1.1, kind });
      for (const b of g.bombs) lights.push({ x: b.x, y: b.y - 14, r: 12, a: dark * (0.6 + 0.4 * Math.sin(t * 30)), kind: 'fire' });
      for (const f of this.flies) lights.push({ x: f.x, y: f.y, r: 6, a: 0.5 + 0.5 * Math.sin(t * 2.5 + f.phase), kind: 'green' });
    }
    for (const b of this.boomLights) lights.push({ x: b.x, y: b.y, r: 90 * (1 - b.t / 0.5), a: 1.2, kind: 'fire' });
    timed('lighting', () => this.lighting.draw(ctx, ambient, lights, cx, cy));
  }

  /** Above everything in the world: fireflies, shockwaves, rain and flashes. */
  drawTop(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    if (this.flies.length) timed('ambient', () => {
      ctx.globalCompositeOperation = 'lighter';
      for (const f of this.flies) {
        const glow = 0.5 + 0.5 * Math.sin(g.time * 2.5 + f.phase);
        const x = Math.round(f.x - cx);
        const y = Math.round(f.y - cy);
        ctx.fillStyle = `rgba(140,200,60,${0.35 * glow})`;
        ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = `rgba(230,255,140,${glow})`;
        ctx.fillRect(x, y, 1, 1);
      }
      ctx.globalCompositeOperation = 'source-over';
    });
    if (this.shocks.length) timed('shockwave', () => this.drawShocks(ctx, cx, cy));
    if (this.drops.length) timed('weather', () => this.drawRain(ctx));
    const flash = this.outdoor && FX.weather ? this.env.flash : 0;
    if (flash > 0 && !(flash > 0.5 && Math.floor(flash * 20) % 3 === 0))
      timed('weather', () => {
        ctx.fillStyle = `rgba(235,240,255,${0.75 * flash})`;
        ctx.fillRect(0, 0, this.viewW, this.viewH);
      });
    if (this.flashT > 0)
      timed('shockwave', () => {
        ctx.fillStyle = `rgba(255,252,235,${0.55 * (this.flashT / 0.14)})`;
        ctx.fillRect(0, 0, this.viewW, this.viewH);
      });
  }

  private drawShocks(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    for (const s of this.shocks) {
      const k = s.t / 0.4;
      const r = 8 + k * 54;
      ctx.lineWidth = Math.max(1, 4 * (1 - k));
      ctx.strokeStyle = `rgba(255,248,220,${0.9 * (1 - k)})`;
      ctx.beginPath();
      ctx.ellipse(Math.round(s.x - cx), Math.round(s.y - cy + 6), r, r * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(210,170,110,${0.5 * (1 - k)})`;
      ctx.beginPath();
      ctx.ellipse(Math.round(s.x - cx), Math.round(s.y - cy + 6), r * 0.65, r * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  private drawRain(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = 'rgba(190,208,255,0.55)';
    ctx.beginPath();
    for (const d of this.drops) {
      ctx.moveTo(Math.round(d.x) + 0.5, Math.round(d.y));
      ctx.lineTo(Math.round(d.x + d.len * 0.25) + 0.5, Math.round(d.y - d.len));
    }
    ctx.stroke();
  }
}
