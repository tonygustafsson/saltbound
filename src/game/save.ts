import type { Dir } from '../shared/types.ts';

/** Where the game keeps its one saved game. */
export const SAVE_KEY = 'saltbound.save';
export const SAVE_VERSION = 1;

/**
 * A saved game. Plain JSON on purpose: it can be read, written by hand and
 * loaded with game.loadState(), to start a test at any point in the story.
 */
export interface SaveData {
  version: number;
  /** When it was written (ms since 1970), for showing "saved 2 minutes ago" one day. */
  savedAt: number;
  /** Where Wren stands, in tiles. */
  at: { map: string; x: number; y: number; facing: Dir };
  hp: number;
  maxHp: number;
  coins: number;
  inventory: string[];
  counts: Record<string, number>;
  /** What is on the Q and R keys. Optional: without it, tools in the bag go on the keys. */
  slots?: (string | null)[];
  /** Story progress: people met, items picked up, trees shaken, the ship patched... */
  flags: string[];
  /** Which map the ship is moored at. */
  shipAt: string;
  /**
   * Tiles that differ from the map as it ships (blown-up rocks, pushed boulders),
   * by map, as [tile index, tile name]. Cut grass and bushes are left out: they grow back.
   */
  tiles: Record<string, [number, string][]>;
  /** The explored part of each fogged map, run-length packed (see packFog). */
  fog: Record<string, string>;
}

/** The saved game, or null if there isn't one (or it can't be read). */
export function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    return data && data.version === SAVE_VERSION && data.at?.map ? data : null;
  } catch {
    return null;
  }
}

export function hasSave(): boolean {
  return readSave() !== null;
}

export function writeSave(data: SaveData) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // storage full or switched off (private browsing): carry on without saving
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * Packs a fog grid (0 to 255 per tile) as runs of [value, length 1-255],
 * base64 encoded. Mostly long runs of 0 (unseen) and 255 (seen), so it shrinks a lot.
 */
export function packFog(grid: Uint8Array): string {
  const bytes: number[] = [];
  for (let i = 0; i < grid.length; ) {
    const v = grid[i];
    let n = 1;
    while (n < 255 && i + n < grid.length && grid[i + n] === v) n++;
    bytes.push(v, n);
    i += n;
  }
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function unpackFog(packed: string, size: number): Uint8Array {
  const grid = new Uint8Array(size);
  const s = atob(packed);
  let i = 0;
  for (let k = 0; k + 1 < s.length && i < size; k += 2) {
    const v = s.charCodeAt(k);
    const n = s.charCodeAt(k + 1);
    grid.fill(v, i, Math.min(size, i + n));
    i += n;
  }
  return grid;
}
