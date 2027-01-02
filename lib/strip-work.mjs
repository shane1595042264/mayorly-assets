// The Aseprite document, the published strip and an old numbered sequence can
// all be saved while the desk is away. Choose once, before writing any of them.
//
// The numbered frames are what a drawing was made in before it had a document. Once it has one, they
// count only when something new was saved into them (an old tab was still open). Where that differs
// from the document there are two drawings, and only the artist knows which one is meant: nothing is
// written, Mark done waits, and the desk shows both until one is picked (`pickVersion`).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readAse, writeAse } from './ase.mjs';
import { isBaseOnly, newCanvas } from './base.mjs';
import { encodePixels, frameFile, framesDir, isFramed, readFrames, samePixels } from './frames.mjs';
import { aseFile, palette, put, readStrip, readWork, strip, time, watchFolders, watchWork } from './work.mjs';

function timeline(slot, cls) {
  const ms = slot.ms ?? Array(cls.frames).fill(Math.round(1000 / cls.fps));
  const tag = slot.poses?.length ? slot.poses.map((pose, i) => `${i + 1} ${pose}`).join('   ') : slot.id;
  return { ms, tag };
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const stamp = id => join(framesDir(id), 'source.json');

function remembered(id) {
  try { return JSON.parse(readFileSync(stamp(id), 'utf8')) ?? {}; }
  catch { return {}; }
}

/** The picture of a frame as one word: a clear pixel is the same whatever colour it carries. */
function look(px) {
  const plain = Uint8Array.from(px);
  for (let i = 0; i < plain.length; i += 4) if (!plain[i + 3]) plain.fill(0, i, i + 3);
  return digest(plain);
}

const frameOf = (px, f, cls) => px.subarray(f * cls.w * cls.h * 4, (f + 1) * cls.w * cls.h * 4);
const numberedFiles = (id, cls) => Array.from({ length: cls.frames }, (_, f) => frameFile(id, f));
/** What is in the numbered files now, a word each, and null where there is none. */
const looks = (files, cls, px) => files.map((file, f) => existsSync(file) ? look(frameOf(px, f, cls)) : null);

/** How many pixels of two frames differ. */
function apart(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (!samePixels(a.subarray(i, i + 4), b.subarray(i, i + 4))) n++;
  return n;
}

/**
 * The numbered frames that hold something the document has not, and never had. Where the frames were
 * picked over a document (`gave`), Aseprite may still have that one open: a save that looks more like
 * it than like the frames is the old tab, and a question again.
 */
function astray(files, cls, numbered, doc, last) {
  let gone = null;
  try { gone = last.gave && readAse(readFileSync(join(dirname(files[0]), last.gave)), { guides: false }).px; } catch { /* tidied away by hand */ }
  return files.flatMap((file, f) => {
    if (!existsSync(file)) return [];
    const mine = frameOf(numbered, f, cls), now = frameOf(doc, f, cls);
    if (samePixels(mine, now)) return [];
    if (look(mine) !== last.frames?.[f]) return [f + 1];
    const before = gone && frameOf(gone, f, cls);
    return before?.length === now.length && apart(now, before) < apart(now, mine) ? [f + 1] : [];
  });
}

// A matching mtime alone is not proof on filesystems with coarse clocks.
function needsTimelineUpdate(last, saved, bytes, settings) {
  return last.made === saved && Array.isArray(last.ms) && last.hash === digest(bytes) &&
    (last.tag !== settings.tag || last.ms.join() !== settings.ms.join());
}

const stat = file => statSync(file, { throwIfNoEntry: false });
async function reconcile(slot, cls, opening) {
  const { id } = slot;
  const file = aseFile(id), png = strip(id);
  const frames = numberedFiles(id, cls);
  const before = new Map([file, png, ...frames].map(path => [path, stat(path)]));
  // Check every input, including missing files, after the last async operation.
  const unchanged = () => {
    for (const [path, was] of before) {
      const now = stat(path);
      if (was?.mtimeMs !== now?.mtimeMs || was?.ctimeMs !== now?.ctimeMs || was?.ino !== now?.ino)
        throw new Error('The drawing changed while reading it. Try again.');
    }
  };
  const modified = path => before.get(path)?.mtimeMs ?? -Infinity;
  const saved = modified(file), prior = modified(png);
  const numbered = Math.max(...frames.map(modified));
  const haveFrames = Number.isFinite(numbered);
  const old = before.get(file) && readWork(id, cls, { guides: false });
  const result = { file, created: !old, extra: old?.extra ?? [], ms: old?.ms };
  if (!opening && !old && !haveFrames) return result;

  const current = before.get(png) && readFileSync(png);
  const original = current && await readStrip(current, cls);
  const last = remembered(id);
  const sequence = haveFrames && await readFrames(frames, cls, old?.px ?? original ?? new Uint8Array(cls.w * cls.h * cls.frames * 4));
  if (old && haveFrames) {
    const differ = astray(frames, cls, sequence, old.px, last);
    if (differ.length) {
      unchanged();
      // `key` is what was seen: a pick made on an older look is turned away.
      return { ...result, conflict: { frames: differ, file: saved, numbered, key: `${saved}-${numbered}` } };
    }
  }
  let px = original;
  if (old) {
    if (saved >= prior) px = old.px;
  } else if (haveFrames && numbered >= prior) {
    // The old sequence is one save, just as in syncFrames. Never split back
    // into those PNGs, even if a file is absent or the strip is newer.
    px = sequence;
  } else if (!haveFrames) {
    // Only a bare scaffold can be refreshed from a better base.
    const blank = original && !original.some((v, i) => i % 4 === 3 && v);
    if (!current || (slot.base && (blank || await isBaseOnly(current, slot, cls)))) {
      px = await readStrip(await newCanvas(slot, cls, palette()), cls);
    }
  }

  const canvas = !samePixels(original, px) && await encodePixels(cls.w, cls.h * cls.frames, px, palette());
  const incoming = old && !samePixels(old.px, px);
  let document, settings;
  if (opening && Date.now() - saved >= 120_000) {
    settings = timeline(slot, cls);
    if (!old || incoming || needsTimelineUpdate(last, saved, old.bytes, settings)) {
      document = writeAse({ id, w: cls.w, h: cls.h, px, palette: palette(), ...settings });
    }
  }

  unchanged();
  if (canvas) {
    put(png, canvas);
    result.joined = true;
  }
  if (document) {
    mkdirSync(framesDir(id), { recursive: true });
    if (incoming) {
      writeFileSync(join(framesDir(id), `replaced-${Date.now()}.aseprite`), old.bytes, { flag: 'wx' });
      result.replaced = true;
    }
    put(file, document);
    // A new document knows the frames it was made of. One of them that is not in it was an older save
    // than the strip: not known, so the artist is asked about it at once.
    const known = old ? last.frames : haveFrames ? looks(frames, cls, sequence).map((l, f) => samePixels(frameOf(sequence, f, cls), frameOf(px, f, cls)) ? l : null) : [];
    put(stamp(id), JSON.stringify({ made: time(file), hash: digest(document), ...settings, frames: known, gave: old ? last.gave : undefined }));
    result.extra = [];
    result.ms = settings.ms;
  }
  return result;
}

/** Both drawings of a conflict, as strips: the document's and the numbered frames'. */
export async function versions(slot, cls) {
  const old = readWork(slot.id, cls, { guides: false });
  return { old, file: old.px, frames: await readFrames(numberedFiles(slot.id, cls), cls, old.px) };
}

/**
 * The artist's word on two drawings: `keep` is 'file' or 'frames', `key` the conflict as it was shown.
 * Neither is lost. The numbered files stay where they are and are known from now on; a document that
 * gives way is kept beside the new one.
 */
export async function pickVersion(slot, cls, keep, key) {
  const { id } = slot, file = aseFile(id);
  const files = numberedFiles(id, cls);
  const { conflict } = await saveStrip(slot, cls);
  if (!conflict) throw new Error('There is only one version now. Nothing was changed.');
  if (conflict.key !== key) throw new Error('One of the two was saved again meanwhile. Look at both once more.');
  const both = await versions(slot, cls);
  const px = both[keep];
  const canvas = await encodePixels(cls.w, cls.h * cls.frames, px, palette());
  if (`${time(file)}-${Math.max(...files.map(time))}` !== key) throw new Error('One of the two was saved again meanwhile. Look at both once more.');
  let last = remembered(id);
  if (keep === 'frames') {
    const settings = timeline(slot, cls);
    const document = writeAse({ id, w: cls.w, h: cls.h, px, palette: palette(), ...settings });
    const gave = `replaced-${Date.now()}.aseprite`;
    writeFileSync(join(framesDir(id), gave), both.old.bytes, { flag: 'wx' });
    put(file, document);
    last = { made: time(file), hash: digest(document), ...settings, gave };
  } else delete last.gave;
  put(stamp(id), JSON.stringify({ ...last, frames: looks(files, cls, both.frames) }));
  put(strip(id), canvas);
  return { file, kept: keep };
}

// Only an explicit open can write to work/. Startup, saves and Mark done just export.
export const prepareStrip = (slot, cls) => reconcile(slot, cls, true);
export const saveStrip = (slot, cls) => reconcile(slot, cls, false);
export const watchFrames = (slot, cls, options) => watchWork(slot, cls, saveStrip, options);
export const watchStrips = options => watchFolders((slot, cls) => !slot.section && isFramed(cls), saveStrip, options);
