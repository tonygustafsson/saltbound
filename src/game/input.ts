import { prefs, savePrefs } from './prefs.ts';

export type Action = 'up' | 'down' | 'left' | 'right' | 'attack' | 'interact' | 'inventory' | 'cancel' | 'slot1' | 'slot2' | 'god' | 'map' | 'fx' | 'help';

/**
 * The actions the player can put on another key (Options > Keys), in the
 * order the menu lists them, with each one's usual key.
 */
export const REMAPPABLE: { action: Action; label: string; key: string }[] = [
  { action: 'up', label: 'Walk up', key: 'KeyW' },
  { action: 'down', label: 'Walk down', key: 'KeyS' },
  { action: 'left', label: 'Walk left', key: 'KeyA' },
  { action: 'right', label: 'Walk right', key: 'KeyD' },
  { action: 'attack', label: 'Sword', key: 'Space' },
  { action: 'interact', label: 'Talk, look', key: 'KeyE' },
  { action: 'inventory', label: 'Bag', key: 'KeyI' },
  { action: 'slot1', label: 'Item key 1', key: 'KeyQ' },
  { action: 'slot2', label: 'Item key 2', key: 'KeyR' },
  { action: 'map', label: 'Map', key: 'KeyM' },
  { action: 'help', label: 'Help', key: 'KeyH' },
];

/**
 * Keys that always do the same thing, whatever has been changed: the arrows,
 * Enter, Tab, Esc and the tools. They can't be given to anything else, so
 * the menus can always be worked with them.
 */
const FIXED: Record<string, Action> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'interact',
  Tab: 'inventory',
  Escape: 'cancel',
  KeyG: 'god',
  KeyV: 'fx',
  Backquote: 'god',
};

/** N switches the music on and off (see main.ts), so it is taken too. */
const RESERVED = new Set([...Object.keys(FIXED), 'KeyN']);

/** The key an action is on now (the changeable one, not the arrows or Enter). */
export function keyFor(a: Action): string | undefined {
  return prefs.keys[a] ?? REMAPPABLE.find((r) => r.action === a)?.key;
}

const NAMES: Record<string, string> = {
  Space: 'Space',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  ShiftLeft: 'L Shift',
  ShiftRight: 'R Shift',
  CapsLock: 'Caps',
  Backspace: 'Bksp',
  Delete: 'Del',
  Insert: 'Ins',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Home: 'Home',
  End: 'End',
};

/** A key's name as the game shows it, like "Q", "Space" or "Num 5". */
export function keyName(code: string | undefined): string {
  if (!code) return '?';
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6).replace('Add', '+').replace('Subtract', '-').replace('Multiply', '*').replace('Divide', '/');
  return code;
}

/** An action's key in at most 3 letters, for the HUD (like "SPC" or "Q"). */
export function shortKey(a: Action): string {
  const name = keyName(keyFor(a));
  if (name.length <= 3) return name;
  if (name === 'Space') return 'SPC';
  return name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
}

/** The keys for the two item slots, as shown on screen. */
export const slotKey = (k: number) => keyName(keyFor(k === 0 ? 'slot1' : 'slot2'));

function buildBinds(): Record<string, Action> {
  const map: Record<string, Action> = {};
  for (const r of REMAPPABLE) map[keyFor(r.action)!] = r.action;
  return { ...map, ...FIXED };
}

export class Input {
  private held = new Set<Action>();
  private queued = new Set<Action>();
  private step = new Set<Action>();
  private anyQueued = false;
  private anyStep = false;
  private binds = buildBinds();
  /** Set while the options menu waits for a new key: the next key press goes to it instead. */
  private capture: ((code: string) => void) | null = null;
  onFirstKey?: () => void;

  constructor() {
    addEventListener('keydown', (e) => {
      // keys pressed on the god-mode or effects panel (an HTML form over the game) are its own
      if ((e.target as Element | null)?.closest?.('.devpanel')) return;
      // leave browser shortcuts (Ctrl+R, Cmd+R, Ctrl+H...) to the browser
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.onFirstKey?.();
      if (this.capture) {
        e.preventDefault();
        if (e.repeat) return;
        const take = this.capture;
        this.capture = null;
        take(e.code);
        return;
      }
      if (!e.repeat) this.anyQueued = true;
      const a = this.binds[e.code];
      if (!a) return;
      e.preventDefault();
      if (!e.repeat) this.queued.add(a);
      this.held.add(a);
    });
    addEventListener('keyup', (e) => {
      const a = this.binds[e.code];
      if (a) this.held.delete(a);
    });
    addEventListener('blur', () => this.held.clear());
  }

  /** True while waiting for a new key (main.ts leaves N alone then). */
  get capturing() {
    return this.capture !== null;
  }

  /** The next key press goes to `take` and does nothing else. */
  captureKey(take: (code: string) => void) {
    this.capture = take;
  }

  stopCapture() {
    this.capture = null;
  }

  /**
   * Puts an action on another key. A key another action had goes to that
   * action's old key instead (the two swap). Returns why not, if the key
   * can't be used.
   */
  rebind(a: Action, code: string): string | null {
    if (RESERVED.has(code)) return `${keyName(code)} is kept for itself.`;
    const old = keyFor(a)!;
    const other = REMAPPABLE.find((r) => r.action !== a && keyFor(r.action) === code);
    if (other) this.setKey(other.action, old);
    this.setKey(a, code);
    this.apply();
    return null;
  }

  /** Puts every key back the way it was. */
  resetKeys() {
    prefs.keys = {};
    this.apply();
  }

  private setKey(a: Action, code: string) {
    const def = REMAPPABLE.find((r) => r.action === a)?.key;
    if (code === def) delete prefs.keys[a];
    else prefs.keys[a] = code;
  }

  private apply() {
    savePrefs();
    this.binds = buildBinds();
    this.held.clear();
  }

  /** Call at the start of every fixed update step. */
  beginStep() {
    this.step = this.queued;
    this.queued = new Set();
    this.anyStep = this.anyQueued;
    this.anyQueued = false;
  }

  /** Any key at all was pressed this step (for "press any key"). */
  anyPressed() {
    return this.anyStep;
  }

  /** Pretends a key was pressed (the benchmark plays the game by itself). */
  press(a: Action) {
    this.queued.add(a);
  }

  /** An on-screen button going down or up (touch screens). Works just like a key. */
  touch(a: Action, isDown: boolean) {
    if (isDown) {
      this.onFirstKey?.();
      if (!this.held.has(a)) this.queued.add(a);
      this.held.add(a);
      this.anyQueued = true;
    } else this.held.delete(a);
  }

  /** A tap that only counts as "any key" (the title screen). */
  tapAny() {
    this.onFirstKey?.();
    this.anyQueued = true;
  }

  down(a: Action) {
    return this.held.has(a);
  }

  pressed(a: Action) {
    return this.step.has(a);
  }
}
