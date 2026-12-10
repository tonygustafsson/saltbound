# Saltbound

A small top-down pirate adventure in a 16-bit style, with a built-in level and sprite editor. You play Wren, the smallest pirate on the seven seas, who has just dropped anchor at Biscuit Island. All art, characters and jokes are original and drawn in code.

## Running it

```
npm install
npm run dev
```

- Game: http://localhost:5173/ (opens on the title screen, then the cabin of Wren's ship. Add `?map=<name>` to skip the title and start on another map)
- Editor: http://localhost:5173/editor.html

The editor can only save while `npm run dev` is running. It writes JSON files into `public/data/`.

## Controls

| Key | Action |
| --- | --- |
| Arrows or WASD | Move |
| Space | Swing the cutlass (once you have it). It also cuts bushes, ferns and tall grass |
| E or Enter | Talk, look at things, dig, shake trees, move dialogue on and pick a choice. In the bag, eat fruit |
| Up and down | Choose an answer when a choice box is open |
| F | Shoot a pebble with the slingshot (once you have it). Pebbles fly over water, hurt enemies and cut bushes |
| B | Drop a bomb (once you have some), then run |
| I or Tab | Open the bag (items, counts and doubloons) |
| Esc | Close the bag or map, or leave a conversation |
| M | Music on or off (remembered between visits) |
| N | Show the whole map (outdoor maps) |
| G | God mode menu, for trying things out (backtick also works on English keyboards) |
| V | Effects menu: switch each graphical extra on or off (remembered between visits) |

### Touch screens

On phones and tablets the game shows its own buttons over the picture: a movement pad on the left, Sword and E on the right, Bomb and Sling once you have them, and Back, Bag, Map and Full (full screen) along the top. Tap the picture to start and to move conversations on, and tap an island on the sea chart to sail there. Buttons that do nothing on the current screen are hidden. The game needs the device held sideways, and says so when it isn't. A touchscreen laptop shows the buttons the first time its screen is touched.

The game scales by whole steps whenever it is at least twice its own size, so every pixel stays the same size, and fills the space on smaller screens. The list of keys sits under the game when there is room for it. The buttons live in `src/game/touch.ts`. God mode and the effects menu still need a keyboard.

## The island

Biscuit Island is 150×64 tiles, in two halves joined by a narrow rocky neck. A rockslide blocks the neck, so you have to earn or buy some bombs on the west side before you can cross to the east.

The game starts inside the cabin of Wren's ship, the Leaky Teapot II, just after landing. Walk out of the door and she's on the jetty in the south-west bay, with the ship moored behind her and the tavern a few steps up the beach. You can go back aboard whenever you like, but the ship isn't going anywhere until it's patched.

The island starts covered in cloud at the edges of the screen. Places you've walked near clear and stay clear, so the fog shows what you haven't explored yet. Indoor maps have no fog.

The west side:

- Gus the walrus runs the Soggy Biscuit tavern, right by the ship. He has a cutlass for anyone who answers his riddle, crackers, grog (5 doubloons, heals you) and rumours. Bring him a stew and he gives you his bag of bombs, and after that he sells more.
- Captain Squawk, a parrot at the end of the dock on the south coast, swaps a treasure map for a cracker. He has a fish he doesn't want.
- Coco the cook, in the north-west, knows a recipe. Collect 3 sticks to light the old campfire on the south beach, then cook a coconut and a fish into a stew. Coconuts come from shaking palm trees.
- A mossy boulder on the north beach hides a ladder down to the smugglers' cave, with the shovel, a gem and some doubloons.
- Pip the octopus runs Pip's Provisions, the shop with the striped awning on the south beach (further from the ship than the tavern). Pip sells bombs (3 for 15 doubloons) from the start, so saving up is another way past the rockslide. There's also Barnacle tonic (8, drink it from the bag for three hearts), a lantern (25, a much bigger light around Wren at night) and a heart locket (60, one extra heart, only one in stock).

The east side, past the rockslide:

- Shelby the turtle collects gems. There are 8: some in the open, some under cracked rocks, one in the smugglers' cave and two in Marrowbone's hut. Bring all 8 for an extra heart.
- Marrowbone's hut in the north is blocked by a cracked boulder. Her old slingshot is inside, along with two gems.
- Three X marks are painted on the sand (one on the west side, two on the east), and only one is telling the truth.
- Snakes, crabs and beetles are thicker on the ground here. There are 54 enemies on the island in all, at least 5 tiles apart when the map is built.

Things to do with the world:

