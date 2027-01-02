// Which of a drawing's files stands. Up to three hold it: the Aseprite file in work/, the picture in
// art/, and for a drawing begun before there was one file, its numbered frames. Any of them can change
// while the desk is away: a save here, a picture drawn further on another computer, a tab that has been
// open since before.
//
// Two rules hold all of it:
// - It goes by what is in the files, never by when they were saved: a pull, a copy or a coarse clock
//   moves a time. `source.json` has what the file and the picture showed when they last were the same,
//   so whatever shows something else now has changed.
// - Nothing is written over while its pixels are in no other file of the drawing: it gets a dated copy
//   first (giveWay in lib/work.mjs). One case needs none: the next save of the very file the picture was
//   made from, which is the artist's own.
// Where two of them have something of their own, only the artist knows which one is meant: nothing is
// written, Mark done waits, and the desk shows every version until one is picked.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { isBaseOnly, newCanvas } from './base.mjs';
import { encodePixels, framesDir } from './frames.mjs';
import { parsePNG } from './validate.mjs';
import { KEPT, aseFile, digest, giveWay, inTurn, keepBytes, palette, put, readStrip, readWork, remember, remembered, strip, time } from './work.mjs';

/** A picture as one word: a clear pixel is the same whatever colour it carries. */
export function look(px) {
  const plain = Uint8Array.from(px);
  for (let i = 0; i < plain.length; i += 4) if (!plain[i + 3]) plain.fill(0, i, i + 3);
  return digest(plain);
}

/**
 * What is to become of a drawing's files:
 *   doc   { look, mark, at }      the Aseprite file, or nothing
 *   pic   { look, at, empty, alone }  the picture, or nothing; empty: blank, or only its base; alone: it
 *                                 has a frame that no numbered file has or ever had, and that goes with it
 *   old   { look, at, news, fresh }  the numbered frames as one strip, or nothing; news: those that were
 *                                 saved with something the file has not; fresh: one of them was saved
 *                                 since, undefined where nobody knows
 *   last  { look, mark }          what file and picture both showed when they last were the same
 * Answers `from` (what goes into the picture now) or `stands` (the picture is ahead of the file) or `ask`
 * (the versions to choose between), and `own`: the picture has something no other file has, and is not
 * only an earlier save of them, so it gets a copy before anything is written over it.
 */
export function judge({ doc, pic, old, last }) {
  const known = last.look !== undefined;
  if (!doc) {
    const own = !!pic && !pic.empty && !!pic.alone;
    if (!old || pic?.look === old.look) return { own };
    return !pic || pic.empty || (old.fresh ?? old.at >= pic.at) ? { from: 'frames', own } : { own };
  }
  const same = pic?.look === doc.look;
  const changed = known && doc.look !== last.look;
  // Saved out of a tab that has an earlier file open.
  const stray = changed && last.mark !== undefined && doc.mark !== last.mark;
  const own = !!pic && !pic.empty && !same && pic.look !== old?.look && (!known || stray || pic.look !== last.look);
  if (old?.news.length) return { ask: ['file', 'frames', ...(own ? ['picture'] : [])], why: 'frames', own };
  if (same) return { own };
  if (!pic || pic.empty) return { from: 'file', own };
  if (!known) return doc.at >= pic.at ? { from: 'file', own } : { stands: true, own };
  if (!changed) return { stands: true, own };
  return pic.look !== last.look || stray ? { ask: ['file', 'picture'], why: stray ? 'tab' : 'both', own } : { from: 'file', own };
}

/**
 * Whether a picture of a slot, by its bytes, is nowhere but in art/: something is drawn on it, and the
 * Aseprite file beside it shows something else or is not there. For whoever puts another one in its place.
 */
export async function onlyInArt({ slot, cls }, bytes) {
  let px;
  try { px = await readStrip(bytes, { ...cls, frames: cls.strip ? cls.frames : 1 }); } catch { return true; }
  if (!px.some((v, i) => i % 4 === 3 && v) || await isBaseOnly(bytes, slot, cls)) return false;
  if (!existsSync(aseFile(slot.id))) return true;
  try { return look(readWork(slot.id, cls, { guides: slot.section === 'avatar' }).px) !== look(px); } catch { return true; }
}

