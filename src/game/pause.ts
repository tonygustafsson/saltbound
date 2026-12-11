import { drawText, textWidth } from '../shared/font.ts';
import { music, setSoundVolume, sfx } from './audio.ts';
import { keyFor, keyName, REMAPPABLE, type Input } from './input.ts';
import { prefs, savePrefs, TEXT_SPEEDS } from './prefs.ts';
import { dimView, hints, panel } from './ui.ts';
import { stageX, stageY } from './view.ts';
import type { Pointer } from './voyage.ts';

/** What the pause menu wants the game to do. */
export type PauseResult = 'resume' | 'help' | 'quit' | null;

type Screen = 'main' | 'options' | 'keys';

interface Row {
  label: string;
  /** Shown on the right, with arrows when left and right change it. */
  value?: () => string;
  /** Left (-1) or right (+1). */
  change?: (d: number) => void;
  /** E, Enter or a click. */
  pick?: () => PauseResult | void;
}

const W = 230;

/**
 * The pause menu (Esc while playing, or Back on a touch screen): resume,
 * options (volumes, text speed, keys), the help screen, or save and go back
 * to the title. The game stands still while it is open.
 */
export class PauseMenu {
  private screen: Screen = 'main';
  private choice = 0;
  private t = 0;
  /** The keys row waiting for a new key, or -1. */
  private waiting = -1;
  private message = '';
  /** Autosave is on, so quitting keeps the game. */
  saving = false;

  constructor(private input: Input) {}

  open() {
    this.screen = 'main';
    this.choice = 0;
    this.message = '';
    this.stopWaiting();
    sfx.text();
  }

  /** Back to the main page, as after the help screen. */
  reopen() {
    this.screen = 'main';
    this.choice = 2;
  }

  private stopWaiting() {
    if (this.waiting >= 0) this.input.stopCapture();
    this.waiting = -1;
  }

  private go(screen: Screen, choice = 0) {
    this.screen = screen;
    this.choice = choice;
    this.message = '';
    sfx.text();
  }

  private rows(): Row[] {
    if (this.screen === 'main')
      return [
        { label: 'Resume', pick: () => 'resume' },
        { label: 'Options', pick: () => this.go('options') },
        { label: hints.touch ? 'Help' : 'Help and keys', pick: () => 'help' },
        { label: this.saving ? 'Save and quit to title' : 'Quit to title', pick: () => 'quit' },
      ];
    if (this.screen === 'options') {
      const level = (get: () => number, set: (v: number) => void, after: () => void): Row['change'] => (d) => {
        const v = Math.max(0, Math.min(10, get() + d));
        if (v === get()) return;
        set(v);
        savePrefs();
        after();
      };
      const rows: Row[] = [
        {
          label: 'Music',
          value: () => (music.muted ? 'muted' : bar(prefs.music)),
          change: level(() => prefs.music, (v) => (prefs.music = v), () => music.setVolume()),
        },
        {
          label: 'Sounds',
          value: () => bar(prefs.sound),
          change: level(
            () => prefs.sound,
            (v) => (prefs.sound = v),
            () => {
              setSoundVolume();
              sfx.coin();
            },
          ),
        },
        {
          label: 'Text speed',
          value: () => TEXT_SPEEDS[prefs.textSpeed].label,
          change: (d) => {
            prefs.textSpeed = (prefs.textSpeed + d + TEXT_SPEEDS.length) % TEXT_SPEEDS.length;
            savePrefs();
            sfx.text();
          },
        },
      ];
      // keys mean nothing on a phone
      if (!hints.touch) rows.push({ label: 'Keys', pick: () => this.go('keys') });
      rows.push({ label: 'Back', pick: () => this.go('main', 1) });
      return rows;
    }
    return [
      ...REMAPPABLE.map(
        (r, i): Row => ({
          label: r.label,
          value: () => (this.waiting === i ? (Math.floor(this.t * 3) % 2 ? '' : 'press a key') : keyName(keyFor(r.action))),
          pick: () => {
            this.waiting = i;
            this.message = 'Press a key. Esc: keep the old one.';
            this.input.captureKey((code) => {
              this.waiting = -1;
              if (code === 'Escape') {
                this.message = '';
                return;
              }
              const why = this.input.rebind(r.action, code);
              this.message = why ?? `${r.label}: ${keyName(code)}`;
              sfx.text();
            });
          },
        }),
      ),
      {
        label: 'Put the usual keys back',
        pick: () => {
          this.input.resetKeys();
          this.message = 'Back to the usual keys.';
          sfx.text();
        },
      },
      { label: 'Back', pick: () => this.go('options', 3) },
    ];
  }

