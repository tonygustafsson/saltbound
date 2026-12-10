import type { Dir } from './types.ts';

/**
 * Sword swing data, shared by the art generator and the game.
 * sword: frame of the 8-direction sword sprite (0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW)
 * hand: where the hilt sits, in the 16x24 hero sprite, for each of the 3 swing phases.
 */
export interface Swing {
  sword: number[];
  hand: [number, number][];
}

const left: Swing = { sword: [0, 7, 6], hand: [[6, 12], [3, 14], [2, 17]] };

export const SWING: Record<Dir, Swing> = {
  down: { sword: [2, 3, 4], hand: [[12, 15], [11, 18], [8, 20]] },
  up: { sword: [6, 7, 0], hand: [[3, 15], [4, 12], [8, 10]] },
  left,
  right: { sword: [0, 1, 2], hand: left.hand.map(([x, y]) => [15 - x, y] as [number, number]) },
};

/** The sword sprite is 24x24 with the hilt at its centre. */
export const SWORD_ANCHOR = 12;

/**
 * Rows taken out of the hero sprites to make Wren a little shorter.
 * Pixels above a removed row move down one, so poses drawn in the
 * original 16x24 coordinates need squashY to line up.
 */
export const HERO_CUT_ROWS = [16, 20];
export const squashY = (y: number) => y + HERO_CUT_ROWS.filter((r) => r > y).length;
