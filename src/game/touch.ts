import type { Action, Input } from './input.ts';
import { hints } from './ui.ts';

/**
 * On-screen controls for phones and tablets: a movement pad on the left and
 * buttons on the right, laid over the game. They press and release the same
 * actions as the keyboard, so the game itself doesn't know the difference.
 * They appear straight away on touch screens, and on any other screen the
 * first time it is touched.
 */
export interface TouchHooks {
  /** What a tap on the game picture itself should do right now. */
  tapAction: () => 'any' | 'interact' | null;
  /** What is on screen ('title', 'play', 'dialogue', 'chart', ...): buttons that do nothing there are hidden. */
  screen: () => string;
  /**
   * Which optional buttons are worth showing, and the names on the two item
   * buttons (whatever is on them, or null to hide one).
   */
  has: () => { slots: (string | null)[]; map: boolean };
}

const CSS = `
.touch { position: fixed; inset: 0; pointer-events: none; z-index: 5; display: none;
  font: 700 clamp(11px, 3.2vmin, 16px)/1 system-ui, sans-serif; color: #fff4d0;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
body.touching .touch { display: block; }
.touch * { pointer-events: auto; touch-action: none; box-sizing: border-box; }
.touch .pad { position: absolute; left: calc(14px + env(safe-area-inset-left)); bottom: calc(14px + env(safe-area-inset-bottom));
  width: min(38vmin, 180px); height: min(38vmin, 180px); border-radius: 50%;
  background: rgba(14, 16, 44, 0.42); border: 2px solid rgba(232, 224, 255, 0.35); }
.touch .pad i { position: absolute; width: 0; height: 0; border: 9px solid transparent; opacity: 0.55; }
.touch .pad .u { left: 50%; top: 8%; margin-left: -9px; border-bottom-color: #e8e0ff; border-top: 0; }
.touch .pad .d { left: 50%; bottom: 8%; margin-left: -9px; border-top-color: #e8e0ff; border-bottom: 0; }
.touch .pad .l { top: 50%; left: 8%; margin-top: -9px; border-right-color: #e8e0ff; border-left: 0; }
.touch .pad .r { top: 50%; right: 8%; margin-top: -9px; border-left-color: #e8e0ff; border-right: 0; }
.touch .knob { position: absolute; left: 50%; top: 50%; width: 40%; height: 40%; margin: -20% 0 0 -20%; border-radius: 50%;
  background: rgba(232, 224, 255, 0.35); border: 2px solid rgba(255, 255, 255, 0.5); pointer-events: none; }
.touch .btn { position: absolute; border-radius: 50%; display: grid; place-items: center; text-align: center;
  background: rgba(110, 62, 30, 0.55); border: 2px solid rgba(255, 224, 138, 0.6); text-shadow: 0 1px 0 #2a1020; }
.touch .btn.down { background: rgba(255, 208, 80, 0.6); }
.touch .btn.small { background: rgba(14, 16, 44, 0.5); border-color: rgba(232, 224, 255, 0.45); border-radius: 10px; }
.touch .btn.hidden { display: none; }
.touch .big { width: min(20vmin, 96px); height: min(20vmin, 96px); font-size: 1.25em; }
.touch .mid { width: min(14vmin, 66px); height: min(14vmin, 66px); }
.touch .small { width: min(15vmin, 64px); height: min(9vmin, 38px); font-size: 0.9em; }
.touch .attack { right: calc(16px + env(safe-area-inset-right)); bottom: calc(16px + env(safe-area-inset-bottom) + min(14vmin, 66px)); }
.touch .talk { right: calc(24px + env(safe-area-inset-right) + min(20vmin, 96px)); bottom: calc(10px + env(safe-area-inset-bottom)); }
.touch .slot1 { right: calc(16px + env(safe-area-inset-right) + min(22vmin, 106px)); bottom: calc(22px + env(safe-area-inset-bottom) + min(20vmin, 96px)); }
.touch .slot2 { right: calc(20px + env(safe-area-inset-right)); bottom: calc(26px + env(safe-area-inset-bottom) + min(34vmin, 162px)); }
.touch .top { position: absolute; top: calc(var(--touch-top, 8px) + env(safe-area-inset-top)); display: flex; flex-direction: column; gap: 8px; }
.touch .top .btn { position: static; }
.touch .top.left { left: calc(10px + env(safe-area-inset-left)); }
.touch .top.right { right: calc(10px + env(safe-area-inset-right)); }
.touch[data-screen='title'] .btn:not(.full), .touch[data-screen='title'] .pad,
.touch[data-screen='voyage'] .btn:not(.full), .touch[data-screen='voyage'] .pad,
.touch[data-screen='chart'] .pad, .touch[data-screen='chart'] .attack, .touch[data-screen='chart'] .talk,
.touch[data-screen='chart'] .slot1, .touch[data-screen='chart'] .slot2, .touch[data-screen='chart'] .top .btn:not(.back):not(.full),
.touch[data-screen='dialogue'] .attack, .touch[data-screen='dialogue'] .slot1, .touch[data-screen='dialogue'] .slot2 { display: none; }
.rotate { position: fixed; inset: 0; z-index: 9; display: none; place-items: center; text-align: center; padding: 24px;
  background: #07060d; color: #e8e0ff; font: 600 18px/1.5 system-ui, sans-serif; }
.rotate b { display: block; font-size: 44px; margin-bottom: 8px; }
@media (orientation: portrait) { body.touching .rotate { display: grid; } }
`;

