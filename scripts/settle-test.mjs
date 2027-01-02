// node scripts/settle-test.mjs [days] [first]. What becomes of a drawing's files (lib/settle.mjs): nothing
// the artist drew is ever only in a file the desk writes over. First the rule by itself, then the cases
// one by one, then random days of tabs, old tabs, strokes in the strip, pictures
// from another computer, files whose time was moved, openings, picks and copies brought back.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bringBackAvatar, pickAvatar, prepareAvatar, saveAvatar } from '../lib/avatar-work.mjs';
import { encodePixels, frameFile, framesDir } from '../lib/frames.mjs';
import { readAse, writeAse } from '../lib/ase.mjs';
import { judge, look } from '../lib/settle.mjs';
import { bringBack, pickVersion, prepareStrip, saveStrip, version } from '../lib/strip-work.mjs';
import { parsePNG } from '../lib/validate.mjs';
import { aseFile, keptCopies, palette, strip, watchWork } from '../lib/work.mjs';

const [days = 60, first = 1] = process.argv.slice(2).map(Number);

// ---------------------------------------------------------------- the rule by itself

/** Every state three files can be in, in few words: which pictures are the same, which marks, which times. */
function table() {
  let states = 0, asked = 0;
  const looks = ['a', 'b', 'c'], marks = ['m', 'n', null];
  for (const d of [null, ...looks]) for (const mark of d ? marks : [null]) for (const p of [null, 'empty', ...looks]) for (const o of [null, ...looks])
    for (const news of o && d && o !== d ? [[], [1]] : [[]]) for (const fresh of o ? [true, false] : [undefined]) for (const l of [undefined, ...looks]) for (const m of l && d ? ['m', undefined] : [undefined]) {
      const at = (x, y, z) => judge({
        doc: d && { look: d, mark, at: x }, pic: p && { look: p, at: y, empty: p === 'empty', alone: p !== o && p !== l }, old: o && { look: o, at: z, news, fresh }, last: { look: l, mark: m },
      });
      const v = at(1, 2, 3), what = JSON.stringify({ d, mark, p, o, news, fresh, l, m, v });
      states++;
      if (l !== undefined) for (const t of [[2, 1, 3], [3, 2, 1], [1, 1, 1]]) assert.deepEqual(at(...t), v, 'a time decides nothing: ' + what);
      const has = { file: d, frames: o, picture: p === 'empty' ? null : p };
      if (v.ask) {
        asked++;
        assert.ok(new Set(v.ask.map(w => has[w])).size > 1 && v.ask.every(w => has[w]), 'two that are not the same: ' + what);
        assert.ok(!v.from && !v.stands && v.why, what);
        assert.ok(d && (d !== l || news.length), 'somebody saved: ' + what);
      }
      // Nothing is written over that is nowhere else, but for the next save of the same file.
      if (v.from && has.picture && has.picture !== has[v.from] && !v.own) assert.ok([d, o].includes(p) || (p === l && (v.from === 'frames' || m === undefined || mark === m)), 'lost: ' + what);
      // The next save of the newest tab is never a question.
      if (d && d !== l && p === l && l && mark === m && !news.length) assert.equal(v.from, 'file', what);
      if (d && d === l && has.picture && p !== l && !news.length) assert.ok(v.stands && v.own === (p !== o), 'a picture drawn further stands: ' + what);
    }
  console.log(`ok    the rule in ${states} states: no time decides, ${asked} questions have two sides, nothing is lost`);
}
table();

// ---------------------------------------------------------------- real files

const home = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'art-desk-settle-'));
const cls = { w: 8, h: 8, frames: 3, fps: 4, colors: 16, strip: true }, size = cls.w * cls.h * 4;
const pal = palette();
let strokes = 0;
/** A stroke nobody made before, in frame `f` (from 0) of these pixels. */
function stroke(px, f) {
  const out = Uint8Array.from(px), n = ++strokes;
  for (let i = 0; i < 6; i++) {
    const c = pal[1 + Math.floor(n / 60 ** i) % 60];
    out.set([c >> 16, c >> 8 & 255, c & 255, 255], f * size + (9 + i) * 4);
  }
  return out;
}
const blank = new Uint8Array(size * cls.frames);
const frameOf = (px, f) => px.subarray(f * size, (f + 1) * size);
const sheet = px => encodePixels(cls.w, cls.h * cls.frames, px, pal);
const pixels = async bytes => (await parsePNG(new Uint8Array(bytes))).px;

