import { ITEMS } from '../game/items.ts';
import { drawText } from '../shared/font.ts';
import type { SpriteBank } from '../shared/sprites.ts';
import type { TileSet } from '../shared/tiles.ts';
import { ENEMY_KINDS, TILE, type Dir, type EnemyKind, type Entity, type Layer, type MapData } from '../shared/types.ts';
import { $, button, checkbox, el, field, linesArea, numberInput, select, textInput } from './dom.ts';

export interface EditorContext {
  bank: SpriteBank;
  tiles: TileSet;
  maps: string[];
  status(msg: string, kind?: 'ok' | 'dirty' | 'error'): void;
  tilesChanged(): void;
  openMap(id: string): void;
}

type Tool = 'paint' | 'erase' | 'fill' | 'pick' | 'select' | 'entity' | 'start';
type Brush = { kind: 'tile'; id: number } | { kind: 'stamp'; index: number };
type EntityBrush = { type: 'enemy'; kind: EnemyKind } | { type: 'npc' } | { type: 'door' } | { type: 'sign' } | { type: 'item' };

const ENEMY_SPRITE: Record<EnemyKind, string> = { crab: 'crab', jelly: 'jelly', snake: 'snake', blob: 'blob', beetle: 'beetle_down', wolf: 'wolf', toadstool: 'toadstool' };

/** A JSON text box for dialogue scripts: blank clears it, bad JSON is shown as an error and not saved. */
function jsonArea(value: unknown, onChange: (v: unknown) => void, onError: (msg: string) => void): HTMLTextAreaElement {
  const t = el('textarea', { value: value === undefined ? '' : JSON.stringify(value, null, 1) });
  t.rows = 10;
  t.spellcheck = false;
  t.onchange = () => {
    const text = t.value.trim();
    if (!text) return onChange(undefined);
    try {
      onChange(JSON.parse(text));
      t.style.outline = '';
    } catch (err) {
      t.style.outline = '2px solid #e04040';
      onError(`Dialogue JSON is not valid: ${(err as Error).message}`);
    }
  };
  return t;
}

const TOOLS: [Tool, string, string][] = [
  ['paint', 'Paint', 'B'],
  ['erase', 'Erase', 'E'],
  ['fill', 'Fill', 'F'],
  ['pick', 'Pick', 'I'],
  ['select', 'Select', 'V'],
];

export class MapEditor {
  map!: MapData;
  dirty = false;
  tool: Tool = 'paint';
  layer: Layer = 'ground';
  brush: Brush;
  entityBrush: EntityBrush = { type: 'enemy', kind: 'crab' };
  selected: Entity | null = null;
  selectedTile: number | null = null;
  hover: { x: number; y: number } | null = null;
  zoom = 3;
  panX = 20;
  panY = 20;
  showGrid = true;
  showOverlay = true;
  showSolid = false;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private canvas = $<HTMLCanvasElement>('#map-canvas');
  private g = this.canvas.getContext('2d')!;
  private drag: 'paint' | 'pan' | 'entity' | null = null;
  private dragStart = { x: 0, y: 0, panX: 0, panY: 0 };
  private time = 0;
  /** Set when anything the canvas shows may have changed; the canvas is only redrawn then. */
  private redraw = true;
  /** Sum of every tile animation's frame number: it changes whenever some animated tile moves on. */
  private animTick = -1;