function el(tag: string, cls: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

/** A button that holds its action down for as long as a finger is on it. */
function button(input: Input, action: Action, cls: string, label: string): HTMLElement {
  const b = el('div', `btn ${cls}`, label);
  const release = () => {
    b.classList.remove('down');
    input.touch(action, false);
  };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    b.classList.add('down');
    input.touch(action, true);
  });
  b.addEventListener('pointerup', release);
  b.addEventListener('pointercancel', release);
  b.addEventListener('lostpointercapture', release);
  return b;
}

/** The movement pad: the direction from its centre to the finger, in eight directions. */
function pad(input: Input): HTMLElement {
  const p = el('div', 'pad');
  for (const c of ['u', 'd', 'l', 'r']) p.append(el('i', c));
  const knob = el('div', 'knob');
  p.append(knob);
  let held = new Set<Action>();
  const set = (next: Set<Action>) => {
    for (const a of held) if (!next.has(a)) input.touch(a, false);
    for (const a of next) if (!held.has(a)) input.touch(a, true);
    held = next;
  };
  const move = (e: PointerEvent) => {
    const r = p.getBoundingClientRect();
    const rad = r.width / 2;
    let dx = e.clientX - (r.left + rad);
    let dy = e.clientY - (r.top + rad);
    const len = Math.hypot(dx, dy);
    const next = new Set<Action>();
    if (len > rad * 0.22) {
      // eight slices of 45 degrees: the four directions and the diagonals between them
      const slice = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
      const dirs: Action[][] = [['right'], ['right', 'down'], ['down'], ['down', 'left'], ['left'], ['left', 'up'], ['up'], ['up', 'right']];
      for (const a of dirs[(slice + 8) % 8]) next.add(a);
    }
    if (len > rad * 0.6) {
      dx *= (rad * 0.6) / len;
      dy *= (rad * 0.6) / len;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    set(next);
  };
  const end = () => {
    knob.style.transform = '';
    set(new Set());
  };
  p.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    p.setPointerCapture(e.pointerId);
    move(e);
  });
  p.addEventListener('pointermove', (e) => p.hasPointerCapture(e.pointerId) && move(e));
  p.addEventListener('pointerup', end);
  p.addEventListener('pointercancel', end);
  p.addEventListener('lostpointercapture', end);
  return p;
}

export function setupTouch(input: Input, canvas: HTMLCanvasElement, hooks: TouchHooks) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);

  const root = el('div', 'touch');
  // the two item buttons: whatever was put on them in the bag
  const slotButtons = [button(input, 'slot1', 'mid slot1', '1'), button(input, 'slot2', 'mid slot2', '2')];
  const map = button(input, 'map', 'small', 'Map');
  const full = el('div', 'btn small full', 'Full');
  full.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const doc = document.documentElement;
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else
      void doc
        .requestFullscreen?.()
        // phones that allow it turn the screen sideways too
        .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
        .catch(() => {});
  });
  const left = el('div', 'top left');
  left.append(button(input, 'cancel', 'small back', 'Back'), button(input, 'inventory', 'small', 'Bag'), map);
  const right = el('div', 'top right');
  right.append(full);
  root.append(pad(input), button(input, 'attack', 'big attack', 'Sword'), button(input, 'interact', 'big talk', 'E'), ...slotButtons, left, right);
  document.body.append(root);

  const rotate = el('div', 'rotate');
  rotate.innerHTML = '<div><b>&#x21bb;</b>Turn your device sideways to play.</div>';
  document.body.append(rotate);

  const show = () => {
    if (document.body.classList.contains('touching')) return;
    document.body.classList.add('touching');
    hints.touch = true;
    dispatchEvent(new Event('resize'));
  };
  if (matchMedia('(pointer: coarse)').matches) show();
  addEventListener('touchstart', show, { passive: true });

  // a tap on the picture itself starts the game and moves conversations on
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const what = hooks.tapAction();
    if (what === 'any') input.tapAny();
    else if (what === 'interact') {
      input.touch('interact', true);
      input.touch('interact', false);
    }
  });

  // only show the buttons that do something right now
  setInterval(() => (root.dataset.screen = hooks.screen()), 100);
  setInterval(() => {
    const h = hooks.has();
    // in the bag both show, to put the chosen item on one
    const bag = root.dataset.screen === 'inventory';
    slotButtons.forEach((b, k) => {
      const label = h.slots[k] ?? (bag ? String(k + 1) : null);
      b.classList.toggle('hidden', !label);
      if (label && b.textContent !== label) b.textContent = label;
    });
    map.classList.toggle('hidden', !h.map);
  }, 400);
}
