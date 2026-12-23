// A Cat Secretly Running a Christmas Bakery
// Original picture drawn from scratch at runtime: a hand-built rasteriser
// paints the whole scene pixel by pixel and encodes a PNG with node:zlib.
// No network, no dependencies, no bundled image assets.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1024;
const SS = 2; // supersample, then box-downsample for smooth edges
const IW = W * SS;
const buf = new Uint8ClampedArray(IW * IW * 3);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

function put(x: number, y: number, c: RGB, alpha: number): void {
  if (x < 0 || y < 0 || x >= IW || y >= IW) return;
  const i = (y * IW + x) * 3;
  buf[i] = buf[i] * (1 - alpha) + c[0] * alpha;
  buf[i + 1] = buf[i + 1] * (1 - alpha) + c[1] * alpha;
  buf[i + 2] = buf[i + 2] * (1 - alpha) + c[2] * alpha;
}

// Paint every supersampled pixel inside a 1024-space box that passes test().
function shape(
  x0: number, y0: number, x1: number, y1: number,
  test: (x: number, y: number) => boolean,
  colour: RGB | ((x: number, y: number) => RGB),
  alpha = 1,
): void {
  const ax = Math.max(0, Math.floor(x0 * SS));
  const ay = Math.max(0, Math.floor(y0 * SS));
  const bx = Math.min(IW - 1, Math.ceil(x1 * SS));
  const by = Math.min(IW - 1, Math.ceil(y1 * SS));
  for (let py = ay; py <= by; py++) {
    const y = (py + 0.5) / SS;
    for (let px = ax; px <= bx; px++) {
      const x = (px + 0.5) / SS;
      if (test(x, y)) {
        put(px, py, typeof colour === "function" ? colour(x, y) : colour, alpha);
      }
    }
  }
}

const rect = (x: number, y: number, w: number, h: number, c: RGB, a = 1) =>
  shape(x, y, x + w, y + h, () => true, c, a);

function gradRect(x: number, y: number, w: number, h: number, top: RGB, bot: RGB, a = 1): void {
  shape(x, y, x + w, y + h, () => true, (_x, yy) => mix(top, bot, (yy - y) / h), a);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  shape(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  }, c, a);
}

const circle = (cx: number, cy: number, r: number, c: RGB, a = 1) =>
  ellipse(cx, cy, r, r, c, a);

function ring(cx: number, cy: number, r: number, width: number, c: RGB, a = 1): void {
  shape(cx - r - width, cy - r - width, cx + r + width, cy + r + width, (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    return Math.abs(d - r) <= width / 2;
  }, c, a);
}

function rrect(x: number, y: number, w: number, h: number, r: number, c: RGB, a = 1): void {
  shape(x, y, x + w, y + h, (px, py) => {
    const qx = Math.max(x + r - px, px - (x + w - r), 0);
    const qy = Math.max(y + r - py, py - (y + h - r), 0);
    return qx * qx + qy * qy <= r * r;
  }, c, a);
}

function poly(pts: Array<[number, number]>, c: RGB, a = 1): void {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  shape(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }, c, a);
}

function line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1): void {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  shape(
    Math.min(x1, x2) - w, Math.min(y1, y2) - w,
    Math.max(x1, x2) + w, Math.max(y1, y2) + w,
    (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= w / 2;
    }, c, a,
  );
}

// Deterministic pseudo-random for snow, flour and sparkle placement.
let seed = 20261225;
const rnd = (): number => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

// Tiny 5x7 bitmap font, only the glyphs the signs need.
const FONT: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["###..", "#..#.", "#...#", "#...#", "#...#", "#..#.", "###.."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  ".": [".....", ".....", ".....", ".....", ".....", ".....", "..#.."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};
function text(str: string, cx: number, y: number, scale: number, c: RGB, a = 1): void {
  const w = str.length * 6 * scale - scale;
  let x = cx - w / 2;
  for (const ch of str.toUpperCase()) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === "#") {
          rrect(x + col * scale, y + row * scale, scale * 0.92, scale * 0.92, scale * 0.3, c, a);
        }
      }
    }
    x += 6 * scale;
  }
}

