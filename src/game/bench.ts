import { drawText } from '../shared/font.ts';
import { TILE, type Dir, type MapData } from '../shared/types.ts';
import { makeEnemy } from './actors.ts';
import { seeded } from './fx/art.ts';
import { FX, FX_LIST, PROF, setAllFx, timed, type FxKey } from './fx/settings.ts';
import type { Game } from './game.ts';

/**
 * Measures what each graphical extra costs. Open the game with ?bench=1.
 *
 * The game plays itself along a fixed route on the island (beach, shore,
 * jungle path), swinging the cutlass at blobs and dropping bombs, at night in
 * a storm with plenty of wildlife: the busiest case for every effect. Each
 * frame is timed from the start of the update to the end of drawing, and a
 * one-pixel read-back makes the browser finish drawing before the clock stops.
 *
 * Every effect is measured alone, each run next to a run with all of them off,
 * and the cost is the median difference over several such pairs. The same
 * random numbers are used in every run, so each one plays out the same way.
 */

const WARMUP = 60;
const FRAMES = 360;
const PAIRS = 5;
const STEP = 1 / 60;

/** Waypoints in tiles: from the ship's gangplank along the beach, past the shop, up the dock path and east along the jungle path. */
const ROUTE: [number, number][] = [
  [9, 49],
  [24, 47],
  [34, 45],
  [34, 33],
  [52, 32],
  [34, 32],
  [34, 45],
  [24, 47],
];

interface Stats {
  name: string;
  /** Trimmed mean of the whole frame (update + draw), ms. */
  frame: number;
  median: number;
  p95: number;
  /** Trimmed mean of the drawing part only, ms. */
  draw: number;
}

export interface BenchResult {
  /** cost: the median, over the pairs, of (effect on) minus (all off). low and high: the smallest and largest pair. */
  rows: (Stats & { cost: number; drawCost: number; low: number; high: number })[];
  /** cost: how much longer a title screen frame takes than a game frame with everything off. */
  title: Stats & { cost: number };
  baseline: Stats;
  allOn: Stats & { cost: number };
  userAgent: string;
  frames: number;
  /** 'cpu' (software canvas) or 'gpu' (the normal canvas, with a read-back each frame). */
  mode: string;
  /** Time inside each effect's own code with everything on, ms a frame, most first. */
  profile: { key: string; ms: number }[];
}

const trimmedMean = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const keep = s.slice(0, Math.max(1, Math.floor(s.length * 0.95)));
  return keep.reduce((a, b) => a + b, 0) / keep.length;
};
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];

function routeAt(dist: number): { x: number; y: number; facing: Dir } {
  const pts = ROUTE.map(([x, y]) => [x * TILE + 8, y * TILE + 14] as const);
  const legs = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return { p, q, len: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  });
  const total = legs.reduce((a, l) => a + l.len, 0);
  let d = dist % total;
  for (const l of legs) {
    if (d > l.len) {
      d -= l.len;
      continue;
    }
    const k = d / l.len;
    const dx = l.q[0] - l.p[0];
    const dy = l.q[1] - l.p[1];
    const facing: Dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
    return { x: l.p[0] + dx * k, y: l.p[1] + dy * k, facing };
  }
  return { x: pts[0][0], y: pts[0][1], facing: 'right' };
}

const pause = () => new Promise((r) => setTimeout(r, 0));

