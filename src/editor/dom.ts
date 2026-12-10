export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) e.append(c);
  return e;
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export function button(label: string, onClick: () => void, title = ''): HTMLButtonElement {
  return el('button', { textContent: label, title, onclick: onClick });
}

/** A labelled form field. */
export function field(label: string, input: HTMLElement): HTMLLabelElement {
  return el('label', { className: 'field' }, [el('span', { textContent: label }), input]);
}

export function textInput(value: string, onChange: (v: string) => void): HTMLInputElement {
  return el('input', { value, onchange: (e) => onChange((e.target as HTMLInputElement).value) });
}

export function numberInput(value: number, onChange: (v: number) => void, min = 0, max = 999): HTMLInputElement {
  return el('input', {
    type: 'number',
    value: String(value),
    min: String(min),
    max: String(max),
    onchange: (e) => onChange(Math.max(min, Math.min(max, Number((e.target as HTMLInputElement).value) || 0))),
  });
}

export function select(options: string[], value: string, onChange: (v: string) => void, labels?: string[]): HTMLSelectElement {
  const s = el(
    'select',
    { onchange: () => onChange(s.value) },
    options.map((o, i) => el('option', { value: o, textContent: labels?.[i] ?? (o || '(none)'), selected: o === value })),
  );
  return s;
}

export function checkbox(label: string, value: boolean, onChange: (v: boolean) => void): HTMLLabelElement {
  const input = el('input', { type: 'checkbox', checked: value, onchange: () => onChange(input.checked) });
  return el('label', { className: 'check' }, [input, ` ${label}`]);
}

/** Lines separated by blank lines become separate dialogue pages. */
export function linesArea(lines: string[], onChange: (v: string[]) => void): HTMLTextAreaElement {
  return el('textarea', {
    value: lines.join('\n\n'),
    onchange: (e) =>
      onChange(
        (e.target as HTMLTextAreaElement).value
          .split(/\n\s*\n/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
  });
}
