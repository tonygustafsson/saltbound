import { SWING, SWORD_ANCHOR, squashY } from '../shared/heroPoses.ts';
import type { Dir } from '../shared/types.ts';
import { shadow } from './actors.ts';
import { sfx } from './audio.ts';
import { swordRibbon } from './fx/juice.ts';
import { FX, timed } from './fx/settings.ts';
import type { Game } from './game.ts';
import { ITEMS } from './items.ts';
import { feetBox, type Box } from './world.ts';

const SPEED = 80;
const ATTACK_STEPS = 18;
export const PLAYER_W = 10;
export const PLAYER_H = 8;

const SWORD_DIR_ANGLE = (i: number) => ((i * 45 - 90) * Math.PI) / 180;

export class Player {
  facing: Dir = 'down';
  moving = false;
  walkT = 0;
  maxHp = 6;
  hp = 6;
  invuln = 0;
  knockT = 0;
  kvx = 0;
  kvy = 0;
  attackStep = -1;
  attackId = 0;
  holding: string | null = null;

  constructor(
    public x: number,
    public y: number,
  ) {}

  box(): Box {
    return feetBox(this.x, this.y, PLAYER_W, PLAYER_H);
  }

  get attackPhase(): number {
    if (this.attackStep < 0) return -1;
    return this.attackStep < 5 ? 0 : this.attackStep < 10 ? 1 : 2;
  }

  /**
   * The area the sword hurts. It covers the whole arc of the swing (a little
   * wider than it looks, which feels fairer) and is live for most of it.
   */
  swordBox(): Box | null {
    if (this.attackStep < 2 || this.attackStep > 15) return null;
    const { x, y } = this;
    switch (this.facing) {
      case 'down':
        return { x: x - 15, y: y - 10, w: 30, h: 26 };
      case 'up':
        return { x: x - 15, y: y - 36, w: 30, h: 26 };
      case 'left':
        return { x: x - 28, y: y - 26, w: 26, h: 30 };
      case 'right':
        return { x: x + 2, y: y - 26, w: 26, h: 30 };
    }
  }

  /** Area in front of the player used for talking. */
  reachBox(): Box {
    const { x, y } = this;
    switch (this.facing) {
      case 'down':
        return { x: x - 6, y: y, w: 12, h: 24 };
      case 'up':
        return { x: x - 6, y: y - 36, w: 12, h: 30 };
      case 'left':
        return { x: x - 28, y: y - 12, w: 24, h: 12 };
      case 'right':
        return { x: x + 4, y: y - 12, w: 24, h: 12 };
    }
  }

  hurt(g: Game, fromX: number, fromY: number, damage = 1) {
    if (this.invuln > 0 || g.state !== 'play' || g.cheats.invincible) return;
    this.hp = Math.max(0, this.hp - damage);
    this.invuln = 1.1;
    const dx = this.x - fromX;
    const dy = this.y - fromY;
    const len = Math.hypot(dx, dy) || 1;
    this.kvx = (dx / len) * 180;
    this.kvy = (dy / len) * 180;
    this.knockT = 0.16;
    this.attackStep = -1;
    g.shake(0.25);
    sfx.hurt();
    if (this.hp <= 0) g.die();
  }