/** One drawing in the folder it lies in, with what an artist, another computer and the desk do to it. */
function drawing(id) {
  const slot = { id, class: 'test.strip' }, file = aseFile(id), png = strip(id);
  const d = {
    id, slot, file, png,
    save: () => saveStrip(slot, cls),
    open: async () => { d.ago(file, 600); return prepareStrip(slot, cls); },
    pick: (which, key) => pickVersion(slot, cls, which, key),
    back: name => bringBack(slot, cls, name),
    ago(f, seconds) { if (existsSync(f)) { const at = Date.now() / 1000 - seconds; utimesSync(f, at, at); } },
    /** A tab of Aseprite: what it has open, and the desk's mark in it. */
    tab() { const { px, mark } = readAse(readFileSync(file)); return { px, mark }; },
    saveTab(tab) { mkdirSync(framesDir(id), { recursive: true }); writeFileSync(file, writeAse({ id, w: cls.w, h: cls.h, ms: [250, 250, 250], palette: pal, px: tab.px, mark: tab.mark ?? undefined })); },
    async picture(px) { writeFileSync(png, await sheet(px)); },
    async frame(f, px) { mkdirSync(framesDir(id), { recursive: true }); writeFileSync(frameFile(id, f), await encodePixels(cls.w, cls.h, frameOf(px, f), pal)); },
    async art() { return existsSync(png) ? pixels(readFileSync(png)) : null; },
    doc: () => existsSync(file) ? readAse(readFileSync(file)).px : null,
    /** Every picture that is in some file of the drawing now: { file name: look }. */
    async all() {
      const out = {};
      if (existsSync(png)) out.picture = look(await pixels(readFileSync(png)));
      for (const f of existsSync(framesDir(id)) ? readdirSync(framesDir(id)) : []) {
        const path = join(framesDir(id), f);
        if (f.endsWith('.aseprite')) out[f] = look(readAse(readFileSync(path)).px);
        else if (f.startsWith('replaced-')) out[f] = look(await pixels(readFileSync(path)));
      }
      return out;
    },
    /** The same for each frame by itself, the numbered files among them: 'frame look'. */
    async parts() {
      const out = new Set(), add = (px, f) => { if (px.some(Boolean)) out.add(`${f} ${look(px)}`); };
      const whole = px => { for (let f = 0; f < cls.frames; f++) add(frameOf(px, f), f); };
      if (existsSync(png)) whole(await pixels(readFileSync(png)));
      for (const f of existsSync(framesDir(id)) ? readdirSync(framesDir(id)) : []) {
        const path = join(framesDir(id), f), n = /^frame-(\d+)\.png$/.exec(f)?.[1];
        if (f.endsWith('.aseprite')) whole(readAse(readFileSync(path)).px);
        else if (f.startsWith('replaced-')) whole(await pixels(readFileSync(path)));
        else if (n) { const px = await pixels(readFileSync(path)).catch(() => null); if (px?.length === size) add(px, n - 1); }
      }
      return out;
    },
    async has(px, what) { assert.ok(Object.values(await d.all()).includes(look(px)), `${id}: ${what} is in no file any more`); },
    async shows(px, what) { assert.equal(look(await d.art()), look(px), `${id}: ${what}`); },
  };
  return d;
}
const quiet = (r, what) => { assert.ok(!r.conflict, `${what}: asked ${JSON.stringify(r.conflict)}`); return r; };
const asked = (r, which, frames, why) => {
  assert.deepEqual([r.conflict?.versions.map(v => v.which), r.conflict?.frames, r.conflict?.why], [which, frames, why]);
  return r.conflict;
};