const freshMark = () => randomBytes(4).toString('hex');
const stat = file => statSync(file, { throwIfNoEntry: false });
const frameOf = (px, f, cls) => px.subarray(f * cls.w * cls.h * 4, (f + 1) * cls.w * cls.h * 4);

/**
 * The numbered frames as one strip. One that is missing leaves its place to `under`, and so does one that
 * is no frame of this drawing: it is named (`left`) and holds nothing up. Just saved, it may be half there.
 */
async function stacked(files, cls, under) {
  const px = Uint8Array.from(under), left = [], looks = [];
  for (const [f, file] of files.entries()) {
    looks.push(null);
    const at = stat(file)?.mtimeMs;
    if (at === undefined) continue;
    const { px: one, meta, error, noPixels } = await parsePNG(new Uint8Array(readFileSync(file))).catch(e => ({ error: e.message }));
    const why = !one ? `cannot be read (${error ?? noPixels ?? 'no pixels'})` : meta.w !== cls.w || meta.h !== cls.h ? `is ${meta.w}x${meta.h}, not ${cls.w}x${cls.h}` : null;
    if (why) {
      const age = Date.now() - at;
      if (Math.abs(age) < 2000) throw Object.assign(new Error(`${basename(file)} ${why}. Save it once more.`), { soon: 2100 - age });
      left.push({ name: basename(file), why });
      continue;
    }
    px.set(one, f * cls.w * cls.h * 4);
    looks[f] = look(one);
  }
  return { px, left, looks };
}

/** What the desk knows of the files. An older note says less: what it does say of one that is unchanged still counts. */
function recall(id, old, saved, original, prior) {
  const last = remembered(id);
  delete last.gave;
  if (last.look === undefined) {
    if (old && (last.hash ? last.hash === digest(old.bytes) : last.made && last.made === saved)) last.look = look(old.px);
    else if (original && last.png && last.png === prior) last.look = look(original);
  }
  delete last.png;
  return last;
}

/** All of a drawing's files, read at once: `steady` throws if one of them changed since. */
async function gather(slot, cls, kind) {
  const { id } = slot, file = aseFile(id), png = strip(id), numbered = kind.frames(slot, cls);
  const before = new Map([file, png, ...numbered].map(path => [path, stat(path)]));
  const steady = () => {
    for (const [path, was] of before) {
      const now = stat(path);
      if (was?.mtimeMs !== now?.mtimeMs || was?.ctimeMs !== now?.ctimeMs || was?.ino !== now?.ino)
        throw new Error('The drawing changed while reading it. Try again.');
    }
  };
  const at = path => before.get(path)?.mtimeMs ?? -Infinity;
  const saved = at(file), prior = at(png);
  const doc = before.get(file) ? readWork(id, cls, { guides: kind.guides }) : null;
  const current = before.get(png) ? readFileSync(png) : null;
  const original = current && await readStrip(current, cls);
  const last = recall(id, doc, saved, original, prior);
  const some = numbered.some(f => before.get(f));
  const old = some ? await stacked(numbered, cls, doc?.px ?? original ?? new Uint8Array(cls.w * cls.h * cls.frames * 4)) : null;
  const blank = original && !original.some((v, i) => i % 4 === 3 && v);
  const empty = !original || blank || await isBaseOnly(current, slot, cls);
  const px = { file: doc?.px, frames: old?.px, picture: original };
  const looks = { file: doc && look(doc.px), frames: old && look(old.px), picture: original && look(original) };
  const news = !doc || !old ? [] : old.looks.flatMap((l, f) => l && l !== last.frames?.[f] && l !== look(frameOf(doc.px, f, cls)) ? [f + 1] : []);
  const fresh = last.frames && old ? old.looks.some((l, f) => l && l !== last.frames[f]) : undefined;
  // Numbered frames need not be all of them: what the picture has where there is none came from elsewhere.
  const alone = !!original && Array.from({ length: cls.frames }, (_, f) => f).some(f => {
    const l = look(frameOf(original, f, cls));
    return l !== (old && look(frameOf(old.px, f, cls))) && l !== last.frames?.[f] && frameOf(original, f, cls).some((v, i) => i % 4 === 3 && v);
  });
  const times = { file: saved, frames: Math.max(...numbered.map(at)), picture: prior };
  const verdict = judge({
    doc: doc && { look: looks.file, mark: doc.mark, at: saved },
    pic: original && { look: looks.picture, at: prior, empty, alone },
    old: old && { look: looks.frames, at: times.frames, news, fresh }, last,
  });
  return { id, file, png, doc, old, current, last, empty, px, looks, times, saved, verdict, steady };
}

