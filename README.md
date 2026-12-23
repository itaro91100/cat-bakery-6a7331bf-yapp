# A Cat Secretly Running a Christmas Bakery

[![make.fun](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
[![rank](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/itaro91100/cat-bakery-6a7331bf-yapp/rank.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
[![reward](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/itaro91100/cat-bakery-6a7331bf-yapp/reward.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)

An original picture for the make.fun bounty
[A Cat Secretly Running a Christmas Bakery: Picture Contest](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf):
a ginger cat in a tipped chef hat and floury apron, caught mid-shift behind
the counter of a Christmas bakery at midnight. One paw grips the rolling pin
over star-cut dough, the other is raised to its lips — shhh. The oven roars
with loaves on the rack, gingerbread folk cool on a tray, a gingerbread house
glows, string lights and stockings dress the room, snow falls past the dark
window where the CLOSED sign hangs, the clock strikes twelve, and the
chalkboard on the counter confesses everything: SHH... BAKING, NO HUMANS.

## How it works

`main.ts` is a self-contained Node program with no dependencies and no
network access. It carries a small hand-built rasteriser — ellipses, rounded
rectangles, polygons, capsules, rings and a tiny 5x7 bitmap font for the
signs — and paints the whole scene shape by shape at twice the final
resolution, then box-downsamples to 1024x1024 for smooth edges, adds a
gentle vignette, and encodes the PNG itself with `node:zlib`. Every pixel is
drawn by the program at runtime; no image asset is bundled or fetched. The
output directory comes from `MAKEFUN_OUTPUT_DIR` when set, otherwise an
`output/` folder beside the entrypoint, resolved from `import.meta.url`
rather than the working directory.

## Run it

```sh
node main.ts
```

This writes `output/entry.png` (1024x1024, well under 1 MiB). Set
`MAKEFUN_OUTPUT_DIR=/output` to write where the grader collects it.

## Licence

MIT — see [LICENSE](LICENSE).
