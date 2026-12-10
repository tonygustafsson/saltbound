import { drawText } from '../shared/font.ts';
import { listMaps, loadSprites, loadTiles } from '../shared/io.ts';
import { SpriteBank } from '../shared/sprites.ts';
import { TileSet } from '../shared/tiles.ts';
import { music, unlockAudio } from './audio.ts';
import { runBench, showBench } from './bench.ts';
import { FX } from './fx/settings.ts';
import { Game, VIEW_H, VIEW_W } from './game.ts';
import { Input } from './input.ts';
import { setupTouch } from './touch.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const query = new URLSearchParams(location.search);
// The benchmark draws on the CPU by default (?bench=1), so every bit of drawing work happens
// where it can be timed. ?bench=gpu keeps the normal, GPU-backed canvas instead.
const ctx = canvas.getContext('2d', { willReadFrequently: query.has('bench') && query.get('bench') !== 'gpu' })!;
ctx.imageSmoothingEnabled = false;

/**
 * The biggest size that fits, measured in device pixels. Whole-number scales keep
 * every pixel the same size, so they are used whenever the game is at least twice
 * its own size. Only on small screens does it simply fill the space.
 * The controls line goes under the game, unless making room for it would cost a
 * whole step of scale: then it is left out.
 */
function fit() {
  const dpr = devicePixelRatio || 1;
  const help = document.querySelector<HTMLElement>('#help');
  const touching = document.body.classList.contains('touching');
  const size = (spare: number) => Math.min((innerWidth * dpr) / VIEW_W, ((innerHeight - spare) * dpr) / VIEW_H);
  const helpH = help && !touching ? (help.style.display = '', help.offsetHeight + 6) : 0;
  let best = size(helpH);
  if (help && helpH && Math.floor(size(0)) > Math.floor(best)) {
    help.style.display = 'none';
    best = size(0);
  }
  const scale = Math.floor(best) >= 2 ? Math.floor(best) : Math.max(0.5, best);
  const cssW = (VIEW_W * scale) / dpr;
  const cssH = (VIEW_H * scale) / dpr;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  // with no margin beside the game, the touch buttons at the top move down below the hearts
  const side = (innerWidth - cssW) / 2;
  const top = side < 80 ? (innerHeight - cssH) / 2 + (34 * cssH) / VIEW_H : 8;
  document.body.style.setProperty('--touch-top', `${Math.round(top)}px`);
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
    if (e.code === 'KeyM' && !e.repeat) music.toggle();
  });
  const game = new Game(ctx, bank, tiles, input);
  setupTouch(input, canvas, {
    screen: () => game.state,
    tapAction: () => (game.state === 'title' ? 'any' : game.state === 'dialogue' ? 'interact' : null),
    has: () => ({ bomb: game.count('bomb') > 0, sling: game.count('slingshot') > 0, map: game.state !== 'title' && !!game.world && game.hasMinimap() }),
  });

  const mapId = params.get('map') ?? 'ship';
  const map = await game.getMap(mapId);
  const start = map.playerStart ?? { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const x = params.has('x') ? Number(params.get('x')) : start.x;
  const y = params.has('y') ? Number(params.get('y')) : start.y;
  if (params.get('sword') === '1') game.addItem('cutlass');
  game.enter(map, { map: mapId, x, y, facing: 'down' });
  // the title screen, unless a map was asked for (the editor's play-test) or it is switched off
  const bench = params.has('bench');
  if (FX.titleScreen && !params.has('map') && !bench) game.state = 'title';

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
    const help = document.querySelector<HTMLElement>('#help');
    const progress = (msg: string) => help && (help.textContent = `Measuring... ${msg}`);
    const result = await runBench(game, ctx, progress);
    benchDone = true;
    showBench(ctx, result);
    if (help) help.innerHTML = 'Done. The table is below (also in the console). <a href="/">Back to the game</a>';
  }
}

start().catch((err) => {
  console.error(err);
  ctx.fillStyle = '#200';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  drawText(ctx, 'Could not start the game:', 8, 8, '#fff');
  drawText(ctx, String(err.message ?? err).slice(0, 50), 8, 20, '#f88');
});
