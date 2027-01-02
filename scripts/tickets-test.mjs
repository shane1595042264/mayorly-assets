// Public names change here on purpose. Every ticket is checked even when the desk skips it.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUTHOR } from '../lib/author.mjs';
import { PRODUCTS, UNITS, asSlot, problems, readTickets } from '../lib/tickets.mjs';

import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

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

for (const need of ['USD 20', '20 bucks', 'five dollars', '15 January', '5 March', 'next Friday', '~/x', 'C:/x/y.png', '\\\\server\\share', 'discord.gg/x', 'shop.example.dev', 'ABC-123', 'ＵＳＤ ２０']) {
  assert.ok(problems({ ...good, need }).length, need);
}
for (const need of ['Hands release the cup', 'The ants march 2 by 2', 'It may blink 5 times', 'A wall of 2000 dots', 'The last one stays for 2000 ms', 'A 50 cent coin', 'The hand releases the ball', 'A march 12 steps long', '手を描く', 'Une main dessinée']) {
  assert.deepEqual(problems({ ...good, need }), [], need);
}
for (const need of ['A plan for the cup', 'A launch for the cup', 'A cup in the app store']) {
  assert.match(problems({ ...good, need }).join(' '), /a plan, a launch or a store/, need);
}
for (const need of ['A cup for @artist', 'A cup for ＠artist']) {
  assert.match(problems({ ...good, need }).join(' '), /a person's address or name/, need);
}
for (const [key, value] of Object.entries(good)) {
  for (const bad of [null, true, 0, {}, [], Object.create(null)]) {
    assert.ok(problems({ ...good, [key]: bad }).length, `${key}: ${String(bad === null)}`);
  }
}
for (const on of [['2027-01-02'], '2027-02-29', '2028-02-30', '2027-04-31']) {
  assert.ok(problems({ ...good, asked: { by: 'hq', on } }).length);
}
assert.deepEqual(problems({ ...good, asked: { by: 'hq', on: '2028-02-29' } }), []);
for (const field of ['asked', 'frame']) {
  const t = structuredClone(good);
  (field === 'asked' ? t.asked : t.frames[0]).secret = 'oddword';
  assert.match(problems(t).join(' '), /"secret" is no field/);
}
assert.deepEqual(asSlot({ ...good, asked: { ...good.asked, secret: 'oddword' } }).asked, good.asked);
for (const field of ['need', 'done', 'shows', 'on', 'id']) {
  for (const char of ['\u0000', '\u0085', '\u200d', '\ue000', '\u0378', '\ud800', '\u2028', '\u2029', '\u00a0', '\u2007']) {
    const t = structuredClone(good);
    if (field === 'shows') t.frames[0].shows += char;
    else if (field === 'on') t.asked.on += char;
    else t[field] += char;
    assert.match(problems(t).join(' '), /hidden letter|space other than the normal one/);
  }
}
for (const value of [null, [], 1, 'a', true, { product: { toString: null } }, Object.create(good)]) {
  assert.ok(problems(value).length);
}
for (const key of ['asked', 'size', 'frames']) {
  const t = structuredClone(good);
  Object.setPrototypeOf(t[key], {});
  assert.ok(problems(t).length, `${key} has an odd prototype`);
}
const oddFrame = structuredClone(good);
Object.setPrototypeOf(oddFrame.frames[0], {});
assert.ok(problems(oddFrame).length);
console.log('ok    plain fields, real days, letters, plans, names and drawing words');
// The setup on Windows reads the author out of the one file that has it.
const reads = /-match "([^"]+)"/.exec(readFileSync(join(home, 'launcher/launch.ps1'), 'utf8').split('lib/author.mjs')[2])[1];
assert.deepEqual([...new RegExp(reads).exec(readFileSync(join(home, 'lib/author.mjs'), 'utf8'))].slice(1), [AUTHOR.name, AUTHOR.email]);

const scratch = mkdtempSync(join(tmpdir(), 'art-desk-tickets-'));
try {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: home, encoding: 'utf8' }).split('\0');
  for (const f of new Set(files)) {
    if (!f || f.startsWith('tickets/') || !existsSync(join(home, f))) continue;
    mkdirSync(dirname(join(scratch, f)), { recursive: true });
    cpSync(join(home, f), join(scratch, f));
  }
  mkdirSync(join(scratch, 'tickets'), { recursive: true });
  for (const id of ['tomato.hands', 'tomato.feet']) writeFileSync(join(scratch, `tickets/${id}.json`), JSON.stringify({ ...good, id }));
  const odd = { ...good, id: 'tomato.odd', need: 'oddword' };
  const bad = ['{', '', '[]', 'null', JSON.stringify(odd), JSON.stringify({ ...odd, asked: { by: 'hq', on: ['2027-01-02'] } }), JSON.stringify({ ...odd, asked: { ...good.asked, secret: 'oddword' } }), JSON.stringify({ ...odd, frames: [{ shows: 'open', ms: 400, secret: 'oddword' }, good.frames[1]] })];
  bad.forEach((text, i) => writeFileSync(join(scratch, `tickets/tomato.bad${i}.json`), i >= 5 ? text.replaceAll('tomato.odd', `tomato.bad${i}`) : text));
  mkdirSync(join(scratch, 'tickets/x.json'));
  assert.deepEqual(readTickets(scratch).map(s => s.id), ['tomato.feet', 'tomato.hands']);
  const json = execFileSync(process.execPath, ['--input-type=module', '-e', "import { deskJson } from './lib/deskstate.mjs'; process.stdout.write(await deskJson());"], { cwd: scratch, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(json).slots.filter(s => s.ticket).map(s => s.id), ['tomato.feet', 'tomato.hands']);
  assert.doesNotMatch(json, /oddword|secret/);
  console.log('ok    odd ticket files leave the good drawings on the page');
} finally { rmSync(scratch, { recursive: true, force: true }); }