  private title() {
    return this.screen === 'main' ? 'PAUSED' : this.screen === 'options' ? 'OPTIONS' : 'KEYS';
  }

  /** Where the panel and its first row sit, on the 320 x 180 stage. The long list of keys is packed closer. */
  private layout(rows: Row[]) {
    const row = this.screen === 'keys' ? 10 : 11;
    const h = rows.length * row + 40;
    const x = 160 - W / 2;
    const y = Math.round((180 - h) / 2);
    return { x, y, h, row, top: y + 22 };
  }

  update(input: Input, pointer: Pointer, dt: number): PauseResult {
    this.t += dt;
    const rows = this.rows();
    if (this.waiting >= 0) {
      // a touch screen's Back button can't reach the key catcher, so it stops it here
      if (input.pressed('cancel')) {
        this.stopWaiting();
        this.message = '';
      }
      pointer.click = false;
      return null;
    }
    const n = rows.length;
    if (input.pressed('up') || input.pressed('down')) {
      this.choice = (this.choice + (input.pressed('up') ? n - 1 : 1)) % n;
      sfx.text();
    }
    const row = rows[this.choice];
    if (row?.change && (input.pressed('left') || input.pressed('right'))) row.change(input.pressed('left') ? -1 : 1);
    let pick = input.pressed('interact') || input.pressed('attack');
    if (pointer.click) {
      pointer.click = false;
      const { x, top, row } = this.layout(rows);
      const px = pointer.x - stageX();
      const i = Math.floor((pointer.y - stageY() - top + 2) / row);
      if (i >= 0 && i < n && px >= x && px < x + W) {
        this.choice = i;
        const r = rows[i];
        // a click on the left half of a value turns it down, on the right half up
        if (r.change) r.change(px < x + W - 44 ? -1 : 1);
        else pick = true;
      }
    }
    if (input.pressed('cancel')) {
      if (this.screen === 'main') return 'resume';
      this.go(this.screen === 'keys' ? 'options' : 'main', this.screen === 'keys' ? 3 : 1);
      return null;
    }
    if (pick) {
      const r = rows[this.choice];
      if (r.pick) return r.pick() ?? null;
      if (r.change) r.change(1);
    }
    return null;
  }

  /** Drawn on the 320 x 180 stage. */
  draw(ctx: CanvasRenderingContext2D) {
    dimView(ctx);
    const rows = this.rows();
    const { x, y, h, row, top } = this.layout(rows);
    panel(ctx, x, y, W, h, true);
    drawText(ctx, this.title(), x + 12, y + 8, '#ffe08a', '#0b0b18');
    rows.forEach((r, i) => {
      const ry = top + i * row;
      const on = i === this.choice;
      drawText(ctx, r.label, x + 20, ry, on ? '#ffe08a' : '#e8d8c0', '#0b0b18');
      if (on && (this.waiting >= 0 || Math.floor(this.t * 4) % 2 === 0)) drawText(ctx, '>', x + 11, ry, '#ffe08a', '#0b0b18');
      if (r.value) {
        const v = r.value();
        const right = x + W - 12;
        if (r.change) {
          drawText(ctx, '<', right - 60, ry, on ? '#ffe08a' : '#a08060', '#0b0b18');
          drawText(ctx, '>', right - 5, ry, on ? '#ffe08a' : '#a08060', '#0b0b18');
          drawText(ctx, v, right - 32 - Math.round(textWidth(v) / 2), ry, '#ffffff', '#0b0b18');
        } else drawText(ctx, v, right - textWidth(v), ry, this.waiting === i ? '#a8f0a0' : '#ffffff', '#0b0b18');
      }
    });
    const foot =
      this.message ||
      (hints.touch
        ? 'Pad: choose   E: pick   Back: return'
        : this.screen === 'options'
          ? 'Left / right: change   Esc: back'
          : this.screen === 'keys'
            ? 'E: change a key   Esc: back'
            : 'E: pick   Esc: resume');
    drawText(ctx, foot, 160 - Math.round(textWidth(foot) / 2), y + h - 11, this.message ? '#a8f0a0' : '#c8a878', '#0b0b18');
  }
}

/** A volume, 0 to 10, as the menu shows it. */
function bar(v: number): string {
  return v === 0 ? 'off' : String(v);
}
