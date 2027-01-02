/** Test the working documents with blocks of colour. Only Aseprite's batch check needs files. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { readAse, renewAse, writeAse, setTimes } from '../lib/ase.mjs';
import { samePixels } from '../lib/frames.mjs';
import { findAseprite } from '../lib/open.mjs';
import { loadPalette, parsePNG } from '../lib/validate.mjs';

const palette = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
const rgba = (i) => [palette[i] >> 16, palette[i] >> 8 & 255, palette[i] & 255, 255];
const id = 'vt.test', w = 8, h = 8, stride = w * h * 4;
const layers = ['draw here', 'the tomato, only to see', 'over it, only to see'];
function sample(n) {
  const px = new Uint8Array(stride * n), under = px.slice(), over = px.slice();
  for (let f = 0; f < n; f++) {
    px.set(rgba(f + 3), f * stride + 8);
    for (let i = 0; i < stride; i += 4) {
      under.set(rgba(10), f * stride + i);
      over.set(rgba(20), f * stride + i);
    }
  }
  return { id, w, h, palette, ms: [80, 120, 100, 110, 400].slice(0, n), px, under, over };
}

// Inspect the actual chunk bytes independently of the reader.
function chunks(bytes) {
  const all = [];
  for (let frame = 128; frame < bytes.length; frame += bytes.readUInt32LE(frame)) {
    const end = frame + bytes.readUInt32LE(frame);
    for (let p = frame + 16; p < end; p += bytes.readUInt32LE(p))
      all.push(bytes.subarray(p, p + bytes.readUInt32LE(p)));
  }
  return all;
}
const type = (chunk) => chunk.readUInt16LE(4);
const index = (chunk) => chunk.readUInt16LE(6);
for (const n of [1, 5]) {
  const data = sample(n), file = writeAse(data), doc = readAse(file);
  assert.deepEqual([doc.w, doc.h, doc.frames, doc.ms], [w, h, n, data.ms]);
  assert.deepEqual(doc.px, data.px);
  assert.deepEqual(doc.layers.map((l) => l.name), layers);
  assert.deepEqual(doc.layers.map((l) => l.flags), [3, 1, 1]);
  assert.deepEqual(doc.layers.map((l) => l.opacity), [255, 255, 90]);
  assert.equal(file.readUInt16LE(12), 32);
  assert.deepEqual([file.readUInt16LE(40), file.readUInt16LE(42)], [1, 1]);
  const pal = chunks(file).find((c) => type(c) === 0x2019);
  assert.equal(pal.readUInt32LE(6), 64);
  for (let i = 0; i < 64; i++) assert.deepEqual([...pal.subarray(28 + i * 6, 32 + i * 6)], rgba(i));
  const tag = chunks(file).find((c) => type(c) === 0x2018);
  assert.equal(tag.readUInt16LE(16), 0);
  assert.equal(tag.readUInt16LE(18), n - 1);
  assert.equal(tag.toString('utf8', 35), id);
  const guides = (b, i) => chunks(b).filter((c) => type(c) === 0x2005 && index(c) === i);
  assert.deepEqual(guides(file, 1).map((c) => c.readInt16LE(15)), Array(n).fill(-2));
  const changed = renewAse(file, { under: data.over, over: data.under });
  assert.deepEqual(readAse(changed).px, data.px);
  for (const [i, strip] of [[1, data.over], [2, data.under]]) {
    const cels = guides(changed, i);
    assert.deepEqual(cels.map((c) => c.readInt16LE(15)), Array(n).fill(i === 1 ? -2 : 0));
    assert.deepEqual(Buffer.concat(cels.map((c) => inflateSync(c.subarray(26)))), Buffer.from(strip));
  }
  const keep = (b) => chunks(b).filter((c) => type(c) !== 0x2005 || index(c) === 0);
  assert.deepEqual(keep(file), keep(changed));
  assert.throws(() => readAse(file.subarray(0, -1)));
}
assert.equal(readAse(writeAse({ ...sample(1), over: null })).layers.length, 2);
console.log('ok    Aseprite keeps the pencil in front of the tomato and both guides out of the strip');

// Build files in forms other than the one the desk writes.
const u16 = (...a) => Buffer.from(a.flatMap((v) => [v, v >> 8]));
const chunk = (kind, ...data) => {
  const bytes = Buffer.concat([u16(0, 0, kind), ...data]);
  bytes.writeUInt32LE(bytes.length, 0);
  return bytes;
};
function fixture(frames, depth = 32) {
  const header = Buffer.alloc(128);
  header.set(u16(0xa5e0, frames.length, w, h, depth, 1), 4);
  header[28] = 2;
  // The older frame count alone is enough when the new count is zero.
  const file = Buffer.concat([header, ...frames.map((parts) =>
    chunk(0xf1fa, u16(parts.length, 100, 0, 0, 0), ...parts))]);
  file.writeUInt32LE(file.length, 0);
  return file;
}
const layer = (name, flags = 3, level = 0, group = false, alpha = 255) =>
  chunk(0x2004, u16(flags, +group, level, 0, 0, 0, alpha, 0, name.length), Buffer.from(name));
const raw = (layer, x, y, w, h, px, alpha = 255, z = 0) =>
  chunk(0x2005, u16(layer, x, y), Buffer.from([alpha]), u16(0, z), Buffer.alloc(5), u16(w, h), Buffer.from(px));
const link = (layer, x, y, to) =>
  chunk(0x2005, u16(layer, x, y), Buffer.from([255]), u16(1, 0), Buffer.alloc(5), u16(to));
const at = (px, x, y) => [...px.subarray((y * w + x) * 4, (y * w + x + 1) * 4)];
{
  const own = [layer('ink'), layer('hidden', 2), layer('fold', 0, 0, true), layer('inside', 3, 1),
    layer('visible', 1, 0, true), layer('also ink', 1, 1), layer('soft', 3, 0, false, 127),
    raw(0, -1, 7, 2, 2, [0, 1, 2, 3].flatMap(rgba)), raw(1, 1, 7, 1, 1, rgba(2)),
    raw(3, 0, 7, 1, 1, rgba(3)), raw(5, 2, 2, 1, 1, rgba(4)),
    raw(6, 2, 3, 1, 1, rgba(5), 128), chunk(0x7654, Buffer.from('keep this'))];
  const file = fixture([[...own, layer(layers[1], 1)], [link(0, 7, 2, 0)], [link(0, 2, -1, 1)]]);
  const want = new Uint8Array(3 * stride);
  want.set(rgba(1), 7 * w * 4);
  want.set(rgba(4), (2 * w + 2) * 4);
  want.set([...rgba(5).slice(0, 3), 64], (3 * w + 2) * 4);
  want.set(rgba(0), stride + (2 * w + 7) * 4);
  want.set(rgba(2), stride + (3 * w + 7) * 4);
  want.set([...rgba(2), ...rgba(3)], 2 * stride + 2 * 4);
  assert.deepEqual(readAse(file).px, want);
  const changed = renewAse(file, sample(1));
  assert.deepEqual(readAse(changed).px, want);
  assert.deepEqual(chunks(changed).filter((c) => type(c) !== 0x2005 || index(c) !== 7), chunks(file));
  const stack = [layer('a'), layer('b'), raw(0, 1, 2, 1, 1, rgba(7)), raw(1, 1, 2, 1, 1, rgba(8), 255, -1)];
  assert.deepEqual(at(readAse(fixture([stack])).px, 1, 2), rgba(7));
  const soft = fixture([[layer('a'), layer('b'), raw(0, 0, 0, 1, 1, rgba(1), 254), raw(1, 0, 0, 1, 1, rgba(2), 254)]]);
  assert.equal(at(readAse(soft).px, 0, 0)[3], 254);
  assert.throws(() => readAse(fixture([[layer('loop'), link(0, 0, 0, 0)]])));
}
{
  const grey = readAse(fixture([[layer('grey'), raw(0, 0, 0, 1, 1, [46, 120])]], 16));
  assert.deepEqual(at(grey.px, 0, 0), [46, 46, 46, 120]);
  const old = (kind, rgb) => chunk(kind, u16(1), Buffer.from([1, 2, ...rgb, 0, 0, 0]));
  const modern = chunk(0x2019, u16(3, 0, 1, 0, 2, 0), Buffer.alloc(8),
    u16(1), Buffer.from([60, 40, 30, 127]), u16(1), Buffer.from('a'), u16(0), Buffer.from(rgba(1)));
  const file = fixture([[old(4, [1, 2, 3]), layer('ink'), raw(0, 0, 0, 2, 1, [1, 2])],
    [old(0x11, [0, 63, 32]), link(0, 0, 0, 0)], [modern, old(4, [1, 2, 3]), link(0, 0, 0, 0)]], 8);
  const { px } = readAse(file);
  assert.deepEqual(at(px, 0, 0), [1, 2, 3, 255]);
  assert.deepEqual(at(px, 0, h), [0, 255, 130, 255]);
  assert.deepEqual(at(px, 0, 2 * h), [60, 40, 30, 127]);
  assert.deepEqual(at(px, 1, 2 * h), [0, 0, 0, 0]);
  // A user may change colour mode. The guide has to use that mode's own bytes too.
  for (const [depth, colour, expected] of [[8, [1, 2, 3, 255], [1, 2]], [16, [40, 40, 40, 255], [40, 255, 0, 0]]]) {
    const original = fixture([[old(4, [1, 2, 3]), layer(layers[1], 1)]], depth);
    const under = new Uint8Array(stride);
    under.set(colour);
    const guide = chunks(renewAse(original, { under })).find((c) => type(c) === 0x2005);
    assert.deepEqual([...inflateSync(guide.subarray(26)).subarray(0, expected.length)], expected);
  }
}
{
  // Other times, and every other byte as it was.
  const px = new Uint8Array(8 * 8 * 4 * 3).fill(255);
  const was = writeAse({ id: 'times', w: 8, h: 8, ms: [10, 20, 30], px, palette: [0xffffff] });
  const now = setTimes(was, [500, 20, 70]);
  assert.deepEqual(readAse(now).ms, [500, 20, 70]);
  assert.deepEqual(readAse(now).px, readAse(was).px);
  assert.equal(now.length, was.length);
  assert.ok([...now].filter((b, i) => b !== was[i]).length <= 4, 'the times alone');
  assert.deepEqual(readAse(was).ms, [10, 20, 30]);
  assert.throws(() => setTimes(Buffer.from('no document'), [1]));
}
console.log('ok    Aseprite links, clipping, groups, raw cels, grey, old and new palettes, unknown chunks, times alone');

async function batch() {
  const app = findAseprite();
  if (!app) return console.log('skip  Aseprite is not installed; Aseprite itself was not asked');
  const exe = app.endsWith('.app') ? join(app, 'Contents', 'MacOS', 'aseprite') : app;
  mkdirSync('.desk', { recursive: true });
  const dir = mkdtempSync(resolve('.desk', 'ase-test-'));
  try {
    const run = (...args) => execFileSync(exe, ['-b', ...args], {
      cwd: dir, encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ASEPRITE_USER_FOLDER: dir, HOME: dir, TMPDIR: dir, CFFIXED_USER_HOME: dir,
        XDG_CONFIG_HOME: dir, XDG_CACHE_HOME: dir, APPDATA: dir, LOCALAPPDATA: dir, TEMP: dir, TMP: dir },
    });
    // A sandbox can stop the Mac binary before it reads a file. Only skip if that happens
    // without a document, so an error in the document itself always fails the test.
    try { run('--version'); } catch (e) {
      if (['EACCES', 'EPERM'].includes(e.code) || ['SIGABRT', 'SIGKILL'].includes(e.signal))
        return console.log(`skip  Aseprite cannot start in batch mode (-b --version, ${e.signal ?? e.code})`);
      throw e;
    }
    const data = sample(5);
    writeFileSync(join(dir, 'test.aseprite'), writeAse(data));
    writeFileSync(join(dir, 'active.lua'), 'print(app.activeLayer.name)\n');
    assert.match(run('test.aseprite', '--script', 'active.lua'), /^draw here\r?$/m);
    run('test.aseprite', '--save-as', 'copy.aseprite');
    const saved = readAse(readFileSync(join(dir, 'copy.aseprite')));
    assert.deepEqual(saved.px, data.px);
    assert.deepEqual(saved.ms, data.ms);
    console.log('ok    Aseprite in batch opens on draw here and saves all five frames intact');

    const tag = '1 first   2 second   3 third   4 fourth   5 fifth';
    const strip = writeAse({ id, w, h, tag, palette, px: data.px, ms: data.ms });
    writeFileSync(join(dir, 'strip.aseprite'), strip);
    run('strip.aseprite', '--list-tags', '--list-layers', '--format', 'json-array', '--data', 'out.json',
      '--sheet-type', 'vertical', '--sheet', 'out.png');
    const { frames, meta } = JSON.parse(readFileSync(join(dir, 'out.json')));
    assert.deepEqual(frames.map(f => f.duration), data.ms);
    assert.deepEqual(meta.layers.map(l => l.name), ['draw here']);
    assert.deepEqual(meta.frameTags.map(t => [t.name, t.from, t.to, t.direction]), [[tag, 0, 4, 'forward']]);
    const sheet = await parsePNG(readFileSync(join(dir, 'out.png')));
    assert.ok(samePixels(sheet.px, data.px));
    console.log('ok    Aseprite exports one indexed strip with the right tag, timing and pixels');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
await batch();
