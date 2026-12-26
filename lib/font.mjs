/**
 * The founder's own font: letter sheets drawn in Aseprite, read into letters, written as a TrueType
 * file. Nothing is drawn here. What a sheet starts with is a ruled page (`guidePixels`): one cell a
 * letter, a small label over it, bands of paper that show where capitals, small letters and tails go.
 * Those four paper colours are never ink; every other opaque pixel in a cell's drawing area is.
 *
 * The grid is the one font.digits already has: capitals and digits 7 pixels tall, small letters 5,
 * tails 2 below the line. An em is 10 pixels, so at 20px text a font pixel is 2x2 screen pixels, at
 * 30px 3x3: the app only ever shows it at such sizes, where every pixel is a whole square.
 *
 * Pure but for `loadFont`, which reads the files. Node 18+ standard library only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePNG } from './validate.mjs';

/** A cell: 1 px of rule, 5 rows of label, 1 row of rule, then the 8x12 area the letter is drawn in. */
export const CELL = { cols: 13, w: 9, h: 19, x: 1, y: 7, gw: 8, gh: 12 };
/** Rows of the drawing area: capitals start on row 2, small letters on row 4, the line is under row 8, tails on 9 and 10. */
export const ROWS = { cap: 2, x: 4, base: 8, tail: 10 };
/** Pixels to an em, and the units a pixel is in the font file. */
export const EM = 10;
const U = 100;

const PAPER = { rule: 0x7f708a, label: 0x625565, body: 0xffffff, tall: 0xc7dcd0, edge: 0x9babb2 };
/** Every colour the ruled page is made of. A letter drawn in one of them is not seen. */
export const GUIDE = new Set(Object.values(PAPER));

/** The labels over the cells, 3x5, so a sheet says what goes where while it is open in Aseprite. */
const LABELS = Object.fromEntries(`
A 010101111101101|B 110101110101110|C 011100100100011|D 110101101101110|E 111100110100111|F 111100110100100
G 011100101101011|H 101101111101101|I 111010010010111|J 001001001101010|K 101101110101101|L 100100100100111
M 101111111101101|N 110101101101101|O 010101101101010|P 110101110100100|Q 010101101110011|R 110101110101101
S 011100010001110|T 111010010010010|U 101101101101111|V 101101101101010|W 101101111111101|X 101101010101101
Y 101101010010010|Z 111001010100111|a 000011101101011|b 100110101101110|c 000011100100011|d 001011101101011
e 000010111100011|f 001010111010010|g 011101011001110|h 100110101101101|i 010000010010010|j 001000001101010
k 100101110101101|l 110010010010111|m 000111111101101|n 000110101101101|o 000010101101010|p 000110101110100
q 000011101011001|r 000101110100100|s 000011110011110|t 010111010010001|u 000101101101011|v 000101101101010
w 000101101111111|x 000101010010101|y 101101011001110|z 000111011110111|, 000000000010100|! 010010010000010
? 110001010000010|' 010010000000000|" 101101000000000|- 000000111000000|+ 000010111010000|/ 001001010100100
( 001010010010001|) 100010010010100|& 010101010101011|% 101001010100101|# 101111101111101|@ 010101111100011
= 000111000111000|* 101010101000000|; 000010000010100|_ 000000000000111|< 001010100010001|> 100010001010100
… 000000000000101|· 000000010000000|× 000101010101000|→ 000010111010000|$ 011110010011110|~ 000011110000000
`.trim().split(/[\n|]/).map((l) => [l[0], l.slice(2)]));

/** Where character `i` of a sheet is: the corner of its cell. */
const cellAt = (i) => ({ cx: (i % CELL.cols) * CELL.w, cy: Math.floor(i / CELL.cols) * CELL.h });

/** The canvas a sheet of this many letters needs (classes.json says the same). */
export const sheetSize = (n) => ({ w: CELL.cols * CELL.w + 1, h: Math.ceil(n / CELL.cols) * CELL.h + 1 });

