/**
 * On/off switches for every graphical extra, so each can be tried, compared
 * and measured on its own (V opens the effects panel, ?bench=1 measures them).
 */
export const FX_LIST = [
  { key: 'dayNight', label: 'Day and night, with lights' },
  { key: 'weather', label: 'Weather (rain, storms)' },
  { key: 'cloudShadows', label: 'Cloud shadows' },
  { key: 'shoreline', label: 'Shoreline foam and sparkles' },
  { key: 'footprints', label: 'Footprints in the sand' },
  { key: 'grass', label: 'Grass that sways and bends' },
  { key: 'hitStop', label: 'Hit-stop' },
  { key: 'squash', label: 'Squash and stretch' },
  { key: 'swordTrail', label: 'Sword trail' },
  { key: 'shockwave', label: 'Bomb shockwaves and scorch marks' },
  { key: 'ambient', label: 'Ambient life (gulls, fish, smoke...)' },
  { key: 'titleScreen', label: 'Title screen' },
] as const;

export type FxKey = (typeof FX_LIST)[number]['key'];

const STORE = 'saltbound.fx';

function load(): Record<FxKey, boolean> {
  const all = Object.fromEntries(FX_LIST.map((f) => [f.key, true])) as Record<FxKey, boolean>;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    for (const f of FX_LIST) if (typeof saved[f.key] === 'boolean') all[f.key] = saved[f.key];
  } catch {
    /* corrupt settings: use the defaults */
  }
  return all;
}

/** The live switches. Read them every frame. */
export const FX: Record<FxKey, boolean> = load();

export function saveFx() {
  localStorage.setItem(STORE, JSON.stringify(FX));
}

export function setAllFx(on: boolean) {
  for (const f of FX_LIST) FX[f.key] = on;
}

/**
 * A profiler for the benchmark: times the code of each effect on its own.
 * Each timed piece first finishes any drawing queued before it, and finishes
 * its own drawing before the clock stops (a one-pixel read-back), so the
 * time is the effect's alone. Off, it costs one check per call.
 */
export const PROF = {
  on: false,
  ctx: null as CanvasRenderingContext2D | null,
  totals: new Map<string, number>(),
  calls: new Map<string, number>(),
};

export function timed<T>(key: string, fn: () => T): T {
  if (!PROF.on || !PROF.ctx) return fn();
  PROF.ctx.getImageData(0, 0, 1, 1);
  const t = performance.now();
  const r = fn();
  PROF.ctx.getImageData(0, 0, 1, 1);
  PROF.totals.set(key, (PROF.totals.get(key) ?? 0) + performance.now() - t);
  PROF.calls.set(key, (PROF.calls.get(key) ?? 0) + 1);
  return r;
}