// ---------------------------------------------------------------- palette
const C = {
  wallTop: hex("#4a2c3d"), wallBot: hex("#2e1d2b"),
  glow: hex("#ffb45e"), cream: hex("#fff3da"), paper: hex("#f7e3bd"),
  wood: hex("#8a5a34"), woodDark: hex("#5d3a22"), woodLight: hex("#c98d52"),
  teal: hex("#1f4d4a"), tealDark: hex("#143633"),
  night: hex("#16294f"), nightTop: hex("#0d1a38"),
  ginger: hex("#e88b3a"), gingerDark: hex("#c96a24"), gingerLight: hex("#f6ab5c"),
  stripe: hex("#b9551d"), pink: hex("#f2a0a8"), nose: hex("#d95f6e"),
  red: hex("#b83a3a"), redDark: hex("#8e2a30"),
  green: hex("#2f6b3c"), greenLight: hex("#4c8a4a"), pine: hex("#245233"),
  gold: hex("#f2c14e"), fire: hex("#ff8a2a"), fireHot: hex("#ffd23e"),
  brick: hex("#9c4a38"), brickDark: hex("#7c3729"),
  choc: hex("#6b3b22"), dough: hex("#f3d9a7"),
  ink: hex("#2b1a20"), white: hex("#ffffff"),
};

// ---------------------------------------------------------------- the room
gradRect(0, 0, W, W, C.wallTop, C.wallBot);
// warm lamplight pooling in the middle of the room
for (let i = 9; i >= 1; i--) {
  ellipse(500, 470, 120 + i * 62, 100 + i * 52, C.glow, 0.045);
}
// wall planks, barely there
for (let x = 64; x < W; x += 86) rect(x, 0, 3, 760, C.ink, 0.13);
// skirting board behind the counter
rect(0, 700, W, 26, C.tealDark, 0.8);

// ---- snowy midnight window, shop shut to the world (left)
rrect(48, 96, 262, 408, 26, C.woodDark);
rrect(64, 112, 230, 376, 18, C.nightTop);
gradRect(64, 112, 230, 376, C.nightTop, C.night);
circle(238, 176, 34, hex("#f6ead0")); // moon
circle(226, 164, 7, hex("#e2d2ae"), 0.8);
circle(250, 190, 5, hex("#e2d2ae"), 0.8);
circle(240, 178, 4, hex("#e2d2ae"), 0.7);
for (let i = 0; i < 90; i++) {
  const x = 72 + rnd() * 214, y = 120 + rnd() * 330;
  circle(x, y, 1.4 + rnd() * 2.6, C.white, 0.35 + rnd() * 0.55);
}
// rooftops across the street, asleep under snow
poly([[64, 430], [130, 386], [196, 430]], hex("#22365e"));
poly([[160, 440], [232, 396], [294, 440]], hex("#1b2c50"));
rect(64, 428, 230, 60, hex("#243a63"));
ellipse(180, 492, 150, 26, hex("#dfe9f7"));
ellipse(110, 478, 80, 18, hex("#eef4fc"), 0.9);
// window cross bars and frosty corners
rect(172, 112, 12, 376, C.woodDark);
rect(64, 292, 230, 12, C.woodDark);
for (const [fx, fy] of [[84, 132], [274, 132], [84, 468], [274, 468]] as const) {
  ellipse(fx, fy, 30, 20, hex("#cfe0f4"), 0.16);
}
rrect(38, 498, 282, 22, 8, C.wood); // sill
ellipse(178, 500, 140, 12, hex("#eef4fc"), 0.95);
// the sign the humans left: CLOSED (the cat disagrees)
line(128, 330, 150, 382, 3, C.paper, 0.8);
line(232, 330, 210, 382, 3, C.paper, 0.8);
rrect(88, 380, 184, 64, 10, hex("#f3e2bc"));
rrect(88, 380, 184, 64, 10, C.ink, 0.08);
text("CLOSED", 180, 396, 4.6, C.redDark);
ellipse(178, 472, 90, 20, hex("#eef4fc"), 0.95); // snowdrift swallows the bar

