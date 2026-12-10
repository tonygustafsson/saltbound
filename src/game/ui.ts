import { CHAR_W, drawText, LINE_H, textWidth, wrap } from '../shared/font.ts';
import type { SpriteBank } from '../shared/sprites.ts';
import { sfx } from './audio.ts';
import type { Input } from './input.ts';
import { ITEMS } from './items.ts';

const panels = new Map<string, HTMLCanvasElement>();

/** Set once on-screen buttons are showing, so hints name the buttons instead of keys. */
export const hints = { touch: false };

/** A framed panel with a vertical gradient, 16-bit menu style. Each size is painted once, then reused. */
export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, warm = false) {
  const key = `${w},${h},${warm}`;
  let c = panels.get(key);
  if (!c) {
    c = paintPanel(w, h, warm);
    panels.set(key, c);
  }
  // the dark outline sits one pixel outside the panel
  ctx.drawImage(c, x - 1, y - 1);
}

function paintPanel(w: number, h: number, warm: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w + 2;
  c.height = h + 2;
  const ctx = c.getContext('2d')!;
  const top = warm ? [110, 62, 30] : [36, 44, 98];
  const bottom = warm ? [52, 26, 14] : [14, 16, 44];
  for (let j = 0; j < h; j++) {
    const t = j / Math.max(1, h - 1);
    const col = top.map((v, i) => Math.round(v + (bottom[i] - v) * t));
    ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
    ctx.fillRect(1, 1 + j, w, 1);
  }
  ctx.fillStyle = '#0b0b18';
  ctx.fillRect(0, 1, 1, h);
  ctx.fillRect(w + 1, 1, 1, h);
  ctx.fillRect(1, 0, w, 1);
  ctx.fillRect(1, h + 1, w, 1);
  ctx.fillStyle = warm ? '#ffe08a' : '#e8e0ff';
  ctx.fillRect(2, 2, w - 2, 1);
  ctx.fillRect(2, 2, 1, h - 2);
  ctx.fillStyle = warm ? '#b07a2a' : '#7d84c8';
  ctx.fillRect(2, h - 1, w - 2, 1);
  ctx.fillRect(w - 1, 2, 1, h - 2);
  return c;
}

export interface PageSpec {
  text: string;
  name?: string;
  portrait?: string;
  /** Item being received: shows its icon and plays the fanfare. */
  item?: string;
}

interface Page {
  lines: string[];
  name?: string;
  portrait?: string;
  item?: string;
}

const BOX = { x: 6, y: 122, w: 308, h: 52 };
const LINES_PER_PAGE = 3;

export class Dialogue {
  active = false;
  /** Called whenever a new page appears (or null when the box closes). */
  onPage?: (page: { item?: string } | null) => void;
  private pages: Page[] = [];
  private index = 0;
  private chars = 0;
  private blink = 0;
  private choices: string[] = [];
  private choice = 0;
  private onDone?: () => void;
  private onPick?: (i: number) => void;

  show(specs: PageSpec[], opts: { choices?: string[]; choice?: number; onDone?: () => void; onPick?: (i: number) => void } = {}) {
    this.pages = [];
    for (const s of specs) {
      const portrait = s.item ? ITEMS[s.item]?.icon : s.portrait;
      const lines = wrap(s.text, BOX.w - (portrait ? 58 : 16));
      for (let i = 0; i < lines.length; i += LINES_PER_PAGE)
        this.pages.push({ lines: lines.slice(i, i + LINES_PER_PAGE), name: s.name, portrait, item: s.item });
    }
    if (!this.pages.length) this.pages.push({ lines: [''] });
    this.index = 0;
    this.chars = 0;
    this.choices = opts.choices ?? [];
    this.choice = Math.min(opts.choice ?? 0, Math.max(0, this.choices.length - 1));
    this.onDone = opts.onDone;
    this.onPick = opts.onPick;
    this.active = true;
    this.pageShown();
  }

