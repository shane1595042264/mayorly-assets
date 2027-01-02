// Timed app documents in an isolated desk. No editor, GitHub or network needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { readAse, writeAse } from '../lib/ase.mjs';
import { checkSlot } from '../lib/check.mjs';
import { slotStates } from '../lib/deskstate.mjs';
import { encodePixels, frameFile, framesDir, isFramed, samePixels } from '../lib/frames.mjs';
import { readSlots } from '../lib/queue.mjs';
import { bringBack, pickVersion, prepareStrip, saveStrip, version, watchStrips } from '../lib/strip-work.mjs';
import { aseFile, palette, readStrip, strip, time } from '../lib/work.mjs';

const { classes } = JSON.parse(readFileSync('classes.json'));
const slots = readSlots().filter(s => isFramed(classes[s.class]));
const pal = palette();
const rgba = c => [c >> 16, c >> 8 & 255, c & 255, 255];
const past = Date.now() - 600_000;
function date(file, n) {
  const at = new Date(past + n * 1000);
  utimesSync(file, at, at);
}
function dots({ w, h, frames }, colour = 0) {
  const px = new Uint8Array(w * h * frames * 4);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < 16; i++) px.set(rgba(pal[colour + f]), ((f * h + 2 + (i >> 2)) * w + 2 + i % 4) * 4);
  }
  return px;
}
function chunks(bytes, kind) {
  const found = [];
  for (let f = 128; f < bytes.length; f += bytes.readUInt32LE(f)) {
    for (let i = f + 16; i < f + bytes.readUInt32LE(f); i += bytes.readUInt32LE(i)) {
      if (bytes.readUInt16LE(i + 4) === kind) found.push(bytes.subarray(i, i + bytes.readUInt32LE(i)));
    }
  }
  return found;
}
function tagOf(bytes, n) {
  const tags = chunks(bytes, 0x2018);
  assert.equal(tags.length, 1);
  const [tag] = tags;
  assert.deepEqual([tag.readUInt16LE(6), tag.readUInt16LE(16), tag.readUInt16LE(18), tag[20]], [1, 0, n - 1, 0]);
  assert.equal(tag.readUInt16LE(33), tag.length - 35);
  return tag.toString('utf8', 35);
}

async function everySlot() {
  const states = await slotStates();
  for (const slot of slots) {
    const { id } = slot, cls = classes[slot.class], { w, h, frames } = cls;
    const px = dots(cls);
    px.set([1, 2, 3, 255], px.length - 4);
    mkdirSync(framesDir(id), { recursive: true });
    writeFileSync(strip(id), await encodePixels(w, h * frames, dots(cls, 12), pal));
    date(strip(id), 1);
    const originals = [];
    for (let f = 0; f < frames; f++) {
      const bytes = await encodePixels(w, h, px.subarray(f * w * h * 4, (f + 1) * w * h * 4), pal);
      writeFileSync(frameFile(id, f), bytes);
      date(frameFile(id, f), 2);
      originals.push(Buffer.from(bytes));
    }
    const { created, file } = await prepareStrip(slot, cls);
    assert.ok(created, id);
    assert.equal(file, `work/${id}/${id}.aseprite`);
    assert.equal(states.find(s => s.id === id).framed.file, file);
    const bytes = readFileSync(file), doc = readAse(bytes);
    assert.deepEqual([doc.w, doc.h, doc.frames], [w, h, frames], id);
    assert.deepEqual(doc.ms, slot.ms ?? Array(frames).fill(Math.round(1000 / cls.fps)), id);
    assert.equal(tagOf(bytes, frames), slot.poses?.map((p, i) => `${i + 1} ${p}`).join('   ') || id);
    assert.deepEqual(doc.layers.map(l => [l.name, l.flags]), [['draw here', 3]]);
    assert.deepEqual([bytes.readUInt16LE(12), bytes[28], bytes.readUInt16LE(40), bytes.readUInt16LE(42)], [8, 0, 1, 1]);
    const [swatches] = chunks(bytes, 0x2019);
    assert.equal(swatches.readUInt32LE(6), 66);
    assert.deepEqual([...swatches.subarray(28, 32)], [0, 0, 0, 0]);
    [...pal, 0x010203].forEach((c, i) => assert.deepEqual([...swatches.subarray(34 + 6 * i, 38 + 6 * i)], rgba(c)));
    assert.ok(samePixels(doc.px, px) && samePixels(px, await readStrip(readFileSync(strip(id)), cls)), id);
    originals.forEach((bytes, f) => {
      assert.deepEqual(readFileSync(frameFile(id, f)), bytes);
      assert.equal(Math.round(time(frameFile(id, f))), past + 2000);
    });
  }
  console.log(`ok    ${slots.length} app animations, frame pixels, timing, one forward tag, grid and indexed palette`);
}