// ---- shelf of jars and tins, right of the cat's hat
rect(598, 252, 196, 13, C.woodDark);
rect(598, 252, 196, 5, C.woodLight);
for (const bx of [618, 752]) poly([[bx, 265], [bx + 24, 265], [bx, 292]], C.woodDark);
const jarCols = [hex("#d95f6e"), hex("#f2c14e"), hex("#7fb069")];
jarCols.forEach((col, i) => {
  const x = 612 + i * 54;
  rrect(x, 204, 42, 48, 8, hex("#e8dcc4"), 0.92);
  rrect(x + 4, 218, 34, 30, 6, col, 0.85);
  rrect(x + 2, 196, 38, 12, 5, C.wood);
  ellipse(x + 13, 214, 6, 13, C.white, 0.35);
});
// little potted herb at the shelf end
poly([[748, 252], [755, 226], [781, 226], [788, 252]], C.brick);
for (let i = 0; i < 7; i++) {
  const a = -Math.PI / 2 + (i - 3) * 0.34;
  line(768, 228, 768 + Math.cos(a) * 27, 228 + Math.sin(a) * 27, 5, C.greenLight);
}

// ---- clock striking midnight (right, above the oven)
circle(884, 158, 62, C.woodDark);
circle(884, 158, 52, C.cream);
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  line(884 + Math.cos(a) * 42, 158 + Math.sin(a) * 42,
       884 + Math.cos(a) * 48, 158 + Math.sin(a) * 48, i % 3 === 0 ? 5 : 3, C.ink);
}
line(884, 158, 884, 118, 7, C.ink);   // hour hand on twelve
line(884, 158, 890, 112, 5, C.red);   // minute hand a breath past
circle(884, 158, 6, C.redDark);
// tiny holly on the clock
circle(838, 112, 7, C.red); circle(852, 106, 7, C.red);
ellipse(830, 122, 13, 6, C.green, 1, -0.6);
ellipse(858, 118, 13, 6, C.greenLight, 1, 0.5);

// ---- brick oven, roaring (right)
rrect(700, 330, 286, 462, 30, C.brickDark);
rrect(712, 342, 262, 438, 24, C.brick);
for (let row = 0; row < 9; row++) {
  const y = 366 + row * 46;
  rect(716, y, 254, 4, C.brickDark, 0.55);
  for (let col = 0; col < 4; col++) {
    rect(736 + col * 64 + (row % 2) * 30, y - 42, 4, 42, C.brickDark, 0.4);
  }
}
rrect(688, 312, 310, 34, 12, C.woodDark); // mantel
rrect(688, 312, 310, 9, 4, C.woodLight);
// garland along the mantel with berries and two stockings
for (let x = 700; x <= 986; x += 26) {
  ellipse(x, 352 + Math.sin(x / 40) * 5, 17, 11, x % 52 < 26 ? C.pine : C.green);
  if (x % 78 < 26) circle(x + 8, 358, 5, C.red);
}
for (const sx of [742, 918]) {
  poly([[sx, 360], [sx + 34, 360], [sx + 34, 404], [sx + 52, 424],
        [sx + 44, 448], [sx + 12, 448], [sx, 428]], sx < 800 ? C.red : C.teal);
  rrect(sx - 2, 354, 38, 16, 6, C.cream);
}
// arched oven mouth full of fire
ellipse(845, 592, 118, 132, hex("#3a1c14"));
ellipse(845, 606, 102, 114, hex("#57220f"));
for (let i = 8; i >= 1; i--) ellipse(845, 620, 30 + i * 12, 24 + i * 11, C.fire, 0.10);
// rack of loaves silhouetted in the glow
rect(758, 560, 174, 7, hex("#2b140d"));
for (let i = 0; i < 3; i++) {
  const x = 786 + i * 58;
  ellipse(x, 542, 26, 17, hex("#a8642f"));
  ellipse(x - 7, 534, 12, 7, hex("#cf8b45"));
  line(x - 12, 536, x - 4, 530, 3, hex("#7c4a20"));
  line(x + 2, 536, x + 10, 530, 3, hex("#7c4a20"));
}
// logs and flames
line(782, 690, 872, 664, 20, hex("#4a2a16"));
line(792, 662, 884, 692, 18, hex("#5d3519"));
const flame = (cx: number, base: number, h: number, w: number, c: RGB, a: number) =>
  poly([[cx - w, base], [cx - w * 0.35, base - h * 0.55], [cx, base - h],
        [cx + w * 0.4, base - h * 0.5], [cx + w, base]], c, a);
