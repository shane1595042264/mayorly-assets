// Common file handling for app animations and the avatar.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unwatchFile, watch, watchFile, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readAse } from './ase.mjs';
import { FRAME_NAME, frameFile, framesDir } from './frames.mjs';
import { findSlot } from './tickets.mjs';
import { loadPalette, parsePNG } from './validate.mjs';

export const aseFile = id => `work/${id}/${id}.aseprite`;
export const strip = id => `art/${id}@1x.png`;
export const palette = () => [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
export const time = file => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;

export function put(file, bytes) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
}

export function readWork(id, cls, options) {
  const bytes = readFileSync(aseFile(id));
  const doc = readAse(bytes, options);
  if (doc.w !== cls.w || doc.h !== cls.h) {
    const e = new Error(`The canvas is ${doc.w}x${doc.h}. Restore it to ${cls.w}x${cls.h} and save again. The PNG is unchanged.`);
    // Only the artist can put that right, in the file itself: whoever opens the slot still gets it.
    throw Object.assign(e, { open: aseFile(id) });
  }
  const extra = Array.from({ length: doc.frames - cls.frames }, (_, i) => `Frame ${cls.frames + i + 1}`);
  // Missing frames stay blank. The usual strip check will point them out.
  const px = new Uint8Array(cls.w * cls.h * cls.frames * 4);
  px.set(doc.px.subarray(0, px.length));
  return { bytes, px, extra, ms: doc.ms.slice(0, cls.frames) };
}

export async function readStrip(bytes, cls) {
  const { px, meta } = await parsePNG(bytes);
  if (!px || meta.w !== cls.w || meta.h !== cls.h * cls.frames) {
    throw new Error(`The PNG needs to be a readable ${cls.w}x${cls.h * cls.frames} strip.`);
  }
  return px;
}

// Watch the directory so an atomic rename keeps working. If the computer runs out of
// native watches, poll the relevant files instead. A flooded Mac may drop a notice and say nothing of it,
// so every few seconds the files are compared with what was last heard of them.
export function observe(dir, files, changed, listen = watch) {
  let watcher, looking;
  const polls = new Map();
  const at = file => { const s = statSync(file, { throwIfNoEntry: false }); return s ? `${s.mtimeMs} ${s.size} ${s.ino}` : ''; };
  const known = new Map(files.map(file => [file, at(file)]));
  const heard = name => {
    for (const file of files) if (!name || file === dir || basename(file) === String(name)) known.set(file, at(file));
    changed(name);
  };
  const look = () => {
    for (const file of files) {
      const now = at(file);
      if (now === known.get(file)) continue;
      known.set(file, now);
      changed(file === dir ? undefined : basename(file));
    }
  };
  const fallback = () => {
    watcher?.close();
    clearInterval(looking);
    for (const file of files) {
      const poll = (now, was) => {
        if (now.nlink || was.nlink) changed(file === dir ? undefined : basename(file));
      };
      polls.set(file, poll);
      watchFile(file, { interval: 300 }, poll);
    }
    // A save may have landed before the failed watcher reported its error.
    queueMicrotask(() => changed());
  };
  looking = setInterval(look, 3000);
  looking.unref();
  try { watcher = listen(dir, (_, name) => heard(name)).on('error', fallback); }
  catch { fallback(); }
  return () => {
    watcher?.close();
    clearInterval(looking);
    for (const [file, poll] of polls) unwatchFile(file, poll);
  };
}

export function watchWork(slot, cls, save, { onSave, onError } = {}) {
  let timer;
  const run = async (tries = 3) => {
    try {
      const result = await save(slot, cls);
      onSave?.(result);
    }
    catch (error) {
      if (tries > 1) timer = setTimeout(() => run(tries - 1), 400);
      else onError?.(error);
    }
  };
  const legacy = !slot.section;
  const files = [aseFile(slot.id)];
  if (legacy) for (let f = 0; f < cls.frames; f++) files.push(frameFile(slot.id, f));
  const close = observe(framesDir(slot.id), files, name => {
    if (name && String(name) !== `${slot.id}.aseprite` && !(legacy && FRAME_NAME.test(name))) return;
    clearTimeout(timer);
    timer = setTimeout(run, 200);
  });
  // The system begins to listen a moment after it is asked to, later on a busy computer, and says
  // nothing of what was saved in between. One look afterwards: a save already taken in changes nothing.
  timer = setTimeout(run, 1000);
  return () => { clearTimeout(timer); close(); };
}

/** A slot by its id as it is on disk now, with its class; null for what is no slot. */
export function slotNow(id) {
  const found = findSlot(id);
  return found?.cls ? { slot: found.slot, cls: found.cls } : null;
}

// A named scaffold can make a new work folder while the desk or tf watch is running, for a slot that
// came with a pull a minute ago. So each folder asks for its slot as it appears (`mine` says whether it
// is this watcher's), and is listened to from that moment, even before the first file lands.
export async function watchFolders(mine, save, { onSave, onError }) {
  const watching = new Map();
  async function attach(id) {
    if (!existsSync(framesDir(id))) {
      watching.get(id)?.();
      watching.delete(id);
      return;
    }
    if (watching.has(id)) return;
    let found = null;
    try { found = slotNow(id); } catch { /* half written by a pull: the next change asks again */ }
    if (!found || !mine(found.slot, found.cls)) return;
    const { slot, cls } = found;
    try {
      watching.set(id, watchWork(slot, cls, save, {
        onSave: result => onSave(id, result),
        onError: error => onError(id, error),
      }));
      if (!slot.section || existsSync(aseFile(id))) onSave(id, await save(slot, cls));
    } catch (error) { onError(id, error); }
  }
  mkdirSync('work', { recursive: true });
  async function scan() {
    for (const id of new Set([...watching.keys(), ...readdirSync('work')])) await attach(id);
  }
  const stop = observe('work', ['work'], name => name ? attach(name) : scan());
  await scan();
  // A folder made in the moment before the system listens: one more look (see watchWork).
  const again = setTimeout(scan, 1000);
  return () => { clearTimeout(again); stop(); for (const close of watching.values()) close(); };
}
