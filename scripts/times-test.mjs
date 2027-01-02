// node scripts/times-test.mjs. The button that puts the right frame times into a drawing's file: the
// times change and nothing else does, whatever was saved last, on one computer and between two.
// And what is pressed on the desk's own page is pressed nowhere else.
import assert from 'node:assert/strict';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { timesHtml } from '../desk/panes.js';
import { readAse, writeAse } from '../lib/ase.mjs';
import { encodePixels, isFramed } from '../lib/frames.mjs';
import { readSlots } from '../lib/queue.mjs';
import { loadPalette } from '../lib/validate.mjs';
import { giveWay, timesOf } from '../lib/work.mjs';
import { copies, home, until } from './copies.mjs';

process.chdir(home);
const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const palette = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
const moving = [...readSlots(), ...readSlots('avatar')].filter(s => isFramed(classes[s.class]) && classes[s.class].frames > 1 && s.class !== 'pet.look');
const app = moving.filter(s => s.section !== 'avatar'), avatar = moving.find(s => s.section === 'avatar');
const [one, done, two, last, wide] = app;
assert.ok(wide && avatar);
const odd = slot => timesOf(slot, classes[slot.class]).map(ms => ms + 111);

/** A drawing of a slot, another one for each `n`, as its pixels, its picture and its file. */
function draw(slot, n, ms = odd(slot), wider = 0) {
  const { w, h, frames } = classes[slot.class], px = new Uint8Array(w * h * frames * 4);
  for (let f = 0; f < frames; f++) for (let y = 3; y < 7 + n; y++) for (let x = 3 + f % 2; x < 8 + n; x++) {
    const c = palette[10 + n];
    px.set([c >> 16, c >> 8 & 255, c & 255, 255], ((f * h + y) * w + x) * 4);
  }
  return { px, file: wider ? writeAse({ id: slot.id, w: w + wider, h, ms, palette, px: new Uint8Array((w + wider) * h * frames * 4) }) : writeAse({ id: slot.id, w, h, ms, palette, px }) };
}
const picture = (slot, n) => { const { w, h, frames } = classes[slot.class]; return encodePixels(w, h * frames, draw(slot, n).px, palette); };
const file = s => `work/${s.id}/${s.id}.aseprite`, art = s => `art/${s.id}@1x.png`;
const kept = (c, s) => c.list(`work/${s.id}`).filter(f => f.startsWith('replaced-'));