flame(812, 688, 104, 30, C.fire, 0.95);
flame(852, 692, 128, 34, hex("#ff7a1e"), 0.95);
flame(888, 686, 88, 26, C.fire, 0.9);
flame(830, 690, 74, 18, C.fireHot, 0.95);
flame(862, 692, 88, 19, hex("#ffe27a"), 0.95);
for (let i = 0; i < 16; i++) {
  circle(780 + rnd() * 140, 560 + rnd() * 110, 1.6 + rnd() * 2.4, C.fireHot, 0.5 + rnd() * 0.5);
}
// oven door swung open, heat spilling out
poly([[724, 520], [676, 556], [676, 712], [724, 724]], hex("#3c3f4a"));
poly([[716, 536], [686, 562], [686, 700], [716, 710]], hex("#565b6b"));
circle(694, 632, 8, C.gold);
ellipse(845, 640, 190, 170, C.fire, 0.10);
// temperature dial pinned to the bricks, needle deep in the red
circle(845, 414, 27, C.woodDark);
circle(845, 414, 21, C.cream);
line(845, 414, 859, 400, 5, C.red);
circle(845, 414, 4, C.ink);
// oven mitt hanging from a hook beside the mouth
line(948, 446, 948, 468, 5, C.ink, 0.7);
ellipse(948, 506, 26, 40, hex("#7fb069"));
ellipse(924, 500, 14, 22, hex("#679354"), 1, 0.5);
rrect(926, 462, 44, 18, 7, C.cream);
line(934, 492, 962, 492, 4, hex("#4c7a3f"), 0.7);
line(934, 514, 962, 514, 4, hex("#4c7a3f"), 0.7);

// ---- string lights in two swags across the top
const bulbCols = [hex("#ffd23e"), hex("#ff6b6b"), hex("#7fb069"), hex("#6bc5ff"), hex("#ff9f45")];
for (const [x0, x1, sag] of [[-20, 520, 92], [500, 1050, 96]] as const) {
  let prev: [number, number] | null = null;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = x0 + (x1 - x0) * t;
    const y = 6 + Math.sin(t * Math.PI) * sag;
    if (prev) line(prev[0], prev[1], x, y, 3, hex("#241722"));
    prev = [x, y];
    if (i % 4 === 2) {
      const col = bulbCols[(i / 4 | 0) % bulbCols.length];
      circle(x, y + 16, 26, col, 0.16);
      rrect(x - 4, y, 8, 10, 3, C.ink);
      ellipse(x, y + 19, 9, 12, col);
      ellipse(x - 3, y + 14, 3, 5, C.white, 0.8);
    }
  }
}

// ---- wreath hung on the window frame corner
ring(84, 128, 34, 21, C.pine);
for (let i = 0; i < 20; i++) {
  const a = (i / 20) * Math.PI * 2;
  ellipse(84 + Math.cos(a) * 34, 128 + Math.sin(a) * 34, 11, 7,
          i % 2 ? C.green : C.greenLight, 1, a);
  if (i % 3 === 0) circle(84 + Math.cos(a) * 37, 128 + Math.sin(a) * 37, 4.5, C.red);
}
poly([[84, 166], [62, 152], [65, 178]], C.red);
poly([[84, 166], [106, 152], [103, 178]], C.redDark);
circle(84, 166, 7, C.redDark);

