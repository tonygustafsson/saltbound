import { decodeFrame, encodeFrame, MAX_COLOURS } from '../shared/codec.ts';
import { TILE, type SpriteDef } from '../shared/types.ts';
import { $, button, el } from './dom.ts';
import type { EditorContext } from './mapEditor.ts';

type PaintTool = 'pencil' | 'erase' | 'fill' | 'pick' | 'line';
const TOOLS: [PaintTool, string, string][] = [
  ['pencil', 'Pencil', 'B'],
  ['erase', 'Erase', 'E'],
  ['fill', 'Fill', 'F'],
  ['pick', 'Pick', 'I'],
  ['line', 'Line', 'L'],
];

export class SpriteEditor {
  name = '';
  frame = 0;
  primary = 1;
  secondary = 0;
  tool: PaintTool = 'pencil';
  dirty = false;
  onion = false;
  grid = true;
  tileGrid = true;
  private zoom = 16;
  private ox = 0;
  private oy = 0;
  private px!: Uint8Array;
  private undoStack: string[][][] = [];
  private canvas = $<HTMLCanvasElement>('#paint-canvas');
  private g = this.canvas.getContext('2d')!;
  private painting: { colour: number; lastX: number; lastY: number; startX: number; startY: number } | null = null;
  private hover: { x: number; y: number } | null = null;

