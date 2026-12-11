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
import { type Control, DevPanel } from './devpanel.ts';
import { drawSquashed } from './fx/juice.ts';
import { FX, FX_LIST, saveFx, setAllFx, timed } from './fx/settings.ts';
import { Title } from './title.ts';
import { Voyage, type Pointer } from './voyage.ts';
import { Minimap } from './minimap.ts';
import { slotKey, type Input } from './input.ts';
import { PauseMenu } from './pause.ts';
import { canSlot, ITEMS } from './items.ts';
import { Player, PLAYER_H, PLAYER_W } from './player.ts';
import { clearSave, hasSave, packFog, readSave, SAVE_VERSION, unpackFog, writeSave, type SaveData } from './save.ts';
import { runScript, scriptFor } from './script.ts';
import { AreaBanner, Dialogue, drawHelp, drawHud, drawInventory, drawTalkPrompt, hints, onStage } from './ui.ts';
import { overlap, World, type Box } from './world.ts';
import { STAGE_H, stageX, view } from './view.ts';

const IRIS_TIME = 0.35;
/** How far outside the screen (in pixels) things are still drawn: sprites stick out above their feet. */
const CULL = 32;

type State = 'title' | 'play' | 'pause' | 'dialogue' | 'inventory' | 'god' | 'map' | 'fx' | 'help' | 'transition' | 'dead' | 'chart' | 'voyage';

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
const WEATHERS: Weather[] = ['clear', 'rain', 'storm'];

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
  /** What is on the Q and R keys (items picked in the bag), or null. */
  slots: (string | null)[] = [null, null];
  /** How many of each stackable item (sticks, gems, bombs) you carry. */
  counts: Record<string, number> = {};
  coins = 0;
  bombs: Bomb[] = [];
  shots: Shot[] = [];
  private shotCooldown = 0;
  /** God mode switches, for trying things out. */
  cheats = { invincible: false, noclip: false };
  mapList: string[] = [];
  private godMap = 0;
  private godItem = 0;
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
  fog = new Fog(view.w, view.h);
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
  fx = new Effects(view.w, view.h);
  title = new Title();
  /** A few frames of freeze when the cutlass connects, so hits feel solid. */
  private hitStop = 0;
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
  /**
   * Autosave is on once a game has been picked on the title screen. It stays
   * off in the editor's play-tests, the benchmark and ?state= test runs, so
   * they never overwrite the player's saved game.
   */
  saving = false;
  private saveT = 0;
  /** What was picked on the title screen, while it fades out. */
  private titlePick: 'continue' | 'new' | null = null;
  private titleStarted = false;
  /** Each map's tiles as loaded, to tell what the player has changed since. */
  private pristine = new Map<string, number[]>();
  /** The mouse, in view pixels (the sea chart can be pointed at). */
  pointer: Pointer = { x: -1, y: -1, click: false };
  /** The last click was a finger: it leaves no hover behind once it has been read. */
  private fingerTap = false;
  /** The pause menu (Esc). */
  pause: PauseMenu;
  /** The help screen was opened from the pause menu, so closing it goes back there. */
  private helpFromPause = false;
  /** The place name shown for a moment on arrival. */
  banner = new AreaBanner();
  /** The game was left for the title screen, so a new game has to be set up from scratch. */
  private playedBefore = false;
  /** Stepping ashore after a voyage (the island's name is shown every time). */
  private landing = false;

  constructor(
    public ctx: CanvasRenderingContext2D,
    public bank: SpriteBank,
    public tiles: TileSet,
    public input: Input,
  ) {
    this.dialogue.onPage = (page) => (this.player.holding = page?.item ?? null);
    this.pause = new PauseMenu(input);
    this.minimap = new Minimap(tiles);
    const cv = ctx.canvas as HTMLCanvasElement;
    if (cv?.addEventListener) {
      const at = (e: MouseEvent) => {
        const r = cv.getBoundingClientRect();
        this.pointer.x = ((e.clientX - r.left) * view.w) / r.width;
        this.pointer.y = ((e.clientY - r.top) * view.h) / r.height;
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

  /** The window changed size, and with it the view (see view.ts). */
  resize() {
    this.fog.resize(view.w, view.h);
    this.fx.resize(view.w, view.h);
    if (this.world) this.updateCamera();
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
    const isNew = !this.inventory.includes(id);
    if (isNew) this.inventory.push(id);
    // the first time you get a tool (bombs, the slingshot), it goes on a free key
    if (isNew && ITEMS[id]?.tool && !this.slots.includes(id)) {
      const free = this.slots.indexOf(null);
      if (free >= 0) this.slots[free] = id;
    }
  }

  // ------------------------------------------------------------ the item keys
  /** Uses whatever is on slot k (0 = Q, 1 = R). */
  private useSlot(k: number) {
    const id = this.slots[k];
    if (!id) return;
    const p = this.player;
    if (this.count(id) <= 0) {
      this.say(p.x, p.y - 26, `No ${(ITEMS[id].plural ?? ITEMS[id].name + 's').toLowerCase()} left.`);
      return;
    }
    if (id === 'bomb') this.dropBomb();
    else if (id === 'slingshot') this.shoot();
    else if (ITEMS[id]?.food) {
      const ate = this.eat(id);
      this.say(p.x, p.y - 26, ate ? `+${ITEMS[id].food! / 2} ${ITEMS[id].food === 2 ? 'heart' : 'hearts'}` : "You're full.", ate ? '#a8f0a0' : '#ffffff');
    }
  }

  /** Eats (or drinks) one of something. False if Wren is already at full health. */
  private eat(id: string): boolean {
    const p = this.player;
    const food = ITEMS[id]?.food;
    if (!food || p.hp >= p.maxHp) return false;
    this.removeItem(id);
    p.hp = Math.min(p.maxHp, p.hp + food);
    sfx.munch();
    return true;
  }

  /** Puts the item chosen in the bag on slot k, or takes it off if it is already there. */
  private assignSlot(k: number, id: string) {
    const key = hints.touch ? `button ${k + 1}` : slotKey(k);
    if (!canSlot(id)) {
      this.invMsg = hints.touch ? "That can't go on a button." : "That can't go on a key.";
      return;
    }
    if (this.slots[k] === id) {
      this.slots[k] = null;
      this.invMsg = `Taken off ${key}.`;
    } else {
      // already on the other key: the two swap
      const other = this.slots.indexOf(id);
      if (other >= 0) this.slots[other] = this.slots[k];
      this.slots[k] = id;
      this.invMsg = `${ITEMS[id].name} is on ${key}.`;
    }
    sfx.text();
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
  // ------------------------------------------------------------ developer panels
  // God mode (G) and effects (V) are HTML panels over the game (see devpanel.ts):
  // tools for trying things out, not part of the game. The game pauses under them.
  private dev = new DevPanel(() => (this.state = 'play'));

  /** Shows the panel that goes with the state, or none. */
  private syncDev() {
    const want = this.state === 'god' ? 'God mode' : this.state === 'fx' ? 'Effects' : null;
    if (want === this.dev.openTitle) return;
    if (!want) this.dev.hide();
    else if (this.state === 'god') this.dev.show({ title: 'God mode', key: 'KeyG', controls: () => this.godControls() });
    else this.dev.show({ title: 'Effects', key: 'KeyV', controls: () => this.fxControls() });
  }

  private godControls(): Control[] {
    const p = this.player;
    const env = this.fx.env;
    const maps = this.mapList.length ? this.mapList : [this.world.map.id];
    return [
      { kind: 'heading', label: 'Cheats' },
      { kind: 'toggle', label: 'Invincible', get: () => this.cheats.invincible, set: (on) => (this.cheats.invincible = on) },
      { kind: 'toggle', label: 'Walk through walls', get: () => this.cheats.noclip, set: (on) => (this.cheats.noclip = on) },
      { kind: 'heading', label: 'Items and health' },
      {
        kind: 'choose',
        label: 'Item',
        options: GOD_ITEMS.map((id) => ITEMS[id].name),
        get: () => this.godItem,
        set: (i) => (this.godItem = i),
        button: 'Give',
        run: (i) => {
          this.addItem(GOD_ITEMS[i]);
          sfx.coin();
          return `Got 1 ${ITEMS[GOD_ITEMS[i]].name}.`;
        },
      },
      {
        kind: 'button',
        label: '+10 bombs',
        run: () => {
          this.addItem('bomb', 10);
          return `${this.count('bomb')} bombs.`;
        },
      },
      {
        kind: 'button',
        label: '+100 doubloons',
        run: () => {
          this.coins += 100;
          return `${this.coins} doubloons.`;
        },
      },
      {
        kind: 'button',
        label: 'Extra heart',
        run: () => {
          p.maxHp += 2;
          p.hp = p.maxHp;
          return `${p.maxHp / 2} hearts.`;
        },
      },
      {
        kind: 'button',
        label: 'Full health',
        run: () => {
          p.hp = p.maxHp;
          return 'Full health.';
        },
      },
      { kind: 'heading', label: 'This map' },
      {
        kind: 'button',
        label: 'Clear the fog',
        run: () => {
          this.fog.revealAll(this.world.map);
          return 'Fog cleared.';
        },
      },
      {
        kind: 'button',
        label: 'Defeat every enemy',
        run: () => {
          const n = this.enemies.length;
          for (const e of this.enemies) this.burst(e.x, e.y - 6, e.colours);
          this.enemies = [];
          return n === 1 ? '1 enemy defeated.' : `${n} enemies defeated.`;
        },
      },
      {
        kind: 'choose',
        label: 'Go to map',
        options: maps,
        get: () => this.godMap,
        set: (i) => (this.godMap = i),
        button: 'Go',
        run: (i) => {
          const id = maps[i];
          this.state = 'play';
          this.getMap(id).then((m) => {
            const s = m.playerStart ?? { x: Math.floor(m.width / 2), y: Math.floor(m.height / 2) };
            this.travel({ map: id, x: s.x, y: s.y, facing: 'down' });
          });
        },
      },
      { kind: 'heading', label: 'World' },
      {
        kind: 'range',
        label: 'Time',
        min: 0,
        max: 23,
        get: () => Math.floor(env.dayT * 24 + 0.001) % 24,
        // a little past the hour, so rounding never lands on the hour before
        set: (h) => (env.dayT = (h + 0.01) / 24),
        text: () => env.label(),
      },
      {
        kind: 'choose',
        label: 'Weather',
        options: WEATHERS,
        get: () => WEATHERS.indexOf(env.weather),
        set: (i) => env.setWeather(WEATHERS[i], true),
      },
      {
        kind: 'button',
        label: 'Patch the ship and open the sea chart',
        run: () => {
          this.flags.add('ship_patched');
          this.openChart();
        },
      },
    ];
  }

  private fxControls(): Control[] {
    return [
      { kind: 'heading', label: 'Graphical extras (remembered between visits)' },
      ...FX_LIST.map(
        (f): Control => ({
          kind: 'toggle',
          label: f.label,
          get: () => FX[f.key],
          set: (on) => {
            FX[f.key] = on;
            saveFx();
          },
        }),
      ),
      { kind: 'heading', label: 'All at once' },
      {
        kind: 'button',
        label: 'Everything on',
        run: () => {
          setAllFx(true);
          saveFx();
        },
      },
      {
        kind: 'button',
        label: 'Everything off',
        run: () => {
          setAllFx(false);
          saveFx();
        },
      },
      { kind: 'button', label: 'Measure what each one costs (reloads the page)', run: () => void (location.search = '?bench=1') },
    ];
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

  /** Only maps bigger than the screen have a map (M). */
  hasMinimap() {
    const m = this.world.map;
    return m.width * TILE > view.w || m.height * TILE > view.h;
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
      this.pristine.set(id, m.ground.slice());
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
    // the place's name, the first time Wren is there and each time she lands on an island
    const named = `named_${map.id}`;
    if (map.name && (!this.flags.has(named) || this.landing)) this.banner.show(map.name);
    else this.banner.hide();
    this.landing = false;
    this.flags.add(named);
    if (map.intro?.length && !this.flags.has(`intro_${map.id}`)) {
      this.flags.add(`intro_${map.id}`);
      this.pendingIntro = map.intro;
    }
    this.fog.reveal(map, p.x, p.y - 8);
    this.updateCamera();
    this.fx.enter(this, map);
    this.autosave();
  }

  // ------------------------------------------------------------ saving
  /**
   * Everything needed to carry on later, as plain JSON (see SaveData).
   * Also handy for tests: game.saveState() in the console shows the state now.
   */
  saveState(): SaveData {
    const p = this.player;
    const tiles: SaveData['tiles'] = {};
    for (const [id, m] of this.maps) {
      const orig = this.pristine.get(id);
      if (!orig) continue;
      const ground = m.ground.slice();
      // a boulder still rolling counts as already there
      if (this.world?.map === m) for (const s of this.slides) ground[s.ty * m.width + s.tx] = s.tile;
      const mo = m.mooring;
      const changed: [number, string][] = [];
      for (let i = 0; i < ground.length; i++) {
        if (ground[i] === orig[i]) continue;
        // cut grass and bushes grow back, so they aren't kept (but a boulder pushed onto one is)
        const cutTo = this.tiles.def(orig[i])?.cutTo;
        if (cutTo && ground[i] === this.tiles.id(cutTo)) continue;
        // the ship comes and goes with shipAt
        const x = i % m.width;
        const y = Math.floor(i / m.width);
        if (mo && x >= mo.x && x < mo.x + mo.w && y >= mo.y && y < mo.y + mo.h) continue;
        changed.push([i, this.tiles.def(ground[i])?.name ?? '']);
      }
      if (changed.length) tiles[id] = changed;
    }
    const fog: SaveData['fog'] = {};
    for (const [id, grid] of this.fog.grids()) if (grid.some((v) => v > 0)) fog[id] = packFog(grid);
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      at: { map: this.world.map.id, x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE), facing: p.facing },
      hp: p.hp,
      maxHp: p.maxHp,
      coins: this.coins,
      inventory: [...this.inventory],
      counts: { ...this.counts },
      slots: [...this.slots],
      flags: [...this.flags],
      shipAt: this.shipAt,
      tiles,
      fog,
    };
  }

  /**
   * Puts the game in a saved state and starts playing there. Maps are loaded
   * fresh, then the saved changes go on top. Tests can call it with any state
   * (window.game.loadState({...})) to start at that point in the story.
   */
  async loadState(data: SaveData) {
    this.flags = new Set(data.flags ?? []);
    this.inventory = [...(data.inventory ?? [])];
    this.counts = { ...(data.counts ?? {}) };
    // saves (and hand-written test states) without slots get the tools put on the keys
    this.slots = data.slots ? [data.slots[0] ?? null, data.slots[1] ?? null] : [null, null];
    if (!data.slots) for (const id of this.inventory) if (ITEMS[id]?.tool && !this.slots.includes(id) && this.slots.includes(null)) this.slots[this.slots.indexOf(null)] = id;
    this.coins = data.coins ?? 0;
    this.shipAt = data.shipAt ?? 'island';
    const p = this.player;
    p.maxHp = data.maxHp ?? 6;
    p.hp = Math.max(1, Math.min(p.maxHp, data.hp ?? p.maxHp));
    p.invuln = 0;
    p.holding = null;
    this.slides = [];
    this.pendingIntro = null;
    this.maps.clear();
    this.pristine.clear();
    this.shipTiles.clear();
    for (const [id, changes] of Object.entries(data.tiles ?? {})) {
      const m = await this.getMap(id);
      for (const [i, name] of changes) if (i >= 0 && i < m.ground.length) m.ground[i] = this.tiles.id(name);
    }
    this.fog.clear();
    for (const [id, packed] of Object.entries(data.fog ?? {})) {
      const m = await this.getMap(id);
      this.fog.restore(id, unpackFog(packed, m.width * m.height));
    }
    this.cheats = { invincible: false, noclip: false };
    const at = data.at;
    const m = await this.getMap(at.map);
    this.enter(m, { map: at.map, x: at.x, y: at.y, facing: at.facing ?? 'down' });
    // carrying on: say where Wren is
    if (m.name) this.banner.show(m.name);
    this.state = 'play';
  }

  /** Saves now, if saving is on and the game is somewhere it can be carried on from. */
  autosave() {
    this.saveT = 0;
    if (!this.saving || !this.world || this.state === 'title' || this.state === 'dead' || this.player.hp <= 0) return;
    // while sailing (and landing), shipAt is already the new island but Wren is still on the old one
    if (this.state === 'chart' || this.state === 'voyage' || this.state === 'transition') return;
    writeSave(this.saveState());
  }

  /** Starts a new game from the title screen, wiping the saved one. */
  private async startNewGame() {
    clearSave();
    // the page starts on a fresh game, but after "quit to title" the old one is still loaded
    if (this.playedBefore) {
      const m = await this.getMap('ship');
      const s = m.playerStart ?? { x: 1, y: 1 };
      await this.loadState({
        version: SAVE_VERSION,
        savedAt: 0,
        at: { map: 'ship', x: s.x, y: s.y, facing: 'down' },
        hp: 6,
        maxHp: 6,
        coins: 0,
        inventory: [],
        counts: {},
        slots: [null, null],
        flags: [],
        shipAt: 'island',
        tiles: {},
        fog: {},
      });
    }
    this.saving = true;
    this.state = 'play';
  }

  /** Saves, then goes back to the title screen (pause menu). */
  private quitToTitle() {
    this.autosave();
    this.playedBefore = true;
    this.banner.hide();
    this.dialogue.active = false;
    this.title.setSaved(hasSave());
    this.title.leaving = -1;
    this.titleStarted = false;
    this.titlePick = null;
    this.pointer.click = false;
    this.state = 'title';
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
    this.syncDev();
    this.time += dt;
    if (this.state === 'play' || this.state === 'dialogue') this.banner.update(dt);
    if (this.shakeT > 0) this.shakeT -= dt;
    const p = this.player;
    const input = this.input;
    // hit-stop: the world holds its breath for a few frames
    if (this.hitStop > 0 && this.state === 'play') {
      this.hitStop -= dt;
      return;
    }

    if (this.saving && this.state === 'play') {
      this.saveT += dt;
      if (this.saveT >= 10) this.autosave();
    }

    switch (this.state) {
      case 'title': {
        this.title.update(dt);
        const pick = this.title.choose(input, this.pointer);
        if (pick) {
          this.titlePick = pick;
          this.title.leaving = 0;
          sfx.door();
        }
        if (this.title.done && !this.titleStarted) {
          this.titleStarted = true;
          const saved = this.titlePick === 'continue' ? readSave() : null;
          if (saved)
            this.loadState(saved).then(
              () => (this.saving = true),
              // a save that no longer fits the game (a map renamed, say): drop it and start afresh
              (err) => {
                console.error('Could not load the saved game', err);
                clearSave();
                location.reload();
              },
            );
          else void this.startNewGame();
        }
        return;
      }
      case 'fx':
        if (input.pressed('fx') || input.pressed('cancel')) this.state = 'play';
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
          this.landing = true;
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
        if (input.pressed('cancel')) {
          this.state = 'pause';
          this.pointer.click = false;
          this.pause.saving = this.saving;
          this.pause.open();
          break;
        }
        if (input.pressed('inventory')) {
          this.state = 'inventory';
          this.invIndex = 0;
          break;
        }
        if (input.pressed('help')) {
          this.state = 'help';
          sfx.text();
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
        this.updateShots(dt);

        // the item keys (bombs, the slingshot, food: whatever was put on them in the bag)
        if (input.pressed('slot1')) this.useSlot(0);
        if (input.pressed('slot2')) this.useSlot(1);
        if (this.state !== 'play') break;

        // bombs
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
        if (input.pressed('god') || input.pressed('cancel')) this.state = 'play';
        break;
      case 'help':
        if (input.pressed('help') || input.pressed('cancel') || input.pressed('interact') || input.pressed('inventory')) {
          if (this.helpFromPause) {
            this.helpFromPause = false;
            this.state = 'pause';
            this.pause.reopen();
          } else this.state = 'play';
        }
        break;
      case 'pause': {
        const res = this.pause.update(input, this.pointer, dt);
        if (this.pointer.click && this.fingerTap) this.pointer.x = this.pointer.y = -1;
        this.pointer.click = false;
        if (res === 'resume') this.state = 'play';
        else if (res === 'help') {
          this.helpFromPause = true;
          this.state = 'help';
        } else if (res === 'quit') this.quitToTitle();
        break;
      }
      case 'map':
        if (input.pressed('map') || input.pressed('cancel') || input.pressed('inventory') || input.pressed('interact')) this.state = 'play';
        break;
      case 'inventory': {
        const n = this.inventory.length;
        const sel = this.inventory[this.invIndex];
        if (sel && (input.pressed('slot1') || input.pressed('slot2'))) {
          this.assignSlot(input.pressed('slot1') ? 0 : 1, sel);
          break;
        }
        if (ITEMS[sel]?.food && input.pressed('interact')) {
          if (!this.eat(sel)) this.invMsg = "You're full. Save it for later.";
          else {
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
    const fit = (target: number, size: number, span: number) =>
      size <= span ? Math.floor((size - span) / 2) : Math.max(0, Math.min(size - span, Math.round(target)));
    // whole-pixel offsets: with an odd view size, view.w / 2 ends in .5, and then the
    // camera and the player round at different moments and the player jitters a pixel
    this.camX = fit(p.x - Math.floor(view.w / 2), mw, view.w);
    this.camY = fit(p.y - 12 - Math.floor(view.h / 2), mh, view.h);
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
      x > cx - margin && x < cx + view.w + margin && y > cy - margin && y < cy + view.h + margin * 2;
    ctx.fillStyle = map.background ?? '#000';
    ctx.fillRect(0, 0, view.w, view.h);
    tiles.drawLayer(ctx, map, 'ground', cx, cy, view.w, view.h, this.time);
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

    tiles.drawLayer(ctx, map, 'overlay', cx, cy, view.w, view.h, this.time);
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

    if (this.state === 'play' || this.state === 'dialogue') this.banner.draw(ctx);
    drawHud(ctx, bank, this.player.hp, this.player.maxHp, this.coins, this.weapon(), this.slots, (id) => this.count(id), this.state === 'play');
    if (this.state === 'map') this.minimap.drawFull(ctx, map, this.fog.seenGrid(map), this.player.x / TILE, (this.player.y - 6) / TILE, this.doors, this.time);
    // the dialogue box sits at the bottom, in the middle; menus in the middle of the view
    onStage(ctx, () => this.dialogue.draw(ctx, bank), stageX(), view.h - STAGE_H);
    onStage(ctx, () => {
      if (this.state === 'help') drawHelp(ctx);
      if (this.state === 'pause') this.pause.draw(ctx);
      if (this.state === 'inventory') drawInventory(ctx, bank, this.inventory, this.invIndex, this.coins, (id) => this.count(id), this.invMsg, this.slots);
    });

    if (this.trans) {
      const k = Math.min(1, this.trans.t / IRIS_TIME);
      const r = (this.trans.phase === 'out' ? 1 - k : k) * 200;
      const px = Math.round(this.player.x - cx);
      const py = Math.round(this.player.y - cy) - 12;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.rect(0, 0, view.w, view.h);
      ctx.arc(px, py, Math.max(0.1, r), 0, Math.PI * 2, true);
      ctx.fill('evenodd');
    }

    if (this.state === 'dead') {
      const a = Math.min(1, Math.max(0, this.deadT) / 1.2);
      ctx.fillStyle = `rgba(10,20,50,${a * 0.85})`;
      ctx.fillRect(0, 0, view.w, view.h);
      if (this.deadT > 1) {
        const msg = 'Blow me down... you fainted!';
        drawText(ctx, msg, Math.round((view.w - textWidth(msg)) / 2), Math.round(view.h / 2) - 4, '#ffffff', '#000000');
      }
    }
  }
}