// ---------------------------------------------------------------- the cat
// tail curling up beside the oven, striped, tip flicking
for (let i = 0; i <= 46; i++) {
  const t = i / 46;
  const x = 596 + Math.sin(t * 2.15) * 96 - t * 6;
  const y = 730 - t * 282;
  const r = 33 - t * 12;
  const band = Math.floor(t * 7) % 2 === 0;
  circle(x, y, r, band ? C.ginger : C.gingerDark);
}
circle(668, 446, 20, C.cream);
// body behind the counter
ellipse(452, 632, 182, 176, C.ginger);
ellipse(452, 660, 150, 146, C.gingerLight, 0.55);
// apron: bib, skirt, pocket, flour smudges, red bow at the neck
poly([[386, 540], [518, 540], [556, 760], [348, 760]], C.cream);
poly([[386, 540], [518, 540], [556, 760], [348, 760]], hex("#e8d5ae"), 0.35);
line(392, 542, 408, 486, 13, C.cream);
line(512, 542, 496, 486, 13, C.cream);
rrect(404, 656, 96, 72, 12, hex("#f1dfba"));
rrect(404, 656, 96, 16, 8, hex("#e2c892"));
ellipse(452, 700, 30, 18, C.white, 0.75); // flour handprint-ish smudge
for (const [px, py] of [[432, 684], [446, 678], [460, 678], [472, 686]] as const) {
  ellipse(px, py, 6, 9, C.white, 0.8);
}
ellipse(392, 612, 26, 15, C.white, 0.5);
ellipse(516, 626, 20, 12, C.white, 0.45);
circle(420, 576, 6, C.red); circle(484, 576, 6, C.red);
// neckerchief
poly([[396, 486], [508, 486], [452, 548]], C.red);
poly([[396, 486], [508, 486], [452, 548]], C.redDark, 0.25);
circle(452, 500, 13, C.redDark);

// ears first, then the great round head
poly([[338, 330], [318, 196], [428, 262]], C.ginger);
poly([[566, 330], [586, 196], [476, 262]], C.ginger);
poly([[348, 306], [340, 228], [404, 270]], C.pink);
poly([[556, 306], [564, 228], [500, 270]], C.pink);
ellipse(452, 392, 158, 140, C.ginger);
ellipse(452, 372, 142, 122, C.gingerLight, 0.5);
// tabby stripes: forehead, cheeks
for (const [x, len] of [[408, 44], [452, 54], [496, 44]] as const) {
  line(x, 262, x + (x - 452) * 0.16, 262 + len, 13, C.stripe, 0.85);
}
line(306, 404, 352, 414, 11, C.stripe, 0.8);
line(312, 442, 354, 444, 11, C.stripe, 0.8);
line(598, 404, 552, 414, 11, C.stripe, 0.8);
line(592, 442, 550, 444, 11, C.stripe, 0.8);
// cream muzzle and chin
ellipse(452, 462, 86, 58, C.cream);
ellipse(452, 500, 52, 30, C.cream);
// wide green eyes: caught in the act, staring straight at you
for (const ex of [392, 512]) {
  ellipse(ex, 386, 37, 44, C.white);
  ellipse(ex, 390, 27, 34, hex("#3e7d4e"));
  ellipse(ex, 390, 20, 27, hex("#57a05e"));
  ellipse(ex, 392, 9, 21, C.ink);
  circle(ex - 9, 374, 8, C.white);
  circle(ex + 8, 404, 4, C.white, 0.9);
}
// raised brows of pure innocence
line(356, 330, 424, 318, 10, C.stripe);
line(548, 330, 480, 318, 10, C.stripe);
// nose, mouth, whiskers, blush
poly([[436, 440], [468, 440], [452, 458]], C.nose);
line(452, 458, 452, 470, 5, C.ink, 0.75);
ellipse(452, 484, 13, 10, hex("#8e3a44")); // little "o" of surprise
ellipse(452, 488, 8, 5, C.pink);
for (const s of [-1, 1]) {
  for (let i = 0; i < 3; i++) {
    line(452 + s * 58, 452 + i * 13, 452 + s * 168, 436 + i * 24, 4, C.white, 0.85);
  }
  ellipse(452 + s * 104, 452, 26, 15, C.pink, 0.5);
}
// chef hat, tipped sideways from working too fast
ellipse(452, 252, 108, 34, hex("#e9e2d2"));
for (const [hx, hy, hr] of [[384, 216, 46], [446, 188, 56], [512, 214, 46], [452, 226, 52]] as const) {
  circle(hx, hy, hr, hex("#fdf8ec"));
}
ellipse(420, 196, 34, 22, C.white, 0.9);
poly([[352, 238], [556, 222], [560, 272], [356, 288]], hex("#f4ecd9"));
poly([[352, 238], [556, 222], [560, 272], [356, 288]], hex("#d9cbae"), 0.28);
line(356, 284, 560, 268, 6, hex("#cbb894"));
// a sprig of holly tucked in the hat band
ellipse(548, 244, 17, 8, C.green, 1, -0.7);
ellipse(556, 262, 15, 7, C.greenLight, 1, 0.6);
circle(544, 254, 7, C.red); circle(556, 246, 6, C.red);

