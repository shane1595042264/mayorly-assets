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
import { pickVersion, prepareStrip, saveStrip, versions as twoStrips, watchStrips } from '../lib/strip-work.mjs';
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
const edit = (px, width = w) => writeAse({ id, w: width, h, ms: Array(px.length / (4 * width * h)).fill(333), px, palette: pal });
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

  const own = edit(dots(cls, 20));
  writeFileSync(file, own);
  date(file, 12);
  await put(dots(cls, 10), 11);
  const before = versions();
  assert.ok((await saveStrip(slot, cls)).joined);
  assert.deepEqual(versions(), before);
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
  const backups = readdirSync(folder).filter(f => /^replaced-\d+\.aseprite$/.test(f));
  assert.equal(backups.length, 1);
  assert.deepEqual(readFileSync(join(folder, backups[0])), own);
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

async function saves() {
  const soft = dots(cls);
  soft.set([1, 2, 3, 123]);
  const many = dots(cls);
  for (let i = 0; i < 256; i++) many.set([1, i, 2, 255], 4 * i);
  for (const px of [soft, many]) {
    const bytes = edit(px);
    assert.equal(bytes.readUInt16LE(12), 32);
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
  writeFileSync(file, layers);
  date(png, 31);
  await saveStrip(slot, cls);
  top.set([1, 2, 3, 255]);
  assert.deepEqual(await pixels(), top);
  assert.deepEqual(read(), layers);

  for (const n of [5, 3]) {
    const px = dots({ ...cls, frames: n }, 10);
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
  writeFileSync(file, edit(dots(cls, 10)));
  date(file, 41);
  date(png, 40);
  const before = versions();
  let error, result;
  const stop = await watchStrips({
    // Every drawing in the folder is looked at again after a second: only this one's counts.
    onSave: (who, r) => { if (who === id) result = r; },
    onError: (_, e) => { error = e; },
  });
  try {
    assert.deepEqual(versions(), before);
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
      const numbered = async (px, at) => {
        for (let f = 0; f < frames; f++) {
          writeFileSync(old(f), await encodePixels(w, h, px.subarray(f * w * h * 4, (f + 1) * w * h * 4), pal));
          date(old(f), at);
        }
      };
      const draw = (px, at) => { writeFileSync(doc, edit(px)); date(doc, at); };
      mkdirSync(dir, { recursive: true });
      await numbered(dots(cls, 1), 1);
      assert.ok((await saveStrip(s, cls)).joined);
      await prepareStrip(s, cls);
      assert.deepEqual(readAse(readFileSync(doc)).px, dots(cls, 1));

      // Drawn on in the file: the frames it was made of are behind now, and that is no question.
      draw(dots(cls, 5), 10);
      date(art, 9);
      assert.ok((await saveStrip(s, cls)).joined);
      // Aseprite asks as the old tab is closed, and it is saved as it was.
      await numbered(dots(cls, 1), 20);
      assert.equal((await saveStrip(s, cls)).conflict, undefined);
      assert.deepEqual(await shown(), dots(cls, 5));

      // Now both have something of their own, moments apart.
      const mine = dots(cls, 7), theirs = dots(cls, 1);
      theirs.set(dots({ ...cls, frames: 1 }, 12), 2 * w * h * 4);
      if (n) { await numbered(theirs, 30); await saveStrip(s, cls); draw(mine, 31); } else { draw(mine, 30); date(art, 29); await saveStrip(s, cls); await numbered(theirs, 31); }
      const before = { art: readFileSync(art), doc: readFileSync(doc) };
      const files = readdirSync(dir).sort();
      for (const run of [saveStrip, prepareStrip, saveStrip]) {
        const { conflict } = await run(s, cls);
        assert.deepEqual(conflict.frames, [3], `${order}: the one frame of the old tab that is new`);
        assert.deepEqual(readFileSync(art), before.art, 'nothing is picked by itself');
        assert.deepEqual(readFileSync(doc), before.doc);
        assert.deepEqual(readdirSync(dir).sort(), files);
      }
      const { conflict } = await saveStrip(s, cls);
      const both = await twoStrips(s, cls);
      assert.deepEqual([both.file, both.frames], [mine, theirs]);
      await assert.rejects(pickVersion(s, cls, keep, '1-2'), /saved again/);
      assert.deepEqual(readFileSync(art), before.art);

      await pickVersion(s, cls, keep, conflict.key);
      const want = keep === 'file' ? mine : theirs;
      assert.deepEqual(await shown(), want);
      assert.deepEqual(readAse(readFileSync(doc)).px, want);
      // The other one is still there.
      const kept = readdirSync(dir).filter(f => f.startsWith('replaced-'));
      assert.equal(kept.length, keep === 'file' ? 0 : 1);
      if (kept.length) assert.deepEqual(readAse(readFileSync(join(dir, kept[0]))).px, mine);
      for (let f = 0; f < frames; f++) assert.deepEqual(await readStrip(readFileSync(old(f)), { w, h, frames: 1 }), theirs.slice(f * w * h * 4, (f + 1) * w * h * 4));
      assert.equal((await saveStrip(s, cls)).conflict, undefined);
      assert.deepEqual(await shown(), want);

      if (keep === 'frames') {
        // Aseprite still has the file that gave way, and saves it with one more stroke.
        const again = mine.slice();
        again.set([1, 2, 3, 255], 4 * 40);
        draw(again, 800);
        assert.ok((await saveStrip(s, cls)).conflict, 'the file that gave way does not come back by itself');
        assert.deepEqual(await shown(), want);
        // The new file with one more stroke is no question.
        const on = theirs.slice();
        on.set([1, 2, 3, 255], 4 * 40);
        draw(on, 801);
        date(art, 800);
        assert.equal((await saveStrip(s, cls)).conflict, undefined);
        assert.deepEqual(await shown(), on);
        // Picked the other way after all: nothing is asked about it again.
        draw(again, 802);
        const { conflict } = await saveStrip(s, cls);
        await pickVersion(s, cls, 'file', conflict.key);
        assert.equal((await saveStrip(s, cls)).conflict, undefined);
        assert.deepEqual(await shown(), again);
      }

      // Drawn on after that, and the old tab once more.
      draw(dots(cls, 15), 900);
      date(art, 899);
      assert.ok((await saveStrip(s, cls)).joined);
      assert.deepEqual(await shown(), dots(cls, 15));
      await numbered(dots(cls, 18), 901);
      assert.ok((await saveStrip(s, cls)).conflict);
      await assert.rejects(pickVersion(s, cls, keep, conflict.key), /saved again/);
      assert.deepEqual(await shown(), dots(cls, 15));
    }
  }
  console.log('ok    the file and the old frames, saved in either order: nothing is settled, both are kept, the pick counts');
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
    import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
    import { setTimeout as wait } from 'node:timers/promises';
    import { readAse } from './lib/ase.mjs';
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
    for (const press of [1, 2]) {
      const said = await ask('start', 409);
      assert.ok(said.first && /close that tab/.test(said.error), 'a double click has not read it');
    }
    assert.ok(!readdirSync(old).includes('old.frames.aseprite'), 'nothing is made before it was read');
    await wait(1050);
    assert.ok((await ask('start')).created);
    assert.ok(!(await now()).conflict);
    await request('/version/old.frames/file.png', 'GET', 404);

    // Both saved: nothing goes on until one is picked, whatever is pressed.
    copyFileSync('passing.aseprite', doc);
    frame(2, 5);
    const two = await see(s => s.conflict?.frames.join() === '2');
    const was = readFileSync(strip), made = readFileSync(doc);
    assert.match((await ask('done', 409)).error, /two versions/);
    assert.equal((await ask('start')).created, false);
    assert.deepEqual([readFileSync(strip), readFileSync(doc)], [was, made]);
    assert.equal((await now()).phase, 'passing');
    const both = [];
    for (const which of ['file', 'frames']) both.push(await request('/version/old.frames/' + which + '.png'));
    assert.notDeepEqual(both[0], both[1]);
    const pick = (which, key, status) => request('/api/keep/old.frames/' + which + '/' + key, 'POST', status);
    await pick('file', '1-2', 409);
    await pick('neither', two.conflict.key, 404);
    headers['x-art-desk'] = '0';
    await pick('file', two.conflict.key, 403);
    headers['x-art-desk'] = '1';
    await pick('frames', two.conflict.key);
    assert.deepEqual(readFileSync(strip), both[1]);
    await see(s => !s.conflict && s.phase === 'passing');
    assert.ok((await ask('done')).done);
    process.exit(0);
  ` });
  console.log('ok    scaffold base, HTML frame policy, Start, passing, extras, errors and Mark done before the watcher');
  console.log('ok    unreadable addresses answered, the move to one file said once, two versions shown and Mark done waiting');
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
