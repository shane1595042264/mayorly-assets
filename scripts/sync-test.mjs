// node scripts/sync-test.mjs. The desk and GitHub stay in step whatever lands when: tickets from other
// chats before and after Mark done and Reopen, with a drawing in progress and without, on copies.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePixels } from '../lib/frames.mjs';
import { findSlot } from '../lib/tickets.mjs';
import { loadPalette } from '../lib/validate.mjs';
import { copies, home, until } from './copies.mjs';

process.chdir(home);
const palette = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
/** A small picture that passes, another one for each `n`, `h` being the height of the whole strip. */
function picture(w, h, frames = 1, n = 0) {
  const px = new Uint8Array(w * h * 4), one = h / frames, c = palette[12 + n];
  for (let f = 0; f < frames; f++) for (let y = 2; y < one - 2; y++) for (let x = 2; x < w - 2 - f % 2; x++) px.set([c >> 16, c >> 8 & 255, c & 255, 255], ((f * one + y) * w + x) * 4);
  return encodePixels(w, h, px, palette);
}
/** One of the app's own, in the size it has. */
const own = (id, n) => { const { cls } = findSlot(id); return picture(cls.w, cls.h * (cls.frames ?? 1), cls.frames ?? 1, n); };
const art = id => `art/${id}@1x.png`;
const PLAIN = /conflict|error:|fatal|hint:|node:|could not apply|refs\/|\.mjs/i;

/** Two computers, the desk on the first, and what every round ends with. */
async function round(name, play) {
  const all = copies(name, ['pet.tomato.idle', 'icon.stamp', 'icon.letter']), mine = all.clone('mine'), other = all.clone('other');
  const file = (id, ...more) => {
    const [product, ...rest] = id.split('.');
    return other.node(['scripts/ticket.mjs', '--product', product, '--name', rest.join('.'), '--by', 'hq', '--size', '16x16', '--need', 'A small thing.', '--done', 'It reads at 1x.', ...more]);
  };
  const frames = ['--frame', 'open @ 400', '--frame', 'shut @ 300'];
  try {
    const t = { all, mine, other, file, frames, desk: null };
    await play(t);
    await t.desk.stop();
  } finally { await all.close(); }
}

/**
 * Everything is on GitHub, its two generated files are what the rest comes to, and the page says so.
 * Looked at as a whole again and again, since the desk goes on between two looks; and for half a minute
 * only, so that what the desk's own round every 100 seconds would mend is no pass.
 */