/** The cases, one by one. */
async function cases() {
  // The tab that gave way after a pick.
  let d = drawing('a.pick');
  let a = stroke(blank, 0);
  await d.picture(a);
  await d.open();
  const tab = d.tab();
  await d.frame(1, stroke(a, 1)); // an old frame tab
  const frames = stroke(a, 1);
  await d.frame(1, frames);
  let q = asked(await d.save(), ['file', 'frames'], [2], 'frames');
  await d.pick('frames', q.key);
  await d.shows(frames, 'the pick');
  quiet(await d.save(), 'after the pick');
  tab.px = stroke(tab.px, 2);
  d.saveTab(tab);
  q = asked(await d.save(), ['file', 'picture'], [2, 3], 'tab');
  await d.shows(frames, 'the picture while it is asked');
  await d.pick('file', q.key);
  await d.shows(tab.px, 'the second pick');
  await d.has(frames, 'the first pick');
  // The same again with nothing new in it: the old tab is saved as it was.
  const { name } = keptCopies(d.id).find(k => k.name.endsWith('.png')) ?? keptCopies(d.id)[0];
  await d.back(name);
  await d.has(tab.px, 'what a copy took the place of');
  quiet(await d.save(), 'after a copy came back');
  console.log('ok    the tab that gave way, saved again: asked, and nothing of either is lost');

  // A picture from another computer, with and without an Aseprite file here.
  d = drawing('a.pull');
  a = stroke(blank, 0);
  await d.picture(a);
  await d.open();
  let mine = d.tab();
  const theirs = stroke(a, 2);
  await d.picture(theirs);
  d.ago(d.png, 7200); // a pull gives it any time
  quiet(await d.save(), 'a pulled picture');
  await d.shows(theirs, 'the picture from the other computer');
  mine.px = stroke(mine.px, 0);
  d.saveTab(mine);
  q = asked(await d.save(), ['file', 'picture'], [1, 3], 'both');
  await d.pick('file', q.key);
  await d.has(theirs, 'the picture from the other computer');
  d = drawing('a.pulled.frames');
  await d.frame(0, a);
  quiet(await d.save(), 'frames alone');
  await d.picture(theirs);
  quiet(await d.save(), 'a picture over the frames');
  await d.shows(theirs, 'the picture from the other computer');
  for (const f of [0, 1, 2]) {
    await d.frame(f, stroke(a, f));
    quiet(await d.save(), 'frames saved after it');
    assert.ok((await d.parts()).has(`2 ${look(frameOf(theirs, 2))}`), 'what the other computer drew where there was no frame yet');
  }
  assert.equal(keptCopies(d.id).length, 1, 'one copy, as the last of them took its place');
  d = drawing('a.pulled.alone');
  await d.picture(theirs);
  quiet(await d.open(), 'an opening');
  assert.equal(look(d.doc()), look(theirs));
  console.log('ok    a picture from another computer, whatever its time: it stands, and is kept or asked about');

  // A stroke saved straight into the strip, then the file; and a pick on top of one.
  d = drawing('a.strip');
  await d.picture(a);
  await d.open();
  mine = d.tab();
  const straight = stroke(a, 1);
  await d.picture(straight);
  mine.px = stroke(mine.px, 2);
  d.saveTab(mine);
  q = asked(await d.save(), ['file', 'picture'], [2, 3], 'both');
  await d.shows(straight, 'nothing was written');
  await d.frame(0, stroke(a, 0));
  const three = asked(await d.save(), ['file', 'frames', 'picture'], [1, 2, 3], 'frames');
  await assert.rejects(d.pick('file', q.key), /saved again meanwhile/);
  const gone = await d.pick('frames', three.key);
  assert.deepEqual(gone.away.map(x => x.which), ['file', 'picture']);
  await d.has(straight, 'a stroke that was only in the strip');
  await d.has(mine.px, 'the file');
  for (const { which, name } of gone.away) assert.equal(look(await version(d.slot, cls, name)), look(which === 'file' ? mine.px : straight), 'the copy that is named');
  // The frames that were not picked, saved over by their old tab afterwards.
  d = drawing('a.frames');
  await d.picture(a);
  await d.open();
  const held = stroke(a, 1);
  await d.frame(1, held);
  q = asked(await d.save(), ['file', 'frames'], [2], 'frames');
  await d.pick('file', q.key);
  await d.frame(1, stroke(blank, 1));
  await d.has(held, 'what the old frames had');
  // Opened with a stroke in the strip: the file is made from it, and the one before is kept.
  d = drawing('a.strip.open');
  await d.picture(a);
  await d.open();
  mine = d.tab();
  mine.px = stroke(mine.px, 0);
  d.saveTab(mine);
  quiet(await d.save(), 'a usual save');
  await d.picture(stroke(mine.px, 1));
  const r = quiet(await d.open(), 'an opening after a stroke in the strip');
  await d.has(mine.px, 'the file from before');
  assert.ok(r.replaced && r.kept.includes(r.replaced));
  console.log('ok    a stroke saved straight into the strip: asked about, or the file follows it and is kept');

  // A time decides nothing: two saves in one millisecond, a clock that went back, a copied folder.
  d = drawing('a.time');
  await d.picture(a);
  await d.open();
  mine = d.tab();
  for (const ago of [0, 0, 86400, -3600, 3]) {
    mine.px = stroke(mine.px, 1);
    d.saveTab(mine);
    const { mtimeMs } = statSync(d.png);
    if (ago) d.ago(d.file, ago); else utimesSync(d.file, mtimeMs / 1000, mtimeMs / 1000);
    quiet(await d.save(), `a save ${ago} s ago`);
    await d.shows(mine.px, `a save ${ago} s ago`);
  }
  for (const f of [d.file, d.png, d.file]) { d.ago(f, 1e6 * Math.random()); const before = await d.all(); quiet(await d.save(), 'a time alone'); assert.deepEqual(await d.all(), before); }
  // The desk was away for a few saves, and its note is from before it kept one of this kind.
  mine.px = stroke(mine.px, 0);
  d.saveTab(mine);
  mine.px = stroke(mine.px, 0);
  d.saveTab(mine);
  quiet(await d.save(), 'two saves while it was away');
  await d.shows(mine.px, 'the last of them');
  rmSync(join(framesDir(d.id), 'source.json'));
  mine.px = stroke(mine.px, 0);
  d.saveTab(mine);
  const only = await d.art();
  quiet(await d.save(), 'no note at all');
  await d.shows(mine.px, 'the newest wins');
  await d.has(only, 'the picture from before there was a note');
  console.log('ok    saves in one millisecond, days old or in the future are taken in; a time alone moves nothing');

  // A save while the desk puts its own file there is the watcher's to notice: nothing of it goes missing.
  d = drawing('a.race');
  await d.picture(a);
  await d.open();
  mine = d.tab();
  const errors = [], stop = watchWork(d.slot, cls, saveStrip, { onError: e => errors.push(e.message), onSave: r => quiet(r, 'in a race') });
  for (let n = 0; n < 12; n++) {
    mine.px = stroke(mine.px, n % 3);
    d.saveTab(mine);
    await Promise.all([saveStrip(d.slot, cls).catch(e => assert.match(e.message, /Try again|Press again/)), new Promise(ok => setTimeout(ok, 5 * n)).then(() => { mine.px = stroke(mine.px, 1); d.saveTab(mine); })]);
  }
  for (let n = 0; n < 60 && look(await d.art()) !== look(mine.px); n++) await new Promise(ok => setTimeout(ok, 50));
  stop();
  await d.shows(mine.px, 'the last of 24 saves');
  assert.deepEqual(errors, []);
  console.log('ok    saves in the middle of the desk\'s own: the last one arrives, without an error');

  // Old frame files that are none: another size, half a file, an empty one. Named once, and nothing waits.
  d = drawing('a.odd');
  await d.picture(a);
  await d.open();
  mine = d.tab();
  writeFileSync(frameFile(d.id, 0), await encodePixels(16, 16, new Uint8Array(16 * 16 * 4).fill(255), pal.concat(0xffffff)));
  writeFileSync(frameFile(d.id, 1), 'no picture');
  writeFileSync(frameFile(d.id, 2), '');
  await assert.rejects(d.save(), e => e.soon > 0 && /frame-1\.png/.test(e.message));
  for (const f of [0, 1, 2]) d.ago(frameFile(d.id, f), 60);
  mine.px = stroke(mine.px, 1);
  d.saveTab(mine);
  for (const step of [d.save, d.open, d.save]) {
    const { left } = quiet(await step(), 'an odd frame file');
    assert.deepEqual(left.map(l => l.name), ['frame-1.png', 'frame-2.png', 'frame-3.png']);
    assert.equal(left[0].why, 'is 16x16, not 8x8');
    assert.match(left[1].why, /cannot be read/);
  }
  await d.shows(mine.px, 'the save beside them');
  console.log('ok    old frame files of another size, or damaged: named, left out, and nothing waits for them');
}

