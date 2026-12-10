import { listMaps, loadMap, loadSprites, loadTiles, saveJSON } from '../shared/io.ts';
import { SpriteBank } from '../shared/sprites.ts';
import { TileSet } from '../shared/tiles.ts';
import type { MapData } from '../shared/types.ts';
import { $, el } from './dom.ts';
import { MapEditor, type EditorContext } from './mapEditor.ts';
import { SpriteEditor } from './spriteEditor.ts';

async function start() {
  const [spriteData, tileData, maps] = await Promise.all([loadSprites(), loadTiles(), listMaps()]);
  const bank = new SpriteBank(spriteData);
  const tiles = new TileSet(tileData, bank);
  let tilesDirty = false;
  const statusEl = $('#status');

  const ctx: EditorContext = {
    bank,
    tiles,
    maps,
    status(msg, kind = 'ok') {
      statusEl.textContent = msg;
      statusEl.className = kind;
    },
    tilesChanged() {
      tilesDirty = true;
      tiles.reindex();
      ctx.status('Unsaved changes', 'dirty');
    },
    openMap: (id) => void openMap(id),
  };

  const mapEd = new MapEditor(ctx);
  const spriteEd = new SpriteEditor(ctx);
  const isDirty = () => mapEd.dirty || spriteEd.dirty || tilesDirty;

  const mapSelect = $<HTMLSelectElement>('#map-select');
  const fillMapSelect = () =>
    mapSelect.replaceChildren(...ctx.maps.map((m) => el('option', { value: m, textContent: m, selected: m === mapEd.map?.id })));

  async function openMap(id: string, data?: MapData) {
    if (mapEd.map && mapEd.dirty && !confirm(`Discard unsaved changes to "${mapEd.map.id}"?`)) {
      fillMapSelect();
      return;
    }
    try {
      mapEd.load(data ?? (await loadMap(id)));
      fillMapSelect();
      ctx.status(`Opened ${id}`);
      history.replaceState(null, '', `?map=${id}`);
    } catch (e) {
      ctx.status(String(e), 'error');
    }
  }
  mapSelect.onchange = () => openMap(mapSelect.value);

  $('#new-map').onclick = () => {
    const id = prompt('Map id (lower case letters, numbers, - and _):', 'cave')?.trim();
    if (!id) return;
    if (!/^[a-z0-9_-]+$/.test(id)) return alert('Use only lower case letters, numbers, - and _.');
    if (ctx.maps.includes(id)) return alert('A map with that id already exists.');
    const w = Number(prompt('Width in tiles:', '20')) || 20;
    const h = Number(prompt('Height in tiles:', '12')) || 12;
    const base = prompt('Fill with tile:', 'grass0') ?? 'grass0';
    const map: MapData = {
      id,
      name: id,
      width: w,
      height: h,
      ground: new Array(w * h).fill(tiles.id(base)),
      overlay: new Array(w * h).fill(0),
      entities: [],
      playerStart: { x: Math.floor(w / 2), y: Math.floor(h / 2) },
    };
    ctx.maps.push(id);
    mapEd.dirty = false;
    void openMap(id, map).then(() => {
      mapEd.dirty = true;
      ctx.status('New map: save to keep it', 'dirty');
    });
  };

  async function saveAll(): Promise<boolean> {
    try {
      const saved: string[] = [];
      if (mapEd.dirty) {
        await saveJSON(`maps/${mapEd.map.id}.json`, mapEd.map);
        mapEd.dirty = false;
        saved.push(`maps/${mapEd.map.id}.json`);
      }
      if (tilesDirty) {
        await saveJSON('tiles.json', tiles.data);
        tilesDirty = false;
        saved.push('tiles.json');
      }
      if (spriteEd.dirty) {
        await saveJSON('sprites.json', bank.data);
        spriteEd.dirty = false;
        saved.push('sprites.json');
      }
      ctx.status(saved.length ? `Saved ${saved.join(', ')}` : 'Nothing to save');
      return true;
    } catch (e) {
      ctx.status(`Save failed: ${(e as Error).message}. Saving needs "npm run dev".`, 'error');
      return false;
    }
  }
  $('#save').onclick = () => void saveAll();

  async function playTest(at?: { x: number; y: number }) {
    if (isDirty() && !(await saveAll())) return;
    const m = mapEd.map;
    const p = at ?? m.playerStart ?? { x: Math.floor(m.width / 2), y: Math.floor(m.height / 2) };
    const sword = $<HTMLInputElement>('#play-sword').checked ? '&sword=1' : '';
    window.open(`/index.html?map=${m.id}&x=${p.x}&y=${p.y}${sword}`, 'saltbound-play');
  }
  $('#play').onclick = () => void playTest();

  // tabs
  const tabs = document.querySelectorAll<HTMLButtonElement>('.tabs button');
  const showTab = (tab: string) => {
    tabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $('#map-view').hidden = tab !== 'map';
    $('#sprite-view').hidden = tab !== 'sprites';
    if (tab === 'sprites') spriteEd.show();
    else {
      mapEd.buildPalette();
      mapEd.buildProps();
    }
  };
  tabs.forEach((b) => (b.onclick = () => showTab(b.dataset.tab!)));

  addEventListener('keydown', (ev) => {
    const target = ev.target as HTMLElement;
    if (target.matches('input, textarea, select')) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      void saveAll();
      return;
    }
    const mapTab = !$('#map-view').hidden;
    if (mapTab && ev.key.toLowerCase() === 'p' && !ev.ctrlKey) {
      void playTest(mapEd.hover ?? undefined);
      return;
    }
    if ((mapTab ? mapEd : spriteEd).onKey(ev)) ev.preventDefault();
  });
  addEventListener('beforeunload', (e) => {
    if (isDirty()) e.preventDefault();
  });

  const first = new URLSearchParams(location.search).get('map') ?? ctx.maps.find((m) => m === 'island') ?? ctx.maps[0];
  await openMap(first);
}

start().catch((e) => {
  console.error(e);
  $('#status').textContent = `Could not start: ${e}`;
  $('#status').className = 'error';
});
