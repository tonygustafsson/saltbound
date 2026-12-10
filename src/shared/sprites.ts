import { decodeFrame } from './codec.ts';
import type { SpriteData, SpriteDef } from './types.ts';

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Turns sprite JSON into cached canvases. */
export class SpriteBank {
  private cache = new Map<string, HTMLCanvasElement[]>();
  private flashCache = new Map<string, HTMLCanvasElement[]>();
  private rgb: [number, number, number][] = [];
  /** Goes up whenever cached pictures are thrown away, so things built from them (tiles) know to rebuild. */
  version = 0;

  constructor(public data: SpriteData) {
    this.refreshPalette();
  }

  refreshPalette() {
    this.rgb = this.data.palette.map((c, i) => (i === 0 ? [0, 0, 0] : hexToRgb(c)));
    this.invalidate();
  }

  def(name: string): SpriteDef | undefined {
    return this.data.sprites[name];
  }

  invalidate(name?: string) {
    this.version++;
    if (name) {
      this.cache.delete(name);
      this.flashCache.delete(name);
    } else {
      this.cache.clear();
      this.flashCache.clear();
    }
  }

  private build(name: string, flash: boolean): HTMLCanvasElement[] {
    const def = this.data.sprites[name];
    if (!def) return [];
    return def.frames.map((rows) => {
      const c = document.createElement('canvas');
      c.width = def.w;
      c.height = def.h;
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(def.w, def.h);
      const px = decodeFrame(rows, def.w, def.h);
      for (let i = 0; i < px.length; i++) {
        const p = px[i];
        if (!p) continue;
        const [r, g, b] = flash ? [255, 255, 255] : (this.rgb[p] ?? [255, 0, 255]);
        img.data[i * 4] = r;
        img.data[i * 4 + 1] = g;
        img.data[i * 4 + 2] = b;
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  frames(name: string, flash = false): HTMLCanvasElement[] {
    const cache = flash ? this.flashCache : this.cache;
    let f = cache.get(name);
    if (!f) {
      f = this.build(name, flash);
      cache.set(name, f);
    }
    return f;
  }

  frame(name: string, index: number, flash = false): HTMLCanvasElement | undefined {
    const f = this.frames(name, flash);
    if (!f.length) return undefined;
    return f[((index % f.length) + f.length) % f.length];
  }

  /** Frame index for a looping animation at time t (seconds). */
  animIndex(name: string, t: number, frameCount?: number): number {
    const def = this.data.sprites[name];
    if (!def) return 0;
    const n = frameCount ?? def.frames.length;
    if (!def.fps || n <= 1) return 0;
    return Math.floor(t * def.fps) % n;
  }

  draw(ctx: CanvasRenderingContext2D, name: string, index: number, x: number, y: number, flash = false) {
    const c = this.frame(name, index, flash);
    if (c) ctx.drawImage(c, Math.round(x), Math.round(y));
  }
}