  constructor(private ctx: EditorContext) {
    this.brush = { kind: 'tile', id: ctx.tiles.id('grass0') };
    this.bindCanvas();
    this.buildToolbar();
    $<HTMLInputElement>('#show-grid').onchange = (e) => (this.showGrid = (e.target as HTMLInputElement).checked);
    $<HTMLInputElement>('#show-overlay').onchange = (e) => (this.showOverlay = (e.target as HTMLInputElement).checked);
    $<HTMLInputElement>('#show-solid').onchange = (e) => (this.showSolid = (e.target as HTMLInputElement).checked);
    // Redraw only after input, or when an animated tile moves on to its next frame.
    const invalidate = () => (this.redraw = true);
    for (const type of ['pointerdown', 'pointerup', 'keydown', 'keyup', 'input', 'change', 'click', 'resize'])
      addEventListener(type, invalidate, true);
    for (const type of ['pointermove', 'pointerleave', 'wheel']) this.canvas.addEventListener(type, invalidate);
    const loop = (t: number) => {
      this.time = t / 1000;
      if ($('#map-view').hidden) this.redraw = true;
      else {
        const tick = this.animationTick();
        if (this.redraw || tick !== this.animTick) {
          this.redraw = false;
          this.animTick = tick;
          this.render();
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------ setup
  load(map: MapData) {
    this.map = map;
    this.redraw = true;
    this.dirty = false;
    this.selected = null;
    this.undoStack = [];
    this.redoStack = [];
    this.centre();
    this.buildPalette();
    this.buildProps();
  }

  centre() {
    const r = this.canvas.getBoundingClientRect();
    const fitZoom = Math.floor(Math.min(r.width / (this.map.width * TILE), r.height / (this.map.height * TILE)));
    this.zoom = Math.max(1, Math.min(4, fitZoom || 1));
    this.panX = Math.round((r.width - this.map.width * TILE * this.zoom) / 2);
    this.panY = Math.round((r.height - this.map.height * TILE * this.zoom) / 2);
  }

  private setTool(t: Tool) {
    this.tool = t;
    this.buildToolbar();
    this.buildPalette();
  }

  private buildToolbar() {
    const tools = $('#map-tools');
    tools.replaceChildren(
      ...TOOLS.map(([t, label, key]) => {
        const b = button(label, () => this.setTool(t), `${label} (${key})`);
        b.classList.toggle('active', this.tool === t);
        return b;
      }),
    );
    const layers = $('#layers');
    layers.replaceChildren(
      ...(['ground', 'overlay'] as Layer[]).map((l, i) => {
        const b = button(l === 'ground' ? 'Ground' : 'Overlay', () => {
          this.layer = l;
          this.buildToolbar();
        }, `${i + 1}`);
        b.classList.toggle('active', this.layer === l);
        return b;
      }),
    );
  }

  /** Tile, stamp and entity buttons in the left panel. */
  buildPalette() {
    const { tiles, bank } = this.ctx;
    const root = $('#palette');
    root.replaceChildren();
    const isTool = (...t: Tool[]) => t.includes(this.tool);

    const cats = new Map<string, number[]>();
    tiles.data.tiles.forEach((t, i) => {
      if (i === 0) return;
      if (!cats.has(t.category)) cats.set(t.category, []);
      cats.get(t.category)!.push(i);
    });
    for (const [cat, ids] of cats) {
      root.append(el('h3', { textContent: cat }));
      const grid = el('div', { className: 'palette-grid' });
      for (const id of ids) {
        const c = el('canvas', { width: 16, height: 16, title: `${tiles.data.tiles[id].name} (${tiles.data.tiles[id].layer})` });
        c.style.width = c.style.height = '32px';
        tiles.draw(c.getContext('2d')!, id, 0, 0, 0);
        c.classList.toggle('active', this.brush.kind === 'tile' && this.brush.id === id && isTool('paint', 'fill'));
        c.onclick = () => {
          this.brush = { kind: 'tile', id };
          this.layer = tiles.data.tiles[id].layer;
          this.selectedTile = id;
          this.selected = null;
          if (!isTool('paint', 'fill')) this.tool = 'paint';
          this.buildToolbar();
          this.buildPalette();
          this.buildProps();
        };
        grid.append(c);
      }
      root.append(grid);
    }

    root.append(el('h3', { textContent: 'Stamps' }));
    const stamps = el('div', { className: 'palette-grid' });
    tiles.data.stamps.forEach((s, index) => {
      const c = el('canvas', { width: s.w * TILE, height: s.h * TILE, title: s.name });
      const scale = Math.min(2, 64 / Math.max(s.w, s.h) / TILE);
      c.style.width = `${s.w * TILE * scale}px`;
      c.style.height = `${s.h * TILE * scale}px`;
      const g = c.getContext('2d')!;
      for (const layer of ['ground', 'overlay'] as const)
        s[layer].forEach((n, i) => n && tiles.draw(g, tiles.id(n), (i % s.w) * TILE, Math.floor(i / s.w) * TILE, 0));
      c.classList.toggle('active', this.brush.kind === 'stamp' && this.brush.index === index && this.tool === 'paint');
      c.onclick = () => {
        this.brush = { kind: 'stamp', index };
        this.tool = 'paint';
        this.buildToolbar();
        this.buildPalette();
      };
      stamps.append(c);
    });
    root.append(stamps);

    root.append(el('h3', { textContent: 'Entities' }));
    const ents = el('div', { className: 'palette-grid' });
    const entityButtons: [string, string, number, EntityBrush | 'start'][] = [
      ...ENEMY_KINDS.map((k) => [k, ENEMY_SPRITE[k], 0, { type: 'enemy', kind: k }] as [string, string, number, EntityBrush]),
      ['NPC', 'walrus', 0, { type: 'npc' }],
      ['Sign or look spot', 'signpost', 0, { type: 'sign' }],
      ['Item pickup', 'shovel_icon', 0, { type: 'item' }],
      ['Door', '', 0, { type: 'door' }],
      ['Player start', 'hero_down', 0, 'start'],
    ];
    for (const [label, sprite, frame, b] of entityButtons) {
      const c = el('canvas', { width: 16, height: 24, title: label });
      c.style.width = '32px';
      c.style.height = '48px';
      const g = c.getContext('2d')!;
      if (sprite) bank.draw(g, sprite, frame, 0, 24 - (bank.def(sprite)?.h ?? 16) - (bank.def(sprite)?.h === 24 ? 0 : 2));
      else {
        g.fillStyle = 'rgba(255,200,40,0.5)';
        g.fillRect(0, 4, 16, 16);
        drawText(g, 'D', 5, 9, '#000');
      }
      const active =
        b === 'start' ? this.tool === 'start' : this.tool === 'entity' && JSON.stringify(b) === JSON.stringify(this.entityBrush);
      c.classList.toggle('active', active);
      c.onclick = () => {
        if (b === 'start') this.tool = 'start';
        else {
          this.tool = 'entity';
          this.entityBrush = b;
        }
        this.buildToolbar();
        this.buildPalette();
      };
      ents.append(c);
    }
    root.append(ents);
  }

  // ------------------------------------------------------------ properties panel
  buildProps() {
    const root = $('#props');
    root.replaceChildren();
    const m = this.map;
    const e = this.selected;
    if (e) root.append(this.entityProps(e));
    else if (this.selectedTile) root.append(this.tileProps(this.selectedTile));

    root.append(el('h3', { textContent: `Map: ${m.id}` }));
    root.append(field('Name', textInput(m.name ?? '', (v) => this.change(() => (m.name = v)))));
    const w = numberInput(m.width, () => {}, 4, 256);
    const h = numberInput(m.height, () => {}, 4, 256);
    root.append(
      field('Size (tiles)', el('div', { className: 'row' }, [w, ' × ', h, button('Resize', () => this.resize(+w.value, +h.value))])),
    );
    root.append(
      field(
        'Background colour (shown outside small maps)',
        el('input', {
          type: 'color',
          value: m.background ?? '#000000',
          onchange: (ev) => this.change(() => (m.background = (ev.target as HTMLInputElement).value)),
        }),
      ),
    );
    root.append(
      field(
        'Intro text, shown once on arrival (blank line = new page)',
        linesArea(m.intro ?? [], (v) => this.change(() => (m.intro = v.length ? v : undefined))),
      ),
    );
    root.append(checkbox('Fog of exploration (clouds until visited)', !!m.fog, (v) => this.change(() => (m.fog = v || undefined))));
    const ps = m.playerStart;
    root.append(el('p', { className: 'note', textContent: `Player start: ${ps ? `${ps.x}, ${ps.y}` : 'not set'} (use the Player start entity)` }));
    root.append(el('h3', { textContent: `Entities (${m.entities.length})` }));
    root.append(
      el(
        'div',
        { className: 'item-list' },
        m.entities.map((en) =>
          button(`${this.entityLabel(en)} @ ${en.x},${en.y}`, () => {
            this.selected = en;
            this.selectedTile = null;
            this.buildProps();
          }),
        ),
      ),
    );
  }

  private entityLabel(e: Entity) {
    if (e.type === 'enemy') return `Enemy: ${e.props.kind}`;
    if (e.type === 'npc') return `NPC: ${e.props.name}`;
    if (e.type === 'sign') return `Sign: ${(e.props.lines[0] ?? e.props.name ?? '').slice(0, 24)}`;
    if (e.type === 'item') return `Item: ${e.props.item}`;
    return `Door → ${e.props.targetMap}`;
  }

  private entityProps(e: Entity): HTMLElement {
    const box = el('section');
    box.append(el('h3', { textContent: `Selected ${e.type} (${e.x}, ${e.y})` }));
    const set = (fn: () => void) => this.change(fn, true);
    if (e.type === 'enemy') {
      box.append(field('Kind', select(ENEMY_KINDS, e.props.kind, (v) => set(() => (e.props.kind = v as EnemyKind)))));
    } else if (e.type === 'door') {
      const p = e.props;
      box.append(field('Target map', select(this.ctx.maps, p.targetMap, (v) => set(() => (p.targetMap = v)))));
      box.append(
        field(
          'Arrive at tile (x, y)',
          el('div', { className: 'row' }, [
            numberInput(p.targetX, (v) => set(() => (p.targetX = v))),
            numberInput(p.targetY, (v) => set(() => (p.targetY = v))),
          ]),
        ),
      );
      box.append(field('Facing on arrival', select(['down', 'up', 'left', 'right'], p.facing, (v) => set(() => (p.facing = v as Dir)))));
      box.append(
        el('p', {
          className: 'note',
          textContent: "Pick an arrival tile next to (not on) the target map's door, or the player walks straight back out.",
        }),
      );
      box.append(button('Open target map', () => this.ctx.openMap(p.targetMap)));
    } else if (e.type === 'item') {
      const p = e.props;
      box.append(field('Item', select(Object.keys(ITEMS), p.item, (v) => set(() => (p.item = v)))));
      box.append(field('How many', numberInput(p.n ?? 1, (v) => set(() => (p.n = v > 1 ? v : undefined)), 1, 99)));
      box.append(
        el('p', {
          className: 'note',
          textContent: 'Walking over it picks it up. It stays gone once taken. Put it on a cracked rock to hide it until a bomb breaks the rock.',
        }),
      );
    } else if (e.type === 'sign') {
      const p = e.props;
      const sprites = Object.keys(this.ctx.bank.data.sprites);
      box.append(field('Speaker name (optional)', textInput(p.name ?? '', (v) => set(() => (p.name = v || undefined)))));
      box.append(field('Sprite (blank = invisible look spot)', select(['', ...sprites], p.sprite ?? '', (v) => set(() => (p.sprite = v || undefined)))));
      box.append(field('Portrait', select(['', ...sprites], p.portrait ?? '', (v) => set(() => (p.portrait = v || undefined)))));
      box.append(checkbox('Solid', !!p.solid, (v) => set(() => (p.solid = v || undefined))));
      box.append(
        field(
          'Other sprite once a flag is set (sprite, flag)',
          el('div', { className: 'row' }, [
            select(['', ...sprites], p.spriteIf?.sprite ?? '', (v) =>
              set(() => (p.spriteIf = v ? { flag: p.spriteIf?.flag ?? '', sprite: v } : undefined)),
            ),
            textInput(p.spriteIf?.flag ?? '', (v) => set(() => p.spriteIf && (p.spriteIf.flag = v))),
          ]),
        ),
      );
      box.append(field('Text (blank line = new page)', linesArea(p.lines, (v) => set(() => (p.lines = v)))));
      box.append(this.dialogueField(p.dialogue, (v) => set(() => (p.dialogue = v as typeof p.dialogue))));
    } else {
      const p = e.props;
      const sprites = Object.keys(this.ctx.bank.data.sprites);
      box.append(field('Name', textInput(p.name, (v) => set(() => (p.name = v)))));
      box.append(field('Sprite', select(sprites, p.sprite, (v) => set(() => (p.sprite = v)))));
      box.append(field('Portrait (32×32)', select(['', ...sprites], p.portrait ?? '', (v) => set(() => (p.portrait = v || undefined)))));
      box.append(field('Dialogue (blank line = new page)', linesArea(p.lines, (v) => set(() => (p.lines = v)))));
      box.append(field('Gives item', select(['', ...Object.keys(ITEMS)], p.givesItem ?? '', (v) => set(() => (p.givesItem = v || undefined)))));
      box.append(field('Dialogue after giving the item', linesArea(p.linesAfter ?? [], (v) => set(() => (p.linesAfter = v)))));
      box.append(this.dialogueField(p.dialogue, (v) => set(() => (p.dialogue = v as typeof p.dialogue))));
    }
    box.append(button('Delete entity (Del)', () => this.deleteSelected()));
    return box;
  }

  private dialogueField(value: unknown, onChange: (v: unknown) => void): HTMLElement {
    const wrap = el('div');
    wrap.append(
      field('Dialogue script (JSON, optional, replaces the text above)', jsonArea(value, onChange, (msg) => this.ctx.status(msg, 'error'))),
      el('p', {
        className: 'note',
        textContent:
          'start: [{if, goto}], nodes: {name: {say: [...], do: [{give|take|coins|set|heal}], choices: [{text, goto, if}], goto}}. Conditions: has, notHas, flag, notFlag, coins, coinsBelow.',
      }),
    );
    return wrap;
  }

  private tileProps(id: number): HTMLElement {
    const { tiles, bank } = this.ctx;
    const t = tiles.data.tiles[id];
    const box = el('section');
    const set = (fn: () => void) => {
      fn();
      this.ctx.tilesChanged();
      this.buildPalette();
    };
    box.append(el('h3', { textContent: `Tile: ${t.name}` }));
    box.append(field('Layer', select(['ground', 'overlay'], t.layer, (v) => set(() => (t.layer = v as Layer)))));
    box.append(checkbox('Solid (blocks walking)', !!t.solid, (v) => set(() => (t.solid = v || undefined))));
    box.append(
      field(
        'Drawn on top of tile',
        select(['', ...tiles.data.tiles.slice(1).map((x) => x.name)], t.under ?? '', (v) => set(() => (t.under = v || undefined))),
      ),
    );
    box.append(field('Sprite', select(Object.keys(bank.data.sprites), t.sprite, (v) => set(() => (t.sprite = v)))));
    box.append(field('Category', textInput(t.category, (v) => set(() => (t.category = v || 'Custom')))));
    if (t.autotile) box.append(el('p', { className: 'note', textContent: 'Autotile: picks edges from its neighbours.' }));
    return box;
  }

  // ------------------------------------------------------------ editing
  private snapshot() {
    this.undoStack.push(JSON.stringify(this.map));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }

  private touched() {
    this.dirty = true;
    this.ctx.status('Unsaved changes', 'dirty');
  }

  /** Records undo, applies a change and refreshes the side panel. */
  change(fn: () => void, keepSelection = false) {
    const sel = this.selected ? this.map.entities.indexOf(this.selected) : -1;
    this.snapshot();
    fn();
    this.touched();
    if (keepSelection && sel >= 0) this.selected = this.map.entities[sel];
    this.buildProps();
  }

  undo(redo = false) {
    const from = redo ? this.redoStack : this.undoStack;
    const to = redo ? this.undoStack : this.redoStack;
    const s = from.pop();
    if (!s) return;
    to.push(JSON.stringify(this.map));
    this.map = JSON.parse(s);
    this.selected = null;
    this.touched();
    this.buildProps();
  }

  private idx(x: number, y: number) {
    return y * this.map.width + x;
  }

  private inMap(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.map.width && y < this.map.height;
  }

  private paintAt(x: number, y: number) {
    const { tiles } = this.ctx;
    if (this.tool === 'erase') {
      if (this.inMap(x, y)) this.map[this.layer][this.idx(x, y)] = 0;
      return;
    }
    if (this.brush.kind === 'tile') {
      if (!this.inMap(x, y)) return;
      const def = tiles.def(this.brush.id);
      if (def) this.map[def.layer][this.idx(x, y)] = this.brush.id;
      return;
    }
    const s = tiles.data.stamps[this.brush.index];
    for (let j = 0; j < s.h; j++)
      for (let i = 0; i < s.w; i++) {
        if (!this.inMap(x + i, y + j)) continue;
        const g = s.ground[j * s.w + i];
        const o = s.overlay[j * s.w + i];
        if (g) this.map.ground[this.idx(x + i, y + j)] = tiles.id(g);
        if (o) this.map.overlay[this.idx(x + i, y + j)] = tiles.id(o);
      }
  }

  private fill(x: number, y: number) {
    if (!this.inMap(x, y) || this.brush.kind !== 'tile') return;
    const def = this.ctx.tiles.def(this.brush.id);
    if (!def) return;
    const cells = this.map[def.layer];
    const from = cells[this.idx(x, y)];
    const to = this.brush.id;
    if (from === to) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop()!;
      if (!this.inMap(cx, cy) || cells[this.idx(cx, cy)] !== from) continue;
      cells[this.idx(cx, cy)] = to;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  private pick(x: number, y: number) {
    if (!this.inMap(x, y)) return;
    const i = this.idx(x, y);
    const id = this.map[this.layer][i] || this.map.ground[i];
    if (!id) return;
    this.brush = { kind: 'tile', id };
    this.selectedTile = id;
    this.tool = 'paint';
    this.buildToolbar();
    this.buildPalette();
    this.buildProps();
  }

  private entityAt(x: number, y: number): Entity | undefined {
    return [...this.map.entities].reverse().find((e) => e.x === x && e.y === y);
  }

  private placeEntity(x: number, y: number) {
    const id = `${this.entityBrush.type}_${Date.now().toString(36)}`;
    let e: Entity;
    const b = this.entityBrush;
    if (b.type === 'enemy') e = { id, type: 'enemy', x, y, props: { kind: b.kind } };
    else if (b.type === 'npc')
      e = { id, type: 'npc', x, y, props: { name: 'Pirate', sprite: 'walrus', portrait: 'walrus_portrait', lines: ['Ahoy there!'] } };
    else if (b.type === 'sign') e = { id, type: 'sign', x, y, props: { sprite: 'signpost', lines: ['A sign.'] } };
    else if (b.type === 'item') e = { id, type: 'item', x, y, props: { item: 'cracker' } };
    else {
      const target = this.ctx.maps.find((m) => m !== this.map.id) ?? this.map.id;
      e = { id, type: 'door', x, y, props: { targetMap: target, targetX: 1, targetY: 1, facing: 'down' } };
    }
    this.change(() => this.map.entities.push(e));
    this.selected = e;
    this.selectedTile = null;
    this.buildProps();
  }

  deleteSelected() {
    const e = this.selected;
    if (!e) return;
    this.change(() => (this.map.entities = this.map.entities.filter((x) => x !== e)));
    this.selected = null;
    this.buildProps();
  }

  private resize(w: number, h: number) {
    const m = this.map;
    if (w === m.width && h === m.height) return;
    this.change(() => {
      const base = m.ground[0] ?? 0;
      const ground = new Array(w * h).fill(base);
      const overlay = new Array(w * h).fill(0);
      for (let y = 0; y < Math.min(h, m.height); y++)
        for (let x = 0; x < Math.min(w, m.width); x++) {
          ground[y * w + x] = m.ground[y * m.width + x];
          overlay[y * w + x] = m.overlay[y * m.width + x];
        }
      m.width = w;
      m.height = h;
      m.ground = ground;
      m.overlay = overlay;
      m.entities = m.entities.filter((e) => e.x < w && e.y < h);
    });
  }

  // ------------------------------------------------------------ input
  private cellAt(ev: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    const wx = (ev.clientX - r.left - this.panX) / this.zoom;
    const wy = (ev.clientY - r.top - this.panY) / this.zoom;
    return { x: Math.floor(wx / TILE), y: Math.floor(wy / TILE) };
  }

  private bindCanvas() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (ev) => {
      c.setPointerCapture(ev.pointerId);
      if (ev.button === 1 || ev.button === 2) {
        this.drag = 'pan';
        this.dragStart = { x: ev.clientX, y: ev.clientY, panX: this.panX, panY: this.panY };
        return;
      }
      if (ev.button !== 0) return;
      const { x, y } = this.cellAt(ev);
      switch (this.tool) {
        case 'paint':
        case 'erase':
          this.snapshot();
          this.paintAt(x, y);
          this.touched();
          this.drag = 'paint';
          break;
        case 'fill':
          this.snapshot();
          this.fill(x, y);
          this.touched();
          break;
        case 'pick':
          this.pick(x, y);
          break;
        case 'start':
          if (this.inMap(x, y)) this.change(() => (this.map.playerStart = { x, y }));
          break;
        case 'select':
        case 'entity': {
          const hit = this.entityAt(x, y);
          if (hit) {
            this.selected = hit;
            this.selectedTile = null;
            this.snapshot();
            this.drag = 'entity';
            this.buildProps();
          } else if (this.tool === 'entity' && this.inMap(x, y)) this.placeEntity(x, y);
          else {
            this.selected = null;
            this.buildProps();
          }
        }
      }
    });
    c.addEventListener('pointermove', (ev) => {
      const cell = this.cellAt(ev);
      const moved = !this.hover || cell.x !== this.hover.x || cell.y !== this.hover.y;
      this.hover = cell;
      if (this.drag === 'pan') {
        this.panX = this.dragStart.panX + ev.clientX - this.dragStart.x;
        this.panY = this.dragStart.panY + ev.clientY - this.dragStart.y;
      } else if (this.drag === 'paint' && moved) this.paintAt(cell.x, cell.y);
      else if (this.drag === 'entity' && moved && this.selected && this.inMap(cell.x, cell.y)) {
        this.selected.x = cell.x;
        this.selected.y = cell.y;
        this.touched();
      }
    });
    const end = () => {
      if (this.drag === 'entity') this.buildProps();
      this.drag = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => (this.hover = null));
    c.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const r = c.getBoundingClientRect();
        const mx = ev.clientX - r.left;
        const my = ev.clientY - r.top;
        const z = Math.max(1, Math.min(8, this.zoom + (ev.deltaY < 0 ? 1 : -1)));
        if (z === this.zoom) return;
        this.panX = Math.round(mx - ((mx - this.panX) * z) / this.zoom);
        this.panY = Math.round(my - ((my - this.panY) * z) / this.zoom);
        this.zoom = z;
      },
      { passive: false },
    );
  }

  onKey(ev: KeyboardEvent): boolean {
    const k = ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && k === 'z') return this.undo(ev.shiftKey), true;
    if ((ev.ctrlKey || ev.metaKey) && k === 'y') return this.undo(true), true;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
    const toolKeys: Record<string, Tool> = { b: 'paint', e: 'erase', f: 'fill', i: 'pick', v: 'select' };
    if (toolKeys[k]) return this.setTool(toolKeys[k]), true;
    if (k === 'g') {
      this.showGrid = !this.showGrid;
      $<HTMLInputElement>('#show-grid').checked = this.showGrid;
      return true;
    }
    if (k === '1' || k === '2') {
      this.layer = k === '1' ? 'ground' : 'overlay';
      this.buildToolbar();
      return true;
    }
    if (k === 'delete' || k === 'backspace') return this.deleteSelected(), true;
    return false;
  }

