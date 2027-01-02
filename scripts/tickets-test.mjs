// Public names change here on purpose. Every ticket is checked even when the desk skips it.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTS, UNITS, problems } from '../lib/tickets.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
assert.deepEqual(PRODUCTS.map(p => p.id), ['mayorly', 'site', 'vlog', 'brand', 'avatar', 'tomato']);
assert.deepEqual(UNITS.map(u => u.id), ['hq', 'art-desk', 'mayorly', 'site', 'vlog', 'stream']);
assert.deepEqual(PRODUCTS.map(p => p.name), ['Mayorly', 'shanejli.com', 'The vlog', 'The brand', 'The streaming avatar', 'The tomato']);
assert.deepEqual(UNITS.map(u => u.name), ['HQ', 'Art Desk', 'Mayorly', 'shanejli.com', 'The vlog', 'The stream']);
console.log('ok    only the public products and units');

const ids = new Set();
let count = 0;
for (const dir of ['slots', 'tickets']) {
  if (!existsSync(join(home, dir))) continue;
  for (const file of readdirSync(join(home, dir)).sort()) {
    if (file === 'README.md' || (dir === 'slots' && !file.endsWith('.json'))) continue;
    const ticket = JSON.parse(readFileSync(join(home, dir, file), 'utf8'));
    assert.equal(typeof ticket.id, 'string', `${dir}/${file}`);
    assert.ok(!ids.has(ticket.id.toLowerCase()), `id repeated: ${ticket.id}`);
    ids.add(ticket.id.toLowerCase());
    if (dir === 'tickets') {
      assert.deepEqual(problems(ticket), [], file);
      assert.equal(file, `${ticket.id}.json`);
      count++;
    }
  }
}
console.log(`ok    ${count} tickets, their filenames and no id twice across slots and tickets`);

const good = {
  id: 'tomato.hands', product: 'tomato', need: 'The two hands of the tomato, open and shut.',
  size: [32, 32], colors: 24, format: 'png', frames: [{ shows: 'open', ms: 400 }, { shows: 'shut', ms: 300 }],
  tool: 'aseprite', asked: { by: 'hq', on: '2027-01-02' }, done: 'Both read at 1x beside the face.', status: 'open',
};
assert.deepEqual(problems(good), []);
for (const field of Object.keys(good).filter(k => k !== 'frames')) {
  const ticket = structuredClone(good);
  delete ticket[field];
  assert.ok(problems(ticket).length, `missing ${field}`);
}
for (const field of ['by', 'on']) {
  const ticket = structuredClone(good);
  delete ticket.asked[field];
  assert.ok(problems(ticket).length, `missing asked.${field}`);
}
for (const field of ['shows', 'ms']) {
  const ticket = structuredClone(good);
  delete ticket.frames[0][field];
  assert.ok(problems(ticket).length, `missing frame.${field}`);
}

const cases = [
  ['unknown product', { product: 'unknown' }, /not a product/],
  ['unknown unit', { asked: { ...good.asked, by: 'unknown' } }, /not a unit/],
  ...['unknown', '/Applications/aseprite', 'node draw.mjs'].map(tool => [`tool ${tool}`, { tool }, /tool is one of/]),
  ['two lines', { need: 'A hand\nA face' }, /one line/],
  ['too long', { need: 'a'.repeat(141) }, /140 at most/],
  ['price', { need: 'A cup for $20' }, /a price/],
  ['price in words', { need: 'A cup for 20 dollars' }, /a price/],
  ['path', { need: 'A cup from /Users/artist/cup.png' }, /a path/],
  ['Windows path', { need: 'A cup from C:\\drawings\\cup.png' }, /a path/],
  ['address', { need: 'A cup from https://example.org' }, /an address/],
  ['email', { need: 'A cup for artist@example.org' }, /address/],
  ['quotation', { need: 'A cup marked "tea"' }, /a quotation/],
  ['date', { need: 'A cup for 2027' }, /a date/],
  ['unknown field', { private: 'no' }, /no field/],
  ['wrong id', { id: 'site.hands' }, /begins with its product/],
  ['unknown format', { format: 'svg' }, /format is one of/],
  ['one frame', { frames: [good.frames[0]] }, /frames are 2/],
  ['small canvas', { size: [7, 32] }, /size is width/],
  ['many colors', { colors: 49 }, /colors is/],
  ['short frame', { frames: [{ shows: 'open', ms: 19 }, good.frames[1]] }, /lasts/],
];
for (const [name, change, expected] of cases) assert.match(problems({ ...good, ...change }).join('\n'), expected, name);
for (const field of ['need', 'done', 'shows']) {
  for (const text of ['A cup\nA hand', 'A cup for $20', 'A cup from /Users/artist/cup.png', 'A cup from example.org', 'A cup marked "tea"', 'A cup for 2027']) {
    const ticket = structuredClone(good);
    if (field === 'shows') ticket.frames[0].shows = text;
    else ticket[field] = text;
    assert.ok(problems(ticket).length, `${field}: ${text}`);
  }
}
for (const need of ['A 3/4 view of a cup.', 'Steam over a cup.', 'A ship with two sails.']) {
  const ticket = { ...good, need };
  delete ticket.frames;
  assert.deepEqual(problems(ticket), [], need);
}
console.log('ok    missing fields, private words, bad values and plain drawing needs');
