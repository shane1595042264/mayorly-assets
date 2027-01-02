// Exercise Start working and save in an empty copy. No drawing or work file comes from the desk.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readAse, writeAse } from '../lib/ase.mjs';
import { aseFile, prepareAvatar, saveAvatar, watchDocuments } from '../lib/avatar-work.mjs';
import { encodePixels } from '../lib/frames.mjs';
import { loadPalette, parsePNG } from '../lib/validate.mjs';
import { observe } from '../lib/work.mjs';

const ids = ['vt.body', 'vt.eyes.open', 'vt.mouth.rest', 'vt.leaves', 'vt.body.hop', 'vt.body.in', 'vt.mouth.laugh', 'vt.throw.can'];
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const { classes } = json('classes.json');
const palette = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
function args(id) {
  const slot = json(`slots/${id}.json`);
  return [slot, classes[slot.class]];
}
const open = (id) => prepareAvatar(...args(id));
const save = (id) => saveAvatar(...args(id));
const strip = (id) => `art/${id}@1x.png`;
const png = async (id) => (await parsePNG(readFileSync(strip(id)))).px;
const bytes = (id) => readFileSync(aseFile(id));
const past = Date.now() - 600_000;
const date = (file, n) => { const at = new Date(past + n * 1000); utimesSync(file, at, at); };

// One 2x2 block per frame. Give each its own colour so a wrong frame shows up.
const rgba = (i, a = 255) => [palette[i] >> 16, palette[i] >> 8 & 255, palette[i] & 255, a];
function blocks(...frames) {
  const px = new Uint8Array(64 * 64 * frames.length * 4);
  frames.forEach(([x, y, i], f) => {
    for (const row of [y, y + 1]) for (const col of [x, x + 1])
      px.set(rgba(i), ((f * 64 + row) * 64 + col) * 4);
  });
  return px;
}
async function put(id, px) {
  writeFileSync(strip(id), await encodePixels(64, px.length / (64 * 4), px, palette));
}
// A save in the tab that has this file open: Aseprite keeps the desk's mark.
function edit(id, px, w = 64, mark = existsSync(aseFile(id)) ? readAse(bytes(id)).mark : undefined) {
  const ms = Array(px.length / (w * 64 * 4)).fill(170);
  const blank = new Uint8Array(px.length);
  const data = writeAse({ id, w, h: 64, ms, palette, px, under: blank, over: blank, mark });
  data.write('my pixels', data.indexOf('draw here'));
  writeFileSync(aseFile(id), data);
}

// Rename one guide in memory to see its pixels through the same reader that normally omits them.
function visible(id, over = false) {
  const data = bytes(id);
  const i = data.indexOf(over ? 'over it, only to see' : 'the tomato, only to see');
  assert.ok(i >= 0);
  data.write('x', i);
  const { px, w, h } = readAse(data);
  return (x, y, f = 0) => {
    const off = ((f * h + y) * w + x) * 4;
    return [...px.subarray(off, off + 4)];
  };
}