const slot = slots.find(s => s.id === 'icon.coin.spin');
const cls = classes[slot.class], { w, h, frames } = cls;
const id = slot.id, file = aseFile(id), png = strip(id), folder = framesDir(id);
const read = () => readFileSync(file);
const pixels = () => readStrip(readFileSync(png), cls);
const put = async (px, n) => { writeFileSync(png, await encodePixels(w, h * frames, px, pal)); date(png, n); };
const edit = (px, width = w, mark) => writeAse({ id, w: width, h, ms: Array(px.length / (4 * width * h)).fill(333), px, palette: pal, mark });
/** Saved in the tab that has `path` open now: Aseprite keeps the desk's mark. */
const savedIn = (path, px) => writeFileSync(path, edit(px, w, readAse(readFileSync(path)).mark));
const versions = () => readdirSync(folder).sort().map(f => [f, statSync(join(folder, f)).mtimeMs, readFileSync(join(folder, f))]);

async function ownership() {
  const initial = read();
  const changed = { ...slot, ms: [100, 101, 120, 200], poses: ['one', 'two', 'three', 'four'] };
  await prepareStrip(changed, cls);
  assert.deepEqual(read(), initial);
  const now = Date.now;
  try {
    Date.now = () => now() + 180_000;
    await prepareStrip(changed, cls);
    assert.deepEqual(readAse(read()).ms, changed.ms);
    changed.poses[1] = 'second';
    await prepareStrip(changed, cls);
    assert.match(tagOf(read(), frames), /2 second/);
    const hand = read();
    hand.write('my pencil', hand.indexOf('draw here'));
    writeFileSync(file, hand);
    await prepareStrip(slot, cls);
    assert.deepEqual(read(), hand);
  } finally { Date.now = now; }

  // Only the desk's own note changes by a save, never the file or the frames.
  const drawn = () => versions().filter(([f]) => f !== 'source.json');
  savedIn(file, dots(cls, 20));
  const own = read();
  date(file, 12);
  const before = drawn();
  assert.ok((await saveStrip(slot, cls)).joined);
  assert.deepEqual(drawn(), before, 'his own next save needs no copy');
  assert.deepEqual(await pixels(), dots(cls, 20));
  const at = time(png);
  await prepareStrip(slot, cls);
  assert.equal(time(png), at);
  assert.deepEqual(read(), own);
  await put(dots(cls, 8), 14);
  assert.ok(!(await saveStrip(slot, cls)).joined);
  assert.deepEqual(read(), own);
  await prepareStrip(slot, cls);
  assert.deepEqual(readAse(read()).px, dots(cls, 8));
  const backups = readdirSync(folder).filter(f => /^replaced-.*\.aseprite$/.test(f));
  assert.equal(backups.length, 1);
  assert.deepEqual(readFileSync(join(folder, backups[0])), own);
  assert.notEqual(readAse(read()).mark, readAse(own).mark, 'another drawing, another mark');
  const recent = read();
  await put(dots(cls, 12), 700);
  await prepareStrip(slot, cls);
  assert.deepEqual(read(), recent);
  assert.deepEqual(await pixels(), dots(cls, 12));
  date(file, 15);
  date(png, 16);
  const pending = prepareStrip(slot, cls);
  writeFileSync(file, own);
  await assert.rejects(pending, /changed/);
  assert.deepEqual(read(), own);
  assert.deepEqual(await pixels(), dots(cls, 12));
  const saving = saveStrip(slot, cls);
  date(png, 18);
  await assert.rejects(saving, /changed/);
  assert.deepEqual(await pixels(), dots(cls, 12));
  console.log('ok    timing refresh, artist edits, idle saves, recent documents, incoming pictures, backups and concurrent saves');
}

/** The desk as on its first day with this file and its picture: it knows the old frames and nothing else. */
function forget() {
  const note = join(folder, 'source.json');
  writeFileSync(note, JSON.stringify({ frames: JSON.parse(readFileSync(note)).frames }));
}

