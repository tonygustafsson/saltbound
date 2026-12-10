import { drawText, textWidth } from '../shared/font.ts';
import { loadMap } from '../shared/io.ts';
import type { SpriteBank } from '../shared/sprites.ts';
import type { TileSet } from '../shared/tiles.ts';
import { DIR_VEC, TILE, type Dir, type Entity, type MapData } from '../shared/types.ts';
import { Bomb, ItemPickup, Npc, Sign, makeEnemy, type Coin, type Enemy, type Particle } from './actors.ts';
import { sfx } from './audio.ts';
import { Fog } from './fog.ts';
import { Effects } from './fx/effects.ts';
import type { Weather } from './fx/env.ts';
import { drawSquashed } from './fx/juice.ts';
import { FX, FX_LIST, saveFx, setAllFx, timed } from './fx/settings.ts';
import { Title } from './title.ts';
import { Voyage, type Pointer } from './voyage.ts';
import { Minimap } from './minimap.ts';
import type { Input } from './input.ts';
import { ITEMS } from './items.ts';
import { Player, PLAYER_H, PLAYER_W } from './player.ts';
import { runScript, scriptFor } from './script.ts';
import { Dialogue, drawFxMenu, drawGodMenu, drawHud, drawInventory, drawTalkPrompt } from './ui.ts';
import { overlap, World, type Box } from './world.ts';

export const VIEW_W = 320;
export const VIEW_H = 180;
const IRIS_TIME = 0.35;
/** How far outside the screen (in pixels) things are still drawn: sprites stick out above their feet. */
const CULL = 32;

type State = 'title' | 'play' | 'dialogue' | 'inventory' | 'god' | 'map' | 'fx' | 'transition' | 'dead' | 'chart' | 'voyage';

interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  id: number;
}
type DoorEntity = Entity & { type: 'door' };

/** What god mode can hand out, one at a time (doubloons have their own row). */
const GOD_ITEMS = Object.keys(ITEMS).filter((id) => !ITEMS[id].coins);
/** The row of the god menu that gives items. */
const GOD_ITEM_ROW = 2;

/** Removes, in place, the entries that fail `keep` (no new array every frame). */
function prune<T>(list: T[], keep: (item: T) => boolean) {
  let n = 0;
  for (const item of list) if (keep(item)) list[n++] = item;
  list.length = n;
}

/** A boulder sliding from one tile to the next. */
interface Slide {
  tile: number;
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  t: number;
}

/** A shaken tree, wiggling. ox, ty: the left trunk tile. rows: canopy rows above it. */
interface Shake {
  ox: number;
  ty: number;
  rows: number;
  t: number;
}

/** A little bit of text that floats up and fades, like "+1 Mango". */
interface Floater {
  x: number;
  y: number;
  t: number;
  text: string;
  colour: string;
}

interface Spawn {
  map: string;
  x: number;
  y: number;
  facing: Dir;
}

export class Game {
  state: State = 'play';
  time = 0;
  flags = new Set<string>();
  inventory: string[] = [];
  /** How many of each stackable item (sticks, gems, bombs) you carry. */
  counts: Record<string, number> = {};
  coins = 0;
  bombs: Bomb[] = [];
  shots: Shot[] = [];
  private shotCooldown = 0;
  /** God mode switches, for trying things out. */
  cheats = { invincible: false, noclip: false };
  mapList: string[] = [];
  private godIndex = 0;
  private godMap = 0;
  private godItem = 0;
  private godMsg = '';
  booms: { x: number; y: number; t: number }[] = [];
  private boomId = 0;
  world!: World;
  player = new Player(0, 0);
  enemies: Enemy[] = [];
  npcs: Npc[] = [];
  signs: Sign[] = [];
  pickups: ItemPickup[] = [];
  coinDrops: Coin[] = [];
  doors: DoorEntity[] = [];
  dialogue = new Dialogue();
  fog = new Fog(VIEW_W, VIEW_H);
  minimap: Minimap;
  particles: Particle[] = [];
  poofs: { x: number; y: number; t: number }[] = [];
  camX = 0;
  camY = 0;
  private shakeT = 0;
  private maps = new Map<string, MapData>();
  private checkpoint!: Spawn;
  private doorLock = true;
  private trans: { t: number; phase: 'out' | 'in'; target: Spawn; ready?: MapData } | null = null;
  private deadT = 0;
  private invIndex = 0;
  private pendingIntro: string[] | null = null;
  /** A short pause after a conversation, so a stray key press doesn't start it again. */
  private talkCool = 0;
  private pushT = 0;
  private slides: Slide[] = [];
  private shakes: Shake[] = [];
  floaters: Floater[] = [];
  private invMsg = '';
  /** npcBoxes(), worked out once and reused until something in it changes. */
  private obstacles: Box[] | null = null;
  /** The graphical extras (V switches them on and off). */
  fx = new Effects(VIEW_W, VIEW_H);
  title = new Title();
  /** A few frames of freeze when the cutlass connects, so hits feel solid. */
  private hitStop = 0;
  private fxIndex = 0;
  /** Set while the benchmark drives the game, so the normal loop keeps out of the way. */
  benchRunning = false;
  /** The sea chart and the sailing scene. */
  voyage = new Voyage();
  /** Which map the ship is moored at. */
  shipAt = 'island';
  /** A dialogue action asked for the sea chart, to open when the conversation ends. */
  chartPending = false;
  /** The ship's own tiles on each map she can moor at, so they can come back after she sails. */
  private shipTiles = new Map<string, number[]>();
  /** The mouse, in view pixels (the sea chart can be pointed at). */
  pointer: Pointer = { x: -1, y: -1, click: false };
  /** The last click was a finger: it leaves no hover behind once it has been read. */
  private fingerTap = false;

