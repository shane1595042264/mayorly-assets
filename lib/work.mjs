// Common file handling for app animations and the avatar.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unwatchFile, utimesSync, watch, watchFile, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { readAse, setTimes } from './ase.mjs';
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

/** Where the desk notes what it knows of a drawing's files (lib/settle.mjs says what). */
export const stamp = id => join(framesDir(id), 'source.json');
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function remembered(id) {
  try { return JSON.parse(readFileSync(stamp(id), 'utf8')) ?? {}; } catch { return {}; }
}
export function remember(id, what) {
  const text = JSON.stringify(what);
  if (text === JSON.stringify(remembered(id))) return;
  mkdirSync(framesDir(id), { recursive: true });
  put(stamp(id), text);
}

const turns = new Map();
/** One thing at a time with the files of a drawing: a press waits for the save that is being taken in, and for the press before it. */
export function inTurn(id, work) {
  const before = turns.get(id);
  const now = before ? before.then(work) : (async () => work())();
  const over = now.then(() => {}, () => {}).then(() => { if (turns.get(id) === over) turns.delete(id); });
  turns.set(id, over);
  return now;
}

/** The copies of a drawing's files that gave way, the newest first. */
export const KEPT = /^replaced-[\w.-]+\.(aseprite|png)$/;
export function keptCopies(id) {
  if (!existsSync(framesDir(id))) return [];
  return readdirSync(framesDir(id)).filter(f => KEPT.test(f)).sort().reverse()
    .map(name => ({ name, at: Math.round(time(join(framesDir(id), name))) }));
}
/** The name of a copy with exactly these bytes, or null. */
const twin = (id, bytes, ext, but) => keptCopies(id).find(({ name }) => name !== but && extname(name) === ext && readFileSync(join(framesDir(id), name)).equals(bytes))?.name ?? null;

/** A free name in the drawing's own folder for a file that gives way, with its day and time in it. */
function keptName(id, ext) {
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  for (let n = 1; ; n++) {
    const name = join(framesDir(id), `replaced-${day}${n > 1 ? `-${n}` : ''}${ext}`);
    if (!existsSync(name)) return name;
  }
}

/**
 * Put `bytes` in the place of one of a drawing's files and keep what was there as a dated copy, whose
 * name comes back. The copy is the old file itself under another name, not a second reading of it: a
 * program that is saving into it at this very moment saves into the copy. `seen` is what the new bytes
 * were made of; a file that holds something else by now is left alone. `at` is the time it gets.
 * Without `keep` the copy goes again, unless something was saved into it meanwhile.
 */
export function giveWay(id, file, seen, bytes, { at, keep = true } = {}) {
  mkdirSync(framesDir(id), { recursive: true });
  const ext = extname(file), tmp = `${file}.${process.pid}.tmp`, kept = keptName(id, ext);
  writeFileSync(tmp, bytes);
  if (at) utimesSync(tmp, at, at);
  try { linkSync(file, kept); } catch { copyFileSync(file, kept); }
  if (!readFileSync(kept).equals(seen)) {
    rmSync(kept);
    rmSync(tmp);
    throw new Error('The file was saved just now. Press again.');
  }
  renameSync(tmp, file);
  if (!readFileSync(kept).equals(seen)) return basename(kept);
  const already = keep && twin(id, seen, ext, basename(kept));
  if (keep && !already) return basename(kept);
  rmSync(kept);
  return already || null;
}

/** A dated copy of something that is in no file as it is: the numbered frames as one strip. */
export function keepBytes(id, bytes, ext) {
  const already = twin(id, Buffer.from(bytes), ext);
  if (already) return already;
  const kept = keptName(id, ext);
  put(kept, bytes);
  return basename(kept);
}

/** How long each frame stays, in the slot or the ticket, else by the speed of its class. */
export const timesOf = (slot, cls) => slot.ms ?? Array(cls.frames).fill(Math.round(1000 / (cls.fps ?? 4)));

/**
 * The frame times of a drawing's file as they should be, and nothing else: the same pixels, layers and
 * day of saving, so whichever of the file and the picture was saved last still was. The picture in art/
 * is no part of this. The file as it was stays beside it.
 */
export function putTimes(slot, cls) {
  const { id } = slot, file = aseFile(id);
  const at = statSync(file).mtimeMs, old = readWork(id, cls), ms = timesOf(slot, cls);
  const bytes = setTimes(old.bytes, ms);
  const last = remembered(id), kept = giveWay(id, file, old.bytes, bytes, { at: at / 1000 });
  // A file nobody has saved since the desk made it is still that.
  if (last.made === at && (!last.hash || last.hash === digest(old.bytes)))
    remember(id, { ...last, made: time(file), ...(last.hash ? { hash: digest(bytes), ms } : {}) });
  return { kept: join(framesDir(id), kept), ms: readWork(id, cls).ms };
}

/** A drawing's file: its picture, whatever frame is too many, its times and the desk's mark. */
export function readWork(id, cls, { bytes = readFileSync(aseFile(id)), guides } = {}) {
  const doc = readAse(bytes, { guides });
  if (doc.w !== cls.w || doc.h !== cls.h) {
    const e = new Error(`The canvas is ${doc.w}x${doc.h}. Restore it to ${cls.w}x${cls.h} and save again. The PNG is unchanged.`);
    // Only the artist can put that right, in the file itself: whoever opens the slot still gets it.
    throw Object.assign(e, { open: aseFile(id) });
  }
  const extra = Array.from({ length: doc.frames - cls.frames }, (_, i) => `Frame ${cls.frames + i + 1}`);
  // Missing frames stay blank. The usual strip check will point them out.
  const px = new Uint8Array(cls.w * cls.h * cls.frames * 4);
  px.set(doc.px.subarray(0, px.length));
  return { bytes, px, extra, ms: doc.ms.slice(0, cls.frames), mark: doc.mark };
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
      // Somebody is in the middle of saving: that is no failed try.
      if (error.soon) timer = setTimeout(() => run(tries), error.soon);
      else if (tries > 1) timer = setTimeout(() => run(tries - 1), 400);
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
