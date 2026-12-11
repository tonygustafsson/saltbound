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

When you deploy, set `VITE_SITE_URL` (in `.env` or the host's environment) to the game's address, like `https://saltbound.example.com`. The link preview tags in `index.html` use it, because most sites that show previews need the full address of `public/og.png`.

## Controls

| Key | Action |
| --- | --- |
| Arrows or WASD | Move |
| Space | Swing the cutlass (once you have it). It also cuts bushes, ferns and tall grass |
| E or Enter | Talk, look at things, dig, shake trees, move dialogue on and pick a choice. In the bag, eat fruit |
| Up and down | Choose an answer when a choice box is open |
| Q and R | Use the item on that key. The bomb and slingshot go on a free key when you pick them up. Pebbles fly over water, hurt enemies and cut bushes. Bombs: drop one, then run |
| I or Tab | Open the bag (items, counts and doubloons). Press Q or R on a bomb, the slingshot or food to put it on that key (press again to take it off). E eats food |
| Esc | Open the pause menu. In the bag, map or a conversation, it closes them instead |
| M | Show the whole map (outdoor maps) |
| N | Music on or off (remembered between visits) |
| G | God mode panel, for trying things out (backtick also works on English keyboards) |
| V | Effects panel: switch each graphical extra on or off (remembered between visits) |
| H | Help: every key on one screen |

### Touch screens

On phones and tablets the game shows its own buttons over the picture: a movement pad on the left, Sword and E on the right, buttons 1 and 2 for the items on the two item keys (they show the item's name), and Back, Bag, Map and Full (full screen) along the top. Tap the picture to start and to move conversations on, and tap an island on the sea chart to sail there. Buttons that do nothing on the current screen are hidden. The game needs the device held sideways, and says so when it isn't. A touchscreen laptop shows the buttons the first time its screen is touched.

The buttons live in `src/game/touch.ts`. God mode and the effects panel need a keyboard to open (G and V).

### Screen size

The game fills the whole window with no black bars. It picks a whole-number scale (so every pixel is the same size) that keeps the picture at least about 300×176 game pixels, then shows as much of the world as the window's shape allows, up to 480×270. A wide window sees further left and right, a tall one further up and down. Menus, the help screen and dialogue are laid out for 320×180 and sit in the middle (dialogue at the bottom). The sea chart lies on a dark table on screens bigger than it. Small indoor rooms still show their dark background round the edges, because the room itself is smaller than the window. `src/game/view.ts` holds the sizes. The benchmark (`?bench`) keeps the fixed 320×180 view so its timings stay comparable.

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

## Pause menu and options

Press Esc while walking about (or Back on a touch screen) to pause. The menu offers Resume, Options, Help and keys, and Save and quit to title (just "Quit to title" in test runs, which never save). Choosing New game on the title screen after quitting starts a fresh game, as it should.

Options:

- Music and Sounds set the volume from 0 (off) to 10. Sounds plays a coin as you change it, so you can hear the level. N still mutes the music.
- Text speed sets how fast dialogue types out: Slow, Normal, Fast or Instant.
- Keys lets you move any action (walking, sword, talk, bag, the two item keys, map and help) to another key. Pick a row, then press the new key, or Esc to keep the old one. If another action had that key, the two swap. The arrows, Enter, Tab, Esc, N, G, V and backtick can't be taken, so the menus always work. "Put the usual keys back" resets them. The HUD, help screen and hints show whichever keys you chose. Keys are hidden on touch screens.

The options are kept in local storage under `saltbound.prefs`, apart from the saved game, so they stay when you start a new game. The menu lives in `src/game/pause.ts`, the options in `src/game/prefs.ts`.

## Place names

When Wren arrives somewhere for the first time, its name (from the map's name in the editor) appears for a few seconds below the HUD. Islands show their name every time she steps ashore after a voyage, and the current place is shown on Continue.

## Map

On outdoor maps bigger than the screen, press M to see the whole map (the game pauses while it's open). Only the places you've explored are shown, and the rest stays cloudy. Red dots are doors you've found, and the blinking dot is Wren.

## Talking

When a conversation comes back to a menu you've already seen, the cursor starts on the last choice (the way out, like "Bye, Gus."), so tapping E or Enter ends the conversation. Esc picks the way out straight away.

## God mode

Press G to open god mode. Like the effects panel (V), it's a normal HTML panel over the game rather than part of the game's pixel art, because it's a tool for trying things out. Use it with the mouse, or Tab, Space and the arrow keys. The game pauses while it's open, and Esc, G, the × button or a click outside closes it. It can:

- make Wren invincible or let her walk through walls (checkboxes)
- give one item at a time: pick it in the list (cutlass, slingshot, shovel, fruit and so on) and press Give
- add 10 bombs, 100 doubloons or an extra heart, or refill health
- clear the fog on the current map or defeat every enemy on it
- set the time of day with a slider, or pick the weather (clear, rain, storm)
- patch the ship and open the sea chart
- jump to any map (pick it in the list and press Go)

The panels live in `src/game/devpanel.ts`. The game describes each one as a list of controls (`godControls` and `fxControls` in `game.ts`).

God mode changes are saved like anything else (see Saving), so use "New game" on the title screen to start clean afterwards.

## Saving

The game saves itself in the browser's local storage, under `saltbound.save`: every 10 seconds while you play, each time you go through a door, and when the tab is hidden or closed. When there is a save, the title screen offers Continue and New game. New game asks first, because it wipes the save.

A save keeps where Wren is, her hearts, doubloons and bag, the story so far (who she's met, what she's picked up, trees shaken, the ship patched), where the ship is moored, the explored parts of each map, and blown-up rocks and pushed boulders. Cut grass and bushes are left out on purpose: they grow back when you carry on. A save is usually under 10 KB.

The editor's play-tests (`?map=`), the benchmark and test runs (below) never save, so they can't overwrite your game.

### Starting a test from any point

A save is plain JSON, so you can write one by hand and start the game from it:

- `?state=/states/rockslide.json` loads a state from a JSON file (put it under `public/`), and `?state={...}` takes the JSON itself, URL-encoded.
- In the console, `game.saveState()` shows the state right now and `game.loadState({...})` jumps to one.

A test run doesn't save. The fields are in `src/game/save.ts` (`SaveData`). For example, Wren on the beach with the cutlass, 3 bombs and 99 doubloons:

```json
{
  "version": 1, "savedAt": 0,
  "at": { "map": "island", "x": 30, "y": 30, "facing": "down" },
  "hp": 6, "maxHp": 6, "coins": 99,
  "inventory": ["cutlass", "bomb"], "counts": { "bomb": 3 },
  "flags": ["intro_ship", "intro_island"],
  "shipAt": "island", "tiles": {}, "fog": {}
}
```

An item only counts if it's in `inventory`: `counts` alone gives nothing. Add the `intro_<map>` flags to skip the opening dialogue.

## Graphics and effects

The game opens on a title screen: the Leaky Teapot II bobbing at sea at sunset, with drifting clouds, scrolling waves and gulls. Press any key to start. (It's skipped when a map is given in the address, as the editor's play-test does.)

Outdoors, a day lasts 10 minutes. Mornings and evenings turn orange, nights blue, and at night the tavern, houses and shop light their windows, a lit campfire glows and Wren carries a small light (a big one with Pip's lantern). Every few minutes the weather may turn to rain or a storm, with splashes, darker skies, lightning and thunder.

The other extras are cloud shadows drifting over the island, foam washing along the shore and glints on the open sea, and footprints in the sand (Wren's and the crabs', washed away faster by rain). Tall grass and ferns sway in the wind and bend as you walk through. There are also gulls, leaping fish, fireflies at night, chimney and campfire smoke, and butterflies startled out of the grass. Hits use hit-stop (a few frozen frames), squash and stretch (enemies, coins, a swelling bomb) and a sword trail. Bombs add a shockwave, a flash and a scorch mark.

Press V for the effects panel to switch any of them off. The settings are kept between visits. The art for the extras is drawn in code in `src/game/fx/`.

### Measuring what they cost

Open http://localhost:5173/?bench=1, or choose "Measure what each one costs" in the effects panel. The game plays itself for a minute or two. It walks a fixed route along the beach and the jungle path, swinging at blobs and dropping bombs, at night in a storm with lots of wildlife (the busiest case for every effect). Then it shows how much extra time each effect adds to a frame, against a run with everything off, and how long a title screen frame takes. The table is then drawn in place of the game, and a copyable version is printed in the console.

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
src/game/                   the game (script.ts runs dialogue scripts, items.ts lists items, title.ts the title screen, save.ts the saved game, voyage.ts the sea chart and sailing scene, bench.ts the benchmark)
src/game/fx/                the graphical extras and their switches (settings.ts)
src/editor/                 the editor
plugins/saveApi.ts          dev-only endpoints the editor saves and loads through
scripts/gen-content.ts      draws the art and the island and tavern maps in code
```

`npm run gen` redraws all sprites and tiles, and rebuilds the island, the ship cabin, the tavern, the smugglers' cave, the shop, the three hut maps (coco_hut, shelby_hut, marrow_hut) and Tanglewood Isle (woods). It also checks that everything on Tanglewood can be reached from its jetty with a cutlass. It checks that the tavern and the shop can be reached on foot, that the tavern stays the closest building to the ship, that everything on the west side can be reached without bombs, that nothing on the east side can, and that everything can be reached once you have bombs. If `sprites.json` or `tiles.json` had hand edits, the old file is kept as `.bak.json` next to it. Edits you make to those generated maps in the editor are overwritten by `npm run gen`, so save your own versions under new names.

`npm run gen:hero` redraws only the player sprites (`hero_*`) and leaves everything else alone.

The sword's swing positions live in `src/shared/heroPoses.ts`.