// ---------------------------------------------------------------- counter
// painted front with panels, then the worn wooden top the cat works on
gradRect(0, 792, W, 232, C.teal, C.tealDark);
for (let i = 0; i < 4; i++) {
  const x = 42 + i * 248;
  rrect(x, 842, 204, 138, 14, C.tealDark, 0.65);
  rrect(x + 12, 854, 180, 114, 10, C.teal, 0.8);
}
gradRect(0, 726, W, 74, C.woodLight, C.wood);
rect(0, 726, W, 8, hex("#e0aa6a"));
rect(0, 790, W, 10, C.woodDark);
for (let i = 0; i < 7; i++) {
  line(30 + i * 150, 752 + (i % 3) * 12, 140 + i * 150, 748 + (i % 3) * 12, 3, C.woodDark, 0.35);
}
// flour dusted everywhere, with a trail of paw prints across it
for (let i = 0; i < 26; i++) {
  ellipse(rnd() * W, 736 + rnd() * 54, 22 + rnd() * 56, 6 + rnd() * 10, C.white, 0.10 + rnd() * 0.16);
}
const pawPrint = (x: number, y: number, s: number, a: number) => {
  ellipse(x, y, 13 * s, 10 * s, C.white, a);
  for (const [dx, dy] of [[-15, -11], [-5, -16], [6, -16], [15, -10]] as const) {
    ellipse(x + dx * s, y + dy * s, 5.5 * s, 7 * s, C.white, a);
  }
};
pawPrint(96, 772, 0.9, 0.85);
pawPrint(168, 748, 0.85, 0.75);
pawPrint(560, 778, 0.9, 0.8);
pawPrint(640, 752, 0.8, 0.65);
pawPrint(948, 780, 0.85, 0.7);

// chalkboard on the counter front: the whole secret, in writing
line(392, 800, 420, 848, 4, C.paper, 0.7);
line(632, 800, 604, 848, 4, C.paper, 0.7);
rrect(356, 846, 312, 104, 12, C.woodDark);
rrect(368, 858, 288, 80, 8, hex("#22332e"));
text("SHH... BAKING", 512, 878, 4.4, hex("#f6ead0"));
text("NO HUMANS", 512, 912, 2.6, hex("#cfe3d2"), 0.9);

// ---- dough sheet and rolling pin (left of the cat)
ellipse(268, 764, 150, 34, hex("#e9cf9f"));
ellipse(268, 758, 146, 32, C.dough);
ellipse(214, 752, 60, 16, hex("#f8e7c2"), 0.8);
// star cut-outs waiting in the dough
const star = (cx: number, cy: number, r: number, c: RGB, a = 1) => {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.45;
    pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad * 0.62]);
  }
  poly(pts, c, a);
};
star(210, 772, 24, hex("#e5c184"));
star(318, 776, 21, hex("#e5c184"));
star(264, 764, 17, C.white, 0.55);
// the pin itself, floury, mid-roll
rrect(146, 708, 246, 46, 23, C.woodDark);
rrect(150, 712, 238, 38, 19, hex("#d9a05f"));
rrect(150, 712, 238, 15, 7, hex("#eec07e"));
rrect(106, 721, 48, 21, 10, C.woodDark);
rrect(384, 721, 48, 21, 10, C.woodDark);
ellipse(250, 724, 90, 9, C.white, 0.5);

