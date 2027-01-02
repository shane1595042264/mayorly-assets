/**
 * The PNG strip in art/ is shared by the desk, validator and app. Older Aseprite
 * tabs can still save a numbered PNG sequence. New documents use strip-work.mjs.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canvasOf, loadPalette, parsePNG } from './validate.mjs';
import { encodeIndexedPNG, encodePNG } from './png.mjs';

/** A class drawn one frame at a time: a strip of more than one frame. */
export const isFramed = (cls) => !!cls?.strip && cls.frames > 1;
export const FRAME_NAME = /^frame-(\d+)\.png$/;
export const framesDir = (id, dir = '.') => join(dir, 'work', id);
export const frameFile = (id, f, dir = '.') => join(framesDir(id, dir), `frame-${f + 1}.png`);
const stripFile = (id, dir) => join(dir, 'art', `${id}@1x.png`);
const sizes = (cls) => { const { w, h } = canvasOf(cls); return { w, h, fh: h / cls.frames }; };
const master = (dir) => [...loadPalette(readFileSync(join(dir, 'palette', 'resurrect-64.hex'), 'utf8'))];

/** One palette for the whole animation. Reserve zero for clear pixels. */
export function indexPixels(px, palette) {
  const pal = [...palette];
  const at = new Map(pal.map((c, i) => [c, i + 1]));
  const indices = new Uint8Array(px.length / 4);
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    if (px[i + 3] !== 255) return null;
    const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    if (!at.has(c)) {
      if (pal.length >= 255) return null;
      at.set(c, pal.push(c));
    }
    indices[i / 4] = at.get(c);
  }
  return { pal, indices };
}

export async function encodePixels(w, h, px, palette) {
  const indexed = indexPixels(px, palette);
  if (indexed) return encodeIndexedPNG(w, h, indexed.pal, (x, y) => indexed.indices[y * w + x]);
  return encodePNG(w, h, (x, y) => [...px.subarray((y * w + x) * 4, (y * w + x + 1) * 4)]);
}

async function pixelsOf(file, w, h) {
  const P = await parsePNG(new Uint8Array(readFileSync(file)));
  if (P.error || !P.px) throw new Error(`${file}: ${P.error ?? P.noPixels ?? 'no pixels'}`);
  if (P.meta.w !== w || P.meta.h !== h) throw new Error(`${file} is ${P.meta.w}x${P.meta.h}, not ${w}x${h}: keep the canvas size`);
  return P.px;
}

/** The same picture: every pixel equal, a transparent one whatever colour it carries. */
export function samePixels(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== b[i + 3]) return false;
    if (a[i + 3] && (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2])) return false;
  }
  return true;
}

/** Frame files beyond the class's frames (a frame added in Aseprite): never stacked, so the desk says so. */
export function extraFrames(id, cls, dir = '.') {
  const d = framesDir(id, dir);
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => Number(FRAME_NAME.exec(f)?.[1]) > cls.frames).sort();
}

/** Read a numbered sequence without creating or replacing files. Missing frames
 * keep their place and the pixels already in the strip. */
export async function readFrames(files, cls, fallback) {
  const px = fallback.slice();
  for (const [f, file] of files.entries()) {
    if (existsSync(file)) px.set(await pixelsOf(file, cls.w, cls.h), f * cls.w * cls.h * 4);
  }
  return px;
}

/** The frames stacked into the strip, when they make a different picture from the one there. True when it wrote. */
export async function joinFrames(id, cls, dir = '.') {
  const { w, h, fh } = sizes(cls);
  const px = new Uint8Array(w * h * 4);
  for (let f = 0; f < cls.frames; f++) px.set(await pixelsOf(frameFile(id, f, dir), w, fh), f * fh * w * 4);
  const strip = stripFile(id, dir);
  const now = existsSync(strip) ? await pixelsOf(strip, w, h).catch(() => null) : null;
  if (samePixels(now, px)) return false;
  writeFileSync(strip, await encodePixels(w, h, px, master(dir)));
  return true;
}

/**
 * The frames and the strip in step, before drawing. Frames that are missing are made from the strip;
 * where the two differ, the one saved last wins. `split: false` only ever stacks (a desk starting up
 * while Aseprite may have the frames open). Returns what it did: made, joined, split or same.
 */
export async function syncFrames(id, cls, { dir = '.', split = true } = {}) {
  const { w, h, fh } = sizes(cls);
  const strip = stripFile(id, dir);
  if (!existsSync(strip)) throw new Error(`${strip} does not exist yet: make the canvas first`);
  const spx = await pixelsOf(strip, w, h);
  const slice = (f) => spx.subarray(f * fh * w * 4, (f + 1) * fh * w * 4);
  const pal = master(dir);
  const writeFrame = async (f, px) => writeFileSync(frameFile(id, f, dir), await encodePixels(w, fh, px, pal));
  if (split) mkdirSync(framesDir(id, dir), { recursive: true });

  const all = [...Array(cls.frames).keys()];
  const have = all.filter((f) => existsSync(frameFile(id, f, dir)));
  const missing = all.filter((f) => !have.includes(f));
  const newest = Math.max(0, ...have.map((f) => statSync(frameFile(id, f, dir)).mtimeMs));
  if (!have.length && !split) return 'same';
  const fpx = await readFrames(all.map(f => frameFile(id, f, dir)), cls, spx).catch(() => null);
  if (split) for (const f of missing) await writeFrame(f, slice(f));
  if (fpx && samePixels(fpx, spx)) return split && missing.length ? 'made' : 'same';
  if (fpx && newest >= statSync(strip).mtimeMs) {
    writeFileSync(strip, await encodePixels(w, h, fpx, pal));
    return 'joined';
  }
  if (!split) return 'same';
  // The strip is newer (or a frame cannot be read): split it again, keeping the frames it replaces.
  const keep = join(framesDir(id, dir), `replaced-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(keep, { recursive: true });
  for (const f of have) copyFileSync(frameFile(id, f, dir), join(keep, `frame-${f + 1}.png`));
  for (const f of all) await writeFrame(f, slice(f));
  return 'split';
}
