/** Small helpers that make hits and swings feel punchier. */

/**
 * Draws a sprite scaled by (sx, sy), standing on the same spot: the bottom
 * centre stays put. (x, y) is where its top left would be unscaled.
 */
export function drawSquashed(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, sx: number, sy: number) {
  const w = Math.max(1, Math.round(img.width * sx));
  const h = Math.max(1, Math.round(img.height * sy));
  ctx.drawImage(img, Math.round(x + (img.width - w) / 2), Math.round(y + img.height - h), w, h);
}

/** A springy wobble after a hit: wide and flat first, then tall and thin, settling. t: seconds since the hit. */
export function hitSquash(t: number): [number, number] {
  const s = 1 + 0.45 * Math.exp(-t * 9) * Math.cos(t * 28);
  return [s, 1 / s];
}

const smooth = (u: number) => u * u * (3 - 2 * u);

/**
 * A crescent of light following the sword tip. a0 is the angle the swing
 * starts at, turn how far it sweeps (signed), step the swing's frame (0 to 17).
 */
export function swordRibbon(ctx: CanvasRenderingContext2D, x: number, y: number, a0: number, turn: number, step: number) {
  // the blade sweeps between frames 4 and 10, as the sprite does
  const at = (s: number) => a0 + turn * smooth(Math.max(0, Math.min(1, (s - 4) / 6)));
  const head = at(step);
  const tail = at(step - 4);
  if (Math.abs(head - tail) < 0.05) return;
  const fade = step > 10 ? Math.max(0, 1 - (step - 10) / 7) : 1;
  const ccw = turn < 0;
  const crescent = (outer: number, inner: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, outer, tail, head, ccw);
    ctx.arc(x, y, inner, head, tail, !ccw);
    ctx.closePath();
    ctx.fill();
  };
  ctx.globalAlpha = fade;
  crescent(19, 6, 'rgba(170,215,255,0.45)');
  crescent(17.5, 11, 'rgba(255,255,255,0.9)');
  ctx.globalAlpha = 1;
}