  /** Simple helper for plain text. */
  open(texts: string[], opts: { name?: string; portrait?: string } = {}, onDone?: () => void) {
    this.show(texts.map((text) => ({ text, ...opts })), { onDone });
  }

  private pageShown() {
    const p = this.pages[this.index];
    if (p.item) sfx.fanfare();
    this.onPage?.(p);
  }

  private get total() {
    return this.pages[this.index].lines.join('').length;
  }

  private get choosing() {
    return this.choices.length > 0 && this.index === this.pages.length - 1 && this.chars >= this.total;
  }

  update(input: Input, dt: number) {
    if (!this.active) return;
    this.blink += dt;
    const before = Math.floor(this.chars);
    this.chars = Math.min(this.total, this.chars + dt * 48);
    if (Math.floor(this.chars) !== before && Math.floor(this.chars) % 3 === 0) sfx.text();
    const ok = input.pressed('interact') || input.pressed('attack');

    if (this.choosing) {
      if (input.pressed('up')) this.choice = (this.choice + this.choices.length - 1) % this.choices.length;
      if (input.pressed('down')) this.choice = (this.choice + 1) % this.choices.length;
      if (input.pressed('up') || input.pressed('down')) sfx.text();
      // Esc takes the last choice, which is the way out
      if (input.pressed('cancel')) this.choice = this.choices.length - 1;
      if (ok || input.pressed('cancel')) {
        this.active = false;
        this.onPage?.(null);
        this.onPick?.(this.choice);
      }
      return;
    }
    if (!ok) return;
    if (this.chars < this.total) this.chars = this.total;
    else if (this.index < this.pages.length - 1) {
      this.index++;
      this.chars = 0;
      this.pageShown();
    } else {
      this.active = false;
      this.onPage?.(null);
      this.onDone?.();
    }
  }

  draw(ctx: CanvasRenderingContext2D, bank: SpriteBank) {
    if (!this.active) return;
    const page = this.pages[this.index];
    panel(ctx, BOX.x, BOX.y, BOX.w, BOX.h);
    let tx = BOX.x + 9;
    if (page.portrait) {
      ctx.fillStyle = '#0b0b18';
      ctx.fillRect(BOX.x + 7, BOX.y + 7, 38, 38);
      ctx.fillStyle = page.item ? '#6a4a10' : '#3a4688';
      ctx.fillRect(BOX.x + 8, BOX.y + 8, 36, 36);
      const def = bank.def(page.portrait);
      if (def) bank.draw(ctx, page.portrait, 0, BOX.x + 26 - def.w / 2, BOX.y + 26 - def.h / 2);
      tx = BOX.x + 52;
    }
    if (page.name) {
      const w = page.name.length * CHAR_W + 10;
      panel(ctx, BOX.x + 6, BOX.y - 13, w, 12, true);
      drawText(ctx, page.name, BOX.x + 11, BOX.y - 10, '#ffe08a', '#0b0b18');
    }
    let left = Math.floor(this.chars);
    page.lines.forEach((line, i) => {
      const shown = line.slice(0, Math.max(0, left));
      left -= line.length;
      drawText(ctx, shown, tx, BOX.y + 10 + i * (LINE_H + 2), '#ffffff', '#0b0b18');
    });

    if (this.choosing) {
      const w = Math.min(300, Math.max(...this.choices.map((c) => textWidth(c))) + 22);
      const h = this.choices.length * 11 + 8;
      const x = 320 - w - 8;
      const y = BOX.y - h - 6;
      panel(ctx, x, y, w, h, true);
      this.choices.forEach((c, i) => {
        const sel = i === this.choice;
        drawText(ctx, c, x + 14, y + 5 + i * 11, sel ? '#ffe08a' : '#e8d8c0', '#0b0b18');
        if (sel && Math.floor(this.blink * 4) % 2 === 0) drawText(ctx, '>', x + 5, y + 5 + i * 11, '#ffe08a', '#0b0b18');
      });
    } else if (this.chars >= this.total && Math.floor(this.blink * 3) % 2 === 0) {
      const ax = BOX.x + BOX.w - 14;
      const ay = BOX.y + BOX.h - 10;
      ctx.fillStyle = '#ffe08a';
      ctx.fillRect(ax, ay, 5, 1);
      ctx.fillRect(ax + 1, ay + 1, 3, 1);
      ctx.fillRect(ax + 2, ay + 2, 1, 1);
    }
  }
}