export async function runBench(game: Game, ctx: CanvasRenderingContext2D, onProgress?: (msg: string) => void): Promise<BenchResult> {
  game.benchRunning = true;
  const saved = { ...FX };
  const realRandom = Math.random;
  const island = await game.getMap('island');
  const pristine: Pick<MapData, 'ground' | 'overlay'> = { ground: [...island.ground], overlay: [...island.overlay] };
  const inGame = FX_LIST.map((f) => f.key).filter((k) => k !== 'titleScreen') as FxKey[];

  type Config = { name: string; on: FxKey[] };
  const base: Config = { name: 'All off (baseline)', on: [] };
  const configs: Config[] = [...inGame.map((k) => ({ name: k, on: [k] })), { name: 'All on', on: inGame }];

  const reset = (cfg: Config) => {
    setAllFx(false);
    for (const k of cfg.on) FX[k] = true;
    Math.random = seeded(1234);
    island.ground.splice(0, island.ground.length, ...pristine.ground);
    island.overlay.splice(0, island.overlay.length, ...pristine.overlay);
    game.flags.clear();
    game.flags.add('intro_island');
    game.inventory = [];
    game.counts = {};
    game.addItem('cutlass');
    game.addItem('bomb', 9999);
    game.cheats.invincible = true;
    game.state = 'play';
    game.time = 0;
    game.fx.env.dayT = 0.5;
    game.fx.env.setWeather('clear', true);
    game.fx.force = { night: true, storm: true, life: true };
    game.enter(island, { map: 'island', x: ROUTE[0][0], y: ROUTE[0][1], facing: 'right' });
    game.fog.revealAll(island);
    game.player.hp = game.player.maxHp;
  };

  /** Plays the route once with these effects on. Returns the per-frame times. */
  const runOne = async (cfg: Config, eachFrame?: () => void) => {
    reset(cfg);
    const out = { frame: [] as number[], draw: [] as number[] };
    for (let f = 0; f < WARMUP + FRAMES; f++) {
      const pos = routeAt(f * 75 * STEP);
      const p = game.player;
      p.x = pos.x;
      p.y = pos.y;
      p.facing = pos.facing;
      if (f % 24 === 0) game.input.press('attack');
      if (f % 75 === 30) game.input.press(game.slots[0] === 'bomb' ? 'slot1' : 'slot2');
      // keep a few blobs nearby to hit
      if (f % 30 === 0 && game.enemies.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < 70).length < 3) {
        const tx = Math.floor(p.x / TILE) + (f % 60 === 0 ? 2 : -2);
        const ty = Math.floor((p.y - 4) / TILE);
        if (!game.world.solidTile(tx, ty)) game.enemies.push(makeEnemy({ id: `bench${f}`, type: 'enemy', x: tx, y: ty, props: { kind: 'blob' } }));
      }
      if (game.state !== 'play') game.state = 'play';
      const t0 = performance.now();
      game.input.beginStep();
      game.update(STEP);
      const t1 = performance.now();
      game.render();
      ctx.getImageData(0, 0, 1, 1);
      const t2 = performance.now();
      if (f >= WARMUP) eachFrame?.();
      if (f >= WARMUP) {
        out.frame.push(t2 - t0);
        out.draw.push(t2 - t1);
      }
      if (f % 60 === 59) await pause();
    }
    return out;
  };

  const runTitle = async () => {
    game.state = 'title';
    game.title.leaving = -1;
    const out: number[] = [];
    for (let f = 0; f < WARMUP + FRAMES; f++) {
      const t0 = performance.now();
      game.title.update(STEP);
      game.render();
      ctx.getImageData(0, 0, 1, 1);
      const t1 = performance.now();
      if (f >= WARMUP) out.push(t1 - t0);
      if (f % 60 === 59) await pause();
    }
    return out;
  };

  // Each effect is timed in pairs: a run with it on next to a run with everything off,
  // in alternating order. The browser speeds up and slows down over a minute or two
  // (other programs, power saving), and a neighbour run sees the same conditions,
  // so the difference within a pair is much steadier than comparing far-apart runs.
  const deltas = new Map<string, { frame: number[]; draw: number[]; on: number[][]; off: number[][] }>();
  for (const c of configs) deltas.set(c.name, { frame: [], draw: [], on: [], off: [] });
  const titleDeltas: number[] = [];
  const profiled = new Map<string, number>();
  const titleFrames: number[] = [];
  const baseFrames: number[] = [];
  try {
    // one throwaway pass so every picture is painted and cached before timing starts
    onProgress?.('Warming up...');
    await runOne(configs[configs.length - 1]);
    await runTitle();
    for (let pair = 0; pair < PAIRS; pair++) {
      for (const [i, cfg] of [...configs, null].entries()) {
        onProgress?.(`Pass ${pair + 1} of ${PAIRS}: ${cfg?.name ?? 'title screen'} (${i + 1}/${configs.length + 1})`);
        const offFirst = (pair + i) % 2 === 0;
        const first = offFirst ? await runOne(base) : null;
        if (!cfg) {
          const t = await runTitle();
          const off = first ?? (await runOne(base));
          titleDeltas.push(trimmedMean(t) - trimmedMean(off.frame));
          titleFrames.push(...t);
          baseFrames.push(...off.frame);
          continue;
        }
        const on = await runOne(cfg);
        const off = first ?? (await runOne(base));
        const d = deltas.get(cfg.name)!;
        d.frame.push(trimmedMean(on.frame) - trimmedMean(off.frame));
        d.draw.push(trimmedMean(on.draw) - trimmedMean(off.draw));
        d.on.push(on.frame);
        d.off.push(off.frame);
        baseFrames.push(...off.frame);
      }
    }
    // the profiler pass: everything on, timing each effect's own code
    onProgress?.('Timing each effect on its own...');
    // Twice: at night in a storm (lights, rain, fireflies), and by day in the same storm, because
    // cloud shadows only show while the sun is up. Each effect keeps its larger figure.
    PROF.ctx = ctx;
    for (const night of [true, false]) {
      PROF.totals.clear();
      PROF.calls.clear();
      PROF.on = true;
      for (let k = 0; k < 2; k++) {
        await runOne(configs[configs.length - 1], () => {
          game.fx.force.night = night;
          if (!night) game.fx.env.dayT = 0.5;
          timed('overhead', () => {});
        });
      }
      if (night) await runTitle();
      PROF.on = false;
      const per = (PROF.totals.get('overhead') ?? 0) / Math.max(1, PROF.calls.get('overhead') ?? 1);
      for (const [key, total] of PROF.totals) {
        if (key === 'overhead') continue;
        const ms = Math.max(0, total - per * (PROF.calls.get(key) ?? 0)) / (key === 'titleScreen' ? FRAMES : 2 * FRAMES);
        profiled.set(key, Math.max(profiled.get(key) ?? 0, ms));
      }
    }
  } finally {
    PROF.on = false;
    Math.random = realRandom;
    Object.assign(FX, saved);
    game.fx.force = { night: false, storm: false, life: false };
    game.benchRunning = false;
  }

  const median = (xs: number[]) => pct(xs, 0.5);
  const stats = (name: string, frame: number[], draw = frame): Stats => ({
    name,
    frame: trimmedMean(frame),
    median: median(frame),
    p95: pct(frame, 0.95),
    draw: trimmedMean(draw),
  });
  const baseline = stats('All off (baseline)', baseFrames);
  const allOnD = deltas.get('All on')!;
  const allOn = { ...stats('All on', allOnD.on.flat()), cost: median(allOnD.frame) };
  const rows = configs.slice(0, -1).map((c) => {
    const d = deltas.get(c.name)!;
    const sorted = [...d.frame].sort((a, b) => a - b);
    return { ...stats(c.name, d.on.flat()), cost: median(d.frame), drawCost: median(d.draw), low: sorted[0], high: sorted[sorted.length - 1] };
  });
  rows.sort((a, b) => b.cost - a.cost);
  const mode = new URLSearchParams(location.search).get('bench') === 'gpu' ? 'gpu' : 'cpu';
  // (what the timing itself costs, two read-backs per timed piece, was taken off above)
  const profile = [...profiled.entries()].map(([key, ms]) => ({ key, ms })).sort((a, b) => b.ms - a.ms);
  return {
    profile,
    rows,
    title: { ...stats('titleScreen', titleFrames), cost: median(titleDeltas) },
    baseline,
    allOn,
    userAgent: navigator.userAgent,
    frames: FRAMES * PAIRS,
    mode,
  };
}

