import { TILE, type MapData } from '../shared/types.ts';

/** How far Wren clears the clouds, in tiles. The view is 20 × 11 tiles. */
const CLEAR_RX = 8.5;
const CLEAR_RY = 5;
/** Width of the soft band at the edge of what she has seen (as a fraction of the radius). */
const SOFT = 0.45;

const SHADES = ['#aab3c6', '#c8d0de', '#e2e7ef', '#f6f8fb'];

/**
 * Fog of exploration. Each map that asks for it (map.fog) keeps how clear
 * every tile is (0 = never seen, 255 = seen). Unseen tiles are drawn as
 * slowly drifting pixel clouds with soft edges.
 */
export class Fog {
  private seen = new Map<string, Uint8Array>();
  private mask: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private buffer: HTMLCanvasElement;
  private bufferCtx: CanvasRenderingContext2D;
  private clouds: HTMLCanvasElement;
  private maskData: ImageData | null = null;
  /** Where the last reveal() happened, as it does the same work every step while Wren stands still. */
  private last = { map: '', x: NaN, y: NaN };

  constructor(
    private viewW: number,
    private viewH: number,
  ) {
    this.mask = document.createElement('canvas');
    this.maskCtx = this.mask.getContext('2d')!;
    this.buffer = document.createElement('canvas');
    this.buffer.width = viewW;
    this.buffer.height = viewH;
    this.bufferCtx = this.buffer.getContext('2d')!;
    this.clouds = makeClouds(128);
  }

  private grid(map: MapData): Uint8Array {
    let g = this.seen.get(map.id);
    if (!g || g.length !== map.width * map.height) {
      g = new Uint8Array(map.width * map.height);
      this.seen.set(map.id, g);
    }
    return g;
  }

  /** Clears the clouds around a point (in pixels). */
  reveal(map: MapData, px: number, py: number) {
    if (!map.fog) return;
    const last = this.last;
    if (last.map === map.id && last.x === px && last.y === py) return;
    last.map = map.id;
    last.x = px;
    last.y = py;
    const g = this.grid(map);
    const cx = px / TILE;
    const cy = py / TILE;
    const rx = CLEAR_RX * (1 + SOFT);
    const ry = CLEAR_RY * (1 + SOFT);
    for (let ty = Math.max(0, Math.floor(cy - ry)); ty <= Math.min(map.height - 1, Math.ceil(cy + ry)); ty++)
      for (let tx = Math.max(0, Math.floor(cx - rx)); tx <= Math.min(map.width - 1, Math.ceil(cx + rx)); tx++) {
        const dx = (tx + 0.5 - cx) / CLEAR_RX;
        const dy = (ty + 0.5 - cy) / CLEAR_RY;
        const d = Math.hypot(dx, dy);
        const v = d <= 1 ? 255 : Math.round(255 * Math.max(0, 1 - (d - 1) / SOFT));
        const i = ty * map.width + tx;
        if (v > g[i]) g[i] = v;
      }
  }

  /** How clear each tile is (0 to 255), or null if this map has no fog. */
  seenGrid(map: MapData): Uint8Array | null {
    return map.fog ? this.grid(map) : null;
  }

  /** Follows the view when the window changes size. */
  resize(w: number, h: number) {
    this.viewW = this.buffer.width = w;
    this.viewH = this.buffer.height = h;
  }

  /** Every map's explored grid, by map id (for saving). */
  grids(): Map<string, Uint8Array> {
    return this.seen;
  }

  /** Puts back a saved grid. One of the wrong size is replaced when the map is next drawn. */
  restore(mapId: string, grid: Uint8Array) {
    this.seen.set(mapId, grid);
    this.last.map = '';
  }

  /** Forgets everything explored (a new game). */
  clear() {
    this.seen.clear();
    this.last.map = '';
  }

  /** Clears every cloud on the map (god mode). */
  revealAll(map: MapData) {
    this.grid(map).fill(255);
  }

  draw(ctx: CanvasRenderingContext2D, map: MapData, camX: number, camY: number, time: number) {
    if (!map.fog) return;
    const g = this.grid(map);
    // 1. one mask pixel per tile: opaque where unseen
    const tx0 = Math.floor(camX / TILE) - 1;
    const ty0 = Math.floor(camY / TILE) - 1;
    const tw = Math.ceil(this.viewW / TILE) + 3;
    const th = Math.ceil(this.viewH / TILE) + 3;
    if (this.mask.width !== tw || this.mask.height !== th || !this.maskData) {
      this.mask.width = tw;
      this.mask.height = th;
      this.maskData = this.maskCtx.createImageData(tw, th);
    }
    const data = this.maskData.data;
    let cloudy = false;
    for (let j = 0; j < th; j++)
      for (let i = 0; i < tw; i++) {
        const x = tx0 + i;
        const y = ty0 + j;
        const inside = x >= 0 && y >= 0 && x < map.width && y < map.height;
        // outside the map counts as seen, so the sea at the map edge stays clear
        const a = inside ? 255 - g[y * map.width + x] : 0;
        data[(j * tw + i) * 4 + 3] = a;
        if (a) cloudy = true;
      }
    // nothing on screen is still under the clouds: skip the expensive part
    if (!cloudy) return;
    this.maskCtx.putImageData(this.maskData, 0, 0);

    // 2. clouds, drifting slowly, cut down to the mask (smoothed, for soft edges)
    const b = this.bufferCtx;
    b.globalCompositeOperation = 'source-over';
    b.clearRect(0, 0, this.viewW, this.viewH);
    const size = this.clouds.width;
    const ox = -(((camX + time * 4) % size) + size) % size;
    const oy = -(((camY + time * 2) % size) + size) % size;
    for (let y = oy; y < this.viewH; y += size) for (let x = ox; x < this.viewW; x += size) b.drawImage(this.clouds, x, y);
    b.globalCompositeOperation = 'destination-in';
    b.imageSmoothingEnabled = true;
    b.imageSmoothingQuality = 'high';
    // tile centres line up with mask pixel centres
    b.drawImage(this.mask, tx0 * TILE - camX, ty0 * TILE - camY, tw * TILE, th * TILE);
    b.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.buffer, 0, 0);
  }
}

/** A tileable patch of soft, puffy pixel clouds in a few pale shades. */
function makeClouds(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  // tileable value noise from a few octaves of a random lattice
  let seed = 1234;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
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
  const o1 = octave(4);
  const o2 = octave(8);
  const o3 = octave(16);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = o1(x, y) * 0.55 + o2(x, y) * 0.3 + o3(x, y) * 0.15;
      // a little ordered dithering between the shades keeps it pixel-arty
      const dither = ((x & 1) ^ (y & 1)) * 0.04;
      const k = Math.min(SHADES.length - 1, Math.floor((v + dither - 0.25) * 2 * SHADES.length));
      g.fillStyle = SHADES[Math.max(0, k)];
      g.fillRect(x, y, 1, 1);
    }
  return c;
}
