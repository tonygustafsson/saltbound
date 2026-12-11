/**
 * Developer panels (god mode, effects) as plain HTML on top of the game.
 * They are tools for trying things out, not part of the game itself, so they
 * use normal browser controls and text instead of the pixel-art menus.
 *
 * The game describes a panel as a list of controls (see Control) and the
 * panel builds the HTML. After every change the panel is built again from the
 * same list, so labels that show live values (the time, the weather) stay right.
 */

export type Control =
  | { kind: 'heading'; label: string }
  | { kind: 'toggle'; label: string; get: () => boolean; set: (on: boolean) => void }
  | { kind: 'button'; label: string; run: () => string | void }
  | { kind: 'choose'; label: string; options: string[]; get: () => number; set: (i: number) => void; button?: string; run?: (i: number) => string | void }
  | { kind: 'range'; label: string; min: number; max: number; get: () => number; set: (v: number) => void; text: (v: number) => string };

export interface PanelSpec {
  title: string;
  /** The key that opens and closes it (shown in the footer). */
  key: string;
  controls: () => Control[];
}

const CSS = `
.devpanel-back { position: fixed; inset: 0; z-index: 20; background: rgba(8,6,20,0.45); display: flex; align-items: center; justify-content: center; }
.devpanel { width: min(380px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto; box-sizing: border-box;
  background: #161430; color: #e8e4ff; border: 1px solid #4a4690; border-radius: 8px; box-shadow: 0 10px 40px rgba(0,0,0,0.5);
  font: 14px/1.4 system-ui, sans-serif; padding: 14px 16px; }
.devpanel header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.devpanel h2 { margin: 0; font-size: 16px; color: #ffe08a; }
.devpanel h3 { margin: 12px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8fa0c8; }
.devpanel .row { display: flex; align-items: center; gap: 8px; min-height: 30px; }
.devpanel .row > span:first-child { flex: 1; }
.devpanel label.row { cursor: pointer; }
.devpanel button, .devpanel select { font: inherit; color: #e8e4ff; background: #2a2660; border: 1px solid #4a4690; border-radius: 5px; padding: 3px 10px; cursor: pointer; }
.devpanel button:hover, .devpanel select:hover { background: #36307a; }
.devpanel button:focus-visible, .devpanel select:focus-visible, .devpanel input:focus-visible { outline: 2px solid #ffe08a; outline-offset: 1px; }
.devpanel button.wide { width: 100%; text-align: left; margin: 2px 0; }
.devpanel input[type=checkbox] { width: 18px; height: 18px; accent-color: #7ce07c; }
.devpanel input[type=range] { flex: 1; accent-color: #ffe08a; }
.devpanel .close { padding: 0 9px; font-size: 18px; line-height: 26px; }
.devpanel .status { min-height: 20px; margin-top: 10px; color: #a8f0a0; }
.devpanel footer { margin-top: 6px; font-size: 12px; color: #8fa0c8; }
`;

export class DevPanel {
  private back: HTMLDivElement | null = null;
  private spec: PanelSpec | null = null;
  private status = '';

  /** Called when the panel asks to close (Esc, its key, the close button, a click outside). */
  constructor(private onClose: () => void) {
    if (!document.getElementById('devpanel-css')) {
      const style = document.createElement('style');
      style.id = 'devpanel-css';
      style.textContent = CSS;
      document.head.append(style);
    }
  }

  get openTitle(): string | null {
    return this.spec?.title ?? null;
  }

  show(spec: PanelSpec) {
    this.spec = spec;
    this.status = '';
    if (!this.back) {
      const back = document.createElement('div');
      back.className = 'devpanel-back';
      // a click outside the panel closes it
      back.addEventListener('pointerdown', (e) => e.target === back && this.onClose());
      back.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' || e.code === this.spec?.key) {
          e.preventDefault();
          this.onClose();
        }
      });
      document.body.append(back);
      this.back = back;
    }
    this.build();
  }

  hide() {
    if (!this.back) return;
    // nothing in the panel keeps the keyboard, so Space and Enter go back to the game
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.back.remove();
    this.back = null;
    this.spec = null;
  }

  /** Builds the panel again, keeping the keyboard on the same control. */
  private build() {
    const spec = this.spec;
    const back = this.back;
    if (!spec || !back) return;
    const focusId = (document.activeElement as HTMLElement | null)?.dataset?.id;
    const box = document.createElement('div');
    box.className = 'devpanel';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', spec.title);

    const header = document.createElement('header');
    const h2 = document.createElement('h2');
    h2.textContent = spec.title;
    const close = button('×', () => this.onClose());
    close.className = 'close';
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close');
    close.dataset.id = 'close';
    header.append(h2, close);
    box.append(header);

    const after = (msg: string | void) => {
      if (msg) this.status = msg;
      this.build();
    };
    spec.controls().forEach((c, i) => {
      const id = String(i);
      if (c.kind === 'heading') {
        const h3 = document.createElement('h3');
        h3.textContent = c.label;
        box.append(h3);
      } else if (c.kind === 'toggle') {
        const row = document.createElement('label');
        row.className = 'row';
        const text = document.createElement('span');
        text.textContent = c.label;
        const box2 = document.createElement('input');
        box2.type = 'checkbox';
        box2.checked = c.get();
        box2.dataset.id = id;
        box2.addEventListener('change', () => {
          c.set(box2.checked);
          after();
        });
        row.append(text, box2);
        box.append(row);
      } else if (c.kind === 'button') {
        const b = button(c.label, () => after(c.run()));
        b.className = 'wide';
        b.dataset.id = id;
        box.append(b);
      } else if (c.kind === 'choose') {
        const row = document.createElement('div');
        row.className = 'row';
        const text = document.createElement('span');
        text.textContent = c.label;
        const sel = document.createElement('select');
        sel.dataset.id = id;
        c.options.forEach((o, k) => sel.append(new Option(o, String(k), false, k === c.get())));
        sel.addEventListener('change', () => {
          c.set(Number(sel.value));
          if (!c.button) after();
        });
        row.append(text, sel);
        if (c.button && c.run) {
          const b = button(c.button, () => after(c.run!(Number(sel.value))));
          b.dataset.id = `${id}b`;
          row.append(b);
        }
        box.append(row);
      } else if (c.kind === 'range') {
        const row = document.createElement('div');
        row.className = 'row';
        const text = document.createElement('span');
        text.textContent = `${c.label}: ${c.text(c.get())}`;
        text.style.flex = '0 0 150px';
        const r = document.createElement('input');
        r.type = 'range';
        r.min = String(c.min);
        r.max = String(c.max);
        r.value = String(c.get());
        r.dataset.id = id;
        r.addEventListener('input', () => {
          c.set(Number(r.value));
          text.textContent = `${c.label}: ${c.text(Number(r.value))}`;
        });
        row.append(text, r);
        box.append(row);
      }
    });

    const status = document.createElement('div');
    status.className = 'status';
    status.setAttribute('aria-live', 'polite');
    status.textContent = this.status;
    const footer = document.createElement('footer');
    footer.textContent = `${spec.key.replace('Key', '')} or Esc: close. The game is paused while this is open.`;
    box.append(status, footer);

    back.replaceChildren(box);
    const again = focusId ? box.querySelector<HTMLElement>(`[data-id="${focusId}"]`) : null;
    again?.focus();
  }
}

function button(label: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.addEventListener('click', run);
  return b;
}
