import { DIR_VEC, DIRS, TILE, type Dir, type Entity, type NpcProps, type SignProps } from '../shared/types.ts';
import { sfx } from './audio.ts';
import { drawSquashed, hitSquash } from './fx/juice.ts';
import { FX, timed } from './fx/settings.ts';
import type { Game } from './game.ts';
import { feetBox, type Box } from './world.ts';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A soft oval shadow under something standing at (x, y), in screen pixels. */
export function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry = rx * 0.4) {
  ctx.fillStyle = 'rgba(10,10,30,0.35)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y) - 1, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

export abstract class Enemy {
  x: number;
  y: number;
  abstract hp: number;
  abstract w: number;
  abstract h: number;
  flash = 0;
  knockT = 0;
  kvx = 0;
  kvy = 0;
  lastHit = -1;
  dead = false;
  /** Seconds since it was last hit, for the squash-and-stretch wobble. */
  squashT = 9;
  /** Ghosts float through walls and water. */
  ghost = false;
  dropChance = 0.6;
  abstract colours: string[];

  constructor(e: Entity) {
    this.x = e.x * TILE + TILE / 2;
    this.y = e.y * TILE + TILE - 2;
  }

  box(): Box {
    return feetBox(this.x, this.y, this.w, this.h);
  }

  /** Where the sword can hit it: the whole body as drawn, not just the feet. */
  hurtBox(): Box {
    return { x: this.x - this.w / 2 - 3, y: this.y - this.h - 10, w: this.w + 6, h: this.h + 12 };
  }

  /** Returns whether the hit landed (each attack hits once). */
  hurt(g: Game, fromX: number, fromY: number, attackId: number): boolean {
    if (attackId === this.lastHit || this.dead) return false;
    this.lastHit = attackId;
    this.hp--;
    this.flash = 0.2;
    this.squashT = 0;
    const dx = this.x - fromX;
    const dy = this.y - fromY;
    const len = Math.hypot(dx, dy) || 1;
    this.kvx = (dx / len) * 200;
    this.kvy = (dy / len) * 200;
    this.knockT = 0.16;
    if (this.hp <= 0) {
      this.dead = true;
      g.burst(this.x, this.y - 6, this.colours);
      if (Math.random() < 0.12) g.dropCoin(this.x, this.y, 'heart');
      else if (Math.random() < this.dropChance) g.dropCoin(this.x, this.y);
      sfx.kill();
    } else sfx.hit();
    return true;
  }

  update(g: Game, dt: number) {
    if (this.flash > 0) this.flash -= dt;
    this.squashT += dt;
    if (this.knockT > 0) {
      this.knockT -= dt;
      this.moveBy(g, this.kvx * dt, this.kvy * dt);
      return;
    }
    this.think(g, dt);
  }

  protected moveBy(g: Game, dx: number, dy: number) {
    if (!this.ghost) return g.world.move(this, this.w, this.h, dx, dy, g.npcBoxes());
    this.x = Math.max(8, Math.min(g.world.pixelW - 8, this.x + dx));
    this.y = Math.max(16, Math.min(g.world.pixelH - 2, this.y + dy));
    return { hitX: false, hitY: false };
  }

  /** Draws one of its sprites, wobbling for a moment after a hit. */
  protected sprite(ctx: CanvasRenderingContext2D, g: Game, name: string, frame: number, x: number, y: number) {
    const flash = this.flash > 0;
    if (!FX.squash || this.squashT > 0.4) return g.bank.draw(ctx, name, frame, x, y, flash);
    timed('squash', () => {
      const img = g.bank.frame(name, frame, flash);
      if (img) drawSquashed(ctx, img, Math.round(x), Math.round(y), ...hitSquash(this.squashT));
    });
  }

  protected abstract think(g: Game, dt: number): void;
  abstract drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number): void;
  abstract draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number): void;
}

/** Hops around, and hops towards you when you get close. */
export class Blob extends Enemy {
  hp = 2;
  w = 12;
  h = 7;
  colours = ['#d070e0', '#9a3cb8', '#f4b8f8', '#fbf1dc'];
  private hopping = false;
  private timer = rand(0.2, 1.2);
  private hopT = 0;
  private vx = 0;
  private vy = 0;
  private z = 0;
  private readonly hopDur = 0.45;

