// Only the flat PNG travels. The artist keeps the layered document on this computer.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unwatchFile, watch, watchFile, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { avatarAt, isPart } from '../desk/avatar.js';
import { LAYOUT } from '../desk/expressions.js';
import { readAse, renewAse, writeAse } from './ase.mjs';
import { isBaseOnly, newCanvas } from './base.mjs';
import { slotStates } from './deskstate.mjs';
import { encodePixels, framesDir, samePixels } from './frames.mjs';
import { loadPalette, parsePNG } from './validate.mjs';

export const aseFile = id => join(framesDir(id), `${id}.aseprite`);
const strip = id => `art/${id}@1x.png`;
const palette = () => [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
const time = file => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
const stamp = id => join(framesDir(id), 'source.json');

// Remember whether the desk itself made this version. A later PNG can be our own
// export. In that case rebuilding from it would throw away the artist's layers.
function remember(id, made) {
  writeFileSync(stamp(id), JSON.stringify({ png: time(strip(id)), made: made ? time(aseFile(id)) : null }));
}

function put(file, bytes) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
}

function readWork(id, cls) {
  const bytes = readFileSync(aseFile(id));
  const doc = readAse(bytes);
  if (doc.w !== cls.w || doc.h !== cls.h) throw new Error(`The canvas is ${doc.w}x${doc.h}. Restore it to ${cls.w}x${cls.h} and save again. The PNG is unchanged.`);
  const extra = Array.from({ length: doc.frames - cls.frames }, (_, i) => `Frame ${cls.frames + i + 1}`);
  // Missing frames stay blank. The usual strip check will point them out.
  const px = new Uint8Array(cls.w * cls.h * cls.frames * 4);
  px.set(doc.px.subarray(0, px.length));
  return { bytes, px, extra };
}

async function readStrip(bytes, cls) {
  const { px, meta } = await parsePNG(bytes);
  if (!px || meta.w !== cls.w || meta.h !== cls.h * cls.frames) {
    throw new Error(`The PNG needs to be a readable ${cls.w}x${cls.h * cls.frames} strip.`);
  }
  return px;
}

// No body is invented for the first canvas. The corners are on the locked layer,
// behind any drawings. Two ticks at either side give the level of the ground.
function ruler(slot, w, h, frame) {
  const [x, y, width, height] = slot.at;
  const tick = (a, b) => frame.set([0x7f, 0x70, 0x8a, 255], (b * w + a) * 4);
  for (const [a, dx] of [[x, 1], [x + width - 1, -1]]) {
    for (const [b, dy] of [[y, 1], [y + height - 1, -1]]) {
      tick(a, b);
      tick(a + dx, b);
      tick(a, b + dy);
    }
  }
  if (slot.id === 'vt.body' || slot.id.startsWith('vt.body.')) {
    tick(w / 2, 0);
    tick(w / 2, h - 1);
    for (const a of [0, 1, w - 2, w - 1]) tick(a, LAYOUT.ground);
  }
}

function place(dst, src, { x, y, frame, half }) {
  const n = LAYOUT.size;
  for (let j = 0; j < n; j++) {
    if (j + y < 0 || j + y >= n) continue;
    for (let i = half === 'right' ? n / 2 : 0; i < (half === 'left' ? n / 2 : n); i++) {
      if (i + x < 0 || i + x >= n) continue;
      const p = ((frame * n + j) * n + i) * 4;
      if (src[p + 3]) dst.set(src.subarray(p, p + 4), ((j + y) * n + i + x) * 4);
    }
  }
}

// Use the same pose as the page. Split the stack at the chosen piece, never
// putting its own pixels (or an example from the desk) into either guide.
export async function guides(slot, cls) {
  const size = cls.w * cls.h * 4;
  const under = new Uint8Array(size * cls.frames);
  const over = isPart(slot.id) ? new Uint8Array(under.length) : undefined;
  const slots = over && new Map((await slotStates('avatar')).map(s => [s.id, s]));
  const seen = new Map();
  for (let frame = 0; frame < cls.frames; frame++) {
    const slice = px => px.subarray(frame * size, (frame + 1) * size);
    let dst = slice(under);
    ruler(slot, cls.w, cls.h, dst);
    if (!over) continue;
    const { pieces } = avatarAt(slots, { slot: slot.id, guide: true, frame });
    for (const piece of pieces) {
      if (piece.id === slot.id) { dst = slice(over); continue; }
      if (!seen.has(piece.id)) {
        const p = await parsePNG(readFileSync(strip(piece.id)));
        seen.set(piece.id, p.meta?.w === cls.w && p.meta.h === cls.h * slots.get(piece.id).frames ? p.px : null);
      }
      const src = seen.get(piece.id);
      if (src) place(dst, src, piece);
    }
  }
  return { under, over };
}