/** A question as the page shows it: every version, every frame that is not the same in all of them, and why it is asked. */
function question({ px, looks, times, verdict }, cls) {
  const { ask, why } = verdict;
  const frames = Array.from({ length: cls.frames }, (_, f) => f + 1)
    .filter(n => new Set(ask.map(which => look(frameOf(px[which], n - 1, cls)))).size > 1);
  return { why, frames, versions: ask.map(which => ({ which, at: times[which] })), key: keyOf(looks) };
}
/** What was seen: a pick made on an older look is turned away. */
const keyOf = looks => digest([looks.file, looks.frames, looks.picture].join()).slice(0, 16);

/**
 * Take in what was saved, and for an opening make the file ready to be drawn in. `kind` is what strips
 * (lib/strip-work.mjs) and the avatar (lib/avatar-work.mjs) do each in their own way.
 */
async function settle(slot, cls, opening, kind) {
  if (!opening && ![aseFile(slot.id), ...kind.frames(slot, cls)].some(existsSync)) return { file: aseFile(slot.id), created: true, extra: [] };
  const all = await gather(slot, cls, kind);
  const { id, file, png, doc, old, current, last, empty, looks, saved, verdict, steady } = all;
  const result = { file, created: !doc, extra: doc?.extra ?? [], ms: doc?.ms, ...(old?.left.length ? { left: old.left } : {}) };
  if (verdict.ask) {
    steady();
    return { ...result, conflict: question(all, cls) };
  }

  let px = verdict.from ? all.px[verdict.from] : all.px.picture;
  // As the desk made it: nobody has saved it since.
  const untouched = !!doc && last.made === saved && (!last.hash || last.hash === digest(doc.bytes)) && !doc.extra.length;
  let rebased = false;
  if (opening && !verdict.from && !old && (!doc || (kind.rebase && untouched && looks.file === looks.picture)) && (!current || (slot.base && empty))) {
    const canvas = await readStrip(await newCanvas(slot, cls, palette()), cls);
    rebased = !px || look(canvas) !== looks.picture;
    if (rebased) px = canvas;
  }
  const shown = look(px), picture = shown !== looks.picture && await encodePixels(cls.w, cls.h * cls.frames, px, palette());

  // Only an opening writes the file, and not one saved in the last two minutes: it may be open.
  let document, mark, made, own = true;
  if (opening && Date.now() - saved >= 120_000) {
    made = await kind.maker(slot, cls);
    if (!doc || shown !== looks.file) {
      mark = doc && rebased ? doc.mark : freshMark();
      document = made.write(px, mark);
    } else {
      mark = doc.mark;
      const renewed = made.renew({ doc, last, untouched, px });
      if (renewed) ({ bytes: document, own } = renewed);
    }
  }

  steady();
  const kept = [];
  if (picture) {
    if (!current) put(png, picture);
    else kept.push(giveWay(id, png, current, picture, { keep: verdict.own }));
    result.joined = true;
  }
  if (document) {
    mkdirSync(framesDir(id), { recursive: true });
    if (!doc) put(file, document);
    else {
      const away = giveWay(id, file, doc.bytes, document, { keep: !!verdict.stands });
      if (verdict.stands) result.replaced = away;
      kept.push(away);
    }
    if (own) Object.assign(last, { made: time(file), hash: digest(document), ...made.settings });
    if (!doc || verdict.stands) { result.extra = []; result.ms = made.settings.ms; }
  }
  if (kept.some(Boolean)) result.kept = kept.filter(Boolean);

  // What is known from here on.
  const inFile = document ? shown : looks.file;
  if (inFile && inFile === shown) {
    last.look = shown;
    if (document) last.mark = mark;
    else if (verdict.from === 'file' || last.mark === undefined) last.mark = doc.mark;
    // A new file knows the frames it was made of. One that is not in it was an older save than the
    // picture: not known, so the artist is asked about it at once.
    if (!doc) last.frames = old ? old.looks.map((l, f) => l && (l === last.frames?.[f] || l === look(frameOf(px, f, cls))) ? l : null) : [];
    remember(id, last);
  } else if (!inFile && old && shown === looks.frames) {
    remember(id, { ...last, look: shown, frames: old.looks });
  }
  return result;
}