  protected think(g: Game, dt: number) {
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    if (!this.hopping) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.hopping = true;
        this.hopT = 0;
        const chase = dist < 90;
        const a = chase ? Math.atan2(dy, dx) + rand(-0.3, 0.3) : rand(0, Math.PI * 2);
        const speed = chase ? 56 : 40;
        this.vx = Math.cos(a) * speed;
        this.vy = Math.sin(a) * speed;
      }
      return;
    }
    this.hopT += dt;
    const hit = g.world.move(this, this.w, this.h, this.vx * dt, this.vy * dt, g.npcBoxes());
    if (hit.hitX) this.vx = -this.vx;
    if (hit.hitY) this.vy = -this.vy;
    this.z = Math.sin((Math.PI * this.hopT) / this.hopDur) * 7;
    if (this.hopT >= this.hopDur) {
      this.hopping = false;
      this.z = 0;
      this.timer = dist < 90 ? rand(0.25, 0.6) : rand(0.6, 1.6);
    }
  }

  private frame(g: Game) {
    if (!this.hopping) return this.timer < 0.12 ? 3 : Math.floor(g.time * 3) % 2;
    if (this.hopT < 0.06 || this.hopT > this.hopDur - 0.06) return 3;
    return 2;
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 6 - this.z / 3);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    this.sprite(ctx, g, 'blob', this.frame(g), this.x - cx - 8, this.y - cy - 16 - this.z);
  }
}

/** Patrols in straight lines and charges when you line up with it. */
export class Beetle extends Enemy {
  hp = 3;
  w = 12;
  h = 10;
  colours = ['#1f7a80', '#3cb0a8', '#e0b030', '#fbf1dc'];
  private dir: Dir = DIRS[Math.floor(Math.random() * 4)];
  private timer = rand(0.5, 1.5);
  private paused = false;
  private walkT = 0;

  protected think(g: Game, dt: number) {
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    this.timer -= dt;
    const chasing = dist < 80;
    if (this.timer <= 0) {
      if (chasing) {
        this.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
        this.paused = false;
        this.timer = 0.3;
      } else {
        this.paused = !this.paused && Math.random() < 0.3;
        this.dir = DIRS[Math.floor(Math.random() * 4)];
        this.timer = this.paused ? rand(0.4, 0.9) : rand(0.8, 2);
      }
    }
    if (this.paused) return;
    const [vx, vy] = DIR_VEC[this.dir];
    const speed = chasing ? 46 : 30;
    const hit = g.world.move(this, this.w, this.h, vx * speed * dt, vy * speed * dt, g.npcBoxes());
    if (hit.hitX || hit.hitY) {
      this.dir = DIRS.filter((d) => d !== this.dir)[Math.floor(Math.random() * 3)];
      this.timer = rand(0.4, 1);
    }
    this.walkT += dt;
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 6);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const f = this.paused ? 0 : Math.floor(this.walkT * 8) % 2;
    this.sprite(ctx, g, `beetle_${this.dir}`, f, this.x - cx - 8, this.y - cy - 14);
  }
}

/** Scuttles sideways, then raises its claws and lunges when you get close. */
export class Crab extends Enemy {
  hp = 2;
  w = 12;
  h = 8;
  colours = ['#e45a3e', '#ff9c6a', '#b82e34', '#fbf1dc'];
  private state: 'walk' | 'wind' | 'lunge' | 'rest' = 'walk';
  private t = rand(0.5, 1.5);
  private dir = Math.random() < 0.5 ? -1 : 1;
  private vx = 0;
  private vy = 0;
  private walkT = 0;

  protected think(g: Game, dt: number) {
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    this.t -= dt;
    switch (this.state) {
      case 'walk': {
        const hit = this.moveBy(g, this.dir * 34 * dt, Math.sin(g.time * 2 + this.x) * 6 * dt);
        this.walkT += dt;
        if (hit.hitX || this.t <= 0) {
          this.dir = -this.dir;
          this.t = rand(0.8, 2);
        }
        if (dist < 60) {
          this.state = 'wind';
          this.t = 0.4;
        }
        break;
      }
      case 'wind':
        if (this.t <= 0) {
          this.state = 'lunge';
          this.t = 0.28;
          this.vx = (dx / (dist || 1)) * 130;
          this.vy = (dy / (dist || 1)) * 130;
        }
        break;
      case 'lunge':
        this.moveBy(g, this.vx * dt, this.vy * dt);
        if (this.t <= 0) {
          this.state = 'rest';
          this.t = 0.7;
        }
        break;
      case 'rest':
        if (this.t <= 0) {
          this.state = 'walk';
          this.t = rand(0.8, 2);
        }
    }
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 7);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const f = this.state === 'wind' ? 2 : this.state === 'lunge' ? 3 : Math.floor(this.walkT * 10) % 2;
    this.sprite(ctx, g, 'crab', f, this.x - cx - 8, this.y - cy - 14);
  }
}

