import { drawText } from '../shared/font.ts';
import { listMaps, loadSprites, loadTiles } from '../shared/io.ts';
import { SpriteBank } from '../shared/sprites.ts';
import { TileSet } from '../shared/tiles.ts';
import { music, unlockAudio } from './audio.ts';
import { runBench, showBench } from './bench.ts';
import { FX } from './fx/settings.ts';
import { Game } from './game.ts';
import { Input } from './input.ts';
import { ITEMS } from './items.ts';
import { clearSave, hasSave, readSave, type SaveData } from './save.ts';
import { setupTouch } from './touch.ts';
import { fitView, STAGE_H, STAGE_W, view } from './view.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
canvas.width = view.w;
canvas.height = view.h;
const query = new URLSearchParams(location.search);
// The benchmark draws on the CPU by default (?bench=1), so every bit of drawing work happens
// where it can be timed. ?bench=gpu keeps the normal, GPU-backed canvas instead.
const ctx = canvas.getContext('2d', { willReadFrequently: query.has('bench') && query.get('bench') !== 'gpu' })!;
ctx.imageSmoothingEnabled = false;

/** Set once the game exists, so a new window size can reach it. */
let running: Game | null = null;

/**
 * Fills the window with the game, with no bars: the view takes the window's
 * shape (see fitView), drawn at a whole-number scale so every pixel is the
 * same size. The canvas can be a few device pixels bigger than the window;
 * the page clips that. The benchmark keeps the fixed 320 x 180 picture so its
 * timings can be compared.
 */
function fit() {
  const dpr = devicePixelRatio || 1;
  const devW = innerWidth * dpr;
  const devH = innerHeight * dpr;
  const f = query.has('bench')
    ? { w: STAGE_W, h: STAGE_H, scale: Math.max(1, Math.floor(Math.min(devW / STAGE_W, devH / STAGE_H))) }
    : fitView(devW, devH);
  if (canvas.width !== f.w || canvas.height !== f.h) {
    view.w = canvas.width = f.w;
    view.h = canvas.height = f.h;
    // a new canvas size resets the drawing settings
    ctx.imageSmoothingEnabled = false;
    running?.resize();
    running?.render();
  }
  // sized and placed on whole device pixels, so the browser never has to smooth the picture
  const cssW = (f.w * f.scale) / dpr;
  const cssH = (f.h * f.scale) / dpr;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.style.left = `${Math.floor((devW - f.w * f.scale) / 2) / dpr}px`;
  canvas.style.top = `${Math.floor((devH - f.h * f.scale) / 2) / dpr}px`;
  // the touch buttons at the top sit just below the hearts
  const top = (innerHeight - cssH) / 2 + (34 * cssH) / f.h;
  document.body.style.setProperty('--touch-top', `${Math.round(Math.max(8, top))}px`);
}
addEventListener('resize', fit);
fit();

async function start() {
  const params = new URLSearchParams(location.search);
  const [spriteData, tileData] = await Promise.all([loadSprites(), loadTiles()]);
  const bank = new SpriteBank(spriteData);
  const tiles = new TileSet(tileData, bank);
  const input = new Input();
  input.onFirstKey = () => {
    unlockAudio();
    music.start();
  };
  addEventListener('keydown', (e) => {
    // N: music on or off (M is the map)
    if (e.code === 'KeyN' && !e.repeat && !input.capturing && !(e.target as Element | null)?.closest?.('.devpanel')) music.toggle();
  });
  const game = new Game(ctx, bank, tiles, input);
  running = game;
  setupTouch(input, canvas, {
    screen: () => game.state,
    tapAction: () => (game.state === 'title' ? 'any' : game.state === 'dialogue' ? 'interact' : null),
    has: () => ({
      slots: game.slots.map((id) => (id && game.inventory.includes(id) ? (ITEMS[id]?.short ?? ITEMS[id]?.name ?? null) : null)),
      map: game.state !== 'title' && !!game.world && game.hasMinimap(),
    }),
  });

  const mapId = params.get('map') ?? 'ship';
  const map = await game.getMap(mapId);
  const start = map.playerStart ?? { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const x = params.has('x') ? Number(params.get('x')) : start.x;
  const y = params.has('y') ? Number(params.get('y')) : start.y;
  if (params.get('sword') === '1') game.addItem('cutlass');
  game.enter(map, { map: mapId, x, y, facing: 'down' });
  const bench = params.has('bench');
  const testState = params.get('state');
  if (testState) {
    // A test run that starts from a given state: ?state=/path/to/state.json, or the
    // JSON itself (URL-encoded). It never autosaves, so the real saved game is left alone.
    const data: SaveData = testState.trim().startsWith('{') ? JSON.parse(testState) : await (await fetch(testState)).json();
    await game.loadState(data);
  } else if (!params.has('map') && !bench) {
    // the title screen (Continue / New game when there is a saved game),
    // unless it is switched off: then carry straight on with the saved game
    if (FX.titleScreen) {
      game.title.setSaved(hasSave());
      game.state = 'title';
    } else {
      const saved = readSave();
      if (saved)
        await game.loadState(saved).catch(() => {
          clearSave();
          location.reload();
        });
      game.saving = true;
    }
  }
  // save when the tab is hidden or closed, as well as every few seconds
  addEventListener('visibilitychange', () => document.hidden && game.autosave());
  addEventListener('pagehide', () => game.autosave());

  (window as unknown as { game: Game }).game = game;
  listMaps().then((maps) => (game.mapList = maps));

  const STEP = 1 / 60;
  let last = performance.now();
  let acc = 0;
  const frame = (now: number) => {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    if (game.benchRunning || benchDone) {
      acc = 0;
      requestAnimationFrame(frame);
      return;
    }
    let stepped = false;
    while (acc >= STEP) {
      input.beginStep();
      game.update(STEP);
      acc -= STEP;
      stepped = true;
    }
    // on screens faster than 60 Hz, frames with no game step would only draw the same picture again
    if (stepped) game.render();
    requestAnimationFrame(frame);
  };
  let benchDone = false;
  requestAnimationFrame(frame);
  if (bench) {
    // a status line along the bottom of the window while it measures
    const status = document.createElement('div');
    status.style.cssText = 'position:fixed;left:0;right:0;bottom:6px;text-align:center;font:12px/1.4 system-ui,sans-serif;color:#9a96d0;z-index:6';
    document.body.append(status);
    const progress = (msg: string) => (status.textContent = `Measuring... ${msg}`);
    const result = await runBench(game, ctx, progress);
    benchDone = true;
    showBench(ctx, result);
    status.innerHTML = 'Done. The table is above (a copyable version is in the console). <a href="/" style="color:#c8c4ff">Back to the game</a>';
  }
}

start().catch((err) => {
  console.error(err);
  ctx.fillStyle = '#200';
  ctx.fillRect(0, 0, view.w, view.h);
  drawText(ctx, 'Could not start the game:', 8, 8, '#fff');
  drawText(ctx, String(err.message ?? err).slice(0, 50), 8, 20, '#f88');
});
