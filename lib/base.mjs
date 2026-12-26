/**
 * A slot's base: the drawing a new canvas starts from instead of being empty. A slot names it with
 * `"base": { "from": "<slot id>", "at": [x, y] }`: every pet state starts from icon.tomato at (4,4),
 * where the pet classes put the tomato, in every frame of a strip. The base is the founder's own
 * pixels copied in at whole pixels, never drawn, scaled or recoloured here.
 *
 * - From a strip, frame by frame: a four frame loop based on two frames gets them 1, 2, 1, 2.
 * - `"flip": true` turns each frame round left to right, in its order: running left starts as running
 *   right seen in a mirror, with the light still to be put back on the upper left.
 * - A list of bases is tried in order, and the first one that is drawn is placed.
 * - `"guide": "letters"` is the ruled page of a letter sheet (lib/font.mjs), which is no drawing.
 *
 * A canvas that is still exactly its base passes every check but has nothing new on it, so it counts
 * as not started (`isBaseOnly`): the queue, the desk, `tf watch`, the pre-commit hook and the app's
 * copier all treat it like an empty scaffold, never as a finished drawing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canvasOf, parsePNG } from './validate.mjs';
import { blankIndexed, encodeIndexedPNG, encodePNG } from './png.mjs';
import { guidePixels } from './font.mjs';

const json = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
/** The bases a slot names, in the order they are tried. */
export const basesOf = (slot) => (slot.base ? [slot.base].flat() : []);

/** One base placed on the slot's canvas: { w, h, px, from }, or null when it is not drawn. */
async function place(b, slot, cls, dir) {
  const { w, h } = canvasOf(cls);
  if (b.guide) return { w, h, px: guidePixels(slot.chars ?? '', w, h), from: null };
  const file = join(dir, 'art', `${b.from}@1x.png`);
  if (!b.from || !existsSync(file)) return null;
  const P = await parsePNG(new Uint8Array(readFileSync(file)));
  if (!P.px) return null;
  const src = json(join(dir, 'slots', `${b.from}.json`));
  const srcClass = src && json(join(dir, 'classes.json'))?.classes[src.class];
  const srcFrames = srcClass?.strip ? srcClass.frames : 1;
  const sh = P.meta.h / srcFrames;
  const frames = cls.strip ? cls.frames : 1;
  const fh = h / frames;
  const [ax, ay] = b.at ?? [0, 0];
  const px = new Uint8Array(w * h * 4);
  for (let f = 0; f < frames; f++) {
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < P.meta.w; x++) {
        const s = (((f % srcFrames) * sh + y) * P.meta.w + x) * 4;
        const tx = b.flip ? w - 1 - ax - x : ax + x, ty = ay + y;
        if (P.px[s + 3] === 0 || tx < 0 || ty < 0 || tx >= w || ty >= fh) continue;
        px.set(P.px.subarray(s, s + 4), ((f * fh + ty) * w + tx) * 4);
      }
    }
  }
  return { w, h, px, from: b.from };
}

/** Whether a slot has a drawing of its own to start another from: not only a canvas with its base on it. */
async function drawn(id, dir) {
  const slot = json(join(dir, 'slots', `${id}.json`));
  const file = join(dir, 'art', `${id}@1x.png`);
  if (!slot || !existsSync(file)) return false;
  const cls = json(join(dir, 'classes.json'))?.classes[slot.class];
  return !cls || !slot.base || !(await isBaseOnly(new Uint8Array(readFileSync(file)), slot, cls, dir));
}

/** The canvas's pixels with the base placed (RGBA, row by row), or null: no base, or none of them is drawn. */
export async function basePixels(slot, cls, dir = '.') {
  const bases = basesOf(slot);
  for (const b of bases) {
    if (b.from && bases.length > 1 && !(await drawn(b.from, dir))) continue;
    const at = await place(b, slot, cls, dir);
    if (at) return at;
  }
  return null;
}

/**
 * A new canvas for the slot: indexed with the master palette built in, as a scaffold always is, and
 * the base placed when it has one (any colour of the base's not on the palette is added after it).
 */
export async function newCanvas(slot, cls, palette, dir = '.') {
  const { w, h } = canvasOf(cls);
  const base = await basePixels(slot, cls, dir);
  if (!base) return blankIndexed(w, h, palette);
  const pal = [...palette];
  const at = new Map(pal.map((c, i) => [c, i + 1]));
  for (let i = 0; i < base.px.length; i += 4) {
    const a = base.px[i + 3];
    // A half-transparent pixel cannot be indexed with one transparent swatch: keep every pixel exact, in RGBA.
    if (a !== 0 && a !== 255) return encodePNG(w, h, (x, y) => [...base.px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]);
    const c = (base.px[i] << 16) | (base.px[i + 1] << 8) | base.px[i + 2];
    if (a && !at.has(c)) { pal.push(c); at.set(c, pal.length); }
  }
  if (pal.length > 255) return encodePNG(w, h, (x, y) => [...base.px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]);
  return encodeIndexedPNG(w, h, pal, (x, y) => {
    const o = (y * w + x) * 4;
    return base.px[o + 3] ? at.get((base.px[o] << 16) | (base.px[o + 1] << 8) | base.px[o + 2]) : 0;
  });
}

/** The same picture from byte `a` to byte `z`: a transparent pixel is one whatever colour it carries. */
const same = (p, q, a, z) => {
  for (let i = a; i < z; i += 4) {
    if (p[i + 3] !== q[i + 3]) return false;
    if (p[i + 3] && (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2])) return false;
  }
  return true;
};

/** Which frames are still exactly a base, the one most of them are: [] once every frame is drawn on. */
export async function baseFrames(bytes, slot, cls, dir = '.') {
  const P = await parsePNG(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  let most = [];
  if (!P.px) return most;
  const frames = cls.strip ? cls.frames : 1;
  for (const b of basesOf(slot)) {
    const at = await place(b, slot, cls, dir);
    if (!at || P.meta.w !== at.w || P.meta.h !== at.h) continue;
    const size = at.px.length / frames;
    const still = [...Array(frames).keys()].filter((f) => same(P.px, at.px, f * size, (f + 1) * size));
    if (still.length > most.length) most = still;
  }
  return most;
}

/** True when these PNG bytes are still exactly one of the slot's bases: placed, and nothing drawn yet. */
export async function isBaseOnly(bytes, slot, cls, dir = '.') {
  if (!slot.base) return false;
  return (await baseFrames(bytes, slot, cls, dir)).length === (cls.strip ? cls.frames : 1);
}