/** The same for a drawing of the avatar: it has guides in its file and no numbered frames. */
async function avatar() {
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const slot = { ...JSON.parse(readFileSync('slots/vt.leaves.json', 'utf8')), section: 'avatar' }, c = classes[slot.class], { id } = slot;
  const n = c.w * c.h * 4, px0 = new Uint8Array(n * c.frames);
  const draw = (px, f) => { const out = Uint8Array.from(px), s = ++strokes; for (let i = 0; i < 4; i++) { const v = pal[1 + Math.floor(s / 60 ** i) % 60]; out.set([v >> 16, v >> 8 & 255, v & 255, 255], f * n + (c.w * 9 + 9 + i) * 4); } return out; };
  const picture = async px => writeFileSync(strip(id), await encodePixels(c.w, c.h * c.frames, px, pal));
  const art = async () => look(await pixels(readFileSync(strip(id))));
  const save = (px, mark) => writeFileSync(aseFile(id), writeAse({ id, w: c.w, h: c.h, ms: slot.ms, palette: pal, px, mark }));
  const old = () => { const at = Date.now() / 1000 - 600; utimesSync(aseFile(id), at, at); };
  const open = async () => { if (existsSync(aseFile(id))) old(); return prepareAvatar(slot, c); };
  const copies = async () => Promise.all(keptCopies(id).map(async k => look(k.name.endsWith('.png') ? await pixels(readFileSync(join(framesDir(id), k.name))) : readAse(readFileSync(join(framesDir(id), k.name)), { guides: true }).px)));
  const a = draw(px0, 0);
  await picture(a);
  await open();
  const { mark } = readAse(readFileSync(aseFile(id)), { guides: true });
  const theirs = draw(a, 1), mine = draw(a, 0);
  await picture(theirs);
  save(mine, mark);
  let q = asked(await saveAvatar(slot, c), ['file', 'picture'], [1, 2], 'both');
  await pickAvatar(slot, c, 'picture', q.key);
  assert.equal(await art(), look(theirs));
  assert.ok((await copies()).includes(look(mine)));
  quiet(await saveAvatar(slot, c), 'after the pick');
  // The tab from before the pick, saved again.
  const later = draw(mine, 0);
  save(later, mark);
  q = asked(await saveAvatar(slot, c), ['file', 'picture'], [1, 2], 'tab');
  await pickAvatar(slot, c, 'file', q.key);
  assert.equal(await art(), look(later));
  assert.ok((await copies()).includes(look(theirs)));
  const { name } = keptCopies(id).find(k => k.name.endsWith('.aseprite'));
  await bringBackAvatar(slot, c, name);
  assert.equal(await art(), look(mine));
  assert.ok((await copies()).includes(look(later)));
  quiet(await open(), 'an opening');
  quiet(await saveAvatar(slot, c), 'a save after it');
  console.log('ok    the same for a drawing of the avatar');
}