/** A wobbly ghost jellyfish. Drifts towards you, through anything. */
export class Jelly extends Enemy {
  hp = 2;
  w = 10;
  h = 8;
  ghost = true;
  dropChance = 0.8;
  colours = ['#c4ecfa', '#72bde8', '#f4b8f8', '#fbf1dc'];
  private phase = rand(0, 6);
  private homeX: number;
  private homeY: number;

  constructor(e: Entity) {
    super(e);
    this.homeX = this.x;
    this.homeY = this.y;
  }

  protected think(g: Game, dt: number) {
    this.phase += dt;
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 100) this.moveBy(g, (dx / dist) * 24 * dt, (dy / dist) * 24 * dt);
    else {
      const tx = this.homeX + Math.cos(this.phase * 0.5) * 24;
      const ty = this.homeY + Math.sin(this.phase * 0.8) * 12;
      this.moveBy(g, (tx - this.x) * dt, (ty - this.y) * dt);
    }
  }

  private get z() {
    return 6 + Math.sin(this.phase * 3) * 2;
  }

  /** It floats, so the body you aim at is well above its shadow. */
  hurtBox(): Box {
    return { x: this.x - 8, y: this.y - 18 - this.z, w: 16, h: 18 };
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    ctx.globalAlpha = 0.5;
    shadow(ctx, this.x - cx, this.y - cy, 5);
    ctx.globalAlpha = 1;
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    ctx.globalAlpha = 0.85;
    this.sprite(ctx, g, 'jelly', Math.floor(this.phase * 6) % 4, this.x - cx - 8, this.y - cy - 16 - this.z);
    ctx.globalAlpha = 1;
  }
}

/** Slithers through the jungle. Rears up, then strikes in a straight line. */
export class Snake extends Enemy {
  hp = 2;
  w = 12;
  h = 6;
  colours = ['#4d9c3f', '#b4dc6a', '#e0b030', '#1f5e34'];
  private state: 'slither' | 'rear' | 'strike' | 'rest' = 'slither';
  private t = rand(0.5, 1.5);
  private vx = 0;
  private vy = 0;
  private face = Math.random() < 0.5 ? -1 : 1;
  private walkT = 0;
  private heading = rand(0, Math.PI * 2);

  protected think(g: Game, dt: number) {
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy);
    this.t -= dt;
    switch (this.state) {
      case 'slither': {
        this.walkT += dt;
        this.heading += Math.sin(g.time * 3 + this.x) * dt;
        const hit = this.moveBy(g, Math.cos(this.heading) * 26 * dt, Math.sin(this.heading) * 26 * dt);
        if (hit.hitX || hit.hitY || this.t <= 0) {
          this.heading = rand(0, Math.PI * 2);
          this.t = rand(0.8, 2);
        }
        if (Math.abs(Math.cos(this.heading)) > 0.2) this.face = Math.cos(this.heading) < 0 ? -1 : 1;
        if (dist < 72) {
          this.state = 'rear';
          this.t = 0.45;
          this.face = dx < 0 ? -1 : 1;
        }
        break;
      }
      case 'rear':
        if (this.t <= 0) {
          this.state = 'strike';
          this.t = 0.3;
          this.vx = (dx / (dist || 1)) * 170;
          this.vy = (dy / (dist || 1)) * 170;
        }
        break;
      case 'strike':
        this.moveBy(g, this.vx * dt, this.vy * dt);
        if (this.t <= 0) {
          this.state = 'rest';
          this.t = 0.8;
        }
        break;
      case 'rest':
        if (this.t <= 0) {
          this.state = 'slither';
          this.t = rand(0.8, 2);
        }
    }
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 7);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const base = this.face < 0 ? 0 : 3;
    const f = this.state === 'rear' || this.state === 'strike' ? 2 : Math.floor(this.walkT * 6) % 2;
    this.sprite(ctx, g, 'snake', base + f, this.x - cx - 8, this.y - cy - 15);
  }
}

/**
 * The thornwolf. Prowls about, and when it spots you it circles round at a
 * distance, then crouches (the warning) and pounces in a straight line.
 */
