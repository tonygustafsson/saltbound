import type { SpriteBank } from './sprites.ts';
import { TILE, type Layer, type MapData, type TileData, type TileDef } from './types.ts';

/** Autotile pieces, in frame order. */
export const PIECE = { fill: 0, outer: 1, sides: 2, ends: 3, inner: 4 } as const;
const HALF = TILE / 2;
/** How deep a chain of `under` tiles is followed. */
const MAX_DEPTH = 3;

export class TileSet {
  private byName = new Map<string, number>();
  /** Group of each tile id, so autotile neighbour checks are a plain array lookup. */
  private groups: (string | undefined)[] = [];
  /**
   * Finished 16 × 16 pictures of tiles (under tile, animation frame and autotile
   * corners all painted in), so each cell costs a single drawImage.
   * Keyed first by the picture underneath (null for none), then by frame, pieces and tile.
   */
  private images = new Map<HTMLCanvasElement | null, Map<number, HTMLCanvasElement>>();
  private bankVersion = -1;

  constructor(public data: TileData, public bank: SpriteBank) {
    this.reindex();
  }

  reindex() {
    this.byName.clear();
    this.data.tiles.forEach((t, i) => this.byName.set(t.name, i));
    this.groups = this.data.tiles.map((t, i) => (i > 0 && t ? (t.group ?? t.name) : undefined));
    this.images.clear();
  }

  id(name: string): number {
    return this.byName.get(name) ?? 0;
  }

  def(id: number): TileDef | undefined {
    return id > 0 ? this.data.tiles[id] : undefined;
  }

  solid(id: number): boolean {
    return !!this.def(id)?.solid;
  }

  group(id: number): string | undefined {
    return id > 0 ? this.groups[id] : undefined;
  }

  /**
   * Draws one tile. For autotiles, `map`, `layer`, `tx`, `ty` give the
   * neighbours; without them the "outer" (island) piece is drawn.
   * A depth of 3 or more leaves out the tile underneath.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    id: number,
    dx: number,
    dy: number,
    time: number,
    map?: MapData,
    layer?: Layer,
    tx = 0,
    ty = 0,
    depth = 0,
  ) {
    // sprites edited in the editor: paint every picture again
    if (this.bank.version !== this.bankVersion) {
      this.images.clear();
      this.bankVersion = this.bank.version;
    }
    const img = this.image(id, time, map, layer, tx, ty, depth);
    if (img) ctx.drawImage(img, dx, dy);
  }

  /** The finished picture of a tile in one spot, painted the first time it is needed. */
  private image(
    id: number,
    time: number,
    map: MapData | undefined,
    layer: Layer | undefined,
    tx: number,
    ty: number,
    depth: number,
  ): HTMLCanvasElement | null {
    const def = this.def(id);
    if (!def) return null;
    const below = def.under && depth < MAX_DEPTH ? this.image(this.id(def.under), time, map, layer, tx, ty, depth + 1) : null;
    const sprite = this.bank.def(def.sprite);
    if (!sprite) return below;

    let code: number;
    if (def.autotile) {
      const anim = Math.max(1, Math.floor(sprite.frames.length / 5));
      const a = sprite.fps ? Math.floor(time * sprite.fps) % anim : 0;
      code = a * 625 + this.pieces(def, map, layer, tx, ty);
    } else {
      const n = sprite.frames.length;
      code = sprite.fps && n > 1 ? Math.floor(time * sprite.fps) % n : 0;
    }
    const key = code * 65536 + id;

    let byKey = this.images.get(below);
    if (!byKey) this.images.set(below, (byKey = new Map()));
    let img = byKey.get(key);
    if (!img) {
      img = this.compose(def, code, below);
      byKey.set(key, img);
    }
    return img;
  }

  /** The four corner pieces of an autotile, packed in base 5 (top left first). */
  private pieces(def: TileDef, map: MapData | undefined, layer: Layer | undefined, tx: number, ty: number): number {
    if (!map || !layer) return PIECE.outer * 156; // 1 + 5 + 25 + 125
    const g = def.group ?? def.name;
    const cells = map[layer];
    const same = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return true;
      return this.group(cells[y * map.width + x]) === g;
    };
    let packed = 0;
    for (let q = 3; q >= 0; q--) {
      const ox = q & 1 ? 1 : -1;
      const oy = q >> 1 ? 1 : -1;
      const h = same(tx + ox, ty);
      const v = same(tx, ty + oy);
      let piece: number;
      if (!h && !v) piece = PIECE.outer;
      else if (!h) piece = PIECE.sides;
      else if (!v) piece = PIECE.ends;
      else if (!same(tx + ox, ty + oy)) piece = PIECE.inner;
      else piece = PIECE.fill;
      packed = packed * 5 + piece;
    }
    return packed;
  }

  /** Paints a tile's picture once. `code` is the frame, and for autotiles the frame × 625 + the pieces. */
  private compose(def: TileDef, code: number, below: HTMLCanvasElement | null): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = TILE;
    c.height = TILE;
    const g = c.getContext('2d')!;
    if (below) g.drawImage(below, 0, 0);
    if (def.autotile) {
      const a = Math.floor(code / 625);
      let packed = code % 625;
      for (let q = 0; q < 4; q++) {
        const piece = packed % 5;
        packed = Math.floor(packed / 5);
        const qx = (q & 1) * HALF;
        const qy = (q >> 1) * HALF;
        const img = this.bank.frame(def.sprite, a * 5 + piece);
        if (img) g.drawImage(img, qx, qy, HALF, HALF, qx, qy, HALF, HALF);
      }
    } else {
      const img = this.bank.frame(def.sprite, code);
      if (img) g.drawImage(img, (def.sx ?? 0) * TILE, (def.sy ?? 0) * TILE, TILE, TILE, 0, 0, TILE, TILE);
    }
    return c;
  }

  /** Draws the visible part of one layer. camX/camY are in world pixels. */
  drawLayer(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    layer: Layer,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    time: number,
  ) {
    const x0 = Math.max(0, Math.floor(camX / TILE));
    const y0 = Math.max(0, Math.floor(camY / TILE));
    const x1 = Math.min(map.width - 1, Math.floor((camX + viewW) / TILE));
    const y1 = Math.min(map.height - 1, Math.floor((camY + viewH) / TILE));
    const cells = map[layer];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const id = cells[y * map.width + x];
        if (id) this.draw(ctx, id, x * TILE - camX, y * TILE - camY, time, map, layer, x, y);
      }
    }
  }
}