// ---------------------------------------------------------------- random days

/** A day of one drawing. `seed` says all of it. */
async function day(seed) {
  let s = seed * 2654435761 >>> 0;
  const r = n => { s = Math.imul(s ^ s >>> 15, 2246822507) + 0x9e3779b9 >>> 0; return ((s ^ s >>> 13) >>> 0) % n; };
  const d = drawing(`day.${seed}`), log = [], tabs = [], shots = [];
  let question = null, shared = null, taken = [], clean = false, sinceClean = [];
  const where = () => `day ${seed}: ${log.join(', ')}`;
  const note = w => { log.push(w); sinceClean.push(w); };
  const frames = () => [0, 1, 2].map(f => existsSync(frameFile(d.id, f)) ? readFileSync(frameFile(d.id, f)).toString('base64') : null);

  /** Whatever the desk does: nothing that was there is gone, and what the artist's own files hold is as it was. */
  async function desk(what, work) {
    const before = await d.all(), parts = await d.parts(), numbered = frames(), mark = existsSync(d.file) ? readAse(readFileSync(d.file)).mark : undefined;
    const result = await work();
    log.push(what + (result?.conflict ? ` (asked: ${result.conflict.versions.map(v => v.which).join('+')})` : ''));
    const after = await d.all(), have = new Set(Object.values(after));
    assert.deepEqual(frames(), numbered, 'the numbered frames are the artist\'s: ' + where());
    for (const [file, l] of Object.entries(before)) {
      // The next save of the very file the picture was made from, which is the artist's own.
      const next = file === 'picture' && shared && l === shared.look && mark === shared.mark;
      if (mark !== undefined) assert.ok(have.has(l) || next || l === look(blank), `what was in ${file} is gone: ${where()}`);
    }
    // With numbered frames alone it goes by the frame: what a numbered file had itself was saved over by the artist.
    const now = await d.parts();
    if (mark === undefined) for (const p of parts) assert.ok(now.has(p) || taken.includes(p), `frame ${p} is gone: ${where()}`);
    if (!result?.conflict) for (const f of [0, 1, 2]) {
      const px = existsSync(frameFile(d.id, f)) && await pixels(readFileSync(frameFile(d.id, f))).catch(() => null);
      if (px?.length === size) taken.push(`${f} ${look(px)}`);
    }
    if (result?.conflict) assert.deepEqual(after, before, 'written during a question: ' + where());
    const doc = after[`${d.id}.aseprite`];
    if (doc !== undefined && doc === after.picture) shared = { look: doc, mark: readAse(readFileSync(d.file)).mark };
    return result;
  }
  /** The desk looks at the files, and a second look finds nothing to do. */
  async function settle() {
    const newest = clean && sinceClean.length && sinceClean.every(w => w === 'the newest tab saved' || w === 'a time moved');
    const result = await desk('the desk looks', d.save);
    question = result.conflict ?? null;
    if (newest) assert.ok(!question, 'asked though only the newest tab was saved: ' + where());
    if (newest && sinceClean.includes('the newest tab saved')) assert.equal(look(await d.art()), look(tabs.at(-1).px), 'a save was left out: ' + where());
    const then = await d.all();
    const again = await d.save();
    assert.deepEqual([again.conflict ?? null, await d.all()], [question, then], 'the second look: ' + where());
    clean = !question && existsSync(d.file) && !!tabs.length && tabs.at(-1).mark === readAse(readFileSync(d.file)).mark && look(d.doc()) === look(await d.art());
    if (clean) sinceClean = [];
    return result;
  }

  if (r(3)) await d.picture(stroke(blank, 0));
  if (!r(3)) for (const f of [0, 1, 2]) if (r(4)) await d.frame(f, stroke(blank, f));
  for (let n = 0; n < 24; n++) {
    const act = r(12);
    if (act < 2) {
      const { conflict } = await desk('opened', d.open);
      // An old frame that was older than the picture is in no file made of it: asked about once, now.
      question = conflict ?? (await d.save()).conflict ?? null;
      if (!conflict) tabs.push(d.tab());
      clean = !question && look(d.doc()) === look(await d.art());
      if (clean) sinceClean = [];
    } else if (act < 6 && tabs.length) {
      const old = r(4) === 0, tab = old ? tabs[r(tabs.length)] : tabs.at(-1);
      if (r(8)) tab.px = stroke(tab.px, r(3)); // now and then saved as it is
      d.saveTab(tab);
      note(tab === tabs.at(-1) ? 'the newest tab saved' : 'an older tab saved');
    } else if (act === 6) {
      const f = r(3), px = existsSync(frameFile(d.id, f)) && r(3) ? await pixels(readFileSync(frameFile(d.id, f))).catch(() => null) : null;
      const whole = Uint8Array.from(blank);
      if (px?.length === size) whole.set(px, f * size);
      await d.frame(f, stroke(whole, f));
      note(`old tab ${f + 1} saved`);
    } else if (act === 7) {
      await d.picture(stroke(await d.art() ?? blank, r(3)));
      note('a stroke straight into the strip');
    } else if (act === 8) {
      await d.picture(stroke(r(2) ? blank : await d.art() ?? blank, r(3)));
      d.ago(d.png, r(1e6));
      note('a picture from another computer');
    } else if (act === 9) {
      const files = [d.file, d.png, frameFile(d.id, r(3))].filter(existsSync);
      if (files.length) { d.ago(files[r(files.length)], r(2e6) - 1e6); note('a time moved'); }
    } else if (act === 10) {
      const f = r(3);
      mkdirSync(framesDir(d.id), { recursive: true });
      writeFileSync(frameFile(d.id, f), r(2) ? 'damaged' : await encodePixels(4, 4, new Uint8Array(64), pal));
      d.ago(frameFile(d.id, f), 30);
      note(`old frame ${f + 1} damaged`);
    } else {
      const copies = keptCopies(d.id);
      if (question && r(4)) {
        const { which } = question.versions[r(question.versions.length)], want = look(await version(d.slot, cls, which));
        const key = question.key;
        const now = (await d.save()).conflict;
        if (now?.key !== key) await assert.rejects(d.pick(which, key), undefined, where());
        else {
          const { away } = await desk(`picked ${which}`, () => d.pick(which, key));
          const all = await d.all();
          assert.deepEqual([all.picture, all[`${d.id}.aseprite`]], [want, want], 'the pick is the drawing: ' + where());
          for (const x of away) assert.ok(all[x.name], 'the copy that is named is there: ' + where());
          assert.ok(!(await d.save()).conflict, 'asked again after the pick: ' + where());
          question = null;
          clean = false;
          if (r(2)) tabs.push(d.tab());
        }
      } else if (copies.length) {
        const { name } = copies[r(copies.length)], want = look(await version(d.slot, cls, name));
        await desk(`${name.slice(-9)} brought back`, () => d.back(name));
        assert.equal(look(await d.art()), want, 'the copy is the drawing: ' + where());
        assert.ok(!(await d.save()).conflict, 'asked after a copy came back: ' + where());
        question = null;
        clean = false;
      }
    }
    if (r(3)) await settle();
  }
  await settle();
  shots.push(keptCopies(d.id).length);
  return shots[0];
}

try {
  process.chdir(dir);
  for (const f of ['palette', 'slots', 'art']) mkdirSync(f);
  cpSync(join(home, 'palette/resurrect-64.hex'), 'palette/resurrect-64.hex');
  for (const f of readdirSync(join(home, 'slots')).filter(f => f.startsWith('vt.'))) cpSync(join(home, 'slots', f), join('slots', f));
  const { classes, ...rest } = JSON.parse(readFileSync(join(home, 'classes.json'), 'utf8'));
  writeFileSync('classes.json', JSON.stringify({ ...rest, classes: { ...classes, 'test.strip': cls } }));
  await cases();
  await avatar();
  let kept = 0;
  for (let n = 0; n < days; n += 8) kept += (await Promise.all(Array.from({ length: Math.min(8, days - n) }, (_, i) => day(first + n + i)))).reduce((a, b) => a + b, 0);
  console.log(`ok    ${days} random days: every picture that gave way is in a file (${kept} copies), the newest tab is never asked about, no save is left out`);
} finally {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
}