export class Wolf extends Enemy {
  hp = 3;
  w = 14;
  h = 8;
  colours = ['#6e7488', '#9ea4b4', '#464a60', '#fff07a'];
  private state: 'prowl' | 'circle' | 'crouch' | 'leap' | 'rest' = 'prowl';
  private t = rand(0.5, 1.5);
  private heading = rand(0, Math.PI * 2);
  private spin = Math.random() < 0.5 ? -1 : 1;
  private vx = 0;
  private vy = 0;
  private face = Math.random() < 0.5 ? -1 : 1;
  private walkT = 0;

  protected think(g: Game, dt: number) {
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.t -= dt;
    switch (this.state) {
      case 'prowl': {
        this.walkT += dt * 0.7;
        const hit = this.moveBy(g, Math.cos(this.heading) * 22 * dt, Math.sin(this.heading) * 22 * dt);
        if (hit.hitX || hit.hitY || this.t <= 0) {
          this.heading = rand(0, Math.PI * 2);
          this.t = rand(1, 2.5);
        }
        this.face = Math.cos(this.heading) < 0 ? -1 : 1;
        if (dist < 96) {
          this.state = 'circle';
          this.t = rand(1.2, 2.2);
          sfx.growl();
        }
        break;
      }
      case 'circle': {
        // keep about 46 px away, going round the player
        this.walkT += dt;
        const tx = -dy / dist;
        const ty = dx / dist;
        const pull = (dist - 46) / 46;
        const vx = (tx * this.spin + (dx / dist) * pull * 1.6) * 58;
        const vy = (ty * this.spin + (dy / dist) * pull * 1.6) * 58;
        const hit = this.moveBy(g, vx * dt, vy * dt);
        if (hit.hitX || hit.hitY) this.spin = -this.spin;
        this.face = dx < 0 ? -1 : 1;
        if (dist > 150) {
          this.state = 'prowl';
          this.t = rand(0.5, 1.5);
        } else if (this.t <= 0) {
          this.state = 'crouch';
          this.t = 0.45;
        }
        break;
      }
      case 'crouch':
        this.face = dx < 0 ? -1 : 1;
        if (this.t <= 0) {
          this.state = 'leap';
          this.t = 0.34;
          this.vx = (dx / dist) * 185;
          this.vy = (dy / dist) * 185;
          sfx.pounce();
        }
        break;
      case 'leap': {
        const hit = this.moveBy(g, this.vx * dt, this.vy * dt);
        if (hit.hitX || hit.hitY || this.t <= 0) {
          this.state = 'rest';
          this.t = 0.6;
        }
        break;
      }
      case 'rest':
        if (this.t <= 0) {
          this.state = 'circle';
          this.spin = Math.random() < 0.5 ? -1 : 1;
          this.t = rand(1, 2);
        }
    }
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, this.state === 'leap' ? 7 : 9);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const base = this.face < 0 ? 0 : 4;
    const f = this.state === 'crouch' ? 2 : this.state === 'leap' ? 3 : Math.floor(this.walkT * 8) % 2;
    const lift = this.state === 'leap' ? 3 : 0;
    this.sprite(ctx, g, 'wolf', base + f, this.x - cx - 12, this.y - cy - 15 - lift);
  }
}

/**
 * A toadstool that sits still and looks like any other mushroom, until you come
 * close. Then it pops up, waddles after you and puffs stinging spores.
 */
export class Toadstool extends Enemy {
  hp = 2;
  w = 10;
  h = 7;
  colours = ['#e45a3e', '#fbf1dc', '#b82e34', '#b4dc6a'];
  dropChance = 0.7;
  private state: 'hidden' | 'pop' | 'chase' | 'puff' | 'hide' = 'hidden';
  private t = 0;
  private puffT = rand(0.8, 1.4);
  private walkT = 0;

  hurt(g: Game, fromX: number, fromY: number, attackId: number): boolean {
    const hit = super.hurt(g, fromX, fromY, attackId);
    // a whack wakes it up
    if (hit && !this.dead && (this.state === 'hidden' || this.state === 'hide')) this.wake();
    return hit;
  }

  private wake() {
    this.state = 'pop';
    this.t = 0.35;
    sfx.pop();
  }