  // ------------------------------------------------------------ drawing
  private animationTick(): number {
    const { tiles, bank } = this.ctx;
    let tick = 0;
    const seen = new Set<number>();
    for (const t of tiles.data.tiles) {
      const fps = t && bank.def(t.sprite)?.fps;
      if (!fps || seen.has(fps)) continue;
      seen.add(fps);
      tick += Math.floor(this.time * fps);
    }
    return tick;
  }

  render() {
    const c = this.canvas;
    const r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width) || c.height !== Math.round(r.height)) {
      c.width = Math.round(r.width);
      c.height = Math.round(r.height);
    }
    const g = this.g;
    const { tiles } = this.ctx;
    const m = this.map;
    if (!m) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0c0b14';
    g.fillRect(0, 0, c.width, c.height);
    g.setTransform(this.zoom, 0, 0, this.zoom, this.panX, this.panY);
    const W = m.width * TILE;
    const H = m.height * TILE;
    g.fillStyle = m.background ?? '#000';
    g.fillRect(0, 0, W, H);

    // only the tiles inside the canvas are drawn
    const x0 = Math.max(0, Math.floor(-this.panX / this.zoom / TILE));
    const y0 = Math.max(0, Math.floor(-this.panY / this.zoom / TILE));
    const x1 = Math.min(m.width - 1, Math.floor((c.width - this.panX) / this.zoom / TILE));
    const y1 = Math.min(m.height - 1, Math.floor((c.height - this.panY) / this.zoom / TILE));
    const drawLayer = (layer: Layer) => {
      g.save();
      g.translate(x0 * TILE, y0 * TILE);
      tiles.drawLayer(g, m, layer, x0 * TILE, y0 * TILE, (x1 - x0) * TILE, (y1 - y0) * TILE, this.time);
      g.restore();
    };
    drawLayer('ground');
    this.drawEntities(g);
    if (this.showOverlay) {
      if (this.layer === 'ground') g.globalAlpha = 0.75;
      drawLayer('overlay');
      g.globalAlpha = 1;
    }

    if (this.showSolid) {
      g.fillStyle = 'rgba(255,40,60,0.35)';
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = y * m.width + x;
          if (tiles.solid(m.ground[i]) || tiles.solid(m.overlay[i])) g.fillRect(x * TILE, y * TILE, TILE, TILE);
        }
    }

    if (this.showGrid && this.zoom >= 2) {
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = 1 / this.zoom;
      g.beginPath();
      for (let x = x0; x <= x1 + 1; x++) {
        g.moveTo(x * TILE, y0 * TILE);
        g.lineTo(x * TILE, (y1 + 1) * TILE);
      }
      for (let y = y0; y <= y1 + 1; y++) {
        g.moveTo(x0 * TILE, y * TILE);
        g.lineTo((x1 + 1) * TILE, y * TILE);
      }
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 1 / this.zoom;
    g.strokeRect(0, 0, W, H);

    const h = this.hover;
    if (h && !this.drag) {
      if (this.tool === 'paint' && this.brush.kind === 'stamp') {
        const s = tiles.data.stamps[this.brush.index];
        g.globalAlpha = 0.6;
        for (const layer of ['ground', 'overlay'] as const)
          s[layer].forEach((n, i) => n && tiles.draw(g, tiles.id(n), (h.x + (i % s.w)) * TILE, (h.y + Math.floor(i / s.w)) * TILE, this.time));
        g.globalAlpha = 1;
      } else if (this.tool === 'paint' && this.brush.kind === 'tile') {
        g.globalAlpha = 0.6;
        tiles.draw(g, this.brush.id, h.x * TILE, h.y * TILE, this.time);
        g.globalAlpha = 1;
      }
      g.strokeStyle = '#f0b840';
      g.lineWidth = 2 / this.zoom;
      g.strokeRect(h.x * TILE, h.y * TILE, TILE, TILE);
    }

    g.setTransform(1, 0, 0, 1, 0, 0);
    if (h && this.inMap(h.x, h.y)) {
      const i = this.idx(h.x, h.y);
      const gName = tiles.def(m.ground[i])?.name ?? '-';
      const oName = tiles.def(m.overlay[i])?.name ?? '-';
      const text = `${h.x}, ${h.y}   ground: ${gName}   overlay: ${oName}   zoom ${this.zoom}×`;
      g.font = '12px system-ui, sans-serif';
      g.fillStyle = '#0c0b14cc';
      g.fillRect(6, 6, g.measureText(text).width + 12, 20);
      g.fillStyle = '#dcd8f0';
      g.fillText(text, 12, 20);
    }
  }

  private drawEntities(g: CanvasRenderingContext2D) {
    const { bank } = this.ctx;
    for (const e of this.map.entities) {
      const px = e.x * TILE;
      const py = e.y * TILE;
      if (e.type === 'enemy') bank.draw(g, ENEMY_SPRITE[e.props.kind], 0, px, py - 2);
      else if (e.type === 'npc') bank.draw(g, e.props.sprite, 0, px, py - 9);
      else if (e.type === 'item') bank.draw(g, ITEMS[e.props.item]?.icon ?? 'chest_icon', 0, px, py - 2);
      else if (e.type === 'sign') {
        if (e.props.sprite) {
          const d = bank.def(e.props.sprite);
          bank.draw(g, e.props.sprite, 0, px + (TILE - (d?.w ?? TILE)) / 2, py + TILE - (d?.h ?? TILE));
        } else {
          g.fillStyle = 'rgba(120,200,255,0.3)';
          g.fillRect(px, py, TILE, TILE);
          drawText(g, '?', px + 5, py + 4, '#bfe8ff', '#000');
        }
      } else {
        g.fillStyle = 'rgba(255,200,40,0.35)';
        g.fillRect(px, py, TILE, TILE);
        g.strokeStyle = '#f0b840';
        g.lineWidth = 1;
        g.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
        drawText(g, `>${e.props.targetMap}`, px, py - 8, '#ffe08a', '#000');
      }
      if (e === this.selected) {
        g.strokeStyle = '#fff';
        g.lineWidth = 1;
        g.setLineDash([2, 2]);
        g.strokeRect(px - 1.5, py - 1.5, TILE + 3, TILE + 3);
        g.setLineDash([]);
      }
    }
    const s = this.map.playerStart;
    if (s) {
      g.globalAlpha = 0.8;
      bank.draw(g, 'hero_down', 0, s.x * TILE, s.y * TILE - 10);
      g.globalAlpha = 1;
      drawText(g, 'START', s.x * TILE - 6, s.y * TILE + 16, '#8ef', '#000');
    }
  }
}
