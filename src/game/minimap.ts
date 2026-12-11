import { drawText, textWidth } from '../shared/font.ts';
import type { TileSet } from '../shared/tiles.ts';
import type { MapData } from '../shared/types.ts';
import { panel } from './ui.ts';
import { view } from './view.ts';

type RGB = [number, number, number];

const CLOUD: RGB[] = [
  [200, 208, 222],
  [226, 231, 239],
];
const DOOR: RGB = [228, 90, 62];

/**
 * A map of where you've been, one pixel per tile. Each tile's colour is the
 * average of its own art, so any map from the editor works. Tiles you haven't
 * explored yet (still under the fog) show as cloud.
 */
export class Minimap {
  private colours = new Map<number, RGB>();
  private probe = document.createElement('canvas');
  private out = document.createElement('canvas');
  private outCtx = this.out.getContext('2d')!;
  /** The picture in `out` is old and must be painted again before it is shown. */
  private stale = true;

  constructor(private tiles: TileSet) {
    this.probe.width = 16;
    this.probe.height = 16;
  }

  /** Call when the map is opened: the game is paused while it shows, so it is painted once. */
  invalidate() {
    this.stale = true;
  }

  /** The average colour of a tile, worked out once. */
  private colourOf(id: number): RGB {
    let c = this.colours.get(id);
    if (c) return c;
    const pctx = this.probe.getContext('2d', { willReadFrequently: true })!;
    pctx.clearRect(0, 0, 16, 16);
    // autotiles (sea, water, paths) are sampled as if surrounded by more of themselves
    const fake: MapData = { id: '', width: 3, height: 3, ground: new Array(9).fill(id), overlay: new Array(9).fill(id), entities: [] };
    const def = this.tiles.def(id);
    if (def?.autotile) this.tiles.draw(pctx, id, 0, 0, 0, fake, def.layer, 1, 1);
    else this.tiles.draw(pctx, id, 0, 0, 0);
    const d = pctx.getImageData(0, 0, 16, 16).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4)
      if (d[i + 3] > 128) {
        r += d[i];
        g += d[i + 1];
        b += d[i + 2];
        n++;
      }
    c = n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [0, 0, 0];
    // solid things a little darker, so paths stand out
    if (this.tiles.solid(id)) c = c.map((v) => Math.round(v * 0.75)) as RGB;
    this.colours.set(id, c);
    return c;
  }

  /** Renders tiles x0..x0+w, y0..y0+h into the offscreen canvas. */
  private render(map: MapData, seen: Uint8Array | null, x0: number, y0: number, w: number, h: number, doors: { x: number; y: number }[]) {
    if (this.out.width !== w || this.out.height !== h) {
      this.out.width = w;
      this.out.height = h;
    }
    const img = this.outCtx.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const tx = x0 + x;
        const ty = y0 + y;
        const o = (y * w + x) * 4;
        let c: RGB;
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) c = [11, 11, 24];
        else {
          const i = ty * map.width + tx;
          if (seen && seen[i] < 110) c = CLOUD[(tx + ty) & 1];
          else c = this.colourOf(map.overlay[i] || map.ground[i]);
        }
        d[o] = c[0];
        d[o + 1] = c[1];
        d[o + 2] = c[2];
        d[o + 3] = 255;
      }
    for (const door of doors) {
      const x = door.x - x0;
      const y = door.y - y0;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (seen && seen[door.y * map.width + door.x] < 110) continue;
      const o = (y * w + x) * 4;
      [d[o], d[o + 1], d[o + 2]] = DOOR;
    }
    this.outCtx.putImageData(img, 0, 0);
  }

  /** The whole map, as big as fits on the screen. */
  drawFull(ctx: CanvasRenderingContext2D, map: MapData, seen: Uint8Array | null, px: number, py: number, doors: { x: number; y: number }[], time: number) {
    ctx.fillStyle = 'rgba(8,6,16,0.75)';
    ctx.fillRect(0, 0, view.w, view.h);
    // the panel fills the screen, so the title and the keys always fit along its top
    panel(ctx, 4, 4, view.w - 8, view.h - 8, true);
    const close = 'M / Esc: close';
    drawText(ctx, map.name ?? map.id, 12, 9, '#ffe08a', '#0b0b18');
    drawText(ctx, close, view.w - 12 - textWidth(close), 9, '#c8b89a', '#0b0b18');
    // the map fills the space under that. The scale need not be a whole number:
    // a tall map like Tanglewood would otherwise stay at one pixel per tile
    const areaW = view.w - 20;
    const areaH = view.h - 32;
    const scale = Math.min(areaW / map.width, areaH / map.height);
    const w = Math.round(map.width * scale);
    const h = Math.round(map.height * scale);
    const X = 10 + Math.round((areaW - w) / 2);
    const Y = 22 + Math.round((areaH - h) / 2);
    if (this.stale || this.out.width !== map.width || this.out.height !== map.height) {
      this.render(map, seen, 0, 0, map.width, map.height, doors);
      this.stale = false;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.out, X, Y, w, h);
    this.dot(ctx, X + Math.floor(px * scale), Y + Math.floor(py * scale), time, Math.max(2, Math.round(scale)));
  }

  private dot(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, size = 1) {
    if (Math.floor(time * 4) % 2) return;
    ctx.fillStyle = '#0b0b18';
    ctx.fillRect(x - 1, y - 1, size + 2, size + 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, size, size);
  }
}