/** Stack a save. On startup leave a newer PNG alone until the artist opens the slot. */
export async function saveAvatar(slot, cls) {
  const { id } = slot;
  const file = aseFile(id), png = strip(id);
  const saved = time(file), prior = time(png);
  const { px, extra } = readWork(id, cls);
  if (saved < prior || prior && samePixels(px, await readStrip(readFileSync(png), cls))) return { extra };
  const bytes = await encodePixels(cls.w, cls.h * cls.frames, px, palette());
  if (saved !== time(file) || prior !== time(png)) throw new Error('The drawing changed while reading it.');
  put(png, bytes);
  remember(id, false);
  return { extra, joined: true };
}

/** Start working is the only place that writes to an Aseprite file. */
export async function prepareAvatar(slot, cls) {
  const { id, ms } = slot;
  const file = aseFile(id), png = strip(id);
  mkdirSync(framesDir(id), { recursive: true });
  const saved = time(file);
  const old = saved && readWork(id, cls);
  if (saved && Date.now() - saved < 120_000) return { file, extra: old.extra };
  const prior = time(png);
  const last = existsSync(stamp(id)) && JSON.parse(readFileSync(stamp(id), 'utf8'));
  const pal = palette();
  const current = prior && readFileSync(png);
  const original = current && await readStrip(current, cls);
  const differs = old && !samePixels(old.px, original);
  const incoming = differs && prior > saved && last && last.png !== prior;
  // Keep a hand-edited file even when its flat picture still matches.
  const keep = old && !incoming && (differs || last.made !== saved || old.extra.length);
  const context = await guides(slot, cls);
  let bytes, canvas;
  if (keep) {
    bytes = renewAse(old.bytes, context);
    if (differs) canvas = await encodePixels(cls.w, cls.h * cls.frames, old.px, pal);
  } else {
    const blank = original && !original.some((v, i) => i % 4 === 3 && v);
    if (!current || (slot.base && (blank || await isBaseOnly(current, slot, cls)))) {
      canvas = await newCanvas(slot, cls, pal);
    }
    const px = canvas ? await readStrip(canvas, cls) : original;
    bytes = writeAse({ id, w: cls.w, h: cls.h, ms, palette: pal, px, ...context });
  }
  if (saved !== time(file) || prior !== time(png)) throw new Error('A save just landed. Open the slot again.');
  if (incoming) copyFileSync(file, join(framesDir(id), `replaced-${Date.now()}.aseprite`));
  if (keep && differs && prior > saved) copyFileSync(png, join(framesDir(id), `replaced-${Date.now()}.png`));
  if (canvas && (!current || !current.equals(canvas))) put(png, canvas);
  put(file, bytes);
  remember(id, !keep);
  return { file, created: !saved, extra: keep ? old.extra : [] };
}

// Watch the directory so an atomic rename keeps working. If the computer runs out of
// native watches, check the modification time of just this file or folder instead.
function observe(dir, file, changed) {
  let watcher;
  const poll = () => changed();
  const fallback = () => {
    watcher?.close();
    watchFile(file, { interval: 300 }, poll);
    // A save may have landed before the failed watcher reported its error.
    queueMicrotask(poll);
  };
  try { watcher = watch(dir, (_, name) => changed(name)).on('error', fallback); }
  catch { fallback(); }
  return () => { watcher?.close(); unwatchFile(file, poll); };
}

export function watchAvatar(slot, cls, { onSave, onError } = {}) {
  let timer;
  const run = async (tries = 3) => {
    try {
      const result = await saveAvatar(slot, cls);
      onSave?.(result);
    }
    catch (error) {
      if (tries > 1) timer = setTimeout(() => run(tries - 1), 400);
      else onError?.(error);
    }
  };
  const close = observe(framesDir(slot.id), aseFile(slot.id), name => {
    if (name && String(name) !== `${slot.id}.aseprite`) return;
    clearTimeout(timer);
    timer = setTimeout(run, 200);
  });
  return () => { clearTimeout(timer); close(); };
}

// A named scaffold can make a new work folder while the desk or tf watch is running.
// Listen to the folder from the moment it appears, even before the first file lands.
export async function watchDocuments(slots, classes, { onSave, onError }) {
  const byId = new Map(slots.map(s => [s.id, s]));
  const watching = new Map();
  async function attach(id) {
    const slot = byId.get(id);
    if (!slot) return;
    if (!existsSync(framesDir(id))) {
      watching.get(id)?.();
      watching.delete(id);
      return;
    }
    if (watching.has(id)) return;
    const cls = classes[slot.class];
    try {
      watching.set(id, watchAvatar(slot, cls, {
        onSave: result => onSave(id, result),
        onError: error => onError(id, error),
      }));
      if (existsSync(aseFile(id))) onSave(id, await saveAvatar(slot, cls));
    } catch (error) { onError(id, error); }
  }
  mkdirSync('work', { recursive: true });
  async function scan() {
    for (const id of byId.keys()) await attach(id);
  }
  const stop = observe('work', 'work', name => name ? attach(name) : scan());
  await scan();
  return () => { stop(); for (const close of watching.values()) close(); };
}