/** The ruled page a sheet starts from, as RGBA. */
export function guidePixels(chars, w, h) {
  const px = new Uint8Array(w * h * 4);
  const set = (x, y, c) => { if (x < w && y < h) px.set([c >> 16 & 255, c >> 8 & 255, c & 255, 255], (y * w + x) * 4); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, PAPER.rule);
  [...chars].forEach((ch, i) => {
    const { cx, cy } = cellAt(i);
    for (let y = 0; y < CELL.gh; y++) {
      const c = y < ROWS.cap || y > ROWS.tail ? PAPER.edge : y < ROWS.x || y > ROWS.base ? PAPER.tall : PAPER.body;
      for (let x = 0; x < CELL.gw; x++) set(cx + CELL.x + x, cy + CELL.y + y, c);
    }
    for (let y = 1; y <= 5; y++) for (let x = 0; x < CELL.gw; x++) set(cx + CELL.x + x, cy + y, PAPER.edge);
    const dots = LABELS[ch] ?? '';
    [...dots].forEach((d, k) => { if (d === '1') set(cx + 3 + (k % 3), cy + 1 + Math.floor(k / 3), PAPER.label); });
  });
  return px;
}

/** A letter: how many pixels it is wide, and its ink as [x, row] with row 0 the top of the drawing area. */
const glyphOf = (cells, wide = 0) => {
  if (!cells.length) return null;
  const left = wide ? 0 : Math.min(...cells.map(([x]) => x));
  const right = Math.max(...cells.map(([x]) => x));
  return { w: wide || right - left + 1, ink: cells.map(([x, r]) => [x - left, r]) };
};

/** The letters drawn on a sheet: a Map of character to glyph. A cell with no ink on it is not in it. */
export function readSheet(px, w, chars) {
  const out = new Map();
  [...chars].forEach((ch, i) => {
    const { cx, cy } = cellAt(i);
    const cells = [];
    for (let r = 0; r < CELL.gh; r++) for (let x = 0; x < CELL.gw; x++) {
      const o = ((cy + CELL.y + r) * w + cx + CELL.x + x) * 4;
      if (px[o + 3] === 255 && !GUIDE.has(px[o] << 16 | px[o + 1] << 8 | px[o + 2])) cells.push([x, r]);
    }
    const g = glyphOf(cells);
    if (g) out.set(ch, g);
  });
  return out;
}

/** The digits on font.digits: twelve 6x8 cells of 0123456789:. with each 5x7 at the left of its cell. All one width, so a clock never shifts. */
export function readDigits(px, w) {
  const out = new Map();
  [...'0123456789:.'].forEach((ch, i) => {
    const cells = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) if (px[(y * w + i * 6 + x) * 4 + 3] === 255) cells.push([x, y + ROWS.cap]);
    const g = glyphOf(cells, i < 10 ? 5 : 0);
    if (g) out.set(ch, g);
  });
  return out;
}

/** The slots a font is made of, in the order they are read. */
export const FONT_SLOTS = ['font.digits', 'font.upper', 'font.lower', 'font.marks'];
/** What has to be there before the app wears it: with a letter missing, a word would be in two fonts. */
export const NEEDED = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:.,!?\'-+/()&'];

/** Every letter drawn so far, from the files in `dir`, and what the app still waits for. */
export async function loadFont(dir = '.') {
  const glyphs = new Map();
  for (const id of FONT_SLOTS) {
    const file = join(dir, 'art', `${id}@1x.png`);
    const slotFile = join(dir, 'slots', `${id}.json`);
    if (!existsSync(file) || !existsSync(slotFile)) continue;
    const P = await parsePNG(new Uint8Array(readFileSync(file)));
    if (!P.px) continue;
    const slot = JSON.parse(readFileSync(slotFile, 'utf8'));
    const got = id === 'font.digits' ? readDigits(P.px, P.meta.w) : readSheet(P.px, P.meta.w, slot.chars ?? '');
    for (const [ch, g] of got) glyphs.set(ch, g);
  }
  return { glyphs, missing: NEEDED.filter((c) => !glyphs.has(c)) };
}

// ---------------------------------------------------------------- the font file