const home = process.cwd();
mkdirSync('.desk', { recursive: true });
const dir = mkdtempSync(resolve('.desk', 'avatar-work-'));
try {
  for (const name of ['art', 'slots', 'palette']) mkdirSync(join(dir, name));
  for (const file of ['classes.json', 'palette/resurrect-64.hex', ...ids.map(id => `slots/${id}.json`)])
    copyFileSync(file, join(dir, file));
  process.chdir(dir);

  const body = 'vt.body', eyes = 'vt.eyes.open', mouth = 'vt.mouth.rest';
  assert.ok((await open(body)).created);
  assert.ok((await png(body)).every(v => !v) && readAse(bytes(body)).px.every(v => !v));
  const ruler = visible(body);
  for (const [x, y] of [[10, 22], [11, 22], [10, 23], [53, 22], [10, 59], [53, 59], [32, 0], [32, 63], [0, 59], [63, 59]])
    assert.deepEqual(ruler(x, y), rgba(6));
  assert.equal(ruler(12, 22)[3], 0);
  assert.equal(ruler(32, 32)[3], 0);
  await open('vt.throw.can');
  assert.equal(readAse(bytes('vt.throw.can')).layers.length, 2);
  assert.deepEqual(visible('vt.throw.can')(23, 23), rgba(6));
  console.log('ok    the first body and a throw open with a ruler and no ink');

  const red = blocks([28, 46, 12]);
  date(strip(body), 1);
  edit(body, red);
  date(aseFile(body), 2);
  assert.ok((await save(body)).joined);
  assert.deepEqual(await png(body), red);
  await open(body);
  assert.equal(readAse(bytes(body)).layers[0].name, 'my pixels');
  // The running desk has to notice work started from tf scaffold in another terminal.
  let close, timeout;
  try {
    let saved, failed;
    const joined = new Promise((resolve, reject) => { saved = resolve; failed = reject; });
    close = await watchDocuments({
      onSave: (id, result) => { if (result.joined) saved(id); },
      onError: (_, error) => failed(error),
    });
    await open(eyes);
    const ink = blocks([20, 35, 1]);
    edit(eyes, ink);
    timeout = setTimeout(() => failed(new Error('The new work folder was missed.')), 5000);
    assert.equal(await joined, eyes);
    assert.deepEqual(await png(eyes), ink);
  } finally {
    clearTimeout(timeout);
    close?.();
  }
  console.log('ok    a new work folder is watched without restarting the desk');
  await open(mouth);
  assert.deepEqual(visible(mouth)(28, 46), rgba(12));
  assert.deepEqual(visible(mouth, true)(20, 35), rgba(1, 90));
  const fresh = bytes(mouth);
  await put(eyes, blocks([20, 35, 2]));
  await open(mouth);
  assert.deepEqual(bytes(mouth), fresh, 'a recent file stays untouched');

  // A newer save while closed keeps the layer and its timing. Both guides change around it.
  const own = blocks([31, 48, 9]);
  date(strip(mouth), 3);
  edit(mouth, own);
  date(aseFile(mouth), 4);
  await open(mouth);
  const doc = readAse(bytes(mouth));
  assert.equal(doc.layers[0].name, 'my pixels');
  assert.deepEqual(doc.ms, [170]);
  assert.deepEqual(doc.px, own);
  assert.deepEqual(await png(mouth), own);
  assert.deepEqual(visible(mouth)(28, 46), rgba(12));
  assert.deepEqual(visible(mouth, true)(20, 35), rgba(2, 90));
  console.log('ok    saves export only the drawing and reopening refreshes both guides');

  const leaves = blocks([21, 12, 30], [21, 13, 31]);
  await put('vt.leaves', leaves);
  await open('vt.leaves');
  assert.deepEqual(readAse(bytes('vt.leaves')).px, leaves);
  assert.deepEqual(readAse(bytes('vt.leaves')).ms, [900, 900]);
  await open('vt.body.hop');
  const hop = visible('vt.body.hop', true);
  assert.deepEqual(hop(20, 38, 0), rgba(2, 90));
  assert.deepEqual(hop(20, 28, 2), rgba(2, 90));
  assert.deepEqual(hop(21, 7, 2), rgba(30, 90));
  await open('vt.body.in');
  const enter = visible('vt.body.in', true);
  assert.equal(enter(20, 39, 2)[3], 0);
  assert.deepEqual(enter(20, 31, 3), rgba(2, 90));
  await put('vt.body.hop', blocks([28, 45, 10], [28, 37, 11], [28, 35, 12], [28, 44, 13]));
  await open('vt.mouth.laugh');
  const laugh = visible('vt.mouth.laugh');
  assert.deepEqual(laugh(28, 42, 0), rgba(10));
  assert.deepEqual(laugh(28, 42, 1), rgba(11));
  console.log('ok    the face rides the body, the leaves follow and a moving mouth sees the right body frame');

  const old = bytes(mouth), incoming = blocks([29, 46, 11]);
  date(aseFile(mouth), 5);
  await put(mouth, incoming);
  date(strip(mouth), 6);
  assert.ok(!(await save(mouth)).joined);
  assert.deepEqual(bytes(mouth), old);
  assert.deepEqual(await png(mouth), incoming);
  await open(mouth);
  assert.deepEqual(readAse(bytes(mouth)).px, incoming);
  const work = join('work', mouth);
  const backup = readdirSync(work).find(f => /^replaced-.*\.aseprite$/.test(f));
  assert.ok(backup);
  assert.deepEqual(readFileSync(join(work, backup)), old);

  edit(mouth, blocks([31, 48, 9], [32, 49, 8]));
  date(aseFile(mouth), 7);
  assert.deepEqual((await save(mouth)).extra, ['Frame 2']);
  assert.deepEqual(await png(mouth), own);
  assert.equal(readAse(bytes(mouth)).frames, 2);
  const good = readFileSync(strip(mouth));
  const { mark } = readAse(bytes(mouth));
  writeFileSync(aseFile(mouth), bytes(mouth).subarray(0, 120));
  await assert.rejects(save(mouth), /incomplete/);
  assert.deepEqual(readFileSync(strip(mouth)), good);
  edit(mouth, new Uint8Array(63 * 64 * 4), 63, mark);
  const wrong = bytes(mouth);
  await assert.rejects(save(mouth), /63x64/);
  await assert.rejects(open(mouth), /63x64/);
  assert.deepEqual(bytes(mouth), wrong);
  assert.deepEqual(readFileSync(strip(mouth)), good);
  console.log('ok    incoming strips, extra frames, partial saves and a changed canvas');
} finally {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
}

// A notice the system never gave: the file is heard of all the same, and one that was given is heard once.
{
  const dir = mkdtempSync(join(tmpdir(), 'art-desk-unheard-')), file = join(dir, 'a.aseprite'), other = join(dir, 'b.aseprite');
  const names = [];
  let tell;
  writeFileSync(file, '1');
  const stop = observe(dir, [file, other], name => names.push(name), (_, heard) => { tell = heard; return { on() { return this; }, close() {} }; });
  try {
    writeFileSync(other, 'told');
    tell('change', 'b.aseprite');
    writeFileSync(file, 'saved without a word');
    for (let i = 0; i < 100 && names.length < 2; i++) await sleep(100);
    await sleep(3200);
    assert.deepEqual(names, ['b.aseprite', 'a.aseprite']);
  } finally { stop(); rmSync(dir, { recursive: true, force: true }); }
  console.log('ok    a save the system said nothing of is heard within seconds');
}