  protected think(g: Game, dt: number) {
    const p = g.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.t -= dt;
    switch (this.state) {
      case 'hidden':
        if (dist < 44) this.wake();
        break;
      case 'pop':
        if (this.t <= 0) {
          this.state = 'chase';
          this.t = rand(3, 4.5);
        }
        break;
      case 'chase': {
        this.walkT += dt;
        this.moveBy(g, (dx / dist) * 30 * dt, (dy / dist) * 30 * dt);
        this.puffT -= dt;
        if (this.puffT <= 0 && dist < 110) {
          this.state = 'puff';
          this.t = 0.4;
          this.puffT = rand(1.3, 1.9);
        } else if (this.t <= 0 && dist > 70) {
          this.state = 'hide';
          this.t = 0.35;
        }
        break;
      }
      case 'puff':
        if (this.t <= 0) {
          // three spores in a little fan, aimed at you
          const a = Math.atan2(dy, dx);
          for (const da of [-0.35, 0, 0.35]) g.enemies.push(new Spore(this.x, this.y - 6, a + da));
          sfx.puff();
          this.state = 'chase';
          this.t = Math.max(this.t, 1);
        }
        break;
      case 'hide':
        if (this.t <= 0) this.state = 'hidden';
    }
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, this.state === 'hidden' ? 5 : 6);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const f =
      this.state === 'hidden' ? 0 : this.state === 'pop' || this.state === 'hide' ? 1 : this.state === 'puff' ? 4 : 2 + (Math.floor(this.walkT * 6) % 2);
    this.sprite(ctx, g, 'toadstool', f, this.x - cx - 8, this.y - cy - 15);
  }
}

/** A drifting puff of spores. It floats over anything, stings once, and fades. */
export class Spore extends Enemy {
  hp = 1;
  w = 6;
  h = 5;
  ghost = true;
  dropChance = 0;
  colours = ['#b4dc6a', '#7cbd4a', '#fff07a'];
  private life = 2.6;
  private vx: number;
  private vy: number;
  private phase = rand(0, 6);

  constructor(x: number, y: number, angle: number) {
    super({ id: 'spore', type: 'enemy', x: 0, y: 0, props: { kind: 'blob' } });
    this.x = x;
    this.y = y + 6;
    this.vx = Math.cos(angle) * 52;
    this.vy = Math.sin(angle) * 52;
  }

  hurt(g: Game): boolean {
    if (this.dead) return false;
    this.dead = true;
    g.burst(this.x, this.y - 8, this.colours);
    sfx.puff();
    return true;
  }

  hurtBox(): Box {
    return { x: this.x - 6, y: this.y - 16, w: 12, h: 12 };
  }

  protected think(g: Game, dt: number) {
    this.life -= dt;
    this.phase += dt;
    // slows down as it drifts, wobbling
    this.vx *= 1 - 0.6 * dt;
    this.vy *= 1 - 0.6 * dt;
    this.moveBy(g, this.vx * dt + Math.cos(this.phase * 5) * 6 * dt, this.vy * dt + Math.sin(this.phase * 4) * 6 * dt);
    const p = g.player;
    // it stings once: after touching Wren it bursts
    if (Math.hypot(p.x - this.x, p.y - this.y) < 7 && p.invuln > 0) {
      this.dead = true;
      g.burst(this.x, this.y - 8, this.colours);
    }
    if (this.life <= 0) {
      this.dead = true;
      g.poofs.push({ x: this.x, y: this.y - 8, t: 0 });
    }
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    ctx.globalAlpha = 0.4;
    shadow(ctx, this.x - cx, this.y - cy, 3);
    ctx.globalAlpha = 1;
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    ctx.globalAlpha = Math.min(1, this.life * 1.5) * 0.9;
    g.bank.draw(ctx, 'spore', Math.floor(this.phase * 6) % 2, this.x - cx - 4, this.y - cy - 14);
    ctx.globalAlpha = 1;
  }
}

export function makeEnemy(e: Entity & { type: 'enemy' }): Enemy {
  switch (e.props.kind) {
    case 'snake':
      return new Snake(e);
    case 'crab':
      return new Crab(e);
    case 'jelly':
      return new Jelly(e);
    case 'beetle':
      return new Beetle(e);
    case 'wolf':
      return new Wolf(e);
    case 'toadstool':
      return new Toadstool(e);
    default:
      return new Blob(e);
  }
}

/** A sign, or an invisible "look at" spot, that you inspect with E. */
export class Sign {
  x: number;
  y: number;
  props: SignProps;

  constructor(e: Entity & { type: 'sign' }) {
    this.x = e.x * TILE + TILE / 2;
    this.y = e.y * TILE + TILE - 1;
    this.props = e.props;
  }

