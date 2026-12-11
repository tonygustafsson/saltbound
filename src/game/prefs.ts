/**
 * The player's options from the pause menu (Esc): volumes, text speed and
 * which key does what. Kept in local storage, apart from the saved game, so
 * they stay the same across new games.
 */
const STORE = 'saltbound.prefs';

/** How fast dialogue types out, in letters a second (Infinity: all at once). */
export const TEXT_SPEEDS = [
  { label: 'Slow', rate: 24 },
  { label: 'Normal', rate: 48 },
  { label: 'Fast', rate: 96 },
  { label: 'Instant', rate: Infinity },
];

export interface Prefs {
  /** Music volume, 0 to 10. */
  music: number;
  /** Sound effects volume, 0 to 10. */
  sound: number;
  /** An index into TEXT_SPEEDS. */
  textSpeed: number;
  /** Keys the player has changed: action name to KeyboardEvent.code. */
  keys: Record<string, string>;
}

function load(): Prefs {
  const prefs: Prefs = { music: 7, sound: 8, textSpeed: 1, keys: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    const level = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 10 ? Math.round(v) : d);
    prefs.music = level(saved.music, prefs.music);
    prefs.sound = level(saved.sound, prefs.sound);
    if (typeof saved.textSpeed === 'number' && TEXT_SPEEDS[saved.textSpeed]) prefs.textSpeed = saved.textSpeed;
    if (saved.keys && typeof saved.keys === 'object')
      for (const [a, code] of Object.entries(saved.keys)) if (typeof code === 'string') prefs.keys[a] = code;
  } catch {
    /* corrupt options: use the defaults */
  }
  return prefs;
}

/** The live options. */
export const prefs: Prefs = load();

export function savePrefs() {
  try {
    localStorage.setItem(STORE, JSON.stringify(prefs));
  } catch {
    /* private browsing with storage off: the options last until the tab closes */
  }
}

export function textRate() {
  return TEXT_SPEEDS[prefs.textSpeed]?.rate ?? 48;
}