/** The ink's outline: closed paths round every group of pixels, clockwise, holes the other way, straight runs joined. */
export function outline(ink) {
  const has = new Set(ink.map(([x, r]) => `${x},${r}`));
  const from = new Map();
  const edge = (a, b) => { const k = a.join(); from.set(k, [...(from.get(k) ?? []), b]); };
  for (const [x, r] of ink) {
    const top = ROWS.base + 1 - r, bot = top - 1;
    if (!has.has(`${x},${r - 1}`)) edge([x, top], [x + 1, top]);
    if (!has.has(`${x + 1},${r}`)) edge([x + 1, top], [x + 1, bot]);
    if (!has.has(`${x},${r + 1}`)) edge([x + 1, bot], [x, bot]);
    if (!has.has(`${x - 1},${r}`)) edge([x, bot], [x, top]);
  }
  const paths = [];
  while (from.size) {
    const start = from.keys().next().value;
    let at = start.split(',').map(Number), dir = null;
    const path = [];
    do {
      const k = at.join(), outs = from.get(k);
      // Two pixels touching at a corner: turn right, so each keeps an outline of its own.
      let i = 0;
      if (outs.length > 1 && dir) i = Math.max(0, outs.findIndex(([x, y]) => (x - at[0]) === dir[1] && (y - at[1]) === -dir[0]));
      const [to] = outs.splice(i, 1);
      if (!outs.length) from.delete(k);
      const d = [to[0] - at[0], to[1] - at[1]];
      if (!dir || d[0] !== dir[0] || d[1] !== dir[1]) path.push(at);
      dir = d;
      at = to;
    } while (at.join() !== start);
    // The first point may sit in the middle of a straight run.
    const [a, b, z] = [path[0], path[1], path[path.length - 1]];
    if ((a[0] === b[0] && a[0] === z[0]) || (a[1] === b[1] && a[1] === z[1])) path.shift();
    paths.push(path);
  }
  return paths;
}

class Bytes {
  constructor() { this.b = []; }
  u8(...v) { for (const x of v) this.b.push(x & 255); return this; }
  u16(...v) { for (const x of v) this.b.push(x >> 8 & 255, x & 255); return this; }
  u32(...v) { for (const x of v) this.b.push(x >>> 24 & 255, x >>> 16 & 255, x >>> 8 & 255, x & 255); return this; }
  pad(n) { while (this.b.length % n) this.b.push(0); return this; }
}

/** Straight quotes serve for curly ones, and a hyphen for the dashes, so no text falls out of the font for them. */
const ALSO = { "'": [0x2018, 0x2019], '"': [0x201c, 0x201d], '-': [0x2010, 0x2011, 0x2013], ' ': [0xa0, 0x202f] };

/**
 * The letters as a TrueType file (Uint8Array). A letter is as wide as it is drawn, with one pixel
 * after it; a space is 3 pixels and one.
 */