const EXTRA_LABELS: Record<string, string> = {
  lighting: 'Light map (day and night, also the rain darkening)',
  splashes: 'Splashes (raindrops and leaping fish)',
  titleScreen: 'Title screen (a whole frame of it)',
};
const label = (key: string) => EXTRA_LABELS[key] ?? FX_LIST.find((f) => f.key === key)?.label ?? key;
const ms = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(3)} ms`;

/** A Markdown table of the results, for copying. */
export function benchMarkdown(r: BenchResult): string {
  const budget = 1000 / 60;
  const lines = [
    `Baseline (all effects off): ${r.baseline.frame.toFixed(3)} ms a frame (median ${r.baseline.median.toFixed(3)}, 95th percentile ${r.baseline.p95.toFixed(3)})`,
    `All effects on: ${r.allOn.frame.toFixed(3)} ms a frame (${ms(r.allOn.cost)}, ${((r.allOn.cost / budget) * 100).toFixed(1)}% of a 60 fps frame)`,
    `Sum of the effects measured one at a time: ${ms(r.rows.reduce((a, x) => a + x.cost, 0))}`,
    '',
    '| Effect | Extra time a frame | Of which drawing | Range over the pairs | Share of a 60 fps frame |',
    '| --- | --- | --- | --- | --- |',
    ...r.rows.map((x) => `| ${label(x.name)} | ${ms(x.cost)} | ${ms(x.drawCost)} | ${x.low.toFixed(3)} to ${x.high.toFixed(3)} | ${((x.cost / budget) * 100).toFixed(2)}% |`),
    `| Title screen, against a game frame (a whole title frame takes ${r.title.frame.toFixed(3)} ms) | ${ms(r.title.cost)} | | | ${((r.title.frame / budget) * 100).toFixed(2)}% |`,
    '',
    "Time spent inside each effect's own code, with everything on (finer grained, so it also ranks the small ones):",
    '',
    '| Effect (own code) | Time a frame | Share of a 60 fps frame |',
    '| --- | --- | --- |',
    ...r.profile.map((x) => `| ${label(x.key)} | ${x.ms.toFixed(3)} ms | ${((x.ms / budget) * 100).toFixed(2)}% |`),
    '',
    `${r.frames} timed frames per effect, in ${r.frames / FRAMES} pairs, ${r.mode === 'gpu' ? 'GPU canvas with a read-back each frame' : 'software (CPU) canvas'}. Browser: ${r.userAgent}`,
  ];
  return lines.join('\n');
}

/** Shows the results on the canvas and in a copyable box under it. */
export function showBench(ctx: CanvasRenderingContext2D, r: BenchResult) {
  ctx.fillStyle = '#0b0b18';
  ctx.fillRect(0, 0, 320, 180);
  drawText(ctx, 'WHAT EACH EFFECT COSTS (ms a frame)', 8, 6, '#ffe08a');
  drawText(ctx, `Baseline ${r.baseline.frame.toFixed(2)}   All on ${r.allOn.frame.toFixed(2)}`, 8, 18, '#c8d0e8');
  const max = Math.max(0.01, ...r.rows.map((x) => x.cost), r.title.cost);
  [...r.rows, { name: 'titleScreen', cost: r.title.cost }].forEach((x, i) => {
    const y = 32 + i * 11;
    const name = label(x.name).slice(0, 30);
    drawText(ctx, name, 8, y, '#ffffff');
    const w = Math.max(1, Math.round((Math.max(0, x.cost) / max) * 70));
    ctx.fillStyle = x.name === 'titleScreen' ? '#7a8cd0' : '#e0b030';
    ctx.fillRect(196, y + 1, w, 6);
    drawText(ctx, x.cost.toFixed(3), 270, y, '#c8d0e8');
  });
  const md = benchMarkdown(r);
  console.log(md);
  (window as unknown as { benchResult: BenchResult; benchMarkdown: string }).benchResult = r;
  (window as unknown as { benchMarkdown: string }).benchMarkdown = md;
  const pre = document.createElement('pre');
  pre.id = 'bench';
  pre.textContent = md;
  pre.style.cssText = 'position:fixed;left:8px;right:8px;bottom:28px;max-height:40vh;overflow:auto;background:#141228;color:#e8e4ff;font:12px/1.4 monospace;padding:8px;margin:0;border:1px solid #3a3670;white-space:pre-wrap';
  document.body.appendChild(pre);
}
