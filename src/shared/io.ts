import type { MapData, SpriteData, TileData } from './types.ts';

const BASE = import.meta.env.BASE_URL + 'data/';

export async function loadJSON<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json() as Promise<T>;
}

export const loadSprites = () => loadJSON<SpriteData>('sprites.json');
export const loadTiles = () => loadJSON<TileData>('tiles.json');
export const loadMap = (id: string) => loadJSON<MapData>(`maps/${id}.json`);

/** Only works with `npm run dev` (see plugins/saveApi.ts). */
export async function saveJSON(path: string, data: unknown): Promise<void> {
  const res = await fetch('/api/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, data }),
  });
  const out = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!out.ok) throw new Error(out.error ?? 'Save failed');
}

export async function listMaps(): Promise<string[]> {
  try {
    const res = await fetch('/api/list?dir=maps');
    if (res.ok) return await res.json();
  } catch {
    /* not running in dev */
  }
  return ['island', 'ship', 'tavern', 'coco_hut', 'shelby_hut', 'marrow_hut', 'cave', 'shop', 'woods'];
}
