import type { TileSet } from '../shared/tiles.ts';
import { TILE, type MapData } from '../shared/types.ts';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const overlap = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Collision box anchored at the feet: (x, y) is the bottom centre. */
export const feetBox = (x: number, y: number, w: number, h: number): Box => ({ x: x - w / 2, y: y - h, w, h });

export class World {
  constructor(
    public map: MapData,
    public tiles: TileSet,
  ) {}

  get pixelW() {
    return this.map.width * TILE;
  }
  get pixelH() {
    return this.map.height * TILE;
  }

  solidTile(tx: number, ty: number): boolean {
    const m = this.map;
    if (tx < 0 || ty < 0 || tx >= m.width || ty >= m.height) return true;
    const i = ty * m.width + tx;
    return this.tiles.solid(m.ground[i]) || this.tiles.solid(m.overlay[i]);
  }

  blocked(b: Box, obstacles: Box[] = []): boolean {
    const x0 = Math.floor(b.x / TILE);
    const y0 = Math.floor(b.y / TILE);
    const x1 = Math.floor((b.x + b.w - 0.001) / TILE);
    const y1 = Math.floor((b.y + b.h - 0.001) / TILE);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.solidTile(x, y)) return true;
    return obstacles.some((o) => overlap(b, o));
  }

  /**
   * Moves a feet-anchored body, one axis at a time. With nudge, the body
   * slides around corners it only clips by a few pixels.
   */
  move(body: { x: number; y: number }, w: number, h: number, dx: number, dy: number, obstacles: Box[] = [], nudge = false) {
    let hitX = false;
    let hitY = false;
    if (dx) {
      if (!this.blocked(feetBox(body.x + dx, body.y, w, h), obstacles)) body.x += dx;
      else {
        hitX = true;
        if (nudge && !dy) this.slide(body, w, h, dx, 0, obstacles);
      }
    }
    if (dy) {
      if (!this.blocked(feetBox(body.x, body.y + dy, w, h), obstacles)) body.y += dy;
      else {
        hitY = true;
        if (nudge && !dx) this.slide(body, w, h, 0, dy, obstacles);
      }
    }
    return { hitX, hitY };
  }

  private slide(body: { x: number; y: number }, w: number, h: number, dx: number, dy: number, obstacles: Box[]) {
    for (let s = 1; s <= 6; s++) {
      for (const sign of [-1, 1]) {
        const ox = dy ? s * sign : 0;
        const oy = dx ? s * sign : 0;
        if (!this.blocked(feetBox(body.x + ox + dx, body.y + oy + dy, w, h), obstacles)) {
          const step = Math.min(1, Math.abs(dx || dy));
          if (!this.blocked(feetBox(body.x + Math.sign(ox) * step, body.y + Math.sign(oy) * step, w, h), obstacles)) {
            body.x += Math.sign(ox) * step;
            body.y += Math.sign(oy) * step;
          }
          return;
        }
      }
    }
  }
}