async function saves() {
  const soft = dots(cls);
  soft.set([1, 2, 3, 123]);
  const many = dots(cls);
  for (let i = 0; i < 256; i++) many.set([1, i, 2, 255], 4 * i);
  for (const px of [soft, many]) {
    const bytes = edit(px);
    assert.equal(bytes.readUInt16LE(12), 32);
    forget();
    writeFileSync(file, bytes);
    date(file, 30);
    date(png, 29);
    await saveStrip(slot, cls);
    assert.deepEqual(await pixels(), px);
  }

  // A raw grey cel has two bytes per pixel, value and opacity.
  const sample = edit(dots(cls));
  const [layer] = chunks(sample, 0x2004);
  const grey = Buffer.concat([sample.subarray(0, 128), ...Array.from({ length: frames }, (_, f) => {
    const cel = Buffer.alloc(28);
    cel.writeUInt32LE(cel.length);
    cel.writeUInt16LE(0x2005, 4);
    cel[12] = 255;
    cel.writeUInt16LE(1, 22);
    cel.writeUInt16LE(1, 24);
    cel.set([50 + f, 255], 26);
    const frame = Buffer.concat([Buffer.alloc(16), ...(f ? [] : [layer]), cel]);
    frame.writeUInt32LE(frame.length);
    frame.writeUInt16LE(0xf1fa, 4);
    frame.writeUInt16LE(f ? 1 : 2, 6);
    return frame;
  })]);
  grey.writeUInt32LE(grey.length);
  grey.writeUInt16LE(16, 12);
  forget();
  writeFileSync(file, grey);
  date(png, 30);
  await saveStrip(slot, cls);
  const result = await pixels();
  for (let f = 0; f < frames; f++) {
    const offset = f * w * h * 4;
    assert.deepEqual([...result.subarray(offset, offset + 4)], [50 + f, 50 + f, 50 + f, 255]);
  }

  const ink = dots(cls, 10), top = dots(cls, 16);
  ink.set([1, 2, 3, 255]);
  // Even a layer named like an avatar guide contributes to an app strip.
  const layers = writeAse({ id, w, h, ms: [1, 2, 3, 4], palette: pal, px: ink, under: top, over: dots(cls) });
  const [, , hidden] = chunks(layers, 0x2004);
  hidden.writeUInt16LE(0, 6);
  for (const cel of chunks(layers, 0x2005)) if (cel.readUInt16LE(6) === 1) cel.writeInt16LE(0, 15);
  forget();
  writeFileSync(file, layers);
  date(png, 31);
  await saveStrip(slot, cls);
  top.set([1, 2, 3, 255]);
  assert.deepEqual(await pixels(), top);
  assert.deepEqual(read(), layers);

  for (const n of [5, 3]) {
    const px = dots({ ...cls, frames: n }, 10);
    forget();
    writeFileSync(file, edit(px));
    date(png, 32);
    const result = await saveStrip(slot, cls);
    assert.deepEqual(result.extra, n === 5 ? ['Frame 5'] : []);
    const want = new Uint8Array(ink.length);
    want.set(px.subarray(0, ink.length));
    assert.deepEqual(await pixels(), want);
    const checks = await checkSlot(readFileSync(png), slot, cls);
    assert.equal(checks.ok, n === 5);
    if (n === 3) assert.ok(checks.blocking.some(c => c.id === 'frames.allDrawn'));
  }

  const good = readFileSync(png);
  for (const [bad, message] of [[edit(ink).subarray(0, 100), /incomplete/], [edit(new Uint8Array(15 * h * 4), 15), /15x16/]]) {
    writeFileSync(file, bad);
    await assert.rejects(saveStrip(slot, cls), message);
    await assert.rejects(prepareStrip(slot, cls), message);
    assert.deepEqual(readFileSync(png), good);
    assert.deepEqual(read(), bad);
  }
  console.log('ok    RGBA fallback, grey, visible layers, extra frames, blank frames, partial saves and canvas errors');
}

async function watching() {
  const first = frameFile(id, 0);
  forget();
  writeFileSync(file, edit(dots(cls, 9)));
  await saveStrip(slot, cls);
  savedIn(file, dots(cls, 10));
  const drawn = () => versions().filter(([f]) => f !== 'source.json'), before = drawn();
  let error, result;
  const stop = await watchStrips({
    // Every drawing in the folder is looked at again after a second: only this one's counts.
    onSave: (who, r) => { if (who === id) result = r; },
    onError: (_, e) => { error = e; },
  });
  try {
    assert.deepEqual(drawn(), before);
    assert.deepEqual(await pixels(), dots(cls, 10));
    const until = async expected => {
      for (let n = 0; n < 300 && !error; n++) {
        if (samePixels(await pixels(), expected)) return;
        await wait(50);
      }
      throw error ?? new Error('Missed a save');
    };
    const own = edit(dots(cls, 20));
    writeFileSync(file + '.tmp', own);
    renameSync(file + '.tmp', file);
    await until(dots(cls, 20));

    // An old tab is heard as well, and nothing is settled by it.
    const made = dots(cls, 20);
    writeFileSync(first, await encodePixels(w, h, dots({ ...cls, frames: 1 }, 22), pal));
    for (let n = 0; n < 300 && !result?.conflict && !error; n++) await wait(50);
    if (error) throw error;
    assert.ok(result.conflict, 'the old tab was missed');
    assert.deepEqual(await pixels(), made);
    assert.deepEqual(read(), own);
    rmSync(first);

    // A slot that a pull brings while the desk runs is listened to like the others.
    const late = { ...slot, id: 'came.later', base: undefined };
    writeFileSync(`slots/${late.id}.json`, JSON.stringify(late));
    await prepareStrip(late, cls);
    writeFileSync(aseFile(late.id), edit(dots(cls, 25)));
    for (let n = 0; n < 300 && !error; n++) {
      if (existsSync(strip(late.id)) && samePixels(await readStrip(readFileSync(strip(late.id)), cls), dots(cls, 25))) break;
      if (n === 299) throw new Error('A slot that came later was missed');
      await wait(50);
    }
    if (error) throw error;
  } finally { stop(); }
  console.log('ok    startup leaves work alone, atomic Aseprite saves and old PNG tabs are both heard');
}