- Shake trees. Stand by the trunk of a palm, mango tree, banana plant or round tree and press E. Palms drop a coconut, mango trees one or two mangoes, banana plants a banana, and round trees sometimes a stick. Each tree drops something once.
- Eat fruit. Open the bag (I), pick a coconut, mango or banana and press E to get a heart back.
- Push boulders. Walk into a round mossy boulder for a moment and it rolls one tile, if there's open ground of the same kind behind it. Some hide things.
- Bomb cracked rocks. Bombs break cracked rocks, and some have gems or doubloons underneath. Bombs also hurt enemies, and you.

The jungle has round trees, mango trees and banana plants, with ferns, flowering bushes and tall grass between them. Dead driftwood trees and palms line the beach. Crabs scuttle and lunge on the sand. Snakes slither through the jungle, rear up and strike. Ghost jellies drift over sea and land alike. Enemies and cut bushes sometimes drop doubloons or a heart.

## Setting sail

Once Marrowbone's treasure is dug up, the ship's wheel in the cabin offers to patch the Leaky Teapot II. After that, the wheel opens the sea chart. Choose an island with the arrow keys or by pointing at it with the mouse, then press E (or click it) to set sail. The ship crosses the open sea in a short scene (any key skips to the end) and you step ashore on the jetty of the island you picked. Esc puts the chart away.

The ship is only ever in one place. Wherever she is moored, the cabin door leads ashore there, and the island she has left shows an empty jetty.

To try it without playing through Biscuit Island, open god mode (G) and choose "Patch the ship and open the sea chart".

## Tanglewood Isle

The second island, 96×72 tiles, is almost entirely deep woods. The treetops form a solid wall, cut through by narrow winding trails and a handful of clearings, so you rarely see far ahead. Only the little cove by the jetty on the west coast has a beach.

- Granny Hoot, an old owl in the north-east clearing, lost her spectacles by the wolf den in the north-west. Bring them back for an extra heart and 30 doubloons.
- The heart of the woods has a pond. The south-east glade has a fairy ring of mushrooms (and the toadstools that live there).
- Side trails lead to small pockets with doubloons and a tonic. One is blocked by bushes, so bring the cutlass.
- Pines (shake them for sticks), stumps, fallen logs, ferns, mushrooms and tall grass fill the clearings.

Two enemies live only here:

- Thornwolves prowl about. When they spot you they circle round at a distance, then crouch (the warning) and pounce in a straight line. Step aside when one crouches. 3 hits.
- Toadstools sit still and look like ordinary mushrooms until you come close. Then they pop up, waddle after you and puff fans of stinging spores, which drift over anything. A cutlass or a pebble pops a spore. After a while out of reach, a toadstool settles back into the ground. 2 hits.

Snakes and beetles live in the woods too, 26 enemies in all.

## Map