const all = copies('times', [...app.slice(0, 5), avatar].map(s => s.id));
try {
  const mine = all.clone('mine'), other = all.clone('other');

  // The picture is newer than the file: a drawing in progress, and a part of the avatar.
  for (const s of [one, avatar]) {
    mine.save(file(s), draw(s, 1).file, 7200);
    mine.save(art(s), await picture(s, 2), 600);
  }
  // The file is newer, and saved as it should be: its picture is its own.
  mine.save(file(last), draw(last, 1).file, 30);
  // A canvas of another size.
  mine.save(file(wide), draw(wide, 1, undefined, 2).file, 30);
  // A finished drawing, its file still here, and a newer picture of it on main.
  mine.save(art(done), await picture(done, 1), 7200);
  const raw = JSON.parse(mine.read(`slots/${done.id}.json`));
  mine.save(`slots/${done.id}.json`, JSON.stringify({ ...raw, status: 'done', blocks: 'app' }, null, 2) + '\n');
  mine.git('add', 'slots', art(done));
  mine.git('commit', '--quiet', '-m', 'Done');
  mine.git('push', '--quiet', 'origin', 'HEAD:main');
  mine.save(file(done), draw(done, 1).file, 7300);

  const desk = await all.desk(mine);
  /** One press: the picture stays byte for byte, the file's pixels too, and the file from before is kept. */
  async function press(d, c, s, n) {
    const before = { art: c.read(art(s)), file: c.read(file(s)), at: c.at(file(s)) };
    assert.deepEqual((await until(async () => (await d.slot(s.id))?.framed.fileMs && d.slot(s.id), `the button for ${s.id}`)).framed.fileMs, odd(s));
    await d.press(`times/${s.id}`);
    const now = readAse(c.read(file(s)));
    assert.deepEqual(now.ms, timesOf(s, classes[s.class]), `${s.id}: its times`);
    assert.deepEqual(Buffer.from(now.px), Buffer.from(draw(s, n).px), `${s.id}: its pixels`);
    assert.ok(Math.abs(c.at(file(s)) - before.at) < 1, `${s.id}: the day it was saved`);
    assert.ok(kept(c, s).some(f => /^replaced-\d{4}-\d\d-\d\d-\d{6}(-\d+)?\.aseprite$/.test(f) && c.read(`work/${s.id}/${f}`).equals(before.file)), `${s.id}: the file from before`);
    await until(async () => !(await d.slot(s.id)).framed.fileMs, 'the button to go');
    return () => assert.ok(c.read(art(s)).equals(before.art), `${s.id}: its picture`);
  }
  const stays = [];
  for (const [s, n] of [[one, 1], [avatar, 1], [last, 1]]) stays.push(await press(desk, mine, s, n));

  const bytes = mine.read(file(wide));
  assert.match((await desk.press(`times/${wide.id}`, { status: 409 })).error, /The canvas is/);
  assert.ok(mine.read(file(wide)).equals(bytes) && !kept(mine, wide).length, 'another canvas: nothing was written');

  // The same finished drawing, redrawn on another computer.
  other.git('pull', '--quiet');
  other.save(art(done), await picture(done, 2));
  other.git('add', art(done));
  other.git('commit', '--quiet', '-m', 'Redrawn');
  other.git('push', '--quiet', 'origin', 'HEAD:main');
  await desk.sync();
  assert.ok(mine.read(art(done)).equals(other.read(art(done))));
  stays.push(await press(desk, mine, done, 1));
  const main = all.onGitHub('rev-parse', 'main');
  await sleep(4000); // longer than the desk's own look at every file
  await desk.sync();
  for (const same of stays) same();
  assert.equal(all.onGitHub('rev-parse', 'main'), main, 'nothing of it goes to main');
  for (const s of [one, avatar, last]) assert.ok(all.github('desk-wip', art(s)).equals(mine.read(art(s))), `${s.id}: what GitHub has in progress`);
  console.log('ok    the times alone change, for a drawing in progress, a finished one and a part of the avatar');

  // Two desks, one drawing: begun here, carried on there, and the press here.
  const there = await all.desk(other);
  mine.save(file(two), draw(two, 1).file);
  await until(async () => (await desk.slot(two.id)).phase !== 'todo', 'the first save');
  await desk.sync();
  await there.sync();
  assert.ok(other.read(art(two)).equals(mine.read(art(two))));
  other.save(file(two), draw(two, 3, timesOf(two, classes[two.class])).file);
  await until(() => !other.read(art(two)).equals(mine.read(art(two))), 'the save on the other computer');
  await there.sync();
  await desk.sync();
  assert.ok(mine.read(art(two)).equals(other.read(art(two))));
  const same = await press(desk, mine, two, 1);
  await sleep(4000);
  await desk.sync();
  await there.sync();
  same();
  assert.ok(all.github('desk-wip', art(two)).equals(mine.read(art(two))) && other.read(art(two)).equals(mine.read(art(two))));
  console.log('ok    between two computers the newer picture stays on both and on GitHub');

  // Who may press. The website keeps what its own buttons are for.
  const site = 'https://shanejli.com', at = mine.read(file(two)), ask = (path, from, method) => desk.press(path, { from, method, status: null, headers: method ? { 'access-control-request-method': 'POST' } : {} });
  for (const path of ['update', `times/${two.id}`, `keep/${two.id}/file/12ab`, `back/${two.id}/replaced-never.png`, `first/${two.id}`]) {
    for (const from of [site, 'https://www.shanejli.com', 'null', 'https://example.com', null]) assert.equal(await ask(path, from), 403, `${path} from ${from}`);
    assert.equal(await ask(path, site, 'OPTIONS'), 403);
    assert.ok([200, 409].includes(await ask(path, desk.url)), `${path} from the desk's own page`);
  }
  assert.equal(await ask('%74imes/' + two.id, null), 403, 'nor in another spelling');
  assert.ok(mine.read(file(two)).equals(at));
  assert.equal(await ask('sync', site), 403);
  for (const verb of ['start', 'done', 'reopen']) {
    assert.equal(await ask(`${verb}/no.such`, site), 404, `the website's ${verb}`);
    assert.equal(await ask(`${verb}/no.such`, site, 'OPTIONS'), 204);
  }
  const seen = await desk.state({ origin: site });
  assert.ok(seen.slots.length && !('today' in seen));
  // A page elsewhere that hides which one it is gets neither the list nor the live state.
  for (const hides of ['cross-site', 'same-site']) assert.ok(!('today' in await desk.state({ 'sec-fetch-site': hides })), hides);
  for (const own of [{}, { 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' }]) assert.ok('today' in await desk.state(own));
  console.log('ok    the times, a pick and a newer desk are pressed on the desk\'s own page alone');
} finally { await all.close(); }

// A save in the very moment of the press. Nothing of it is lost: the press waits, or it is in the copy.
const dir = mkdtempSync(join(tmpdir(), 'art-desk-moment-')), was = process.cwd();
try {
  process.chdir(dir);
  mkdirSync('work/a.b', { recursive: true });
  const f = 'work/a.b/a.b.aseprite', names = () => readdirSync('work/a.b').sort();
  writeFileSync(f, 'a newer save');
  assert.throws(() => giveWay('a.b', f, Buffer.from('what was read'), 'new'), /saved just now/);
  assert.deepEqual([readFileSync(f, 'utf8'), names()], ['a newer save', ['a.b.aseprite']]);
  const tab = openSync(f, 'r+');
  const copy = `work/a.b/${giveWay('a.b', f, Buffer.from('a newer save'), 'new')}`;
  writeSync(tab, 'still writes', 0);
  closeSync(tab);
  assert.deepEqual([readFileSync(f, 'utf8'), readFileSync(copy, 'utf8')], ['new', 'still writes']);
  assert.notEqual(`work/a.b/${giveWay('a.b', f, Buffer.from('new'), 'newer')}`, copy, 'two in one second');
  assert.equal(names().length, 3);
  // Without `keep` the file before it goes, unless something was saved into it in that moment; the same bytes are kept once.
  assert.equal(giveWay('a.b', f, Buffer.from('newer'), 'newest', { keep: false }), null);
  writeFileSync(f, 'new');
  assert.ok(names().includes(giveWay('a.b', f, Buffer.from('new'), 'newest')));
  assert.equal(names().length, 3);
  console.log('ok    a save in the moment of the press is kept');
} finally { process.chdir(was); rmSync(dir, { recursive: true, force: true }); }

// What is said before the press, where the artist can still act on it.
for (const [s, who] of [[{}, "The app plays them for 400, 300 ms.*Put the app's times"], [{ ticket: true }, "The ticket asks for 400, 300 ms.*Put the ticket's times"], [{ section: 'avatar' }, "The avatar plays them for 400, 300 ms.*Put the avatar's times"]]) {
  const html = timesHtml({ ...s, framed: { ms: [400, 300], fileMs: [100, 100] } });
  assert.match(html, new RegExp(who, 's'));
  assert.ok(html.indexOf('Save it there and close its tab first') < html.indexOf('data-times') && html.includes('Save it there'), 'the open tab comes first');
}
console.log('ok    the page says what to do with an open tab before the press');
