export interface ItemDef {
  name: string;
  /** Sprite shown in the inventory and when you get it. */
  icon: string;
  desc: string;
  hint?: string;
  /** Lets you swing it with Space. */
  weapon?: boolean;
  /** You can carry many, shown with a count. */
  stack?: boolean;
  plural?: string;
  /** Picked up as doubloons instead of going in the bag. */
  coins?: number;
  /** Can be eaten from the bag: health restored (2 = one heart). */
  food?: number;
  /** A tool used with a key (bombs, the slingshot). It goes on a free slot the first time you get it. */
  tool?: boolean;
  /** A shorter name for the touch buttons. */
  short?: string;
}

/** Items you can put on the Q and R keys from the bag: tools and food. */
export function canSlot(id: string | null | undefined): boolean {
  const def = id ? ITEMS[id] : undefined;
  return !!(def?.tool || def?.food);
}

/** Everything that can go in the inventory. */
export const ITEMS: Record<string, ItemDef> = {
  cutlass: {
    name: 'Cutlass',
    icon: 'cutlass_icon',
    desc: 'A trusty curved blade. Slightly bent. Possibly on purpose.',
    hint: 'Press SPACE to swing it.',
    weapon: true,
  },
  cracker: {
    name: 'Cracker',
    icon: 'cracker_icon',
    desc: 'A ship\'s biscuit, hard enough to anchor a small boat. Birds love them.',
  },
  map: {
    name: 'Treasure map',
    icon: 'map_icon',
    desc: '"Where three palms gossip, the X that is not lying." Helpful.',
  },
  shovel: {
    name: 'Shovel',
    icon: 'shovel_icon',
    desc: 'For digging. Also for dramatic leaning.',
    hint: 'Stand on a spot and press E to dig.',
  },
  treasure: {
    name: 'Treasure chest',
    icon: 'chest_icon',
    desc: 'Heavy, shiny and all yours. Mostly coins. One suspicious sock.',
  },
  coconut: {
    name: 'Coconut',
    icon: 'coconut_icon',
    desc: 'Hairy, heavy and full of milk. It is looking at you. It has three eyes. Shake a palm tree for more.',
    stack: true,
    food: 2,
  },
  mango: {
    name: 'Mango',
    icon: 'mango_icon',
    desc: 'Ripe, sticky and sunset coloured. Eat it from the bag for a heart.',
    stack: true,
    plural: 'Mangoes',
    food: 2,
  },
  banana: {
    name: 'Banana',
    icon: 'banana_icon',
    desc: "Nature's own boomerang. It does not come back. Eat it from the bag for a heart.",
    stack: true,
    food: 2,
  },
  fish: {
    name: 'Fish',
    icon: 'fish_icon',
    desc: 'A fresh-ish fish. It smells of the sea and slight disappointment.',
  },
  stew: {
    name: 'Coconut fish stew',
    icon: 'stew_icon',
    desc: "Coco's famous recipe, cooked by you. Smells good enough to make a walrus weep.",
  },
  stick: {
    name: 'Stick',
    icon: 'stick_icon',
    desc: 'A nice dry stick. Good for fires. Also for poking things.',
    stack: true,
  },
  gem: {
    name: 'Gem',
    icon: 'gem_icon',
    desc: 'A sparkly purple gem. Shelby the turtle collects these. There are eight on the island.',
    stack: true,
  },
  bomb: {
    name: 'Bomb',
    icon: 'bomb_icon',
    desc: 'Round, black and grumpy. Breaks cracked rocks. Keep away from your face.',
    hint: 'Press its key (Q or R, see the top right) to drop one, then run!',
    stack: true,
    tool: true,
  },
  slingshot: {
    name: 'Slingshot',
    icon: 'slingshot_icon',
    desc: 'A forked stick and a stretchy band. Pebbles not included. (They are, actually. The beach is full of them.)',
    hint: 'Press its key (Q or R, see the top right) to shoot pebbles at things far away.',
    tool: true,
    short: 'Sling',
  },
  purse: {
    name: 'Purse of doubloons',
    icon: 'purse_icon',
    desc: 'Jingly.',
    coins: 25,
  },
  tonic: {
    name: 'Barnacle tonic',
    icon: 'tonic_icon',
    desc: "Pip's own recipe. Fizzy, green and faintly crunchy. Drink it from the bag for three hearts.",
    stack: true,
    plural: 'Barnacle tonics',
    food: 6,
    short: 'Tonic',
  },
  lantern: {
    name: 'Lantern',
    icon: 'lantern_icon',
    desc: 'A brass lantern from Pip. When the sun goes down it lights a much bigger circle around you.',
    hint: 'It lights your way at night.',
  },
  locket: {
    name: 'Heart locket',
    icon: 'locket_icon',
    desc: 'A heart-shaped locket. Wearing it makes your own heart a little sturdier.',
  },
  specs: {
    name: 'Spectacles',
    icon: 'specs_icon',
    desc: "Granny Hoot's reading spectacles. Thick enough to see next Tuesday. Bring them back to her.",
  },
  sword: {
    name: 'Sword',
    icon: 'sword_icon',
    desc: 'A plain, sensible sword.',
    hint: 'Press SPACE to swing it.',
    weapon: true,
  },
};