// ---- tray of gingerbread folk and mince pies (right of the cat)
ellipse(706, 786, 138, 26, hex("#4c4f5a"));
ellipse(706, 778, 134, 25, hex("#767c8c"));
ellipse(706, 774, 122, 21, hex("#9aa1b2"));
const gingerPerson = (x: number, y: number, s: number) => {
  circle(x, y - 26 * s, 13 * s, hex("#a8642f"));
  ellipse(x, y, 15 * s, 20 * s, hex("#b06e33"));
  line(x - 14 * s, y - 8 * s, x - 30 * s, y + 4 * s, 11 * s, hex("#a8642f"));
  line(x + 14 * s, y - 8 * s, x + 30 * s, y - 16 * s, 11 * s, hex("#a8642f"));
  line(x - 7 * s, y + 16 * s, x - 14 * s, y + 34 * s, 11 * s, hex("#a8642f"));
  line(x + 7 * s, y + 16 * s, x + 15 * s, y + 34 * s, 11 * s, hex("#a8642f"));
  circle(x - 5 * s, y - 29 * s, 2.4 * s, C.cream);
  circle(x + 5 * s, y - 29 * s, 2.4 * s, C.cream);
  circle(x, y - 4 * s, 3 * s, C.red);
  circle(x, y + 6 * s, 3 * s, C.greenLight);
};
gingerPerson(648, 742, 0.95);
gingerPerson(716, 736, 1.05);
gingerPerson(782, 744, 0.9);
for (const px of [612, 676, 748, 816]) {
  ellipse(px, 782, 24, 11, hex("#c98d52"));
  star(px, 779, 13, hex("#e8b877"));
  circle(px, 779, 3.5, C.redDark);
}
// steam curling off the warm tray
for (const sx of [650, 716, 782]) {
  for (let i = 0; i < 5; i++) {
    ellipse(sx + Math.sin(i * 1.4) * 10, 690 - i * 22, 9 - i, 14, C.white, 0.20 - i * 0.03);
  }
}

// ---- gingerbread house, iced roof, glowing windows (far right)
poly([[858, 760], [858, 664], [916, 616], [974, 664], [974, 760]], hex("#9c5a2c"));
poly([[846, 670], [916, 606], [986, 670], [966, 686], [916, 640], [866, 686]], hex("#7c4423"));
poly([[856, 664], [916, 612], [976, 664], [958, 668], [916, 632], [874, 668]], C.white, 0.95);
for (const ix of [878, 916, 954]) poly([[ix - 5, 662], [ix + 5, 662], [ix, 682]], hex("#e8f2fc"));
rrect(900, 700, 32, 60, 14, hex("#6b3b22"));
circle(924, 732, 4, C.gold);
for (const wx of [872, 944]) {
  rrect(wx, 688, 24, 28, 5, hex("#ffd98a"));
  line(wx + 12, 688, wx + 12, 716, 3, hex("#7c4423"));
  line(wx, 702, wx + 24, 702, 3, hex("#7c4423"));
}
for (let i = 0; i < 9; i++) circle(862 + i * 13.5, 758, 5, i % 2 ? C.red : C.greenLight);
circle(916, 668, 9, hex("#ffd98a"));
ring(916, 668, 12, 4, C.cream, 0.9);

