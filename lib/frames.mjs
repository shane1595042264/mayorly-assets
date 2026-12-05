/**
 * A strip drawn one frame at a time. Every slot whose class is a strip of frames (`pet.anim`,
 * `icon.anim`) is drawn as one PNG per frame, `work/<id>/frame-1.png`, `frame-2.png`..., each the size
 * of one frame, so a frame's middle is its canvas's middle. Aseprite opens frame-1.png and offers to
 * load the numbered files as one animation (Agree): every frame on one timeline, onion skin (F3),
 * playback (Enter), and saving writes each frame's file back. That is how animators draw: on a canvas
 * the size of one frame, never on the stacked sheet, which is only what the game reads.
 *
 * The frames are working copies (work/ is ignored by git). The strip in art/ is the drawing: stacked
 * from the frames top to bottom on every save (`watchFrames`), so the validator, the desk, the hook
 * and the app read it as before. Pixels are moved whole, never changed.
 *
 * Before drawing, `syncFrames` puts the two in step by whichever was saved last: frames saved while
 * nothing was watching are stacked into the strip; a strip changed since (a pull, a save of the strip
 * itself) is split into the frames again, the frames it replaces kept in work/<id>/replaced-<time>/.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from 'node:fs';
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

/** RGBA pixels as an indexed PNG with this palette (and any colour beyond it after), or RGBA when that cannot hold them. */
export async function encodePixels(w, h, px, palette) {
  const rgba = () => encodePNG(w, h, (x, y) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]);
  const pal = [...palette];
  const at = new Map(pal.map((c, i) => [c, i + 1]));
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a !== 0 && a !== 255) return rgba();
    const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    if (a && !at.has(c)) { pal.push(c); at.set(c, pal.length); }
  }
  if (pal.length > 255) return rgba();
  return encodeIndexedPNG(w, h, pal, (x, y) => {
    const o = (y * w + x) * 4;
    return px[o + 3] ? at.get((px[o] << 16) | (px[o + 1] << 8) | px[o + 2]) : 0;
  });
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
  mkdirSync(framesDir(id, dir), { recursive: true });

  const all = [...Array(cls.frames).keys()];
  const have = all.filter((f) => existsSync(frameFile(id, f, dir)));
  const missing = all.filter((f) => !have.includes(f));
  const newest = Math.max(0, ...have.map((f) => statSync(frameFile(id, f, dir)).mtimeMs));
  const fpx = new Uint8Array(spx.length);
  let unreadable = false;
  for (const f of all) {
    const px = have.includes(f) ? await pixelsOf(frameFile(id, f, dir), w, fh).catch(() => { unreadable = true; return null; }) : null;
    fpx.set(px ?? slice(f), f * fh * w * 4);
  }
  for (const f of missing) await writeFrame(f, slice(f));
  if (!have.length) return 'made';
  if (!unreadable && samePixels(fpx, spx)) return missing.length ? 'made' : 'same';
  if (!unreadable && newest >= statSync(strip).mtimeMs) {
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

/**
 * Stack the frames into the strip on every save in work/<id>/: once the burst of writes is over (a
 * sequence is written one file after another), and again a moment later when a save is caught
 * halfway. Returns a function that stops watching.
 */
export function watchFrames(id, cls, { dir = '.', onJoin, onError } = {}) {
  const d = framesDir(id, dir);
  mkdirSync(d, { recursive: true });
  let timer = null;
  const run = async (tries = 3) => {
    try {
      if (await joinFrames(id, cls, dir)) onJoin?.();
    } catch (e) {
      if (tries > 1) timer = setTimeout(() => run(tries - 1), 400);
      else onError?.(e);
    }
  };
  const w = watch(d, (_, name) => {
    if (name && !FRAME_NAME.test(String(name))) return;
    clearTimeout(timer);
    timer = setTimeout(run, 250);
  });
  return () => { clearTimeout(timer); w.close(); };
}