/** A drawing begun as numbered PNGs, then opened in its one file, with the old tab still about. */
async function twoVersions() {
  for (const [n, order] of ['file, then the old tab', 'the old tab, then the file'].entries()) {
    for (const keep of ['file', 'frames']) {
      const s = { ...slot, id: `two.${n}.${keep}`, base: undefined };
      const doc = aseFile(s.id), art = strip(s.id), dir = framesDir(s.id);
      const old = f => frameFile(s.id, f);
      const shown = async () => readStrip(readFileSync(art), cls);
      const inFile = () => readAse(readFileSync(doc)).px;
      const numbered = async px => {
        for (let f = 0; f < frames; f++) writeFileSync(old(f), await encodePixels(w, h, px.subarray(f * w * h * 4, (f + 1) * w * h * 4), pal));
      };
      const files = () => readdirSync(dir).filter(f => f !== 'source.json').sort();
      const copies = () => files().filter(f => f.startsWith('replaced-'));
      mkdirSync(dir, { recursive: true });
      await numbered(dots(cls, 1));
      assert.ok((await saveStrip(s, cls)).joined);
      await prepareStrip(s, cls);
      assert.deepEqual(inFile(), dots(cls, 1));

      // Drawn on in the file: the frames it was made of are behind now, and that is no question.
      savedIn(doc, dots(cls, 5));
      assert.ok((await saveStrip(s, cls)).joined);
      // Aseprite asks as the old tab is closed, and it is saved as it was.
      await numbered(dots(cls, 1));
      assert.equal((await saveStrip(s, cls)).conflict, undefined);
      assert.deepEqual(await shown(), dots(cls, 5));

      // Now both have something of their own. Whatever the clocks say of it.
      const mine = dots(cls, 7), theirs = dots(cls, 1);
      theirs.set(dots({ ...cls, frames: 1 }, 12), 2 * w * h * 4);
      if (n) { await numbered(theirs); await saveStrip(s, cls); savedIn(doc, mine); } else { savedIn(doc, mine); await saveStrip(s, cls); await numbered(theirs); }
      for (const [i, f] of [doc, art, old(0), old(2)].entries()) date(f, 30 + (i * 7 + n) % 4);
      const before = { art: readFileSync(art), doc: readFileSync(doc) }, was = files();
      for (const run of [saveStrip, prepareStrip, saveStrip]) {
        const { conflict } = await run(s, cls);
        assert.deepEqual(conflict.frames, [1, 2, 3, 4], `${order}: every frame that is not the same in both`);
        assert.deepEqual(conflict.versions.map(v => v.which), ['file', 'frames']);
        assert.equal(conflict.why, 'frames');
        assert.deepEqual(readFileSync(art), before.art, 'nothing is picked by itself');
        assert.deepEqual(readFileSync(doc), before.doc);
        assert.deepEqual(files(), was);
      }
      const { conflict } = await saveStrip(s, cls);
      assert.deepEqual([await version(s, cls, 'file'), await version(s, cls, 'frames')], [mine, theirs]);
      await assert.rejects(pickVersion(s, cls, keep, '12ab'), /saved again/);
      await assert.rejects(pickVersion(s, cls, 'picture', conflict.key), /not one of the versions/);
      assert.deepEqual(readFileSync(art), before.art);

      const gone = readAse(readFileSync(doc)).mark;
      const { away } = await pickVersion(s, cls, keep, conflict.key);
      const want = keep === 'file' ? mine : theirs, other = keep === 'file' ? theirs : mine;
      assert.deepEqual(await shown(), want);
      assert.deepEqual(inFile(), want);
      // The other one is in a copy of its own, and the pick says which.
      assert.deepEqual(away.map(a => a.which), [keep === 'file' ? 'frames' : 'file']);
      assert.deepEqual(copies(), [away[0].name]);
      assert.deepEqual(await version(s, cls, away[0].name), other);
      for (let f = 0; f < frames; f++) assert.deepEqual(await readStrip(readFileSync(old(f)), { w, h, frames: 1 }), theirs.slice(f * w * h * 4, (f + 1) * w * h * 4));
      assert.equal((await saveStrip(s, cls)).conflict, undefined);
      assert.deepEqual(await shown(), want);

      // Fetched back: the one that was picked gives way in the same manner, and back once more.
      const swapped = await bringBack(s, cls, away[0].name);
      assert.deepEqual([await shown(), inFile()], [other, other]);
      assert.equal((await saveStrip(s, cls)).conflict, undefined);
      assert.deepEqual(swapped.away.map(a => a.which), ['file']);
      const again1 = await bringBack(s, cls, swapped.away[0].name);
      assert.deepEqual([await shown(), inFile()], [want, want]);
      assert.equal((await saveStrip(s, cls)).conflict, undefined);
      assert.ok(again1.away.every(a => copies().includes(a.name)));
      for (const bad of ['replaced-never.png', '../x.png', 'frame-1.png', 'source.json']) await assert.rejects(bringBack(s, cls, bad), /not there/);

      if (keep === 'frames') {
        // Aseprite still has the file that gave way, and saves it with one more stroke.
        const again = mine.slice(), now = readAse(readFileSync(doc)).mark;
        assert.notEqual(now, gone);
        again.set([1, 2, 3, 255], 4 * 40);
        writeFileSync(doc, edit(again, w, gone));
        const asked = (await saveStrip(s, cls)).conflict;
        assert.deepEqual([asked.why, ...asked.versions.map(v => v.which)], ['tab', 'file', 'picture'], 'the file that gave way does not come back by itself');
        assert.deepEqual(await shown(), want);
        // The new file with one more stroke is no question.
        const on = theirs.slice();
        on.set([1, 2, 3, 255], 4 * 40);
        writeFileSync(doc, edit(on, w, now));
        assert.equal((await saveStrip(s, cls)).conflict, undefined);
        assert.deepEqual(await shown(), on);
        // Everything the other one had, drawn again by hand: no old tab was saved, so nothing is asked.
        writeFileSync(doc, edit(mine, w, now));
        assert.equal((await saveStrip(s, cls)).conflict, undefined);
        assert.deepEqual(await shown(), mine);
        // Picked the other way after all: nothing is asked about it again.
        writeFileSync(doc, edit(again, w, gone));
        const { conflict } = await saveStrip(s, cls);
        await pickVersion(s, cls, 'file', conflict.key);
        assert.equal((await saveStrip(s, cls)).conflict, undefined);
        assert.deepEqual(await shown(), again);
      }

      // Drawn on after that, and the old tab once more.
      savedIn(doc, dots(cls, 15));
      assert.ok((await saveStrip(s, cls)).joined);
      assert.deepEqual(await shown(), dots(cls, 15));
      await numbered(dots(cls, 18));
      assert.ok((await saveStrip(s, cls)).conflict);
      await assert.rejects(pickVersion(s, cls, keep, conflict.key), /saved again/);
      assert.deepEqual(await shown(), dots(cls, 15));
    }
  }
  console.log('ok    the file and the old frames, saved in either order: every frame that differs is named, each version is kept, the pick counts');
}