// ---- flour sack, cocoa mug and candy-cane jar (far left)
poly([[52, 792], [62, 700], [128, 700], [140, 792]], hex("#e3d3ae"));
rrect(58, 688, 76, 24, 10, hex("#cbb488"));
ellipse(96, 692, 34, 10, C.white);
ellipse(96, 750, 15, 11, C.choc, 0.55);
for (const [dx, dy] of [[-17, -13], [-6, -18], [7, -18], [17, -12]] as const) {
  ellipse(96 + dx, 750 + dy, 6, 8, C.choc, 0.55);
}
text("FLOUR", 96, 774, 1.9, C.choc, 0.75);
rrect(150, 740, 52, 48, 9, C.red);
ring(208, 764, 15, 8, C.red);
ellipse(176, 742, 24, 7, hex("#5d3519"));
ellipse(168, 740, 10, 4, hex("#8a5a34"));
for (let i = 0; i < 4; i++) {
  ellipse(176 + Math.sin(i * 1.5) * 8, 722 - i * 18, 7 - i, 11, C.white, 0.22 - i * 0.04);
}
// candy canes hooked over the mantel garland
for (const x of [812, 872]) {
  line(x, 392, x, 348, 11, C.white);
  for (let j = 0; j < 3; j++) line(x - 5, 384 - j * 13, x + 5, 376 - j * 13, 6, C.red);
  ring(x + 12, 344, 12, 10, C.white);
  ring(x + 12, 344, 12, 4, C.red, 0.85);
}

// ---- the cat's arms, over everything: one rolling, one shushing
// left arm down to the rolling pin handle
line(318, 586, 398, 722, 66, C.ginger);
line(310, 592, 388, 716, 34, C.gingerLight, 0.45);
line(322, 640, 356, 624, 10, C.stripe, 0.8);
line(348, 684, 382, 668, 10, C.stripe, 0.8);
circle(402, 718, 34, C.ginger);            // paw gripping the handle
ellipse(402, 710, 30, 24, C.gingerLight, 0.7);
for (const dx of [-16, 0, 16]) line(402 + dx, 694, 402 + dx, 712, 5, C.stripe, 0.85);
ellipse(402, 734, 20, 10, C.white, 0.55);  // floury paw
// right arm raised, paw to its lips: shhh, nobody must know
line(596, 648, 532, 508, 64, C.ginger);
line(586, 642, 526, 514, 32, C.gingerLight, 0.45);
line(562, 580, 594, 594, 10, C.stripe, 0.8);
circle(522, 490, 36, C.ginger);
ellipse(522, 482, 31, 26, C.gingerLight, 0.75);
for (const dx of [-17, 0, 17]) line(522 + dx, 462, 522 + dx, 482, 5, C.stripe, 0.85);
ellipse(522, 506, 18, 10, C.pink, 0.65);   // paw pad
// a dusting of flour in the lamplight, and a few sparkles of magic
for (let i = 0; i < 70; i++) {
  circle(120 + rnd() * 800, 180 + rnd() * 560, 1.2 + rnd() * 2.2, hex("#ffe9c4"), 0.12 + rnd() * 0.3);
}
for (const [sx, sy, sr] of [[286, 560, 13], [668, 420, 11], [760, 250, 10], [150, 590, 9]] as const) {
  poly([[sx, sy - sr], [sx + sr * 0.28, sy - sr * 0.28], [sx + sr, sy],
        [sx + sr * 0.28, sy + sr * 0.28], [sx, sy + sr],
        [sx - sr * 0.28, sy + sr * 0.28], [sx - sr, sy],
        [sx - sr * 0.28, sy - sr * 0.28]], hex("#ffe9a8"), 0.9);
}

// ---------------------------------------------------------------- PNG out
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

// downsample with a gentle vignette so the corners fall into night
const raw = Buffer.alloc(W * (W * 3 + 1));
for (let y = 0; y < W; y++) {
  const row = y * (W * 3 + 1);
  raw[row] = 0;
  for (let x = 0; x < W; x++) {
    const dx = (x - 500) / 640, dy = (y - 470) / 640;
    const vig = Math.max(0.62, 1 - Math.max(0, dx * dx + dy * dy - 0.55) * 0.55);
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          sum += buf[((y * SS + sy) * IW + x * SS + sx) * 3 + ch];
        }
      }
      raw[row + 1 + x * 3 + ch] = Math.round((sum / (SS * SS)) * vig);
    }
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(W, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // truecolour RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? join(here, "output");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote entry.png ${W}x${W} ${png.length} bytes`);