async function inStep({ all, mine, desk }, { done = [], open = [], wip = [] }, label) {
  await until(async () => {
    const { sync } = await desk.state();
    assert.equal(sync.state, 'ok', label);
    assert.deepEqual(sync.wip, wip, `${label}: what the page calls in progress`);
    assert.equal(all.onGitHub('rev-parse', 'main'), mine.git('rev-parse', 'HEAD'), `${label}: main`);
    const made = JSON.parse(all.github('main', 'desk.json')), on = id => made.slots.find(s => s.id === id);
    for (const id of done) {
      assert.equal(on(id)?.phase, 'done', `${label}: ${id}`);
      assert.equal(JSON.parse(all.github('main', existsSync(mine.file(`tickets/${id}.json`)) ? `tickets/${id}.json` : `slots/${id}.json`)).status, 'done', label);
      assert.ok(all.github('main', art(id)).equals(mine.read(art(id))), `${label}: the picture of ${id}`);
    }
    for (const id of open) assert.equal(on(id)?.status, 'open', `${label}: ${id}`);
    for (const id of wip) assert.ok(all.github('desk-wip', art(id))?.equals(mine.read(art(id))), `${label}: ${id} in progress`);
    return true;
  }, `${label}: in step`).catch(async e => { throw new Error(`${e.message}\n${JSON.stringify((await desk.state()).sync)}\n${desk.log()}`); });
  const fresh = all.clone(`fresh-${label.replace(/\W+/g, '-')}`);
  fresh.node(['scripts/readme-status.mjs']);
  fresh.node(['scripts/desk-state.mjs']);
  assert.equal(fresh.git('status', '--porcelain'), '', `${label}: README.md and desk.json are true for main`);
  rmSync(fresh.root, { recursive: true });
  assert.equal(mine.git('status', '--porcelain', '--untracked-files=no'), '', `${label}: nothing left over here`);
  assert.doesNotMatch(desk.log(), /\x1b\[31m|sync: (could not|what is)/, label);
}

const tickets = without => round(`tickets${without ? '-alone' : ''}`, async t => {
  const { all, mine, file, frames } = t;
  file('tomato.hands', ...frames);
  file('tomato.hat');
  file('vlog.small');
  const wip = without ? [] : ['pet.tomato.idle'];
  t.desk = await all.desk(mine);
  for (const id of wip) mine.save(art(id), await own(id));
  mine.save(art('tomato.hands'), await picture(16, 32, 2));
  mine.save(art('tomato.hat'), await picture(16, 16, 1, 1));
  mine.save(art('vlog.small'), await picture(16, 16, 1, 2));
  await until(async () => (await t.desk.slot('vlog.small')).phase === 'passing' && (await t.desk.slot('tomato.hands')).phase === 'passing', 'the drawings');
  await t.desk.sync();
  const draws = ['tomato.hands', 'tomato.hat', 'vlog.small'];
  // Each ticket lands after the desk last looked: before the one marked done in the list, behind it, at its very end.
  const press = async (verb, id, landed, want) => {
    file(landed);
    await t.desk.press(`${verb}/${id}`);
    // One back on the list is in progress once it is drawn on: until then main has its picture.
    if (verb === 'done') draws.splice(draws.indexOf(id), 1);
    const inProgress = [...wip, ...draws].sort();
    await inStep(t, { ...want, wip: inProgress }, `${verb} ${id} as ${landed} lands`);
  };
  const landed = [];
  const next = async (verb, id, ticket, done) => { landed.push(ticket); await press(verb, id, ticket, { done, open: [...landed] }); };
  await next('done', 'tomato.hands', 'tomato.hair', ['tomato.hands']);
  await next('done', 'vlog.small', 'vlog.zz', ['tomato.hands', 'vlog.small']);
  await next('reopen', 'tomato.hands', 'site.aa', ['vlog.small']);
  await next('done', 'tomato.hat', 'brand.logo', ['tomato.hat', 'vlog.small']);
});

/** The app's own drawings: the README counts those, and one in progress here is not on GitHub's main. */
const app = () => round('app', async t => {
  const { all, mine, other, file } = t;
  t.desk = await all.desk(mine);
  mine.save(art('pet.tomato.idle'), await own('pet.tomato.idle'));
  mine.save(art('icon.stamp'), await own('icon.stamp', 1));
  mine.save(art('icon.letter'), await own('icon.letter', 2));
  await until(async () => (await t.desk.slot('icon.stamp')).phase === 'passing', 'the drawings');
  await t.desk.sync();
  file('brand.logo');
  await t.desk.press('done/icon.stamp');
  await inStep(t, { done: ['icon.stamp'], open: ['brand.logo'], wip: ['icon.letter', 'pet.tomato.idle'] }, 'an app drawing done');

  // Two presses, a ticket between them and one after, all before the desk sends anything.
  file('site.door');
  await t.desk.press('reopen/icon.stamp');
  file('avatar.cup');
  await t.desk.press('done/icon.letter');
  await inStep(t, { done: ['icon.letter'], open: ['icon.stamp', 'site.door', 'avatar.cup'], wip: ['pet.tomato.idle'] }, 'two presses');
  console.log('ok    tickets land before, between and after Mark done and Reopen, and all of it goes through');

  // The same drawing finished here and on another computer: GitHub's stands, this one is kept.
  await t.desk.press('done/icon.stamp');
  await t.desk.sync();
  await inStep(t, { done: ['icon.stamp', 'icon.letter'], wip: ['pet.tomato.idle'] }, 'done again');
  other.git('pull', '--quiet');
  other.save(art('icon.stamp'), await own('icon.stamp', 5));
  other.git('commit', '--quiet', '-am', 'Redrawn there');
  other.git('push', '--quiet', 'origin', 'HEAD:main');
  const here = await own('icon.stamp', 6);
  mine.save(art('icon.stamp'), here);
  await until(async () => (await t.desk.slot('icon.stamp')).saved, 'the save');
  await t.desk.sync();
  await inStep(t, { done: ['icon.stamp'], wip: ['pet.tomato.idle'] }, 'the same drawing in two places');
  assert.ok(mine.read(art('icon.stamp')).equals(other.read(art('icon.stamp'))));
  const kept = mine.list('.desk/kept').map(d => `.desk/kept/${d}/${art('icon.stamp')}`).filter(f => existsSync(mine.file(f)));
  assert.ok(kept.some(f => mine.read(f).equals(here)), 'the one from here is kept');

  // A line written by hand here and one on GitHub: both stay. The same line: GitHub's, and this file is kept.
  const note = (c, find, line) => c.save('README.md', c.read('README.md').toString().replace(find, line));
  const title = mine.read('README.md').toString().split('\n')[0], lastLine = mine.read('README.md').toString().trimEnd().split('\n').at(-1);
  other.git('pull', '--quiet');
  note(other, title, `${title} there`);
  other.git('commit', '--quiet', '-am', 'A title');
  other.git('push', '--quiet', 'origin', 'HEAD:main');
  mine.save('README.md', `${mine.read('README.md').toString().trimEnd()} here\n`);
  mine.git('commit', '--quiet', '-am', 'A last line');
  await t.desk.sync();
  await inStep(t, { done: ['icon.stamp'], wip: ['pet.tomato.idle'] }, 'two lines');
  const both = all.github('main', 'README.md').toString();
  assert.ok(both.startsWith(`${title} there\n`) && both.trimEnd().endsWith(`${lastLine} here`), 'a line from each');
  other.git('pull', '--quiet');
  note(other, `${title} there`, `${title} once more`);
  other.git('commit', '--quiet', '-am', 'The title again');
  other.git('push', '--quiet', 'origin', 'HEAD:main');
  note(mine, `${title} there`, `${title} otherwise`);
  mine.git('commit', '--quiet', '-am', 'The title here');
  await t.desk.sync();
  await inStep(t, { done: ['icon.stamp'], wip: ['pet.tomato.idle'] }, 'the same line');
  assert.ok(all.github('main', 'README.md').toString().startsWith(`${title} once more\n`));
  assert.ok(mine.list('.desk/kept').some(d => existsSync(mine.file(`.desk/kept/${d}/README.md`)) && mine.read(`.desk/kept/${d}/README.md`).toString().includes(`${title} otherwise`)), 'the file from here is kept');
  console.log('ok    what was changed in two places is put together, or GitHub\'s stands and this one is kept');
});

/** GitHub takes nothing for a while: said in plain words, what is in progress still goes up, and all goes through afterwards. */
const trouble = () => round('trouble', async t => {
  const { all, mine, file } = t;
  const no = join(all.hub, 'hooks', 'pre-receive');
  t.desk = await all.desk(mine);
  mine.save(art('icon.stamp'), await own('icon.stamp', 1));
  mine.save(art('pet.tomato.idle'), await own('pet.tomato.idle'));
  await until(async () => (await t.desk.slot('icon.stamp')).phase === 'passing', 'the drawing');
  file('brand.logo');
  writeFileSync(no, '#!/bin/sh\nwhile read -r a b ref; do [ "$ref" = refs/heads/main ] && { echo "error: node:internal says no" >&2; exit 1; }; done\nexit 0\n');
  chmodSync(no, 0o755);
  await t.desk.press('done/icon.stamp');
  const said = await until(async () => { const { sync } = await t.desk.state(); return sync.state === 'error' && sync; }, 'the trouble');
  assert.match(said.message, /Nothing is lost, and the desk tries again by itself$/);
  assert.doesNotMatch(said.message, PLAIN);
  await until(() => all.github('desk-wip', art('pet.tomato.idle'))?.equals(mine.read(art('pet.tomato.idle'))), 'what is in progress');
  // More is finished meanwhile, a git that was stopped halfway left its lock, and the desk starts anew.
  await t.desk.press('done/pet.tomato.idle');
  await until(() => /pet\.tomato\.idle done/.test(mine.git('log', '-1', '--format=%s')), 'the second commit');
  await t.desk.stop();
  const lock = mine.file('.git/index.lock');
  writeFileSync(lock, '');
  const hourAgo = Date.now() / 1000 - 3600;
  utimesSync(lock, hourAgo, hourAgo);
  rmSync(no);
  t.desk = await all.desk(mine, { args: ['--log', '.desk/second.log'] });
  await inStep(t, { done: ['icon.stamp', 'pet.tomato.idle'], open: ['brand.logo'], wip: [] }, 'once GitHub takes it');
  console.log('ok    trouble is said plainly, what is in progress still goes up, and the next sync makes it good');
});

/** A push of the desk asks no test, whatever a pull brought, and its log stays short. */
const quiet = () => round('quiet', async t => {
  const { all, mine, other } = t;
  t.desk = await all.desk(mine);
  other.save('lib/work.mjs', `${other.read('lib/work.mjs')}\n// one line\n`);
  other.save('scripts/strip-test.mjs', 'process.exit(1);\n');
  other.git('commit', '--quiet', '-am', 'A change to the drawing files\' reader');
  other.git('push', '--quiet', '--no-verify', 'origin', 'HEAD:main');
  mine.save(art('pet.tomato.idle'), await own('pet.tomato.idle'));
  await until(async () => (await t.desk.slot('pet.tomato.idle')).saved, 'the save');
  await t.desk.sync();
  await inStep(t, { wip: ['pet.tomato.idle'] }, 'the reader changed');
  assert.equal(all.aseprite(), '', 'nor does it start Aseprite');
  console.log('ok    the desk sends without asking a test or Aseprite');

  // Pressed, and pressed back while that is being committed: the last press is what counts.
  const slow = mine.file('.desk/hooks');
  mkdirSync(slow);
  writeFileSync(join(slow, 'pre-commit'), '#!/bin/sh\ntouch .desk/committing\nsleep 1.5\nexec sh .githooks/pre-commit\n', { mode: 0o755 });
  mine.git('config', 'core.hooksPath', slow);
  await t.desk.press('done/pet.tomato.idle');
  await until(() => existsSync(mine.file('.desk/committing')), 'the commit');
  await t.desk.press('reopen/pet.tomato.idle');
  await until(() => JSON.parse(all.github('main', 'slots/pet.tomato.idle.json')).status === 'done', 'the first press on GitHub');
  await t.desk.sync();
  await until(() => JSON.parse(all.github('main', 'slots/pet.tomato.idle.json')).status === 'open', 'the second press on GitHub');
  await inStep(t, { open: ['pet.tomato.idle'] }, 'pressed twice');
  console.log('ok    a press while the last one is being committed counts too');
});

/** One drawing on two computers, each with its desk. What is only in art/ is kept before the other one's takes its place. */
const two = () => round('two', async t => {
  const { all, mine, other } = t, id = 'pet.tomato.idle', single = 'icon.stamp';
  t.desk = await all.desk(mine);
  const there = await all.desk(other);
  /** Saved on one, and there on the other after both have synced. */
  async function carry(from, to, a, b, which, n) {
    const bytes = await own(which, n);
    a.save(art(which), bytes);
    await until(async () => (await from.slot(which)).saved && all.github('desk-wip', art(which))?.equals(Buffer.from(bytes)) || (await from.sync(), false), 'the save on GitHub');
    await until(async () => (await to.sync(), b.read(art(which)).equals(Buffer.from(bytes))), 'the save on the other computer');
    return Buffer.from(bytes);
  }
  const copies = (c, which) => which === id ? c.list(`work/${id}`).filter(f => f.startsWith('replaced-')).map(f => c.read(`work/${id}/${f}`))
    : c.list('.desk/kept').map(d => `.desk/kept/${d}/${art(which)}`).filter(f => existsSync(c.file(f))).map(f => c.read(f));
  for (const which of [id, single]) {
    const first = await carry(t.desk, there, mine, other, which, 1);
    assert.equal(copies(other, which).length, 0, 'nothing was drawn there yet');
    await carry(there, t.desk, other, mine, which, 2);
    assert.deepEqual(copies(mine, which), [first], `${which}: drawn here, and now in a copy of its own`);
    for (const n of [3, 4]) await carry(there, t.desk, other, mine, which, n);
    assert.equal(copies(mine, which).length, 1, 'the other computer\'s own next saves need none');
    const back = await carry(t.desk, there, mine, other, which, 5);
    assert.equal(copies(other, which).length, 1, 'and the same the other way');
    assert.ok(back.equals(mine.read(art(which))));
  }
  // On the page, with its day and a way back.
  const [{ name }] = (await t.desk.slot(id)).kept;
  await t.desk.press(`back/${id}/${name}`);
  assert.ok(mine.read(art(id)).equals(Buffer.from(await own(id, 1))));
  await there.stop();
  console.log('ok    one drawing on two computers: what gives way is kept once, and comes back from the page');
});

const rounds = { two, tickets: () => tickets(false), alone: () => tickets(true), app, trouble, quiet }, only = process.argv[2];
const ended = await Promise.allSettled(Object.entries(rounds).filter(([n]) => !only || n === only).map(([n, f]) => f().catch(e => { e.message = `${n}: ${e.message}`; throw e; })));
const bad = ended.filter(e => e.status === 'rejected');
for (const { reason } of bad) console.error(reason.stack);
if (bad.length) process.exit(1);