async function migration() {
  const s = { ...slot, id: 'test' };
  const a = frameFile(s.id, 1), b = strip(s.id);
  mkdirSync(framesDir(s.id), { recursive: true });
  const old = await encodePixels(w, h, dots({ ...cls, frames: 1 }), pal);
  writeFileSync(a, old);
  date(a, 1);
  writeFileSync(b, await encodePixels(w, h * frames, dots(cls, 12), pal));
  date(b, 2);
  await saveStrip(s, cls);
  assert.deepEqual(readdirSync(framesDir(s.id)), ['frame-2.png']);
  await prepareStrip(s, { ...cls, fps: 6 });
  const doc = readAse(readFileSync(aseFile(s.id)));
  assert.deepEqual(doc.ms, [167, 167, 167, 167]);
  assert.deepEqual(doc.px, dots(cls, 12));
  assert.deepEqual(readFileSync(a), Buffer.from(old));
  assert.ok(!existsSync(frameFile(s.id, 0)));
  // The frame that gave way to the newer strip was never in the document: that is asked, not assumed.
  assert.deepEqual((await saveStrip(s, cls)).conflict.frames, [2]);
  console.log('ok    newer strip wins without filling or overwriting numbered files, fractional frame times round');
}

// Exercise the actual request handler in a child with no listener, GUI or gh.
// The isolated desk has its own work folder and two slots.
async function deskTest(home) {
  const root = resolve('fixture');
  mkdirSync(root);
  for (const name of ['lib', 'desk', 'palette', 'classes.json', 'package.json', 'scripts/desk.mjs',
    'scripts/scaffold.mjs', 'scripts/done.mjs', 'slots/icon.coin.spin.json', 'slots/pet.tomato.idle.json', 'art/icon.tomato@1x.png'])
    cpSync(join(home, name), join(root, name), { recursive: true });
  writeFileSync(join(root, 'lib/open.mjs'), `
    import assert from 'node:assert/strict';
    export const findAseprite = () => true;
    export const openFile = () => assert.fail('unexpected browser');
    export function openAseprite(files) {
      assert.match(files.join(), /^work\\/(icon\\.coin\\.spin|old\\.frames)\\/\\1\\.aseprite$/);
      return true;
    }
  `);
  writeFileSync(join(root, 'lib/codexpets.mjs'), 'export const petNames = () => [], petSheet = () => null;');
  const options = { cwd: root, encoding: 'utf8', timeout: 8000,
    env: { ...process.env, PATH: '', DESK_PORT: '0', DESK_ORIGINS: '' } };
  const output = execFileSync(process.execPath, ['scripts/scaffold.mjs', 'pet.tomato.idle', '--no-open'], options);
  assert.match(output, /pet.tomato.idle\.aseprite/);
  const pet = readAse(readFileSync(join(root, aseFile('pet.tomato.idle'))));
  assert.ok(pet.px.some(Boolean));
  assert.deepEqual(pet.ms, slots.find(s => s.id === 'pet.tomato.idle').ms);
  writeFileSync(join(root, 'passing.aseprite'), edit(dots(cls, 7)));
  writeFileSync(join(root, 'wrong.aseprite'), edit(new Uint8Array(15 * h * 4), 15));
  writeFileSync(join(root, 'extra.aseprite'), edit(dots({ ...cls, frames: 5 })));
  writeFileSync(join(root, 'slots/old.frames.json'), JSON.stringify({ ...slot, id: 'old.frames', base: undefined, sketch: undefined }));
  for (let n = 1; n <= 5; n++) writeFileSync(join(root, `seven-${n}.png`), await encodePixels(w, h, dots({ ...cls, frames: 1 }, n === 5 ? 9 : 7), pal));
  execFileSync(process.execPath, ['--input-type=module'], { ...options, timeout: 20000, input: `
    import assert from 'node:assert/strict';
    import { Server } from 'node:http';
    import { copyFileSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
    import { setTimeout as wait } from 'node:timers/promises';
    import { readAse, writeAse } from './lib/ase.mjs';
    import { palette } from './lib/work.mjs';
    process.argv.push('desk', '--no-sync', '--no-app', '--no-open');
    let handle, ready;
    Server.prototype.listen = function (port, host, start) {
      handle = this.listeners('request')[0];
      ready = start();
    };
    await import('./scripts/desk.mjs');
    await ready;
    const headers = { host: '127.0.0.1:0', origin: 'http://127.0.0.1:0', 'x-art-desk': '1' };
    async function request(url, method = 'GET', status = 200) {
      let body;
      const res = {
        setHeader(k, v) { this[k] = v; },
        writeHead(code) { this.code = code; },
        end(value) { body = value; },
      };
      await handle({ url, method, headers }, res);
      assert.equal(res.code, status, String(body));
      return url === '/' ? res : url.endsWith('.png') ? body : JSON.parse(body);
    }
    // Any page can send a browser here with an address nobody can read.
    for (const bad of ['/%', '/api/state%E0%A4%A', '/art/%ff.png', '//']) await request(bad, 'GET', 400);
    await request('/api/state');
    const page = await request('/');
    assert.equal(page['content-security-policy'], "frame-ancestors 'self' https://shanejli.com https://www.shanejli.com");
    const file = 'work/icon.coin.spin/icon.coin.spin.aseprite';
    const png = 'art/icon.coin.spin@1x.png';
    const start = () => request('/api/start/icon.coin.spin', 'POST');
    for (const created of [true, false])
      assert.deepEqual(await start(), { created, opened: true, frames: 4, file, split: false, one: true });
    async function until(check) {
      for (let n = 0; n < 60; n++) {
        const s = (await request('/api/state')).slots.find(s => s.id === 'icon.coin.spin');
        if (check(s)) return s;
        await wait(50);
      }
      assert.fail('no desk update');
    }
    copyFileSync('extra.aseprite', file);
    const s = await until(s => s.phase === 'passing' && s.framed.extra.length);
    assert.deepEqual(s.framed.extra, ['Frame 5']);
    assert.equal(s.framed.file, file);
    const before = readFileSync(png);
    copyFileSync('wrong.aseprite', file);
    await until(s => s.error?.includes('15x16'));
    await request('/api/done/icon.coin.spin', 'POST', 409);
    assert.deepEqual(readFileSync(png), before);
    copyFileSync('passing.aseprite', file);
    // That save plays at 333 ms a frame, the app at the slot's. One press puts that right and nothing else.
    const odd = await until(s => s.framed.fileMs);
    assert.deepEqual(odd.framed.fileMs, [333, 333, 333, 333]);
    const drawn = readAse(readFileSync(file)).px;
    await request('/api/times/icon.coin.spin', 'POST');
    assert.deepEqual(readAse(readFileSync(file)).ms, [100, 100, 100, 100]);
    assert.deepEqual(readAse(readFileSync(file)).px, drawn);
    await until(s => !s.framed.fileMs);
    await request('/api/times/icon.tomato', 'POST', 404);
    assert.ok((await request('/api/done/icon.coin.spin', 'POST')).done);
    assert.notDeepEqual(readFileSync(png), before);
    await until(s => s.phase === 'done' && !s.error && !s.framed.extra.length);

    // A drawing begun as numbered frames: said once, then opened.
    const old = 'work/old.frames/', doc = old + 'old.frames.aseprite', strip = 'art/old.frames@1x.png';
    const frame = (n, from) => copyFileSync('seven-' + from + '.png', old + 'frame-' + n + '.png');
    mkdirSync(old, { recursive: true });
    for (const n of [1, 2, 3, 4]) frame(n, n);
    const ask = (verb, status) => request('/api/' + verb + '/old.frames', 'POST', status);
    const now = async () => (await request('/api/state')).slots.find(s => s.id === 'old.frames');
    async function see(check) {
      for (let n = 0; n < 80; n++) { const s = await now(); if (check(s)) return s; await wait(50); }
      assert.fail('no desk update: ' + JSON.stringify(await now()));
    }
    await see(s => s.phase === 'passing');
    // Every press says it, however often and however late. Only the page's own answer makes the file.
    for (const ms of [0, 0, 1100]) {
      await wait(ms);
      const said = await ask('start', 409);
      assert.ok(said.first && /any old frame tab is open/.test(said.error));
    }
    headers.origin = 'https://shanejli.com';
    await ask('first', 403);
    assert.ok((await ask('start', 409)).first);
    headers.origin = 'http://127.0.0.1:0';
    assert.ok(!readdirSync(old).includes('old.frames.aseprite'), 'nothing is made before it was read');
    // Two presses in one moment are one after the other.
    const pressed = await Promise.all([ask('first'), ask('first')]);
    assert.deepEqual(pressed.map(p => p.created), [true, false]);
    assert.ok(!(await now()).conflict);
    await request('/version/old.frames/file.png', 'GET', 404);

    // Two of its files hold something of their own: nothing goes on until one is picked, whatever is pressed.
    const fresh = readAse(readFileSync(doc)), size = fresh.w * fresh.h * 4;
    const px = Uint8Array.from(fresh.px);
    px.set(readAse(readFileSync('passing.aseprite')).px.subarray(size, size * 2), size);
    writeFileSync(doc, writeAse({ id: 'old.frames', w: fresh.w, h: fresh.h, ms: fresh.ms, palette: palette(), px, mark: fresh.mark }));
    frame(2, 5);
    const two = await see(s => s.conflict);
    assert.deepEqual([two.conflict.frames, two.conflict.versions.map(v => v.which)], [[2], ['file', 'frames']]);
    const was = readFileSync(strip), made = readFileSync(doc);
    assert.match((await ask('done', 409)).error, /more than one version/);
    assert.equal((await ask('start')).created, false);
    assert.deepEqual([readFileSync(strip), readFileSync(doc)], [was, made]);
    assert.equal((await now()).phase, 'passing');
    const both = [];
    for (const which of ['file', 'frames']) both.push(await request('/version/old.frames/' + which + '.png'));
    assert.notDeepEqual(both[0], both[1]);
    const pick = (which, key, status) => request('/api/keep/old.frames/' + which + '/' + key, 'POST', status);
    await pick('file', '12ab', 409);
    await pick('neither', two.conflict.key, 404);
    await pick('picture', two.conflict.key, 409);
    headers['x-art-desk'] = '0';
    await pick('file', two.conflict.key, 403);
    headers['x-art-desk'] = '1';
    const { away } = await pick('frames', two.conflict.key);
    assert.deepEqual(readFileSync(strip), both[1]);
    const after = await see(s => !s.conflict && s.phase === 'passing');
    // The other one is named, shown, and comes back; for another page none of that is there.
    assert.deepEqual([away.length, away[0].which, after.kept.map(k => k.name)], [1, 'file', [away[0].name]]);
    assert.deepEqual(await request('/version/old.frames/' + away[0].name + '.png'), both[0]);
    for (const name of ['replaced-x.png', '..%2Fx.png', 'source.json']) await request('/api/back/old.frames/' + name, 'POST', name.includes('%') ? 404 : 409);
    headers.origin = 'https://shanejli.com';
    await request('/version/old.frames/' + away[0].name + '.png', 'GET', 403);
    await request('/api/back/old.frames/' + away[0].name, 'POST', 403);
    headers.origin = 'http://127.0.0.1:0';
    await request('/api/back/old.frames/' + away[0].name, 'POST');
    assert.deepEqual(readFileSync(strip), both[0]);
    await see(s => !s.conflict && s.phase === 'passing' && s.kept.length === 2);

    // An old frame file that is no frame of it is named, and holds nothing up.
    copyFileSync(strip, old + 'frame-3.png');
    const passed = new Date(Date.now() - 60000);
    utimesSync(old + 'frame-3.png', passed, passed);
    const odd2 = await see(s => s.left);
    assert.deepEqual(odd2.left, [{ name: 'frame-3.png', why: 'is 16x64, not 16x16' }]);
    assert.ok(!odd2.error && !odd2.conflict);
    assert.equal((await ask('start')).created, false);
    assert.ok((await ask('done')).done);
    process.exit(0);
  ` });

  // The same in a terminal: said first, made only with --closed, and never marked done with two versions.
  const id = 'pet.tomato.idle', work = join(root, framesDir(id)), doc = join(root, aseFile(id));
  const terminal = (...args) => { try { return [0, execFileSync(process.execPath, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })]; } catch (e) { return [e.status, `${e.stdout}${e.stderr}`]; } };
  cpSync(join(home, 'scripts/frames.mjs'), join(root, 'scripts/frames.mjs'));
  rmSync(work, { recursive: true });
  mkdirSync(work);
  writeFileSync(join(work, 'frame-2.png'), await encodePixels(24, 24, dots({ w: 24, h: 24, frames: 1 }, 7), pal));
  for (const words of [['scripts/scaffold.mjs', id, '--no-open'], ['scripts/frames.mjs', id, '--no-open']]) for (let n = 0; n < 2; n++) {
    const [code, said] = terminal(...words);
    assert.equal(code, 2, said);
    assert.match(said, /any old frame tab is open[\s\S]*Nothing was made yet[\s\S]*--closed/);
    assert.deepEqual(readdirSync(work), ['frame-2.png']);
  }
  assert.equal(terminal('scripts/scaffold.mjs', id, '--no-open', '--closed')[0], 0);
  const made = readAse(readFileSync(doc)), mine = made.px.slice();
  mine.set(rgba(pal[9]), 24 * 5 * 4);
  writeFileSync(doc, writeAse({ id, w: made.w, h: made.h, ms: made.ms, palette: pal, px: mine, mark: made.mark }));
  writeFileSync(join(work, 'frame-2.png'), await encodePixels(24, 24, dots({ w: 24, h: 24, frames: 1 }, 11), pal));
  const art = readFileSync(join(root, strip(id)));
  const [code, said] = terminal('scripts/done.mjs', id);
  assert.equal(code, 1);
  assert.match(said, /more than one version of this drawing\. Open the desk and pick/);
  assert.equal(terminal('scripts/scaffold.mjs', id, '--no-open')[0], 1);
  assert.deepEqual([readFileSync(join(root, strip(id))), JSON.parse(readFileSync(join(root, `slots/${id}.json`))).status], [art, slots.find(s => s.id === id).status]);
  console.log('ok    a terminal says the move too, and neither opens nor marks done what has two versions');
  console.log('ok    scaffold base, HTML frame policy, Start, passing, extras, errors and Mark done before the watcher');
  console.log('ok    unreadable addresses answered, the move to one file said at every press, versions shown, picked and brought back, an odd old frame left out');
}

const home = process.cwd();
mkdirSync('.desk', { recursive: true });
const dir = mkdtempSync(resolve('.desk', 'strip-test-'));
try {
  for (const name of ['art', 'slots', 'palette']) mkdirSync(join(dir, name));
  for (const name of ['classes.json', 'palette/resurrect-64.hex', ...slots.map(s => `slots/${s.id}.json`)])
    copyFileSync(name, join(dir, name));
  process.chdir(dir);
  await everySlot();
  await ownership();
  await saves();
  await watching();
  await twoVersions();
  await migration();
  await deskTest(home);
} finally {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
}