  /** The whole tile, so spots on solid tiles (barrels, walls) can be reached. */
  reachBox(): Box {
    return { x: this.x - 8, y: this.y - 15, w: 16, h: 16 };
  }

  box(): Box | null {
    return this.props.sprite || this.props.solid ? feetBox(this.x, this.y, 12, 8) : null;
  }

  drawShadow() {}

  /** The sprite to show right now (it can change once a flag is set). */
  sprite(g: Game): string | undefined {
    const alt = this.props.spriteIf;
    return alt && g.flags.has(alt.flag) ? alt.sprite : this.props.sprite;
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const s = this.sprite(g);
    if (!s) return;
    const d = g.bank.def(s);
    if (d) g.bank.draw(ctx, s, g.bank.animIndex(s, g.time), this.x - cx - d.w / 2, this.y - cy - d.h + 1);
  }
}

/** An item lying on the ground, picked up by walking over it. */
export class ItemPickup {
  x: number;
  y: number;

  constructor(
    public entity: Entity & { type: 'item' },
    public icon: string,
  ) {
    this.x = entity.x * TILE + TILE / 2;
    this.y = entity.y * TILE + TILE - 2;
  }

  box(): Box {
    return feetBox(this.x, this.y, 14, 12);
  }

  /** Items placed on a solid tile (under a cracked rock) stay hidden until it is blown up. */
  hidden(g: Game) {
    return g.world.solidTile(this.entity.x, this.entity.y);
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 5);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    if (this.hidden(g)) return;
    const bob = Math.round(Math.sin(g.time * 3) * 2);
    g.bank.draw(ctx, this.icon, 0, this.x - cx - 8, this.y - cy - 19 + bob);
    if (Math.floor(g.time * 2) % 3 === 0) {
      ctx.fillStyle = '#fff07a';
      const sx = Math.round(this.x - cx + 5);
      const sy = Math.round(this.y - cy - 18 + bob);
      ctx.fillRect(sx, sy - 1, 1, 3);
      ctx.fillRect(sx - 1, sy, 3, 1);
    }
  }
}

/** A lit bomb. It blinks faster and faster, then goes off. */
export class Bomb {
  t = 0;
  static FUSE = 2;
  constructor(
    public x: number,
    public y: number,
  ) {}

  update(g: Game, dt: number): boolean {
    const before = this.t;
    this.t += dt;
    if (Math.floor(before * 8) !== Math.floor(this.t * 8)) sfx.fuse();
    if (this.t < Bomb.FUSE) return true;
    g.explode(this.x, this.y - 6);
    return false;
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 5);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const rate = this.t > 1.4 ? 16 : this.t > 0.8 ? 8 : 4;
    const hot = Math.floor(this.t * rate) % 2;
    const squash = hot && this.t > 1.4 ? 1 : 0;
    const swell = Bomb.FUSE - this.t;
    if (FX.squash && swell < 0.6) {
      // it swells up, throbbing faster and faster, just before it goes off
      const k = 1 - swell / 0.6;
      const s = 1 + 0.3 * k + 0.08 * k * Math.sin(this.t * 70);
      timed('squash', () => {
        const img = g.bank.frame('bomb', hot);
        if (img) drawSquashed(ctx, img, Math.round(this.x - cx - 8), Math.round(this.y - cy - 15), s, s * (1 - 0.06 * Math.sin(this.t * 70)));
      });
      return;
    }
    g.bank.draw(ctx, 'bomb', hot, this.x - cx - 8, this.y - cy - 15 + squash);
  }
}

/** A doubloon that pops out of a defeated enemy. */
export interface Coin {
  kind: 'coin' | 'heart' | 'item';
  /** For kind 'item': what it is (fruit falling out of a tree). */
  item?: string;
  x: number;
  y: number;
  z: number;
  vz: number;
  vx: number;
  vy: number;
  t: number;
  /** Seconds since it last hit the ground, for a little squash. */
  land?: number;
}

export class Npc {
  x: number;
  y: number;
  props: NpcProps;

  constructor(e: Entity & { type: 'npc' }) {
    this.x = e.x * TILE + TILE / 2;
    this.y = e.y * TILE + TILE - 1;
    this.props = e.props;
  }

  box(): Box {
    return feetBox(this.x, this.y, 12, 8);
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 6);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    const blink = g.time % 3.3 < 0.14 ? 1 : 0;
    g.bank.draw(ctx, this.props.sprite, blink, this.x - cx - 8, this.y - cy - 24);
  }
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  colour: string;
}
