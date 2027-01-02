// The desk and Aseprite use the same boxes and timing. A reference must never become a base.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { FACES, LEVELS, MOVES, STATES } from '../desk/expressions.js';
import { cell } from '../desk/examples.js';
import { basesOf, newCanvas } from '../lib/base.mjs';
import { checkSlot } from '../lib/check.mjs';
import { deskJson } from '../lib/deskstate.mjs';
import { encodeIndexedPNG } from '../lib/png.mjs';
import { readSlots } from '../lib/queue.mjs';
import { readTickets } from '../lib/tickets.mjs';
import { isUntouched, loadPalette, parsePNG, validate } from '../lib/validate.mjs';

const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const palette = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
const slots = readSlots('avatar').sort((a, b) => a.order - b.order);
const byId = new Map(slots.map((s) => [s.id, s]));
const app = new Set(readSlots().map((s) => s.id));
const parts = Object.entries(classes).filter(([name]) => name.startsWith('vt.part'));

assert.equal(slots.length, 137);
assert.equal(byId.size, slots.length);
assert.deepEqual([...new Set(slots.map((s) => s.level))], LEVELS.map((l) => l.key));
assert.deepEqual(slots.filter((s) => s.level === 'alive').map((s) => s.id),
  ['vt.body', 'vt.eyes.open', 'vt.eyes.shut', 'vt.mouth.rest', 'vt.mouth.ah']);
assert.deepEqual(byId.get('vt.body.in').draw, [false, false, false, true, true]);
assert.deepEqual(slots.filter((s) => basesOf(s).some((b) => b.flip)).map((s) => s.id), ['vt.body.lean.left']);

for (const [i, s] of slots.entries()) {
  const { id, like } = s;
  const c = classes[s.class];
  assert.ok(id.startsWith('vt.') && !app.has(id) && s.brief.trim() && s.use.trim(), id);
  assert.ok(c.section === 'avatar' && c.anchor && c.use && !!c.strip === (c.frames > 1), id);
  assert.equal(s.blocks, 'later', id);
  assert.equal(s.order, i + 1, id);
  const [x, y, w, h] = s.at;
  assert.ok(s.at.length === 4 && s.at.every(Number.isInteger) && x >= 0 && y >= 0 &&
    w > 0 && h > 0 && x + w <= c.w && y + h <= c.h, id);
  for (const a of [s.ms, s.poses, s.lift]) assert.equal(a.length, c.frames, id);
  assert.ok(s.ms.every((ms) => Number.isInteger(ms) && ms > 0) && s.poses.every((p) => p.trim()), id);
  assert.ok(s.lift.every((v) => v.length === 2 && v.every(Number.isInteger)), id);
  for (const b of basesOf(s)) {
    assert.ok(byId.get(b.from)?.order < s.order, id);
    assert.deepEqual(b.at, [0, 0], id);
  }

  assert.ok(like.say.trim(), id);
  assert.equal([like.emoji, like.cells, like.own, like.pet].filter(Boolean).length, 1, id);
  if (like.own) assert.ok(app.has(like.own), id);
  if (like.emoji) {
    assert.match(like.emoji, /^[a-f0-9]+( [a-f0-9]+)*$/, id);
    assert.match(String.fromCodePoint(...like.emoji.split(' ').map((v) => parseInt(v, 16))), /\p{Extended_Pictographic}/u, id);
  }
  if (like.cells) {
    const width = like.cells[0].length;
    assert.ok(like.cells.length <= h && width <= w && like.cells.every((r) => r.length === width && /^[.#wtrby-]+$/.test(r)), id);
  }
  if (like.pet) {
    assert.equal(like.frames.length, c.frames, id);
    for (const ref of like.frames) {
      const { col, row, flip } = cell(ref);
      assert.ok(!flip && col >= 0 && col < 8 && row >= 0 && row < 11, id);
    }
  }
  // Without an artist's base, every canvas is clear, even when there is a diagram or pet beside it.
  const blank = await newCanvas({ ...s, base: null }, c, palette);
  assert.ok((await parsePNG(blank)).px.every((v) => v === 0), id);
}
for (const group of [FACES, STATES, MOVES]) {
  for (const item of Object.values(group)) {
    for (const id of Object.values(item).flat()) {
      if (typeof id === 'string' && id.startsWith('vt.')) assert.ok(byId.has(id), id);
    }
  }
}
console.log('ok    137 avatar slots, their levels, boxes, poses, bases and examples');

assert.equal(parts.length, 5);
for (const [name, c] of parts) {
  assert.deepEqual([c.w, c.h, c.colors], [64, 64, 20]);
  const dot = await encodeIndexedPNG(c.w, c.h * c.frames, palette, (x, y) => x === 30 && y % c.h === 45 ? 1 : 0);
  const r = await validate(dot, c);
  assert.ok(r.ok && !r.warnings.length, name);
  const empty = await encodeIndexedPNG(c.w, c.h * c.frames, palette, () => 0);
  assert.ok(isUntouched(await validate(empty, c)), name);
}
console.log('ok    a tiny part passes, an empty one is still blank');

const solid = await encodeIndexedPNG(320, 180, palette, () => 1);
const band = await encodeIndexedPNG(320, 180, palette, (_, y) => y < 8 ? 1 : 0);
for (const name of ['vt.scene', 'vt.overlay']) {
  const slot = slots.find(s => s.class === name);
  const full = await checkSlot(solid, slot, classes[name]);
  const clear = await checkSlot(band, slot, classes[name]);
  assert.equal(full.ok, name === 'vt.scene', name);
  assert.equal(clear.ok, name === 'vt.overlay', name);
}
console.log('ok    a scene fills the screen and an overlay leaves space clear');

const desk = JSON.parse(await deskJson());
assert.deepEqual(desk.avatar.slots.map((s) => s.id), [...byId.keys()]);
assert.doesNotMatch(JSON.stringify(desk.avatar), /\p{Extended_Pictographic}|data:image|<svg|\.webp/iu);
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0');
const tickets = new Set(readTickets().map(s => s.id));
const pictures = files.filter((f) => /\.(aseprite|ase|svg|png|jpe?g|webp|gif|avif|bmp|ico|icns|tiff?)$/i.test(f));
for (const f of pictures) {
  if (/^palette\/resurrect-64\.(ase|png)$/.test(f)) continue;
  const id = /^art\/([\w.-]+)@1x\.png$/.exec(f)?.[1];
  assert.ok(app.has(id) || byId.has(id) || tickets.has(id), `Unexpected picture in the repository: ${f}`);
}
console.log('ok    examples stay off the canvas and out of the repository');