On outdoor maps bigger than the screen, press N to see the whole map (the game pauses while it's open). Only the places you've explored are shown, and the rest stays cloudy. Red dots are doors you've found, and the blinking dot is Wren.

## Talking

When a conversation comes back to a menu you've already seen, the cursor starts on the last choice (the way out, like "Bye, Gus."), so tapping E or Enter ends the conversation. Esc picks the way out straight away.

## God mode

Press G to open the god mode menu. Up and down choose, E does it, Esc or G closes it. It can:

- make Wren invincible or let her walk through walls (both toggles)
- give one item at a time: on the "Give" row, left and right choose the item (cutlass, slingshot, shovel, fruit and so on) and E hands you one
- add 10 bombs, 100 doubloons or an extra heart, or refill health
- clear the fog on the current map or defeat every enemy on it
- move the clock on 3 hours, or change the weather (clear, rain, storm)
- patch the ship and open the sea chart
- jump to any map (on the "Go to map" row, left and right pick the map and E goes there)

The game has no save files yet, so reloading the page starts afresh and clears anything god mode changed.

## Graphics and effects

The game opens on a title screen: the Leaky Teapot II bobbing at sea at sunset, with drifting clouds, scrolling waves and gulls. Press any key to start. (It's skipped when a map is given in the address, as the editor's play-test does.)

Outdoors, a day lasts 10 minutes. Mornings and evenings turn orange, nights blue, and at night the tavern, houses and shop light their windows, a lit campfire glows and Wren carries a small light (a big one with Pip's lantern). Every few minutes the weather may turn to rain or a storm, with splashes, darker skies, lightning and thunder.

The other extras are cloud shadows drifting over the island, foam washing along the shore and glints on the open sea, and footprints in the sand (Wren's and the crabs', washed away faster by rain). Tall grass and ferns sway in the wind and bend as you walk through. There are also gulls, leaping fish, fireflies at night, chimney and campfire smoke, and butterflies startled out of the grass. Hits use hit-stop (a few frozen frames), squash and stretch (enemies, coins, a swelling bomb) and a sword trail. Bombs add a shockwave, a flash and a scorch mark.

Press V for the effects menu to switch any of them off. The settings are kept between visits. The art for the extras is drawn in code in `src/game/fx/`.

### Measuring what they cost

Open http://localhost:5173/?bench=1, or choose "Measure what each one costs" in the effects menu. The game plays itself for a minute or two. It walks a fixed route along the beach and the jungle path, swinging at blobs and dropping bombs, at night in a storm with lots of wildlife (the busiest case for every effect). Then it shows how much extra time each effect adds to a frame, against a run with everything off, and how long a title screen frame takes. A copyable table appears under the game and in the console.

By default it draws on a software (CPU) canvas so that all the drawing work is timed. Use `?bench=gpu` to time the normal GPU canvas instead. That needs a read-back every frame, which adds a fixed cost of its own. The last results are in `PERFORMANCE.md`.

## Editor

Map tab:

- Choose a tile, stamp or entity on the left, then click or drag on the map. A tile always goes on its own layer (ground or overlay).
- Tools: Paint (B), Erase (E, clears the active layer), Fill (F), Pick (I), Select (V). Use 1 and 2 to switch layers and G to toggle the grid.
- Right or middle drag pans the view, the mouse wheel zooms, and Ctrl+Z / Ctrl+Y undo and redo.
- Water, sea, sand-to-jungle edges, paths and rugs are autotiles. Paint them roughly and the edges sort themselves out.
- Entities are enemies (crab, jelly, snake, blob, beetle, wolf, toadstool), NPCs, signs, item pickups and doors. Click one to edit it on the right.
  - Item pickups have a count. An item placed on a cracked rock stays hidden until a bomb breaks the rock.
  - A sign with no sprite is an invisible "look at" spot. A sign can switch to another sprite once a flag is set, like the campfire. Signs and NPCs take plain text (a blank line starts a new page) or a dialogue script.
  - Dialogue scripts are JSON with choices, conditions (items held, flags, doubloons) and actions (give or take items, with a count, pay doubloons, set flags, heal, add a heart). Write {gem} in the text to show how many of an item you carry, and use count to check for several. The island's Gus, Squawk and the X marks are good examples to copy.
- Map properties include an intro text shown once when the player first arrives, and a "Fog of exploration" checkbox that covers unexplored parts of the map in cloud.
- Clicking a palette tile shows its properties (solid, layer, the tile it's drawn on top of).
- Some tiles do things by themselves wherever you paint them. Boulders (Beach, Nature and Cave) can be pushed, and `boulder_hole` leaves a ladder hole behind when pushed, so put a door on it. Tree trunks (palms, mango, banana and round trees) drop fruit or sticks when shaken.
- Play-test saves, then opens the game at the player start. P plays from the tile under the mouse.

Sprites tab:

- Pencil, Erase, Fill, Pick and Line. Left click paints the left colour and right click paints the right one.
- Frames strip, FPS, onion skin, resize, and an animation preview.
- Editing a palette colour changes it in every sprite.
- "Make tiles from sprite" turns a new sprite into map tiles (and a stamp if it is bigger than 16×16).

Ctrl+S saves everything that has changed.

## How it fits together

```
public/data/sprites.json    palette (64 colours) and all sprites, rows of palette characters
public/data/tiles.json      tile definitions and multi-tile stamps
public/data/maps/*.json     maps: ground + overlay layers, entities, player start, intro
public/music/song*.mp3       background music, played in random order (list in src/game/audio.ts)
src/shared/                 code shared by game and editor (sprite bank, tiles/autotiling, font)
src/game/                   the game (script.ts runs dialogue scripts, items.ts lists items, title.ts the title screen, voyage.ts the sea chart and sailing scene, bench.ts the benchmark)
src/game/fx/                the graphical extras and their switches (settings.ts)
src/editor/                 the editor
plugins/saveApi.ts          dev-only endpoints the editor saves and loads through
scripts/gen-content.ts      draws the art and the island and tavern maps in code
```

`npm run gen` redraws all sprites and tiles, and rebuilds the island, the ship cabin, the tavern, the smugglers' cave, the shop, the three hut maps (coco_hut, shelby_hut, marrow_hut) and Tanglewood Isle (woods). It also checks that everything on Tanglewood can be reached from its jetty with a cutlass. It checks that the tavern and the shop can be reached on foot, that the tavern stays the closest building to the ship, that everything on the west side can be reached without bombs, that nothing on the east side can, and that everything can be reached once you have bombs. If `sprites.json` or `tiles.json` had hand edits, the old file is kept as `.bak.json` next to it. Edits you make to those generated maps in the editor are overwritten by `npm run gen`, so save your own versions under new names.

`npm run gen:hero` redraws only the player sprites (`hero_*`) and leaves everything else alone.

The sword's swing positions live in `src/shared/heroPoses.ts`.
