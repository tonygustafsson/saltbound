# What the graphical effects cost

Measured on 8 December 2026 with the built-in benchmark (`?bench=1` and `?bench=gpu`), in headless Chrome 158 on a laptop with an Intel Arc 140T GPU. Run it again in your own browser to get your own numbers. They will differ from machine to machine, but the order should hold.

## The short version

With everything on, a frame takes about 1 ms longer than with everything off (+0.89 to +1.16 ms over four full runs). A frame at 60 fps has 16.7 ms to spare, so all the effects together use about 6% of it. Think of a frame as an hour: all the effects together take about 4 minutes of it, and the whole game, effects included, about 15 minutes.

The game itself (with no effects) takes about 3 ms a frame on this machine, so there is plenty of headroom.

## The cost list, most expensive first

Time spent in each effect's own code, with everything on, at night in a storm (the busiest case). Two runs: one on a software canvas and one on the normal GPU canvas.

| # | Effect | Software canvas | GPU canvas | Share of a 60 fps frame |
| --- | --- | --- | --- | --- |
| 1 | Weather: raindrops 0.27 ms + their splashes about 0.29 ms | 0.57 ms | 0.54 ms | 3.3% |
| 2 | Day and night (the light map: darkness plus pools of light) | 0.40 ms | 0.38 ms | 2.4% |
| 3 | Ambient life (gulls, fish, fireflies, smoke, butterflies) | 0.25 ms | 0.25 ms | 1.5% |
| 4 | Footprints in the sand | 0.22 ms | 0.20 ms | 1.3% |
| 5 | Shoreline foam and sparkles | 0.15 ms | 0.13 ms | 0.8% |
| 6 | Cloud shadows | 0.13 ms | 0.13 ms | 0.8% |
| 7 | Squash and stretch | 0.12 ms | 0.12 ms | 0.7% |
| 8 | Bomb shockwaves and scorch marks | 0.07 ms | 0.03 ms | 0.3% |
| 9 | Sword trail | 0.06 ms | 0.06 ms | 0.4% |
| 10 | Grass that sways and bends | 0.04 ms | 0.05 ms | 0.3% |
| 11 | Hit-stop | 0 | 0 | 0% (it draws nothing, and the frozen frames skip work) |
| | Title screen (drawing it, a whole frame) | 0.55 ms | 0.54 ms | 3.3% |

Notes:

- Weather has a hidden extra. When day and night is switched off, rain still darkens the sky through the same light map, so weather on its own costs about 0.4 ms more (0.82 to 1.02 ms in the on/off test below).
- The splashes come mostly from rain. A few come from leaping fish, which is why they are counted under weather.
- The title screen replaces the game, it isn't added to it. A whole title screen frame takes about 1.1 to 1.2 ms, against about 3 ms for a game frame, so it is cheaper than playing.

## The on/off test

Each effect was also switched on alone and the whole frame timed, next to a run with everything off, five times in alternating order. The cost is the median difference.

| Effect | Software canvas | GPU canvas |
| --- | --- | --- |
| Weather (rain, storms) | +0.82 ms | +1.02 ms |
| Day and night, with lights | +0.36 ms | +0.17 ms |
| All the others | between -0.25 and +0.14 ms | between -0.21 and +0.13 ms |
| Everything on | +1.16 ms | +0.89 ms |

This test agrees on the two big ones. For the rest, the difference is smaller than the noise. A whole frame varies by about ±0.2 ms from one run to the next (other programs, power saving, the browser tidying memory), so small effects can even come out negative. That is why the cost list above times each effect's own code instead. It is like weighing a letter by weighing the postman with and without it: fine for a parcel, useless for a postcard.

## How it was measured

- The game plays itself along a fixed route: from the gangplank along the beach, past the shop, up the dock path and along the jungle path, then back. It swings the cutlass every 0.4 seconds at blobs that keep spawning nearby, and drops a bomb every 1.25 seconds.
- It's forced to the busiest case: night, a full storm and lots of wildlife. The cost list also has a daytime pass, because cloud shadows and gulls only show by day. Each effect keeps its larger figure.
- Every run uses the same random numbers, so each one plays out exactly the same.
- 60 warm-up frames, then 360 timed frames per run. Each frame is timed from the start of the update to the end of drawing, with a one-pixel read-back to make the browser finish drawing before the clock stops. The slowest 5% of frames are left out of the averages.
- The software canvas (the default) does all its drawing where it can be timed. The GPU canvas is what you normally play on. On this machine both give the same ranking, within about 0.03 ms for each effect.
- Browser timers here are only accurate to 0.1 ms. Averaging thousands of frames gets below that, but treat differences under about 0.03 ms as a tie.

## If you ever need it faster

These are guesses, not measured.

- Rain splashes: spawning a splash for one raindrop in four instead of one in two would roughly halve their 0.29 ms.
- Light map: drawing it at half size (160 × 90) and stretching it would cut most of its 0.4 ms. The light pools are already blocky, so it would look much the same.
- Nothing else is worth touching. Everything below cloud shadows costs less than 0.15 ms.
