export type Action = 'up' | 'down' | 'left' | 'right' | 'attack' | 'interact' | 'inventory' | 'cancel' | 'slot1' | 'slot2' | 'god' | 'map' | 'fx' | 'help';

/** The keys for the two item slots, as shown on screen. */
export const SLOT_KEYS = ['Q', 'R'];

const BIND: Record<string, Action> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'attack',
  KeyE: 'interact',
  Enter: 'interact',
  KeyI: 'inventory',
  Tab: 'inventory',
  Escape: 'cancel',
  // the two item slots: whatever you put on them in the bag
  KeyQ: 'slot1',
  KeyR: 'slot2',
  KeyG: 'god',
  KeyM: 'map',
  KeyV: 'fx',
  KeyH: 'help',
  Backquote: 'god',
};

export class Input {
  private held = new Set<Action>();
  private queued = new Set<Action>();
  private step = new Set<Action>();
  private anyQueued = false;
  private anyStep = false;
  onFirstKey?: () => void;

  constructor() {
    addEventListener('keydown', (e) => {
      // keys pressed on the god-mode or effects panel (an HTML form over the game) are its own
      if ((e.target as Element | null)?.closest?.('.devpanel')) return;
      // leave browser shortcuts (Ctrl+R, Cmd+R, Ctrl+H...) to the browser
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.onFirstKey?.();
      if (!e.repeat) this.anyQueued = true;
      const a = BIND[e.code];
      if (!a) return;
      e.preventDefault();
      if (!e.repeat) this.queued.add(a);
      this.held.add(a);
    });
    addEventListener('keyup', (e) => {
      const a = BIND[e.code];
      if (a) this.held.delete(a);
    });
    addEventListener('blur', () => this.held.clear());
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