export function drawHud(
  ctx: CanvasRenderingContext2D,
  bank: SpriteBank,
  hp: number,
  maxHp: number,
  coins: number,
  weapon: string | null,
  bombs: number,
  sling: boolean,
) {
  for (let i = 0; i < maxHp / 2; i++) {
    const v = hp - i * 2;
    bank.draw(ctx, 'heart', v >= 2 ? 0 : v === 1 ? 1 : 2, 5 + i * 10, 5);
  }
  bank.draw(ctx, 'coin', 0, 6, 16);
  drawText(ctx, String(coins), 16, 17, '#ffe08a', '#0b0b18');
  panel(ctx, 293, 4, 22, 22, true);
  if (weapon) bank.draw(ctx, ITEMS[weapon]?.icon ?? '', 0, 296, 7);
  if (!hints.touch) drawText(ctx, 'SPC', 295, 29, weapon ? '#ffffff' : '#a08060', '#0b0b18');
  let x = 267;
  if (bombs > 0) {
    panel(ctx, x, 4, 22, 22, true);
    bank.draw(ctx, 'bomb_icon', 0, x + 3, 7);
    drawText(ctx, String(bombs), x + 20 - textWidth(String(bombs)), 18, '#ffffff', '#0b0b18');
    if (!hints.touch) drawText(ctx, 'B', x + 8, 29, '#ffffff', '#0b0b18');
    x -= 26;
  }
  if (sling) {
    panel(ctx, x, 4, 22, 22, true);
    bank.draw(ctx, 'slingshot_icon', 0, x + 3, 7);
    if (!hints.touch) drawText(ctx, 'F', x + 8, 29, '#ffffff', '#0b0b18');
  }
  if (!hints.touch) drawText(ctx, 'I: bag', 279, 170, '#c8b89a', '#0b0b18');
}

/** Small bouncing "E" bubble over something you can talk to or inspect. */
export function drawTalkPrompt(ctx: CanvasRenderingContext2D, x: number, y: number, time: number) {
  const by = Math.round(y + Math.sin(time * 5) * 1.5);
  ctx.fillStyle = '#0b0b18';
  ctx.fillRect(x - 5, by - 1, 11, 11);
  ctx.fillStyle = '#fbf1dc';
  ctx.fillRect(x - 4, by, 9, 9);
  ctx.fillRect(x - 1, by + 9, 3, 2);
  drawText(ctx, 'E', x - 2, by + 1, '#140c1c');
}

/** The god-mode menu, for trying things out. */
export function drawGodMenu(ctx: CanvasRenderingContext2D, options: string[], selected: number, message: string) {
  ctx.fillStyle = 'rgba(8,6,16,0.6)';
  ctx.fillRect(0, 0, 320, 180);
  // rows close up a little when there are many, so the menu still fits
  const row = options.length > 11 ? 10 : 11;
  const h = options.length * row + 44;
  const y0 = Math.round((180 - h) / 2);
  panel(ctx, 40, y0, 240, h);
  drawText(ctx, 'GOD MODE', 52, y0 + 8, '#ffe08a', '#0b0b18');
  drawText(ctx, 'for trying things out', 268 - textWidth('for trying things out'), y0 + 8, '#8fa0c8', '#0b0b18');
  options.forEach((o, i) => {
    const sel = i === selected;
    if (sel) drawText(ctx, '>', 52, y0 + 22 + i * row, '#ffe08a', '#0b0b18');
    drawText(ctx, o, 60, y0 + 22 + i * row, sel ? '#ffffff' : '#c8d0e8', '#0b0b18');
  });
  const foot = message || 'E: do it  Left/Right: choose  Esc: close';
  drawText(ctx, foot, 160 - Math.round(textWidth(foot) / 2), y0 + h - 12, message ? '#a8f0a0' : '#8fa0c8', '#0b0b18');
}