/**
 * The artist's word on the versions of a question: `keep` is 'file', 'frames' or 'picture', `key` the
 * question as it was shown. A pick is for the whole drawing. None of the others is lost: `away` says
 * which copy each of them is in now.
 */
async function pick(slot, cls, keep, key, kind) {
  const all = await gather(slot, cls, kind), { verdict, looks } = all;
  if (!verdict.ask) throw new Error('There is only one version now. Nothing was changed.');
  if (keyOf(looks) !== key) throw new Error('One of them was saved again meanwhile. Look at them once more.');
  if (!verdict.ask.includes(keep)) throw new Error('That is not one of the versions.');
  return replace(slot, cls, kind, all, all.px[keep], keep === 'file' ? { document: all.doc.bytes, mark: all.doc.mark } : {}, keep);
}

/** A copy that gave way, put back as the drawing: what is there now gives way to it in the same manner. */
async function back(slot, cls, name, kind) {
  const from = KEPT.test(name) && join(framesDir(slot.id), name);
  if (!from || !existsSync(from)) throw new Error('That copy is not there any more.');
  const bytes = readFileSync(from);
  const whole = extname(name) === '.aseprite' ? readWork(slot.id, cls, { bytes, guides: kind.guides }) : null;
  const px = whole?.px ?? await readStrip(bytes, cls);
  return replace(slot, cls, kind, await gather(slot, cls, kind), px, whole ? { document: bytes, mark: whole.mark } : {}, 'copy');
}

/** `px` is the drawing from here on, in the picture and in the file. Whatever had something else has a copy. */
async function replace(slot, cls, kind, all, px, { document, mark = freshMark() }, keep) {
  const { id, file, png, doc, old, current, last, looks, steady } = all, shown = look(px), away = [];
  const made = await kind.maker(slot, cls);
  const own = !document;
  if (doc || document) document ??= made.write(px, mark);
  const picture = shown !== looks.picture && await encodePixels(cls.w, cls.h * cls.frames, px, palette());
  const frames = old && ![shown, looks.file].includes(looks.frames)
    ? await encodePixels(cls.w, cls.h * cls.frames, old.px, palette()) : null;
  const went = (which, name) => { if (name) away.push({ which, name }); };
  steady();
  mkdirSync(framesDir(id), { recursive: true });
  if (document && !doc) put(file, document);
  else if (document && !doc.bytes.equals(document)) went('file', giveWay(id, file, doc.bytes, document));
  // His old tab may save over them one day, and then this is the only place they are in.
  if (frames) went('frames', keepBytes(id, frames, '.png'));
  if (picture && !current) put(png, picture);
  else if (picture) went('picture', giveWay(id, png, current, picture, { keep: all.verdict.own || (!doc && !all.empty) }));
  if (document && own) Object.assign(last, { made: time(file), hash: digest(document), ...made.settings });
  remember(id, { ...last, look: shown, ...(document ? { mark } : {}), ...(old ? { frames: old.looks } : {}) });
  return { file, kept: keep, away };
}

/** The versions of a question, or one of the copies, each as a strip to look at. */
async function versions(slot, cls, which, kind) {
  if (KEPT.test(which)) {
    const bytes = readFileSync(join(framesDir(slot.id), which));
    return extname(which) === '.png' ? readStrip(bytes, cls) : readWork(slot.id, cls, { bytes, guides: kind.guides }).px;
  }
  const { px } = await gather(slot, cls, kind);
  if (!px[which]) throw new Error('That is not one of the versions.');
  return px[which];
}

/** What strips and the avatar hand on, each with its own `kind`, one thing at a time for each drawing. */
export const settler = kind => ({
  save: (slot, cls) => inTurn(slot.id, () => settle(slot, cls, false, kind)),
  prepare: (slot, cls) => inTurn(slot.id, () => settle(slot, cls, true, kind)),
  pick: (slot, cls, keep, key) => inTurn(slot.id, () => pick(slot, cls, keep, key, kind)),
  back: (slot, cls, name) => inTurn(slot.id, () => back(slot, cls, name, kind)),
  version: (slot, cls, which) => inTurn(slot.id, () => versions(slot, cls, which, kind)),
});