  update(g: Game, dt: number) {
    const input = g.input;
    if (this.invuln > 0) this.invuln -= dt;
    const obstacles = g.npcBoxes();

    if (this.knockT > 0) {
      this.knockT -= dt;
      g.world.move(this, PLAYER_W, PLAYER_H, this.kvx * dt, 0, obstacles);
      g.world.move(this, PLAYER_W, PLAYER_H, 0, this.kvy * dt, obstacles);
      return;
    }

    if (this.attackStep >= 0) {
      this.attackStep++;
      if (this.attackStep >= ATTACK_STEPS) this.attackStep = -1;
      this.moving = false;
      return;
    }

    if (input.pressed('attack') && g.weapon()) {
      this.attackStep = 0;
      this.attackId++;
      sfx.swing();
      return;
    }

    const ix = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0);
    const iy = (input.down('down') ? 1 : 0) - (input.down('up') ? 1 : 0);
    this.moving = ix !== 0 || iy !== 0;
    if (!this.moving) {
      this.walkT = 0;
      return;
    }
    if (!input.down(this.facing)) {
      if (iy) this.facing = iy < 0 ? 'up' : 'down';
      else this.facing = ix < 0 ? 'left' : 'right';
    }
    const norm = ix && iy ? Math.SQRT1_2 : 1;
    if (g.cheats.noclip) {
      // god mode: glide through anything, a bit faster
      this.x = Math.max(6, Math.min(g.world.pixelW - 6, this.x + ix * SPEED * 1.8 * norm * dt));
      this.y = Math.max(10, Math.min(g.world.pixelH - 2, this.y + iy * SPEED * 1.8 * norm * dt));
      this.walkT += dt;
      return;
    }
    g.world.move(this, PLAYER_W, PLAYER_H, ix * SPEED * norm * dt, 0, obstacles, true);
    g.world.move(this, PLAYER_W, PLAYER_H, 0, iy * SPEED * norm * dt, obstacles, true);
    this.walkT += dt;
  }

  drawShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    shadow(ctx, this.x - cx, this.y - cy, 6, 2.5);
  }

  draw(ctx: CanvasRenderingContext2D, g: Game, cx: number, cy: number) {
    if (this.invuln > 0 && this.knockT <= 0 && Math.floor(this.invuln * 20) % 2 === 0) return;
    const bank = g.bank;
    const sx = Math.round(this.x - cx) - 8;
    const sy = Math.round(this.y - cy) - 24;

    if (this.holding) {
      bank.draw(ctx, 'hero_get', 0, sx, sy);
      bank.draw(ctx, ITEMS[this.holding]?.icon ?? '', 0, sx, sy - 12);
      return;
    }

    const phase = this.attackPhase;
    if (phase < 0) {
      const f = this.moving ? Math.floor(this.walkT * 8) % 4 : 0;
      bank.draw(ctx, `hero_${this.facing}`, f, sx, sy);
      return;
    }

    const swing = SWING[this.facing];
    const hx = swing.hand[phase][0];
    const hy = squashY(swing.hand[phase][1]);
    const drawSword = () => {
      if (FX.swordTrail) {
        // a smooth crescent that follows the tip through the whole swing
        const a0 = SWORD_DIR_ANGLE(swing.sword[0]);
        const wrap = (d: number) => {
          while (d > Math.PI) d -= Math.PI * 2;
          while (d <= -Math.PI) d += Math.PI * 2;
          return d;
        };
        const turn = wrap(SWORD_DIR_ANGLE(swing.sword[1]) - a0) + wrap(SWORD_DIR_ANGLE(swing.sword[2]) - SWORD_DIR_ANGLE(swing.sword[1]));
        const h0 = swing.hand[0];
        const h2 = swing.hand[2];
        const u = Math.max(0, Math.min(1, (this.attackStep - 4) / 6));
        timed('swordTrail', () => swordRibbon(ctx, sx + h0[0] + (h2[0] - h0[0]) * u, sy + squashY(h0[1] + (h2[1] - h0[1]) * u), a0, turn, this.attackStep));
      } else if (phase >= 1) {
        // slash trail between the first and current sword angles
        const a0 = SWORD_DIR_ANGLE(swing.sword[0]);
        let d = SWORD_DIR_ANGLE(swing.sword[phase]) - a0;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d <= -Math.PI) d += Math.PI * 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx + hx, sy + hy, 12, a0, a0 + d, d < 0);
        ctx.stroke();
      }
      bank.draw(ctx, 'sword', swing.sword[phase], sx + hx - SWORD_ANCHOR, sy + hy - SWORD_ANCHOR);
    };
    if (this.facing === 'up') drawSword();
    bank.draw(ctx, `hero_attack_${this.facing}`, phase, sx, sy);
    if (this.facing !== 'up') drawSword();
  }
}