/** The inventory screen. */
export function drawInventory(
  ctx: CanvasRenderingContext2D,
  bank: SpriteBank,
  items: string[],
  selected: number,
  coins: number,
  count: (id: string) => number,
  message = '',
) {
  ctx.fillStyle = 'rgba(8,6,16,0.6)';
  ctx.fillRect(0, 0, 320, 180);
  panel(ctx, 40, 18, 240, 144, true);
  drawText(ctx, "WREN'S BAG", 52, 26, '#ffe08a', '#0b0b18');
  drawText(ctx, `${coins} doubloons`, 268 - textWidth(`${coins} doubloons`), 26, '#ffe08a', '#0b0b18');
  if (!items.length) drawText(ctx, 'Empty, apart from sand.', 52, 50, '#e8d8c0', '#0b0b18');
  items.forEach((id, i) => {
    const x = 52 + (i % 8) * 27;
    const y = 40 + Math.floor(i / 8) * 27;
    ctx.fillStyle = i === selected ? '#ffe08a' : '#0b0b18';
    ctx.fillRect(x - 2, y - 2, 24, 24);
    ctx.fillStyle = '#4a2c18';
    ctx.fillRect(x - 1, y - 1, 22, 22);
    bank.draw(ctx, ITEMS[id]?.icon ?? '', 0, x + 3, y + 3);
    if (ITEMS[id]?.stack) {
      const n = String(count(id));
      drawText(ctx, n, x + 21 - textWidth(n), y + 13, '#ffffff', '#0b0b18');
    }
  });
  const sel = ITEMS[items[selected]];
  if (sel) {
    drawText(ctx, sel.name, 52, 108, '#ffffff', '#0b0b18');
    wrap(sel.desc, 216).forEach((l, i) => drawText(ctx, l, 52, 120 + i * 10, '#e8d8c0', '#0b0b18'));
  }
  const foot =
    message ||
    (hints.touch
      ? sel?.food
        ? 'Pad: choose   E: eat   Bag: close'
        : 'Pad: choose   Bag / Back: close'
      : sel?.food
        ? 'Arrows: choose   E: eat   I: close'
        : 'Arrows: choose   I / Esc: close');
  drawText(ctx, foot, 160 - Math.round(textWidth(foot) / 2), 150, message ? '#a8f0a0' : '#c8a878', '#0b0b18');
}

/** The effects menu (V): switch each graphical extra on or off. */
export function drawFxMenu(ctx: CanvasRenderingContext2D, rows: { label: string; on?: boolean }[], selected: number) {
  ctx.fillStyle = 'rgba(8,6,16,0.6)';
  ctx.fillRect(0, 0, 320, 180);
  const row = 9;
  const h = rows.length * row + 32;
  const y0 = Math.round((180 - h) / 2);
  panel(ctx, 30, y0, 260, h);
  drawText(ctx, 'EFFECTS', 42, y0 + 6, '#ffe08a', '#0b0b18');
  drawText(ctx, 'E: switch  Esc: close', 278 - textWidth('E: switch  Esc: close'), y0 + 6, '#8fa0c8', '#0b0b18');
  rows.forEach((r, i) => {
    const y = y0 + 18 + i * row;
    const sel = i === selected;
    if (sel) drawText(ctx, '>', 40, y, '#ffe08a', '#0b0b18');
    drawText(ctx, r.label, 48, y, sel ? '#ffffff' : '#c8d0e8', '#0b0b18');
    if (r.on !== undefined) drawText(ctx, r.on ? 'ON' : 'OFF', 278 - textWidth(r.on ? 'ON' : 'OFF'), y, r.on ? '#a8f0a0' : '#f0a0a0', '#0b0b18');
  });
}
