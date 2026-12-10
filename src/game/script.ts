import type { Action, Condition, DialogueScript, NpcProps, SignProps } from '../shared/types.ts';
import type { Game } from './game.ts';
import { ITEMS } from './items.ts';
import type { PageSpec } from './ui.ts';

export function check(g: Game, c?: Condition): boolean {
  if (!c) return true;
  if (c.has && ![c.has].flat().every((id) => g.count(id) > 0)) return false;
  if (c.count && Object.entries(c.count).some(([id, n]) => g.count(id) < n)) return false;
  if (c.notHas && g.inventory.includes(c.notHas)) return false;
  if (c.flag && !g.flags.has(c.flag)) return false;
  if (c.notFlag && g.flags.has(c.notFlag)) return false;
  if (c.coins !== undefined && g.coins < c.coins) return false;
  if (c.coinsBelow !== undefined && g.coins >= c.coinsBelow) return false;
  return true;
}

/** Runs one action and returns any pages it wants to show. */
function apply(g: Game, a: Action): PageSpec[] {
  const pages: PageSpec[] = [];
  const n = a.n ?? 1;
  if (a.give && ITEMS[a.give]) {
    g.addItem(a.give, n);
    const def = ITEMS[a.give];
    const what = n > 1 ? `${n} ${def.plural ?? def.name + 's'}` : `the ${def.name}`;
    pages.push({ text: `You got ${what}!${def.hint ? ' ' + def.hint : ''}`, item: a.give });
  }
  if (a.take && g.count(a.take) > 0) {
    g.removeItem(a.take, n);
    const def = ITEMS[a.take];
    const what = n > 1 ? `${n} ${def?.plural ?? (def?.name ?? a.take) + 's'}` : `the ${def?.name ?? a.take}`;
    pages.push({ text: `(You hand over ${what}.)` });
  }
  if (a.coins) {
    g.coins = Math.max(0, g.coins + a.coins);
    pages.push({ text: a.coins > 0 ? `(+${a.coins} doubloons!)` : `(You pay ${-a.coins} doubloons.)` });
  }
  if (a.set) g.flags.add(a.set);
  if (a.maxHp) {
    g.player.maxHp += a.maxHp;
    pages.push({ text: `(Your heart grows stronger! You now have ${g.player.maxHp / 2} hearts.)` });
  }
  if (a.heal) g.player.hp = g.player.maxHp;
  if (a.chart) g.chartPending = true;
  return pages;
}

/** Turns the simple lines / givesItem / linesAfter fields into a script. */
export function scriptFor(p: NpcProps | SignProps): DialogueScript {
  if (p.dialogue) return p.dialogue;
  const item = 'givesItem' in p ? p.givesItem : undefined;
  const after = 'linesAfter' in p && p.linesAfter?.length ? p.linesAfter : p.lines;
  if (!item) return { start: [{ goto: 'main' }], nodes: { main: { say: p.lines } } };
  return {
    start: [{ if: { has: item }, goto: 'after' }, { goto: 'main' }],
    nodes: { main: { say: p.lines, do: [{ give: item }] }, after: { say: after } },
  };
}

export function runScript(g: Game, script: DialogueScript, speaker: { name?: string; portrait?: string }, onEnd: () => void) {
  // Menus you come back to start on their last choice (the way out, like "Bye"),
  // so tapping through a conversation ends it instead of starting it again.
  const shown = new Set<string>();
  const visit = (id?: string) => {
    const node = id ? script.nodes[id] : undefined;
    if (!node || !id) return onEnd();
    const again = shown.has(id);
    shown.add(id);
    // {gem} in the text becomes how many gems you carry, {coins} how many doubloons
    const fill = (t: string) => t.replace(/\{(\w+)\}/g, (_, id: string) => String(id === 'coins' ? g.coins : g.count(id)));
    const pages: PageSpec[] = node.say.map((text) => ({ text: fill(text), ...speaker }));
    for (const a of node.do ?? []) pages.push(...apply(g, a));
    const choices = (node.choices ?? []).filter((c) => check(g, c.if));
    if (choices.length)
      g.dialogue.show(pages, { choices: choices.map((c) => c.text), choice: again ? choices.length - 1 : 0, onPick: (i) => visit(choices[i].goto) });
    else if (pages.length) g.dialogue.show(pages, { onDone: () => visit(node.goto) });
    else visit(node.goto);
  };
  const start = script.start.find((s) => check(g, s.if));
  visit(start?.goto);
}
