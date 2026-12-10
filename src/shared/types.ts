export type Dir = 'up' | 'down' | 'left' | 'right';
export const DIRS: Dir[] = ['up', 'down', 'left', 'right'];
/** One step in each direction. */
export const DIR_VEC: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** One sprite: frames are rows of palette characters (see codec.ts). */
export interface SpriteDef {
  w: number;
  h: number;
  fps?: number;
  frames: string[][];
}

export interface SpriteData {
  /** palette[0] is always transparent. */
  palette: string[];
  sprites: Record<string, SpriteDef>;
}

export type Layer = 'ground' | 'overlay';

export interface TileDef {
  name: string;
  sprite: string;
  /** Tile cell inside the sprite, in 16 px units. */
  sx?: number;
  sy?: number;
  solid?: boolean;
  /** Autotile sprites hold 5 pieces per animation frame. */
  autotile?: boolean;
  /** Autotiles connect to neighbours with the same group (default: own name). */
  group?: string;
  /** Tile drawn first, below this one (for sprites with transparency). */
  under?: string;
  layer: Layer;
  category: string;
  /** A bomb blast turns this tile into the named one (cracked rocks). */
  breakTo?: string;
  /** A sword swing cuts this tile into the named one (bushes, tall grass). */
  cutTo?: string;
  /** Pressing E at this tile (a tree trunk) shakes it, and this item falls out once. */
  shake?: string;
  /** Walking into this tile pushes it one tile. This tile is left behind... */
  pushLeave?: string;
  /** ...and the pushed tile becomes this one (default: the same tile). */
  pushAs?: string;
}

export interface StampDef {
  name: string;
  w: number;
  h: number;
  /** Tile names, row by row. null leaves the cell as it is. */
  ground: (string | null)[];
  overlay: (string | null)[];
}

export interface TileData {
  tiles: TileDef[];
  stamps: StampDef[];
}

export type EnemyKind = 'crab' | 'jelly' | 'snake' | 'blob' | 'beetle' | 'wolf' | 'toadstool';
export const ENEMY_KINDS: EnemyKind[] = ['crab', 'jelly', 'snake', 'blob', 'beetle', 'wolf', 'toadstool'];

/** Conditions are all optional and must all hold. */
export interface Condition {
  /** Item id, or several that must all be held. */
  has?: string | string[];
  notHas?: string;
  /** At least this many of each item, like { stick: 3 }. */
  count?: Record<string, number>;
  flag?: string;
  notFlag?: string;
  coins?: number;
  coinsBelow?: number;
}

export interface Action {
  give?: string;
  take?: string;
  /** How many to give or take (default 1). */
  n?: number;
  /** Adds to the player's maximum health (2 = one heart). */
  maxHp?: number;
  coins?: number;
  set?: string;
  heal?: boolean;
  /** Opens the sea chart once the conversation ends. */
  chart?: boolean;
}

export interface Choice {
  text: string;
  /** Node to go to. Leave out to end the conversation. */
  goto?: string;
  if?: Condition;
}

export interface DialogueNode {
  say: string[];
  do?: Action[];
  choices?: Choice[];
  goto?: string;
}

/** A small branching conversation. `start` picks the first node whose condition holds. */
export interface DialogueScript {
  start: { if?: Condition; goto: string }[];
  nodes: Record<string, DialogueNode>;
}

export interface NpcProps {
  name: string;
  sprite: string;
  portrait?: string;
  lines: string[];
  givesItem?: string;
  linesAfter?: string[];
  /** When set, replaces lines / givesItem / linesAfter. */
  dialogue?: DialogueScript;
}

/** Signs and "look at" spots. Without a sprite they are invisible. */
export interface SignProps {
  name?: string;
  sprite?: string;
  portrait?: string;
  solid?: boolean;
  /** Use a different sprite once a flag is set (like a lit campfire). */
  spriteIf?: { flag: string; sprite: string };
  lines: string[];
  dialogue?: DialogueScript;
}

export interface DoorProps {
  targetMap: string;
  targetX: number;
  targetY: number;
  facing: Dir;
  /** Leads ashore wherever the ship is moored (the cabin door). The target fields are then ignored. */
  ashore?: boolean;
}

/** Where the ship ties up on an outdoor map, so she can sail away and come back. */
export interface Mooring {
  /** The ship stamp, in tiles. When she is away it turns back into sea, and any door inside it is shut. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where you stand when you come ashore. */
  ashore: { x: number; y: number; facing: Dir };
}

export type Entity =
  | { id: string; type: 'enemy'; x: number; y: number; props: { kind: EnemyKind } }
  | { id: string; type: 'npc'; x: number; y: number; props: NpcProps }
  | { id: string; type: 'door'; x: number; y: number; props: DoorProps }
  | { id: string; type: 'sign'; x: number; y: number; props: SignProps }
  | { id: string; type: 'item'; x: number; y: number; props: { item: string; n?: number } };

export interface MapData {
  id: string;
  name?: string;
  width: number;
  height: number;
  ground: number[];
  overlay: number[];
  entities: Entity[];
  playerStart?: { x: number; y: number };
  background?: string;
  /** Shown once, the first time the player arrives. */
  intro?: string[];
  /** Cover unexplored parts in clouds until the player has been near them. */
  fog?: boolean;
  /** Where the ship ties up, on maps she can sail to. */
  mooring?: Mooring;
}

export const TILE = 16;