  constructor(private ctx: EditorContext) {
    this.name = Object.keys(ctx.bank.data.sprites)[0];
    this.bind();
    this.buildTools();
    const loop = (t: number) => {
      if (!$('#sprite-view').hidden) {
        this.render();
        this.renderPreview(t / 1000);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private get def(): SpriteDef {
    return this.ctx.bank.data.sprites[this.name];
  }

  show() {
    if (!this.def) this.name = Object.keys(this.ctx.bank.data.sprites)[0];
    this.select(this.name);
    this.buildList();
    this.buildSwatches();
  }

  private select(name: string, frame = 0) {
    this.name = name;
    this.frame = Math.min(frame, this.def.frames.length - 1);
    this.loadFrame();
    this.buildList();
    this.buildFrames();
    $<HTMLInputElement>('#sprite-fps').value = String(this.def.fps ?? 0);
    $<HTMLInputElement>('#sprite-w').value = String(this.def.w);
    $<HTMLInputElement>('#sprite-h').value = String(this.def.h);
  }

  private loadFrame() {
    const d = this.def;
    this.px = decodeFrame(d.frames[this.frame], d.w, d.h);
  }

  private commit() {
    const d = this.def;
    d.frames[this.frame] = encodeFrame(this.px, d.w, d.h);
    this.changed();
  }

  private changed() {
    this.ctx.bank.invalidate(this.name);
    this.dirty = true;
    this.ctx.status('Unsaved changes', 'dirty');
  }

  private snapshot() {
    this.undoStack.push(structuredClone(this.def.frames));
    if (this.undoStack.length > 100) this.undoStack.shift();
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) return;
    this.def.frames = s;
    this.frame = Math.min(this.frame, s.length - 1);
    this.loadFrame();
    this.changed();
    this.buildFrames();
  }

  // ------------------------------------------------------------ panels
  private buildTools() {
    $('#paint-tools').replaceChildren(
      ...TOOLS.map(([t, label, key]) => {
        const b = button(label, () => {
          this.tool = t;
          this.buildTools();
        }, `${label} (${key})`);
        b.classList.toggle('active', this.tool === t);
        return b;
      }),
    );
  }

  private buildList() {
    const filter = $<HTMLInputElement>('#sprite-filter').value.toLowerCase();
    $('#sprite-list').replaceChildren(
      ...Object.entries(this.ctx.bank.data.sprites)
        .filter(([n]) => n.includes(filter))
        .map(([n, d]) => {
          const b = button(`${n}  ${d.w}×${d.h}·${d.frames.length}`, () => this.select(n));
          b.classList.toggle('active', n === this.name);
          return b;
        }),
    );
  }

  private buildFrames() {
    const d = this.def;
    $('#frames').replaceChildren(
      ...d.frames.map((_, i) => {
        const c = el('canvas', { width: d.w, height: d.h });
        c.style.height = '40px';
        const f = this.ctx.bank.frame(this.name, i);
        if (f) c.getContext('2d')!.drawImage(f, 0, 0);
        c.classList.toggle('active', i === this.frame);
        c.onclick = () => {
          this.frame = i;
          this.loadFrame();
          this.buildFrames();
        };
        return c;
      }),
    );
  }

  private buildSwatches() {
    const pal = this.ctx.bank.data.palette;
    const sw = (i: number) => {
      const s = el('span', { className: 'swatch', title: i ? `${i}: ${pal[i]}` : 'transparent' });
      if (i === 0) s.classList.add('transparent');
      else s.style.background = pal[i];
      s.classList.toggle('primary', i === this.primary);
      s.classList.toggle('secondary', i === this.secondary);
      s.onclick = () => {
        this.primary = i;
        this.buildSwatches();
      };
      s.oncontextmenu = (e) => {
        e.preventDefault();
        this.secondary = i;
        this.buildSwatches();
      };
      return s;
    };
    $('#swatches').replaceChildren(...pal.map((_, i) => sw(i)));
    const paint = (id: string, i: number) => {
      const s = $(id);
      s.className = 'swatch big' + (i === 0 ? ' transparent' : '');
      s.style.background = i === 0 ? '' : pal[i];
    };
    paint('#col-primary', this.primary);
    paint('#col-secondary', this.secondary);
    const edit = $<HTMLInputElement>('#col-edit');
    edit.disabled = this.primary === 0;
    if (this.primary) edit.value = pal[this.primary];
  }

  // ------------------------------------------------------------ actions
  private bind() {
    $<HTMLInputElement>('#sprite-filter').oninput = () => this.buildList();
    $('#sprite-new').onclick = () => {
      const name = prompt('New sprite name (letters, numbers, _):', 'my_sprite')?.trim();
      if (!name || !/^[a-z0-9_]+$/i.test(name)) return;
      if (this.ctx.bank.data.sprites[name]) return alert('That name is taken.');
      const size = prompt('Size in pixels (width x height):', '16x16') ?? '16x16';
      const [w, h] = size.split(/[x×, ]+/).map((n) => Math.max(1, Math.min(128, Number(n) || 16)));
      this.ctx.bank.data.sprites[name] = { w, h: h ?? w, frames: [encodeFrame(new Uint8Array(w * (h ?? w)), w, h ?? w)] };
      this.changed();
      this.select(name);
    };
    $('#sprite-dup').onclick = () => {
      let name = `${this.name}_copy`;
      while (this.ctx.bank.data.sprites[name]) name += '_';
      this.ctx.bank.data.sprites[name] = structuredClone(this.def);
      this.changed();
      this.select(name);
    };
    $('#sprite-del').onclick = () => {
      const used = this.ctx.tiles.data.tiles.some((t) => t.sprite === this.name);
      if (!confirm(`Delete sprite "${this.name}"?${used ? ' Tiles still use it.' : ''}`)) return;
      delete this.ctx.bank.data.sprites[this.name];
      this.changed();
      this.select(Object.keys(this.ctx.bank.data.sprites)[0]);
    };
    const frameOp = (fn: (frames: string[][]) => void) => {
      this.snapshot();
      fn(this.def.frames);
      this.frame = Math.max(0, Math.min(this.frame, this.def.frames.length - 1));
      this.loadFrame();
      this.changed();
      this.buildFrames();
    };
    $('#frame-add').onclick = () =>
      frameOp((f) => {
        f.splice(this.frame + 1, 0, encodeFrame(new Uint8Array(this.def.w * this.def.h), this.def.w, this.def.h));
        this.frame++;
      });
    $('#frame-dup').onclick = () =>
      frameOp((f) => {
        f.splice(this.frame + 1, 0, [...f[this.frame]]);
        this.frame++;
      });
    $('#frame-del').onclick = () => frameOp((f) => f.length > 1 && f.splice(this.frame, 1));
    const move = (d: number) =>
      frameOp((f) => {
        const j = this.frame + d;
        if (j < 0 || j >= f.length) return;
        [f[this.frame], f[j]] = [f[j], f[this.frame]];
        this.frame = j;
      });
    $('#frame-left').onclick = () => move(-1);
    $('#frame-right').onclick = () => move(1);
    $<HTMLInputElement>('#sprite-fps').onchange = (e) => {
      const v = Number((e.target as HTMLInputElement).value) || 0;
      if (v) this.def.fps = v;
      else delete this.def.fps;
      this.changed();
    };
    $('#sprite-resize').onclick = () => {
      const w = Math.max(1, Math.min(128, Number($<HTMLInputElement>('#sprite-w').value) || this.def.w));
      const h = Math.max(1, Math.min(128, Number($<HTMLInputElement>('#sprite-h').value) || this.def.h));
      const d = this.def;
      frameOp((frames) => {
        for (let i = 0; i < frames.length; i++) {
          const old = decodeFrame(frames[i], d.w, d.h);
          const nu = new Uint8Array(w * h);
          for (let y = 0; y < Math.min(h, d.h); y++) for (let x = 0; x < Math.min(w, d.w); x++) nu[y * w + x] = old[y * d.w + x];
          frames[i] = encodeFrame(nu, w, h);
        }
        d.w = w;
        d.h = h;
      });
      this.buildList();
    };
    $<HTMLInputElement>('#onion').onchange = (e) => (this.onion = (e.target as HTMLInputElement).checked);
    $<HTMLInputElement>('#paint-grid').onchange = (e) => (this.grid = (e.target as HTMLInputElement).checked);
    $<HTMLInputElement>('#tile-grid').onchange = (e) => (this.tileGrid = (e.target as HTMLInputElement).checked);
    $<HTMLInputElement>('#col-edit').oninput = (e) => {
      if (!this.primary) return;
      this.ctx.bank.data.palette[this.primary] = (e.target as HTMLInputElement).value;
      this.ctx.bank.refreshPalette();
      this.changed();
      this.buildSwatches();
    };
    $('#col-add').onclick = () => {
      const pal = this.ctx.bank.data.palette;
      if (pal.length - 1 >= MAX_COLOURS) return alert(`The palette is full (${MAX_COLOURS} colours). Edit an existing colour instead.`);
      pal.push('#ff00ff');
      this.primary = pal.length - 1;
      this.ctx.bank.refreshPalette();
      this.changed();
      this.buildSwatches();
    };
    $('#make-tiles').onclick = () => this.makeTiles();

    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 && ev.button !== 2) return;
      c.setPointerCapture(ev.pointerId);
      const { x, y } = this.cellAt(ev);
      const colour = this.tool === 'erase' ? 0 : ev.button === 2 ? this.secondary : this.primary;
      if (this.tool === 'pick') {
        if (this.inside(x, y)) {
          const v = this.px[y * this.def.w + x];
          if (ev.button === 2) this.secondary = v;
          else this.primary = v;
          this.buildSwatches();
        }
        return;
      }
      this.snapshot();
      if (this.tool === 'fill') {
        this.floodFill(x, y, colour);
        this.commit();
        this.buildFrames();
        return;
      }
      this.painting = { colour, lastX: x, lastY: y, startX: x, startY: y };
      if (this.tool !== 'line') {
        this.plot(x, y, colour);
        this.commit();
      }
    });
    c.addEventListener('pointermove', (ev) => {
      const { x, y } = this.cellAt(ev);
      this.hover = { x, y };
      const p = this.painting;
      if (!p || this.tool === 'line' || (x === p.lastX && y === p.lastY)) return;
      this.lineTo(p.lastX, p.lastY, x, y, p.colour);
      p.lastX = x;
      p.lastY = y;
      this.commit();
    });
    const end = () => {
      const p = this.painting;
      if (p && this.tool === 'line' && this.hover) {
        this.lineTo(p.startX, p.startY, this.hover.x, this.hover.y, p.colour);
        this.commit();
      }
      if (p) this.buildFrames();
      this.painting = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => (this.hover = null));
  }

  onKey(ev: KeyboardEvent): boolean {
    const k = ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && k === 'z') return this.undo(), true;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
    const keys: Record<string, PaintTool> = { b: 'pencil', e: 'erase', f: 'fill', i: 'pick', l: 'line' };
    if (keys[k]) {
      this.tool = keys[k];
      this.buildTools();
      return true;
    }
    if (k === 'arrowleft' || k === 'arrowright') {
      const n = this.def.frames.length;
      this.frame = (this.frame + (k === 'arrowleft' ? n - 1 : 1)) % n;
      this.loadFrame();
      this.buildFrames();
      return true;
    }
    return false;
  }

  /** Adds tile definitions for every 16x16 cell of this sprite (and a stamp if it is bigger). */
  private makeTiles() {
    const { tiles } = this.ctx;
    const d = this.def;
    const cw = Math.max(1, Math.floor(d.w / TILE));
    const ch = Math.max(1, Math.floor(d.h / TILE));
    const overlayTop = cw * ch > 1 && confirm('Put the top row on the overlay layer (so the player can walk behind it)?');
    const solid = confirm('Should these tiles block walking (solid)?');
    const names: string[] = [];
    for (let sy = 0; sy < ch; sy++)
      for (let sx = 0; sx < cw; sx++) {
        const name = cw * ch === 1 ? this.name : `${this.name}_${sx}_${sy}`;
        const top = overlayTop && sy === 0;
        const existing = tiles.data.tiles.find((t) => t.name === name);
        const def = {
          name,
          sprite: this.name,
          ...(cw * ch > 1 ? { sx, sy } : {}),
          layer: top ? ('overlay' as const) : ('ground' as const),
          ...(solid && !top ? { solid: true } : {}),
          category: 'Custom',
        };
        if (existing) Object.assign(existing, def);
        else tiles.data.tiles.push(def);
        names.push(name);
      }
    if (cw * ch > 1 && !tiles.data.stamps.some((s) => s.name === this.name)) {
      tiles.data.stamps.push({
        name: this.name,
        w: cw,
        h: ch,
        ground: names.map((n, i) => (overlayTop && i < cw ? null : n)),
        overlay: names.map((n, i) => (overlayTop && i < cw ? n : null)),
      });
    }
    tiles.reindex();
    this.ctx.tilesChanged();
    this.ctx.status(`Added ${names.length} tile(s) in the Custom category. Tip: set "Drawn on top of tile" for see-through sprites.`, 'dirty');
  }

  // ------------------------------------------------------------ pixel ops
  private inside(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.def.w && y < this.def.h;
  }

  private plot(x: number, y: number, c: number) {
    if (this.inside(x, y)) this.px[y * this.def.w + x] = c;
  }

  private lineTo(x0: number, y0: number, x1: number, y1: number, c: number) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.plot(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) (err += dy), (x0 += sx);
      if (e2 <= dx) (err += dx), (y0 += sy);
    }
  }

  private floodFill(x: number, y: number, c: number) {
    if (!this.inside(x, y)) return;
    const w = this.def.w;
    const from = this.px[y * w + x];
    if (from === c) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop()!;
      if (!this.inside(cx, cy) || this.px[cy * w + cx] !== from) continue;
      this.px[cy * w + cx] = c;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  private cellAt(ev: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: Math.floor((ev.clientX - r.left - this.ox) / this.zoom), y: Math.floor((ev.clientY - r.top - this.oy) / this.zoom) };
  }

  // ------------------------------------------------------------ drawing
  private render() {
    const c = this.canvas;
    const r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width) || c.height !== Math.round(r.height)) {
      c.width = Math.round(r.width);
      c.height = Math.round(r.height);
    }
    const d = this.def;
    if (!d) return;
    const g = this.g;
    this.zoom = Math.max(2, Math.floor(Math.min((c.width - 40) / d.w, (c.height - 40) / d.h)));
    this.ox = Math.floor((c.width - d.w * this.zoom) / 2);
    this.oy = Math.floor((c.height - d.h * this.zoom) / 2);
    const z = this.zoom;
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0c0b14';
    g.fillRect(0, 0, c.width, c.height);
    // checkerboard for transparency
    for (let y = 0; y < d.h; y++)
      for (let x = 0; x < d.w; x++) {
        g.fillStyle = (x + y) % 2 ? '#2a2838' : '#222030';
        g.fillRect(this.ox + x * z, this.oy + y * z, z, z);
      }
    const pal = this.ctx.bank.data.palette;
    if (this.onion && this.frame > 0) {
      const prev = decodeFrame(d.frames[this.frame - 1], d.w, d.h);
      g.globalAlpha = 0.3;
      for (let i = 0; i < prev.length; i++)
        if (prev[i]) {
          g.fillStyle = pal[prev[i]];
          g.fillRect(this.ox + (i % d.w) * z, this.oy + Math.floor(i / d.w) * z, z, z);
        }
      g.globalAlpha = 1;
    }
    for (let i = 0; i < this.px.length; i++)
      if (this.px[i]) {
        g.fillStyle = pal[this.px[i]] ?? '#f0f';
        g.fillRect(this.ox + (i % d.w) * z, this.oy + Math.floor(i / d.w) * z, z, z);
      }
    const p = this.painting;
    if (p && this.tool === 'line' && this.hover) {
      g.fillStyle = p.colour ? pal[p.colour] : 'rgba(255,255,255,0.4)';
      g.globalAlpha = 0.7;
      const saved = this.px.slice();
      this.lineTo(p.startX, p.startY, this.hover.x, this.hover.y, 255);
      for (let i = 0; i < this.px.length; i++)
        if (this.px[i] === 255) g.fillRect(this.ox + (i % d.w) * z, this.oy + Math.floor(i / d.w) * z, z, z);
      this.px = saved;
      g.globalAlpha = 1;
    }
    if (this.grid && z >= 6) {
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = 0; x <= d.w; x++) {
        g.moveTo(this.ox + x * z + 0.5, this.oy);
        g.lineTo(this.ox + x * z + 0.5, this.oy + d.h * z);
      }
      for (let y = 0; y <= d.h; y++) {
        g.moveTo(this.ox, this.oy + y * z + 0.5);
        g.lineTo(this.ox + d.w * z, this.oy + y * z + 0.5);
      }
      g.stroke();
    }
    if (this.tileGrid && (d.w > TILE || d.h > TILE) && d.w % TILE === 0 && d.h % TILE === 0) {
      g.strokeStyle = 'rgba(240,184,64,0.5)';
      g.beginPath();
      for (let x = TILE; x < d.w; x += TILE) {
        g.moveTo(this.ox + x * z + 0.5, this.oy);
        g.lineTo(this.ox + x * z + 0.5, this.oy + d.h * z);
      }
      for (let y = TILE; y < d.h; y += TILE) {
        g.moveTo(this.ox, this.oy + y * z + 0.5);
        g.lineTo(this.ox + d.w * z, this.oy + y * z + 0.5);
      }
      g.stroke();
    }
    const h = this.hover;
    if (h && this.inside(h.x, h.y)) {
      g.strokeStyle = '#f0b840';
      g.lineWidth = 2;
      g.strokeRect(this.ox + h.x * z, this.oy + h.y * z, z, z);
      g.font = '12px system-ui, sans-serif';
      g.fillStyle = '#dcd8f0';
      g.fillText(`${this.name}  frame ${this.frame + 1}/${d.frames.length}  pixel ${h.x}, ${h.y}`, 10, 18);
    }
  }

  private renderPreview(t: number) {
    const c = $<HTMLCanvasElement>('#preview');
    const g = c.getContext('2d')!;
    const d = this.def;
    if (!d) return;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, c.width, c.height);
    const s = Math.max(1, Math.floor(Math.min(c.width / d.w, c.height / d.h)));
    const f = d.fps && d.frames.length > 1 ? Math.floor(t * d.fps) % d.frames.length : this.frame;
    const img = this.ctx.bank.frame(this.name, f);
    if (img) g.drawImage(img, Math.floor((c.width - d.w * s) / 2), Math.floor((c.height - d.h * s) / 2), d.w * s, d.h * s);
  }
}