export function buildFont(glyphs, name = 'Mayorly') {
  const list = [{ ch: null, w: 5, paths: [] }, { ch: ' ', w: 3, paths: [] }];
  for (const [ch, g] of [...glyphs].sort((a, b) => a[0].codePointAt(0) - b[0].codePointAt(0))) list.push({ ch, w: g.w, paths: outline(g.ink) });
  const ASC = (ROWS.base + 1) * U, DESC = (CELL.gh - ROWS.base - 1) * U;

  const glyf = new Bytes(), loca = [];
  let maxPoints = 0, maxPaths = 0, box = [0, 0, 0, 0];
  const metrics = [];
  for (const g of list) {
    loca.push(glyf.b.length);
    const pts = g.paths.flat().map(([x, y]) => [x * U, y * U]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const bb = pts.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0];
    metrics.push([(g.w + 1) * U, bb[0]]);
    if (!pts.length) continue;
    maxPoints = Math.max(maxPoints, pts.length);
    maxPaths = Math.max(maxPaths, g.paths.length);
    box = [Math.min(box[0], bb[0]), Math.min(box[1], bb[1]), Math.max(box[2], bb[2]), Math.max(box[3], bb[3])];
    glyf.u16(g.paths.length, ...bb);
    let end = -1;
    for (const p of g.paths) glyf.u16(end += p.length);
    glyf.u16(0);
    for (const _ of pts) glyf.u8(1);
    for (const axis of [0, 1]) { let was = 0; for (const p of pts) { glyf.u16(p[axis] - was); was = p[axis]; } }
    glyf.pad(4);
  }
  loca.push(glyf.b.length);

  const map = new Map();
  list.forEach((g, i) => { if (g.ch) for (const c of [g.ch.codePointAt(0), ...(ALSO[g.ch] ?? [])]) map.set(c, i); });
  const codes = [...map.keys()].sort((a, b) => a - b);
  const segs = codes.map((c) => [c, c, (map.get(c) - c) & 0xffff]);
  segs.push([0xffff, 0xffff, 1]);
  const pow = 2 ** Math.floor(Math.log2(segs.length));
  const cmap = new Bytes().u16(0, 1, 3, 1).u32(12)
    .u16(4, 16 + segs.length * 8, 0, segs.length * 2, pow * 2, Math.log2(pow), (segs.length - pow) * 2)
    .u16(...segs.map((s) => s[1])).u16(0).u16(...segs.map((s) => s[0])).u16(...segs.map((s) => s[2])).u16(...segs.map(() => 0));

  const names = [[1, name], [2, 'Regular'], [3, `${name} drawn by hand`], [4, name], [5, 'Version 1.0'], [6, name.replace(/\W/g, '')]];
  const strings = new Bytes(), records = new Bytes();
  for (const [id, s] of names) {
    records.u16(3, 1, 0x409, id, s.length * 2, strings.b.length);
    for (const c of s) strings.u16(c.charCodeAt(0));
  }

  const avg = Math.round(metrics.reduce((n, m) => n + m[0], 0) / metrics.length);
  const tables = {
    'OS/2': new Bytes().u16(4, avg, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0).u8(0, 0, 0, 0, 0, 0, 0, 0, 0, 0).u32(1, 0, 0, 0)
      .u8(...[...'MAYO'].map((c) => c.charCodeAt(0))).u16(0x40, codes[0], Math.min(0xffff, codes[codes.length - 1]), ASC, -DESC, 0, ASC, DESC).u32(1, 0).u16(5 * U, 7 * U, 0, 32, 1),
    cmap,
    glyf,
    head: new Bytes().u32(0x10000, 0x10000, 0, 0x5f0f3cf5).u16(0b1011, EM * U).u32(0, 0, 0, 0).u16(...box, 0, EM, 2, 1, 0),
    hhea: new Bytes().u32(0x10000).u16(ASC, -DESC, 0, Math.max(...metrics.map((m) => m[0])), 0, 0, box[2], 1, 0, 0, 0, 0, 0, 0, 0, metrics.length),
    hmtx: new Bytes().u16(...metrics.flat()),
    loca: new Bytes().u32(...loca),
    maxp: new Bytes().u32(0x10000).u16(list.length, maxPoints, maxPaths, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0),
    name: new Bytes().u16(0, names.length, 6 + records.b.length).u8(...records.b, ...strings.b),
    post: new Bytes().u32(0x30000, 0).u16(-U, U / 2).u32(0, 0, 0, 0, 0),
  };

  const tags = Object.keys(tables).sort();
  const p2 = 2 ** Math.floor(Math.log2(tags.length));
  const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + ((b[i] << 24 | (b[i + 1] ?? 0) << 16 | (b[i + 2] ?? 0) << 8 | (b[i + 3] ?? 0)) >>> 0)) >>> 0; return s; };
  const out = new Bytes().u32(0x10000).u16(tags.length, p2 * 16, Math.log2(p2), tags.length * 16 - p2 * 16);
  let at = 12 + tags.length * 16;
  for (const t of tags) {
    const { b } = tables[t];
    out.u8(...[...t].map((c) => c.charCodeAt(0))).u32(sum(b), at, b.length);
    at += Math.ceil(b.length / 4) * 4;
  }
  let head = 0;
  for (const t of tags) {
    if (t === 'head') head = out.b.length;
    for (const x of tables[t].b) out.b.push(x);
    out.pad(4);
  }
  const file = Uint8Array.from(out.b);
  new DataView(file.buffer).setUint32(head + 8, (0xb1b0afba - sum(file)) >>> 0);
  return file;
}
