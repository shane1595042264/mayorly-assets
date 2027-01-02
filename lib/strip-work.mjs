// The Aseprite document, the published strip and an old numbered sequence can
// all be saved while the desk is away. Choose once, before writing any of them.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAse } from './ase.mjs';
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

// A matching mtime alone is not proof on filesystems with coarse clocks.
function needsTimelineUpdate(id, saved, bytes, settings) {
  let last;
  try { last = JSON.parse(readFileSync(stamp(id), 'utf8')); }
  catch { return false; }
  return last?.made === saved && Array.isArray(last.ms) && last.hash === digest(bytes) &&
    (last.tag !== settings.tag || last.ms.join() !== settings.ms.join());
}

const stat = file => statSync(file, { throwIfNoEntry: false });
async function reconcile(slot, cls, opening) {
  const { id } = slot;
  const file = aseFile(id), png = strip(id);
  const frames = Array.from({ length: cls.frames }, (_, f) => frameFile(id, f));
  const before = new Map([file, png, ...frames].map(path => [path, stat(path)]));
  const modified = path => before.get(path)?.mtimeMs ?? -Infinity;
  const saved = modified(file), prior = modified(png);
  const numbered = Math.max(...frames.map(modified));
  const haveFrames = Number.isFinite(numbered);
  const old = before.get(file) && readWork(id, cls, { guides: false });
  const result = { file, created: !old, extra: old?.extra ?? [] };
  if (!opening && !old && !haveFrames) return result;

  const current = before.get(png) && readFileSync(png);
  const original = current && await readStrip(current, cls);
  let px = original;
  if (old && saved >= Math.max(prior, numbered)) {
    px = old.px;
  } else if (haveFrames && numbered >= prior) {
    // The old sequence is one save, just as in syncFrames. Never split back
    // into those PNGs, even if a file is absent or the strip is newer.
    px = await readFrames(frames, cls, original ?? old?.px ?? new Uint8Array(cls.w * cls.h * cls.frames * 4));
  } else if (!old && !haveFrames) {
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
    if (!old || incoming || needsTimelineUpdate(id, saved, old.bytes, settings)) {
      document = writeAse({ id, w: cls.w, h: cls.h, px, palette: palette(), ...settings });
    }
  }

  // Check every input, including missing files, after the last async operation.
  for (const [path, was] of before) {
    const now = stat(path);
    if (was?.mtimeMs !== now?.mtimeMs || was?.ctimeMs !== now?.ctimeMs || was?.ino !== now?.ino)
      throw new Error('The drawing changed while reading it. Try again.');
  }
  if (canvas) {
    put(png, canvas);
    result.joined = true;
  }
  if (document) {
    mkdirSync(framesDir(id), { recursive: true });
    if (incoming) writeFileSync(join(framesDir(id), `replaced-${Date.now()}.aseprite`), old.bytes, { flag: 'wx' });
    put(file, document);
    put(stamp(id), JSON.stringify({ made: time(file), hash: digest(document), ...settings }));
    result.extra = [];
  }
  return result;
}

// Only an explicit open can write to work/. Startup, saves and Mark done just export.
export const prepareStrip = (slot, cls) => reconcile(slot, cls, true);
export const saveStrip = (slot, cls) => reconcile(slot, cls, false);
export const watchFrames = (slot, cls, options) => watchWork(slot, cls, saveStrip, options);
export const watchStrips = options => watchFolders((slot, cls) => !slot.section && isFramed(cls), saveStrip, options);