  constructor(
    public ctx: CanvasRenderingContext2D,
    public bank: SpriteBank,
    public tiles: TileSet,
    public input: Input,
  ) {
    this.dialogue.onPage = (page) => (this.player.holding = page?.item ?? null);
    this.minimap = new Minimap(tiles);
    const cv = ctx.canvas as HTMLCanvasElement;
    if (cv?.addEventListener) {
      const at = (e: MouseEvent) => {
        const r = cv.getBoundingClientRect();
        this.pointer.x = ((e.clientX - r.left) * VIEW_W) / r.width;
        this.pointer.y = ((e.clientY - r.top) * VIEW_H) / r.height;
      };
      // pointer events cover the mouse, fingers and pens alike
      cv.addEventListener('pointermove', at);
      cv.addEventListener('pointerdown', (e) => {
        at(e);
        this.pointer.click = true;
        this.fingerTap = e.pointerType !== 'mouse';
      });
      // a lifted finger also "leaves", so only the mouse clears the hover this way
      cv.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && (this.pointer.x = this.pointer.y = -1));
    }
  }

  // ------------------------------------------------------------ sailing
  openChart() {
    this.state = 'chart';
    this.pointer.click = false;
    this.voyage.openChart(this.shipAt);
    sfx.text();
  }

  /** Shows or hides the ship on a map she can moor at, as she is there or not. */
  private applyMooring(map: MapData) {
    const mo = map.mooring;
    if (!mo) return;
    let saved = this.shipTiles.get(map.id);
    if (!saved) {
      saved = [];
      for (let y = mo.y; y < mo.y + mo.h; y++) for (let x = mo.x; x < mo.x + mo.w; x++) saved.push(map.ground[y * map.width + x]);
      this.shipTiles.set(map.id, saved);
    }
    const here = this.shipAt === map.id;
    const sea = this.tiles.id('sea');
    let k = 0;
    for (let y = mo.y; y < mo.y + mo.h; y++) for (let x = mo.x; x < mo.x + mo.w; x++) map.ground[y * map.width + x] = here ? saved[k++] : (k++, sea);
  }

  /** Goes ashore wherever the ship is moored. `dark`: start from a black screen (after a voyage). */
  goAshore(dark = false) {
    const id = this.shipAt;
    this.getMap(id).then((m) => {
      const a = m.mooring?.ashore ?? { ...(m.playerStart ?? { x: 1, y: 1 }), facing: 'down' as Dir };
      this.travel({ map: id, x: a.x, y: a.y, facing: a.facing }, dark);
    });
  }


  // ------------------------------------------------------------ inventory
  addItem(id: string, n = 1) {
    if (ITEMS[id]?.stack) this.counts[id] = (this.counts[id] ?? 0) + n;
    if (!this.inventory.includes(id)) this.inventory.push(id);
  }

  removeItem(id: string, n = 1) {
    if (ITEMS[id]?.stack) {
      this.counts[id] = Math.max(0, (this.counts[id] ?? 0) - n);
      if (this.counts[id] > 0) return;
    }
    this.inventory = this.inventory.filter((i) => i !== id);
  }

  count(id: string): number {
    if (!this.inventory.includes(id)) return 0;
    return ITEMS[id]?.stack ? (this.counts[id] ?? 0) : 1;
  }

  // ------------------------------------------------------------ slingshot
  private shoot() {
    const p = this.player;
    if (this.count('slingshot') === 0 || this.shotCooldown > 0) return;
    this.shotCooldown = 0.35;
    const [dx, dy] = DIR_VEC[p.facing];
    this.shots.push({ x: p.x + dx * 6, y: p.y - 9 + dy * 4, vx: dx * 230, vy: dy * 230, life: 0.7, id: -1000 - ++this.boomId });
    sfx.sling();
  }

  /** Pebbles fly over water but stop at walls, rocks and trees. They hurt enemies and cut bushes. */
  private updateShots(dt: number) {
    const map = this.world.map;
    for (const s of this.shots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      const hit = { x: s.x - 3, y: s.y - 3, w: 6, h: 6 };
      const e = this.enemies.find((en) => !en.dead && overlap(hit, en.hurtBox()));
      if (e) {
        e.hurt(this, s.x - s.vx * 0.05, s.y - s.vy * 0.05, s.id);
        s.life = 0;
        continue;
      }
      // the pebble flies about 8 px above the ground
      const tx = Math.floor(s.x / TILE);
      const ty = Math.floor((s.y + 8) / TILE);
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) {
        s.life = 0;
        continue;
      }
      const i = ty * map.width + tx;
      const ground = this.tiles.def(map.ground[i]);
      if (ground?.cutTo) {
        this.cutTiles({ x: tx * TILE, y: ty * TILE, w: TILE, h: TILE });
        s.life = 0;
      } else if ((ground?.solid && !ground.autotile) || this.tiles.solid(map.overlay[i])) {
        this.burst(s.x, s.y, ['#9ea4b4', '#d2d6de']);
        s.life = 0;
      }
    }
    prune(this.shots, (s) => s.life > 0);
  }

  // ------------------------------------------------------------ god mode
  private godOptions(): { label: string; run?: () => void }[] {
    const p = this.player;
    const on = (b: boolean) => (b ? 'ON' : 'OFF');
    return [
      { label: `Invincible: ${on(this.cheats.invincible)}`, run: () => (this.cheats.invincible = !this.cheats.invincible) },
      { label: `Walk through walls: ${on(this.cheats.noclip)}`, run: () => (this.cheats.noclip = !this.cheats.noclip) },
      { label: `Give: < ${ITEMS[GOD_ITEMS[this.godItem]].name} >`, run: () => this.addItem(GOD_ITEMS[this.godItem]) },
      { label: '+10 bombs', run: () => this.addItem('bomb', 10) },
      { label: '+100 doubloons', run: () => (this.coins += 100) },
      {
        label: 'Extra heart',
        run: () => {
          p.maxHp += 2;
          p.hp = p.maxHp;
        },
      },
      { label: 'Full health', run: () => (p.hp = p.maxHp) },
      { label: 'Clear the fog on this map', run: () => this.fog.revealAll(this.world.map) },
      {
        label: 'Defeat every enemy here',
        run: () => {
          for (const e of this.enemies) this.burst(e.x, e.y - 6, e.colours);
          this.enemies = [];
        },
      },
      { label: `Time: ${this.fx.env.label()} (+3 hours)`, run: () => (this.fx.env.dayT = (this.fx.env.dayT + 0.125) % 1) },
      {
        label: `Weather: ${this.fx.env.weather} (change)`,
        run: () => {
          const order: Weather[] = ['clear', 'rain', 'storm'];
          this.fx.env.setWeather(order[(order.indexOf(this.fx.env.weather) + 1) % 3], true);
        },
      },
      {
        label: 'Patch the ship and open the sea chart',
        run: () => {
          this.flags.add('ship_patched');
          this.openChart();
        },
      },
      { label: `Go to map: < ${this.mapList[this.godMap] ?? this.world.map.id} >` },
      { label: 'Close' },
    ];
  }

  private updateGod() {
    const input = this.input;
    const opts = this.godOptions();
    if (input.pressed('down')) this.godIndex = (this.godIndex + 1) % opts.length;
    if (input.pressed('up')) this.godIndex = (this.godIndex + opts.length - 1) % opts.length;
    const mapRow = opts.length - 2;
    const n = this.mapList.length;
    // the item row: left and right choose what to give
    if (this.godIndex === GOD_ITEM_ROW) {
      const k = GOD_ITEMS.length;
      if (input.pressed('right')) this.godItem = (this.godItem + 1) % k;
      if (input.pressed('left')) this.godItem = (this.godItem + k - 1) % k;
      if (input.pressed('right') || input.pressed('left')) this.godMsg = '';
    }
    if (this.godIndex === mapRow && n) {
      if (input.pressed('right')) this.godMap = (this.godMap + 1) % n;
      if (input.pressed('left')) this.godMap = (this.godMap + n - 1) % n;
    }
    if (input.pressed('god') || input.pressed('cancel') || input.pressed('inventory')) {
      this.state = 'play';
      return;
    }
    if (!input.pressed('interact') && !input.pressed('attack')) return;
    const pick = opts[this.godIndex];
    if (this.godIndex === mapRow) {
      const id = this.mapList[this.godMap];
      if (!id) return;
      this.state = 'play';
      this.getMap(id).then((m) => {
        const s = m.playerStart ?? { x: Math.floor(m.width / 2), y: Math.floor(m.height / 2) };
        this.travel({ map: id, x: s.x, y: s.y, facing: 'down' });
      });
      return;
    }
    if (!pick.run) {
      this.state = 'play';
      return;
    }
    pick.run();
    if (this.state !== 'god') return;
    sfx.coin();
    this.godMsg = this.godIndex === GOD_ITEM_ROW ? `Got 1 ${ITEMS[GOD_ITEMS[this.godItem]].name}!` : 'Done!';
  }

  // ------------------------------------------------------------ effects menu
  private fxRows(): { label: string; on?: boolean; run: () => void }[] {
    return [
      ...FX_LIST.map((f) => ({ label: f.label, on: FX[f.key], run: () => (FX[f.key] = !FX[f.key]) })),
      { label: 'Everything on', run: () => setAllFx(true) },
      { label: 'Everything off', run: () => setAllFx(false) },
      { label: 'Measure what each one costs', run: () => (location.search = '?bench=1') },
      { label: 'Close', run: () => (this.state = 'play') },
    ];
  }

  private updateFxMenu() {
    const input = this.input;
    const rows = this.fxRows();
    if (input.pressed('down')) this.fxIndex = (this.fxIndex + 1) % rows.length;
    if (input.pressed('up')) this.fxIndex = (this.fxIndex + rows.length - 1) % rows.length;
    if (input.pressed('fx') || input.pressed('cancel')) {
      this.state = 'play';
      return;
    }
    if (input.pressed('interact') || input.pressed('attack')) {
      rows[this.fxIndex].run();
      saveFx();
      sfx.text();
    }
  }

  // ------------------------------------------------------------ bombs
  private dropBomb() {
    const p = this.player;
    if (this.count('bomb') <= 0 || this.bombs.length >= 2) return;
    this.removeItem('bomb');
    const [dx, dy] = { up: [0, -10], down: [0, 8], left: [-10, 0], right: [10, 0] }[p.facing];
    this.bombs.push(new Bomb(p.x + dx, p.y + dy));
  }

  /** Blows up: hurts everything close by and breaks cracked tiles. */
  explode(x: number, y: number) {
    sfx.boom();
    this.shake(0.4);
    this.booms.push({ x, y, t: 0 });
    this.fx.onExplode(x, y);
    this.burst(x, y, ['#ffffff', '#fff07a', '#e45a3e', '#6e7488']);
    const id = -++this.boomId;
    for (const e of this.enemies) {
      if (Math.hypot(e.x - x, e.y - 6 - y) < 30) {
        e.hurt(this, x, y, id);
        e.lastHit = -1;
        e.hurt(this, x, y, id);
      }
    }
    if (Math.hypot(this.player.x - x, this.player.y - 6 - y) < 22) this.player.hurt(this, x, y);
    const map = this.world.map;
    const tx0 = Math.floor(x / TILE);
    const ty0 = Math.floor(y / TILE);
    for (let ty = ty0 - 2; ty <= ty0 + 2; ty++)
      for (let tx = tx0 - 2; tx <= tx0 + 2; tx++) {
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
        const i = ty * map.width + tx;
        const to = this.tiles.def(map.ground[i])?.breakTo;
        if (!to || Math.hypot(tx * TILE + 8 - x, ty * TILE + 8 - y) > 30) continue;
        map.ground[i] = this.tiles.id(to);
        this.burst(tx * TILE + 8, ty * TILE + 8, ['#9ea4b4', '#6e7488', '#464a60']);
      }
  }

  // ------------------------------------------------------------ nudging things
  /** The tile just in front of the player's feet, `probe` pixels ahead. */
  private frontTile(probe: number) {
    const p = this.player;
    const [dx, dy] = DIR_VEC[p.facing];
    const fx = p.x + dx * (PLAYER_W / 2 + probe);
    const fy = p.y - PLAYER_H / 2 + dy * (PLAYER_H / 2 + probe);
    const tx = Math.floor(fx / TILE);
    const ty = Math.floor(fy / TILE);
    const map = this.world.map;
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;
    return { tx, ty, i: ty * map.width + tx, def: this.tiles.def(map.ground[ty * map.width + tx]) };
  }

  /** Walking into a boulder for a moment pushes it one tile, if there's room. */
  private updatePush(dt: number) {
    const p = this.player;
    const f = this.frontTile(2);
    const pushable = f?.def?.pushLeave;
    const aligned =
      f && (p.facing === 'left' || p.facing === 'right' ? Math.abs(p.y - PLAYER_H / 2 - (f.ty * TILE + 8)) <= 7 : Math.abs(p.x - (f.tx * TILE + 8)) <= 7);
    if (!f || !pushable || !aligned || !p.moving || !this.input.down(p.facing) || p.attackStep >= 0) {
      this.pushT = Math.min(0, this.pushT + dt);
      return;
    }
    this.pushT += dt;
    if (this.pushT < 0.3) return;
    const def = f.def!;
    const [dx, dy] = DIR_VEC[p.facing];
    const nx = f.tx + dx;
    const ny = f.ty + dy;
    const as = this.tiles.id(def.pushAs ?? def.name);
    if (!this.canPushTo(nx, ny, as)) {
      this.pushT = -0.8;
      this.say(f.tx * TILE + 8, f.ty * TILE - 2, "It won't budge.");
      return;
    }
    this.pushT = -0.15;
    const map = this.world.map;
    map.ground[f.i] = this.tiles.id(def.pushLeave!);
    this.slides.push({ tile: as, fx: f.tx, fy: f.ty, tx: nx, ty: ny, t: 0 });
    this.obstacles = null;
    sfx.thud();
    this.burst(f.tx * TILE + 8 - dx * 6, f.ty * TILE + 14 - dy * 6, ['#e2bb7c', '#c48f52', '#9ea4b4']);
  }

  /** A boulder can only roll onto the same kind of open ground it sits on, with nothing there. */
  private canPushTo(x: number, y: number, tile: number) {
    const map = this.world.map;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
    const i = y * map.width + x;
    const dest = this.tiles.def(map.ground[i]);
    const under = this.tiles.def(tile)?.under ?? '';
    if (!dest || dest.solid || dest.autotile || map.overlay[i]) return false;
    if (under && !dest.name.startsWith(under.replace(/\d+$/, ''))) return false;
    if (map.entities.some((e) => e.type !== 'enemy' && e.x === x && e.y === y)) return false;
    if (this.slides.some((s) => s.tx === x && s.ty === y)) return false;
    const box = { x: x * TILE, y: y * TILE, w: TILE, h: TILE };
    return ![...this.enemies.map((e) => e.box()), ...this.npcs.map((n) => n.box())].some((b) => overlap(box, b));
  }

  private updateSlides(dt: number) {
    const map = this.world.map;
    if (!this.slides.length) return;
    for (const s of this.slides) {
      s.t += dt / 0.2;
      if (s.t >= 1) map.ground[s.ty * map.width + s.tx] = s.tile;
    }
    const before = this.slides.length;
    prune(this.slides, (s) => s.t < 1);
    if (this.slides.length !== before) this.obstacles = null;
  }

  /** A tree trunk in front of the player that can be shaken. */
  private shakeTarget() {
    const f = this.frontTile(8);
    if (!f?.def?.shake) return null;
    return { ...f, ox: f.tx - (f.def.sx ?? 0) };
  }

  /** Shakes a tree: it wiggles, and the first time something falls out. */
  private shakeTree(t: NonNullable<ReturnType<Game['shakeTarget']>>) {
    const def = t.def!;
    const rows = def.sy ?? 1;
    const cx = t.ox * TILE + TILE;
    this.shakes.push({ ox: t.ox, ty: t.ty, rows, t: 0 });
    sfx.rustle();
    for (let k = 0; k < 8; k++) {
      const life = 0.5 + Math.random() * 0.4;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 24,
        y: (t.ty - rows) * TILE + 4 + Math.random() * 10,
        vx: (Math.random() - 0.5) * 40,
        vy: -10 - Math.random() * 20,
        life,
        max: life,
        colour: ['#4d9c3f', '#7cbd4a', '#b4dc6a'][k % 3],
      });
    }
    const flag = `shook_${this.world.map.id}_${t.ox}_${t.ty}`;
    if (this.flags.has(flag)) {
      this.say(cx, (t.ty - rows) * TILE, 'Nothing left.');
      return;
    }
    this.flags.add(flag);
    const what = def.shake!;
    const n = what === 'stick' ? (Math.random() < 0.5 ? 1 : 0) : what === 'mango' ? 1 + (Math.random() < 0.4 ? 1 : 0) : 1;
    if (!n) this.say(cx, (t.ty - rows) * TILE, 'Just leaves.');
    // things land on the player's side of the trunk
    const p = this.player;
    for (let k = 0; k < n; k++) this.dropItem(p.x + (p.x < cx ? 6 : -6) + (k ? 8 : 0), Math.min(p.y, t.ty * TILE + TILE + 6), what);
    if (Math.random() < 0.15) this.dropCoin(p.x, p.y - 2);
  }

  /** Drops an item from above, to be picked up by walking over it. */
  dropItem(x: number, y: number, item: string) {
    this.coinDrops.push({ kind: 'item', item, x, y, z: 30, vz: 0, vx: (Math.random() - 0.5) * 30, vy: Math.random() * 10, t: 0 });
  }

  /** Floating text above something. */
  say(x: number, y: number, text: string, colour = '#ffffff') {
    this.floaters.push({ x, y, t: 0, text, colour });
  }

  /** Only maps bigger than the screen have a map (N). */
  hasMinimap() {
    const m = this.world.map;
    return m.width * TILE > VIEW_W || m.height * TILE > VIEW_H;
  }

  /** The first weapon in the bag, if any. */
  weapon(): string | null {
    return this.inventory.find((i) => ITEMS[i]?.weapon) ?? null;
  }

  // ------------------------------------------------------------ maps
  async getMap(id: string): Promise<MapData> {
    let m = this.maps.get(id);
    if (!m) {
      m = await loadMap(id);
      this.maps.set(id, m);
    }
    return m;
  }

  /** Switches to a map and (re)creates its actors. Tile coords. */
  enter(map: MapData, spawn: Spawn) {
    // finish any boulder still rolling on the map we're leaving
    if (this.world) for (const s of this.slides) this.world.map.ground[s.ty * this.world.map.width + s.tx] = s.tile;
    this.slides = [];
    this.shakes = [];
    this.floaters = [];
    this.pushT = 0;
    this.obstacles = null;
    this.applyMooring(map);
    this.world = new World(map, this.tiles);
    this.enemies = [];
    this.npcs = [];
    this.signs = [];
    this.pickups = [];
    this.doors = [];
    this.bombs = [];
    this.booms = [];
    for (const e of map.entities) {
      if (e.type === 'enemy') this.enemies.push(makeEnemy(e));
      else if (e.type === 'npc') this.npcs.push(new Npc(e));
      else if (e.type === 'sign') this.signs.push(new Sign(e));
      else if (e.type === 'door') {
        const mo = map.mooring;
        const inShip = mo && e.x >= mo.x && e.x < mo.x + mo.w && e.y >= mo.y && e.y < mo.y + mo.h;
        if (!inShip || this.shipAt === map.id) this.doors.push(e);
      }
      else if (e.type === 'item' && !this.flags.has(this.pickupFlag(e)) && ITEMS[e.props.item])
        this.pickups.push(new ItemPickup(e, ITEMS[e.props.item].icon));
    }
    const p = this.player;
    p.x = spawn.x * TILE + TILE / 2;
    p.y = spawn.y * TILE + TILE - 2;
    p.facing = spawn.facing;
    p.attackStep = -1;
    p.knockT = 0;
    this.particles = [];
    this.poofs = [];
    this.coinDrops = [];
    this.checkpoint = spawn;
    this.doorLock = true;
    if (map.intro?.length && !this.flags.has(`intro_${map.id}`)) {
      this.flags.add(`intro_${map.id}`);
      this.pendingIntro = map.intro;
    }
    this.fog.reveal(map, p.x, p.y - 8);
    this.updateCamera();
    this.fx.enter(this, map);
  }

  private pickupFlag(e: Entity) {
    return `got_${this.world.map.id}_${e.id}`;
  }

  /** Things the player and enemies cannot walk through. Shared and cached: don't change the array. */
  npcBoxes(): Box[] {
    if (this.obstacles) return this.obstacles;
    const boxes = this.npcs.map((n) => n.box());
    for (const s of this.slides) boxes.push({ x: s.tx * TILE, y: s.ty * TILE, w: TILE, h: TILE });
    for (const s of this.signs) {
      const b = s.box();
      if (b) boxes.push(b);
    }
    return (this.obstacles = boxes);
  }

  shake(t: number) {
    this.shakeT = Math.max(this.shakeT, t);
  }

  die() {
    this.state = 'dead';
    this.deadT = 0;
  }

  burst(x: number, y: number, colours: string[]) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 30 + Math.random() * 70;
      const life = 0.3 + Math.random() * 0.4;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, life, max: life, colour: colours[i % colours.length] });
    }
    this.poofs.push({ x, y, t: 0 });
  }

  dropCoin(x: number, y: number, kind: 'coin' | 'heart' = 'coin') {
    const a = Math.random() * Math.PI * 2;
    this.coinDrops.push({ kind, x, y, z: 0, vz: 90, vx: Math.cos(a) * 30, vy: Math.sin(a) * 20, t: 0 });
  }

  /** The sword cuts bushes and tall grass it touches. */
  private cutTiles(sword: Box) {
    const map = this.world.map;
    const x0 = Math.floor((sword.x + 3) / TILE);
    const x1 = Math.floor((sword.x + sword.w - 3) / TILE);
    const y0 = Math.floor((sword.y + 3) / TILE);
    const y1 = Math.floor((sword.y + sword.h - 3) / TILE);
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
        const i = ty * map.width + tx;
        const to = this.tiles.def(map.ground[i])?.cutTo;
        if (!to) continue;
        map.ground[i] = this.tiles.id(to);
        const cx = tx * TILE + 8;
        const cy = ty * TILE + 10;
        this.burst(cx, cy, ['#4d9c3f', '#7cbd4a', '#b4dc6a', '#2f7d3a']);
        sfx.cut();
        const r = Math.random();
        if (r < 0.1) this.dropCoin(cx, cy + 4, 'heart');
        else if (r < 0.3) this.dropCoin(cx, cy + 4);
      }
  }

  // ------------------------------------------------------------ talking
  private talkTarget(): { x: number; y: number; talk: () => void } | undefined {
    const reach = this.player.reachBox();
    const npc = this.npcs.find((n) => overlap(reach, { x: n.x - 8, y: n.y - 20, w: 16, h: 20 }));
    if (npc) return { x: npc.x, y: npc.y - 24, talk: () => this.talk(npc.props, { name: npc.props.name, portrait: npc.props.portrait }) };
    const sign = this.signs.find((s) => overlap(reach, s.reachBox()));
    if (sign) {
      const s = sign.sprite(this);
      const h = s ? (this.bank.def(s)?.h ?? 16) : 8;
      return { x: sign.x, y: sign.y - h, talk: () => this.talk(sign.props, { name: sign.props.name, portrait: sign.props.portrait }) };
    }
    const tree = this.shakeTarget();
    if (tree) return { x: tree.ox * TILE + TILE, y: (tree.ty - (tree.def!.sy ?? 1)) * TILE + 6, talk: () => this.shakeTree(tree) };
    const rock = this.frontTile(2);
    if (rock?.def?.pushLeave)
      return { x: rock.tx * TILE + 8, y: rock.ty * TILE, talk: () => this.say(rock.tx * TILE + 8, rock.ty * TILE - 2, 'Heavy... try walking into it.') };
    return undefined;
  }

  private talk(props: Parameters<typeof scriptFor>[0], speaker: { name?: string; portrait?: string }) {
    this.state = 'dialogue';
    runScript(this, scriptFor(props), speaker, () => {
      this.state = 'play';
      this.talkCool = 0.7;
      if (this.chartPending) {
        this.chartPending = false;
        this.openChart();
      }
    });
  }

  private startDoor(door: DoorEntity) {
    const { targetMap, targetX, targetY, facing, ashore } = door.props;
    if (ashore) return this.goAshore();
    this.travel({ map: targetMap, x: targetX, y: targetY, facing });
  }

  /** Irises out, loads the map, then irises in at the target. */
  travel(target: Spawn, dark = false) {
    this.trans = { t: dark ? IRIS_TIME : 0, phase: 'out', target };
    this.state = 'transition';
    if (!dark) sfx.door();
    this.getMap(target.map).then(
      (m) => this.trans && (this.trans.ready = m),
      (err) => {
        console.error(err);
        this.trans = null;
        this.state = 'play';
      },
    );
  }

  // ------------------------------------------------------------ update
  update(dt: number) {
    this.time += dt;
    if (this.shakeT > 0) this.shakeT -= dt;
    const p = this.player;
    const input = this.input;
    // hit-stop: the world holds its breath for a few frames
    if (this.hitStop > 0 && this.state === 'play') {
      this.hitStop -= dt;
      return;
    }

    switch (this.state) {
      case 'title':
        this.title.update(dt);
        if (this.title.leaving < 0 && input.anyPressed()) {
          this.title.leaving = 0;
          sfx.door();
        }
        if (this.title.done) this.state = 'play';
        return;
      case 'fx':
        this.updateFxMenu();
        break;
      case 'chart': {
        const res = this.voyage.updateChart(input, this.pointer, dt);
        if (this.pointer.click && this.fingerTap) this.pointer.x = this.pointer.y = -1;
        this.pointer.click = false;
        if (res === 'close') this.state = 'play';
        else if (res) {
          this.voyage.startSail(this.shipAt, res.sail);
          this.shipAt = res.sail.map;
          this.state = 'voyage';
        }
        break;
      }
      case 'voyage':
        if (this.voyage.updateSail(input, dt)) {
          // black until the new island has loaded, then it irises in at the jetty
          this.trans = { t: IRIS_TIME, phase: 'out', target: { map: this.shipAt, x: 0, y: 0, facing: 'right' } };
          this.state = 'transition';
          this.goAshore(true);
        }
        return;
      case 'play': {
        if (this.pendingIntro) {
          const intro = this.pendingIntro;
          this.pendingIntro = null;
          this.state = 'dialogue';
          this.dialogue.open(intro, {}, () => (this.state = 'play'));
          break;
        }
        if (input.pressed('inventory')) {
          this.state = 'inventory';
          this.invIndex = 0;
          break;
        }
        if (input.pressed('map') && this.hasMinimap()) {
          this.state = 'map';
          this.minimap.invalidate();
          break;
        }
        if (input.pressed('fx')) {
          this.state = 'fx';
          break;
        }
        if (input.pressed('god')) {
          this.state = 'god';
          this.godMsg = '';
          const here = this.mapList.indexOf(this.world.map.id);
          if (here >= 0) this.godMap = here;
          break;
        }
        p.update(this, dt);
        this.fx.update(this, dt);
        this.updatePush(dt);
        this.fog.reveal(this.world.map, p.x, p.y - 8);
        for (const e of this.enemies) e.update(this, dt);
        const sword = p.swordBox();
        const body = p.box();
        const hurtBox = { x: body.x + 1, y: body.y - 6, w: body.w - 2, h: body.h + 4 };
        if (sword) this.cutTiles(sword);
        for (const e of this.enemies) {
          if (sword && overlap(sword, e.hurtBox())) {
            if (e.hurt(this, p.x, p.y - 8, p.attackId) && FX.hitStop) this.hitStop = Math.max(this.hitStop, e.dead ? 0.1 : 0.06);
          }
          else if (!e.dead && overlap(hurtBox, e.box())) p.hurt(this, e.x, e.y);
        }
        prune(this.enemies, (e) => !e.dead);

        // slingshot
        if (this.shotCooldown > 0) this.shotCooldown -= dt;
        if (input.pressed('shoot')) this.shoot();
        this.updateShots(dt);

        // bombs
        if (input.pressed('bomb')) this.dropBomb();
        prune(this.bombs, (b) => b.update(this, dt));
        if (this.state !== 'play') break;

        // item pickups
        const pick = this.pickups.find((it) => !it.hidden(this) && overlap(body, it.box()));
        if (pick && this.state === 'play') {
          this.pickups = this.pickups.filter((it) => it !== pick);
          this.flags.add(this.pickupFlag(pick.entity));
          const id = pick.entity.props.item;
          const n = pick.entity.props.n ?? 1;
          const def = ITEMS[id];
          let text: string;
          if (def.coins) {
            this.coins += def.coins * n;
            sfx.coin();
            text = `You found a ${def.name}! (+${def.coins * n} doubloons)`;
          } else {
            const first = this.count(id) === 0;
            this.addItem(id, n);
            const what = n > 1 ? `${n} ${def.plural ?? def.name + 's'}` : def.stack ? `a ${def.name}` : `the ${def.name}`;
            text = `You found ${what}!`;
            if (def.stack) text += ` (You have ${this.count(id)}.)`;
            if (def.hint && first) text += ' ' + def.hint;
          }
          this.state = 'dialogue';
          this.dialogue.show([{ text, item: id }], { onDone: () => (this.state = 'play') });
          break;
        }

        if (this.talkCool > 0) this.talkCool -= dt;
        else if (this.state === 'play' && input.pressed('interact')) this.talkTarget()?.talk();
        if (this.state === 'play') {
          const feet = { x: p.x - 1, y: p.y - 5, w: 2, h: 2 };
          const door = this.doors.find((d) => overlap(feet, { x: d.x * TILE, y: d.y * TILE, w: TILE, h: TILE }));
          if (!door) this.doorLock = false;
          else if (!this.doorLock) this.startDoor(door);
        }
        break;
      }
      case 'dialogue':
        this.dialogue.update(input, dt);
        break;
      case 'god':
        this.updateGod();
        break;
      case 'map':
        if (input.pressed('map') || input.pressed('cancel') || input.pressed('inventory') || input.pressed('interact')) this.state = 'play';
        break;
      case 'inventory': {
        const n = this.inventory.length;
        const sel = this.inventory[this.invIndex];
        const food = ITEMS[sel]?.food;
        if (food && input.pressed('interact')) {
          if (p.hp >= p.maxHp) this.invMsg = "You're full. Save it for later.";
          else {
            this.removeItem(sel);
            p.hp = Math.min(p.maxHp, p.hp + food);
            sfx.munch();
            this.invMsg = `Yum! You ate a ${ITEMS[sel].name.toLowerCase()}.`;
            if (this.invIndex >= this.inventory.length) this.invIndex = Math.max(0, this.inventory.length - 1);
          }
          break;
        }
        if (n) {
          if (input.pressed('left') || input.pressed('right') || input.pressed('up') || input.pressed('down')) this.invMsg = '';
          if (input.pressed('right')) this.invIndex = (this.invIndex + 1) % n;
          if (input.pressed('left')) this.invIndex = (this.invIndex + n - 1) % n;
          if (input.pressed('down')) this.invIndex = Math.min(n - 1, this.invIndex + 8);
          if (input.pressed('up')) this.invIndex = Math.max(0, this.invIndex - 8);
        }
        if (input.pressed('inventory') || input.pressed('cancel') || input.pressed('interact')) {
          this.state = 'play';
          this.invMsg = '';
        }
        break;
      }
      case 'transition': {
        const t = this.trans!;
        t.t += dt;
        if (t.phase === 'out' && t.t >= IRIS_TIME && t.ready) {
          this.enter(t.ready, t.target);
          t.phase = 'in';
          t.t = 0;
        } else if (t.phase === 'in' && t.t >= IRIS_TIME) {
          this.trans = null;
          this.state = 'play';
        }
        break;
      }
      case 'dead':
        this.deadT += dt;
        if (this.deadT > 2.8) {
          p.hp = p.maxHp;
          p.invuln = 0;
          const cp = this.checkpoint;
          this.getMap(cp.map).then((m) => {
            this.enter(m, cp);
            this.state = 'play';
          });
          this.deadT = -999;
        }
        break;
    }

    // coins bounce, then wait to be collected
    for (const c of this.coinDrops) {
      c.t += dt;
      if (c.land !== undefined) c.land += dt;
      if (c.z > 0 || c.vz > 0) {
        c.vz -= 400 * dt;
        c.z = Math.max(0, c.z + c.vz * dt);
        if (c.z === 0) {
          if (c.vz < -40) c.land = 0;
          c.vz = Math.abs(c.vz) > 40 ? -c.vz * 0.4 : 0;
        }
        this.world.move(c, 4, 4, c.vx * dt, c.vy * dt);
      }
      if (this.state === 'play' && c.t > 0.3 && c.z === 0 && Math.hypot(c.x - p.x, c.y - p.y) < 11) {
        c.t = 99;
        if (c.kind === 'heart') p.hp = Math.min(p.maxHp, p.hp + 2);
        else if (c.kind === 'item' && c.item && ITEMS[c.item]) {
          this.addItem(c.item);
          this.say(c.x, c.y - 20, `+1 ${ITEMS[c.item].name}`, '#fff07a');
        } else this.coins++;
        sfx.coin();
      }
    }
    // fruit stays put until you pick it up; coins and hearts fade after a while
    prune(this.coinDrops, (c) => c.t < 12 || (c.kind === 'item' && c.t < 90));
    this.updateSlides(dt);
    for (const s of this.shakes) s.t += dt;
    prune(this.shakes, (s) => s.t < 0.45);
    for (const f of this.floaters) f.t += dt;
    prune(this.floaters, (f) => f.t < 1.3);

    for (const q of this.particles) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vx *= 0.92;
      q.vy = q.vy * 0.92 + 160 * dt;
      q.life -= dt;
    }
    prune(this.particles, (q) => q.life > 0);
    for (const f of this.poofs) f.t += dt;
    for (const b of this.booms) b.t += dt;
    prune(this.booms, (b) => b.t < 0.3);
    prune(this.poofs, (f) => f.t < 0.33);
    this.updateCamera();
  }

  private updateCamera() {
    const p = this.player;
    const mw = this.world.pixelW;
    const mh = this.world.pixelH;
    const fit = (target: number, size: number, view: number) =>
      size <= view ? Math.floor((size - view) / 2) : Math.max(0, Math.min(size - view, Math.round(target)));
    this.camX = fit(p.x - VIEW_W / 2, mw, VIEW_W);
    this.camY = fit(p.y - 12 - VIEW_H / 2, mh, VIEW_H);
  }

  // ------------------------------------------------------------ render
  render() {
    const { ctx, world, tiles, bank } = this;
    if (this.state === 'title') {
      timed('titleScreen', () => this.title.draw(ctx, bank));
      return;
    }
    (ctx.canvas as HTMLCanvasElement).style && ((ctx.canvas as HTMLCanvasElement).style.cursor = this.state === 'chart' && this.voyage.hover ? 'pointer' : '');
    if (this.state === 'chart') return this.voyage.drawChart(ctx);
    if (this.state === 'voyage') return this.voyage.drawSail(ctx, bank);
    const map = world.map;
    let cx = this.camX;
    let cy = this.camY;
    if (this.shakeT > 0) {
      cx += Math.round((Math.random() - 0.5) * 4);
      cy += Math.round((Math.random() - 0.5) * 4);
    }
    // things further than `margin` pixels outside the screen are not drawn
    const seen = (x: number, y: number, margin = CULL) =>
      x > cx - margin && x < cx + VIEW_W + margin && y > cy - margin && y < cy + VIEW_H + margin * 2;
    ctx.fillStyle = map.background ?? '#000';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    tiles.drawLayer(ctx, map, 'ground', cx, cy, VIEW_W, VIEW_H, this.time);
    this.fx.drawGround(ctx, this, cx, cy);

    for (const c of this.coinDrops) {
      if (!seen(c.x, c.y)) continue;
      if (c.t > 9 && c.kind !== 'item' && Math.floor(c.t * 8) % 2) continue;
      ctx.fillStyle = 'rgba(10,10,30,0.3)';
      ctx.fillRect(Math.round(c.x - cx) - 3, Math.round(c.y - cy) - 1, 6, 2);
      const [name, frame, ox, oy] =
        c.kind === 'item'
          ? [ITEMS[c.item ?? '']?.icon ?? '', 0, 8, 14]
          : c.kind === 'heart'
            ? ['heart', 0, 4, 9]
            : ['coin', Math.floor(this.time * 10 + c.x) % 4, 4, 8];
      const img = bank.frame(name, frame);
      if (!img) continue;
      // squashes flat for a moment each time it lands, stretches while it flies
      let sx = 1;
      let sy = 1;
      if (FX.squash) {
        if (c.land !== undefined && c.land < 0.16) {
          const k = 1 - c.land / 0.16;
          sx = 1 + 0.45 * k;
          sy = 1 - 0.35 * k;
        } else if (c.z > 0) {
          sx = 0.85;
          sy = 1.2;
        }
      }
      if (sx === 1 && sy === 1) bank.draw(ctx, name, frame, c.x - cx - ox, c.y - cy - oy - c.z);
      else timed('squash', () => drawSquashed(ctx, img, Math.round(c.x - cx - ox), Math.round(c.y - cy - oy - c.z), sx, sy));
    }

    for (const s of this.slides) {
      const k = Math.min(1, s.t);
      const x = (s.fx + (s.tx - s.fx) * k) * TILE - cx;
      const y = (s.fy + (s.ty - s.fy) * k) * TILE - cy;
      tiles.draw(ctx, s.tile, Math.round(x), Math.round(y), this.time, undefined, undefined, 0, 0, 3);
    }

    const actors: (Sign | ItemPickup | Bomb | Npc | Enemy | Player)[] = [this.player];
    for (const list of [this.signs, this.pickups, this.bombs, this.npcs, this.enemies])
      for (const a of list) if (seen(a.x, a.y) && !(a instanceof ItemPickup && a.hidden(this))) actors.push(a);
    actors.sort((a, b) => a.y - b.y);
    for (const a of actors) a.drawShadow(ctx, cx, cy);
    for (const a of actors) a.draw(ctx, this, cx, cy);
    for (const s of this.shots) {
      if (!seen(s.x, s.y)) continue;
      ctx.fillStyle = 'rgba(10,10,30,0.3)';
      ctx.fillRect(Math.round(s.x - cx) - 1, Math.round(s.y - cy) + 7, 3, 1);
      ctx.fillStyle = '#140c1c';
      ctx.fillRect(Math.round(s.x - cx) - 2, Math.round(s.y - cy) - 1, 4, 3);
      ctx.fillRect(Math.round(s.x - cx) - 1, Math.round(s.y - cy) - 2, 2, 5);
      ctx.fillStyle = '#9ea4b4';
      ctx.fillRect(Math.round(s.x - cx) - 1, Math.round(s.y - cy) - 1, 2, 3);
      ctx.fillStyle = '#d2d6de';
      ctx.fillRect(Math.round(s.x - cx) - 1, Math.round(s.y - cy) - 1, 1, 1);
    }

    tiles.drawLayer(ctx, map, 'overlay', cx, cy, VIEW_W, VIEW_H, this.time);
    // shaken trees wiggle their canopies
    for (const s of this.shakes) {
      const off = Math.round(Math.sin(s.t * 45) * 2 * (1 - s.t / 0.45));
      for (let r = 1; r <= s.rows; r++)
        for (let i = 0; i < 2; i++) {
          const y = s.ty - r;
          const x = s.ox + i;
          if (y < 0 || x >= map.width) continue;
          const id = map.overlay[y * map.width + x];
          if (id) tiles.draw(ctx, id, x * TILE - cx + off, y * TILE - cy, this.time, undefined, undefined, 0, 0, 3);
        }
    }
    this.fx.drawSky(ctx, this, cx, cy);
    this.fog.draw(ctx, map, cx, cy, this.time);
    this.fx.drawLighting(ctx, this, cx, cy);

    for (const b of this.booms) if (seen(b.x, b.y)) bank.draw(ctx, 'boom', Math.min(3, Math.floor(b.t * 14)), b.x - cx - 16, b.y - cy - 16);
    for (const f of this.poofs) if (seen(f.x, f.y)) bank.draw(ctx, 'poof', Math.floor(f.t * 12), f.x - cx - 8, f.y - cy - 8);
    for (const q of this.particles) {
      if (!seen(q.x, q.y, 2)) continue;
      ctx.globalAlpha = Math.min(1, (q.life / q.max) * 1.5);
      ctx.fillStyle = q.colour;
      ctx.fillRect(Math.round(q.x - cx), Math.round(q.y - cy), 2, 2);
    }
    ctx.globalAlpha = 1;
    for (const f of this.floaters) {
      if (!seen(f.x, f.y, 100)) continue;
      ctx.globalAlpha = Math.min(1, (1.3 - f.t) * 2.5);
      const w = textWidth(f.text);
      drawText(ctx, f.text, Math.round(f.x - cx - w / 2), Math.round(f.y - cy - f.t * 14), f.colour, '#0b0b18');
    }
    ctx.globalAlpha = 1;
    this.fx.drawTop(ctx, this, cx, cy);

    if (this.state === 'play') {
      const t = this.talkTarget();
      if (t) drawTalkPrompt(ctx, Math.round(t.x - cx), Math.round(t.y - cy) - 14, this.time);
    }

    drawHud(ctx, bank, this.player.hp, this.player.maxHp, this.coins, this.weapon(), this.count('bomb'), this.count('slingshot') > 0);
    if (this.state === 'map') this.minimap.drawFull(ctx, map, this.fog.seenGrid(map), this.player.x / TILE, (this.player.y - 6) / TILE, this.doors, this.time);
    this.dialogue.draw(ctx, bank);
    if (this.state === 'god') drawGodMenu(ctx, this.godOptions().map((o) => o.label), this.godIndex, this.godMsg);
    if (this.state === 'fx') drawFxMenu(ctx, this.fxRows(), this.fxIndex);
    if (this.state === 'inventory') drawInventory(ctx, bank, this.inventory, this.invIndex, this.coins, (id) => this.count(id), this.invMsg);

    if (this.trans) {
      const k = Math.min(1, this.trans.t / IRIS_TIME);
      const r = (this.trans.phase === 'out' ? 1 - k : k) * 200;
      const px = Math.round(this.player.x - cx);
      const py = Math.round(this.player.y - cy) - 12;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.rect(0, 0, VIEW_W, VIEW_H);
      ctx.arc(px, py, Math.max(0.1, r), 0, Math.PI * 2, true);
      ctx.fill('evenodd');
    }

    if (this.state === 'dead') {
      const a = Math.min(1, Math.max(0, this.deadT) / 1.2);
      ctx.fillStyle = `rgba(10,20,50,${a * 0.85})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      if (this.deadT > 1) {
        const msg = 'Blow me down... you fainted!';
        drawText(ctx, msg, Math.round((VIEW_W - textWidth(msg)) / 2), 86, '#ffffff', '#000000');
      }
    }
  }
}
