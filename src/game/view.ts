/**
 * The size of the game's picture, in game pixels. It follows the window's
 * shape so the game fills the screen with no bars: about 180 pixels tall,
 * and as wide as the window allows. main.ts sets it (see fitView).
 *
 * Screens and menus are laid out for 320 x 180 (STAGE_W x STAGE_H). They are
 * drawn centred in the view (stageX/stageY), or pinned to an edge, while the
 * world, sky and sea simply show more or less.
 */
export const view = { w: 320, h: 180 };

export const STAGE_W = 320;
export const STAGE_H = 180;

/** How far right a 320-wide layout moves to sit in the middle of the view. */
export const stageX = () => Math.floor((view.w - STAGE_W) / 2);
/** How far down a 180-tall layout moves to sit in the middle of the view. */
export const stageY = () => Math.floor((view.h - STAGE_H) / 2);

/**
 * The widest and tallest the view gets. Only very unusual window shapes
 * (a 32:9 monitor, say) go past these, and then thin bars appear rather than
 * a strangely squashed view. 270 leaves room for 4:3 and 5:4 screens.
 */
export const MAX_W = 480;
export const MAX_H = 270;

/**
 * Picks the view size and the whole-number scale for a window of the given
 * size in device pixels. The scale keeps the view at least 176 pixels tall
 * and STAGE_W wide, so every screen still fits. The canvas, at view size times
 * the scale, is then at most a few device pixels bigger than the window.
 */
export function fitView(deviceW: number, deviceH: number): { w: number; h: number; scale: number } {
  let scale = Math.max(1, Math.floor(deviceH / 176));
  while (scale > 1 && deviceW / scale < STAGE_W) scale--;
  return {
    w: Math.min(MAX_W, Math.ceil(deviceW / scale)),
    h: Math.min(MAX_H, Math.ceil(deviceH / scale)),
    scale,
  };
}
