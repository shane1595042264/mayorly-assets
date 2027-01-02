// node scripts/round-test.mjs. One whole round of a drawing another product asked for, on copies: the ticket
// is filed from another folder, the desk shows it, Start working opens it, it is drawn, Mark done sends it.
// Then two things are looked for that must not be anywhere: the drawing in the Mayorly app, and a word of
// the list for today (a private file on the artist's computer) in anything that went to GitHub.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { readAse, writeAse } from '../lib/ase.mjs';
import { readToday } from '../lib/today.mjs';
import { readTickets } from '../lib/tickets.mjs';
import { loadPalette, parsePNG } from '../lib/validate.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const start = Date.now();
const scratch = mkdtempSync(join(tmpdir(), 'art-desk-round-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
const root = join(scratch, 'artist'), github = join(scratch, 'github.git'), list = join(scratch, 'private', 'today.json');
const SECRET = ['zebrawhy', 'zebranote', 'zebratip', 'zebracheck', 'zebraskill', 'today.json'];
const said = (slot, n) => ({ slot, lesson: { number: n, skill: `zebraskill ${n}`, tip: `zebratip ${n}`, check: `zebracheck ${n}`, why: `zebrawhy ${n}` } });
const put = today => writeFileSync(list, JSON.stringify({ updated: '2027-01-02', note: 'zebranote', today }));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e9 }).trim();
const there = (...a) => execFileSync('git', ['--git-dir', github, ...a], { maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'pipe'] });
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const url = `http://127.0.0.1:${port}`;
const state = async headers => (await fetch(`${url}/api/state`, { headers })).json();
const post = async (path, status = 200) => {
  const r = await fetch(`${url}/api/${path}`, { method: 'POST', headers: { 'x-art-desk': '1' } }), body = await r.json();
  assert.equal(r.status, status, `${path}: ${JSON.stringify(body)}`);
  return body;
};
async function until(check, what) {
  for (let i = 0; i < 200; i++) { const r = await check().catch(() => null); if (r) return r; await sleep(75); }
  throw new Error(`${what} did not come.\n${readFileSync(join(root, '.desk/desk.log'), 'utf8')}`);
}

// What the list may hold, and what comes of it.
mkdirSync(dirname(list));
const known = new Set(['a', 'b', 'c', 'd']);
assert.equal(readToday(null, known), null);
assert.match(readToday(list, known).problem, /not where it was, so this is the usual order/);
for (const bad of ['{', '[]', '{"today":"a"}', '{"today":[{"lesson":{}}]}', 'null']) {
  writeFileSync(list, bad);
  assert.deepEqual(readToday(list, known), { slots: [], problem: 'Today\'s list could not be read, so this is the usual order.' }, bad);
}
put([said('nobody', 1)]);
assert.deepEqual(readToday(list, known), { slots: [], problem: 'Today\'s list names nobody, which this desk does not have, so this is the usual order.' });
put([said('b', 1), said('nobody', 2), { slot: 'a' }, said('c', 4), said('d', 5)]);
const some = readToday(list, known);
assert.deepEqual(some.slots.map(s => s.id), ['b', 'a', 'c'], 'one that is not here takes nobody\'s place');
assert.equal(some.problem, 'Today\'s list names nobody, which this desk does not have.');
put([said('a', 1), said('a', 2), said('b', 3)]);
assert.deepEqual(readToday(list, known).slots.map(s => [s.id, s.number]), [['a', 1], ['b', 3]], 'named twice: the first counts');
put([...['no.a', 'no.b', 'no.c', 'no.d', 'no.a'].map(said), said('d', 6)]);
const late = readToday(list, known);
assert.deepEqual([late.slots.map(s => s.id), late.problem], [['d'], 'Today\'s list names no.a, no.b and no.c and 1 more, which this desk does not have.']);
put(['a', 'b', 'c', 'd'].map(said));
assert.deepEqual(readToday(list, known).slots.map(s => s.id), ['a', 'b', 'c']);
assert.doesNotMatch(JSON.stringify(readToday(list, known)), /zebrawhy|zebranote/);
console.log('ok    the list for today: three at most, and a plain line when it is missing, broken or names what is not here');

let desk;
try {
  mkdirSync(root);
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: home, encoding: 'utf8' }).split('\n').filter(f => f && existsSync(join(home, f)));
  // This round owns its tickets and their pictures.
  const pictures = new Set(readTickets(home).map(s => `art/${s.id}@1x.png`));
  for (const f of files) if (!/^tickets\/.*\.json$/.test(f) && !pictures.has(f)) cpSync(join(home, f), join(root, f));
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', github]);
  there('config', 'gc.auto', '0');
  there('config', 'gc.pruneExpire', 'never');
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.hooksPath', '.githooks');
  execFileSync(process.execPath, ['scripts/desk-state.mjs'], { cwd: root, env: { ...process.env, ART_DESK_TODAY: '' } });
  git('add', '-A');
  git('-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'A copy');
  git('remote', 'add', 'origin', github);
  git('push', '--quiet', '--no-verify', 'origin', 'main');
  const file = (...args) => execFileSync(process.execPath, [join(root, 'scripts/ticket.mjs'), ...args], { cwd: scratch, encoding: 'utf8', env: { ...process.env, ART_DESK_TICKET_DIR: '' } });

  // Keep the desk from reading drawings out of an installed app during this round.
  const pets = join(scratch, 'pets.asar');
  const header = Buffer.from(JSON.stringify({ files: { 'test-spritesheet-v1.ab.webp': { size: 0, offset: '0' } } }));
  const lead = Buffer.alloc(16);
  lead.writeUInt32LE(header.length + 8, 4);
  lead.writeUInt32LE(header.length, 12);
  writeFileSync(pets, Buffer.concat([lead, header]));
  const fake = join(scratch, 'aseprite'), opened = join(scratch, 'opened');
  writeFileSync(fake, `#!/bin/sh\nfor f in "$@"; do echo "$f"; done >> "${opened}"\n`, { mode: 0o755 });
  put([said('tomato.hands', 1), said('vt.body', 2)]);
  mkdirSync(join(root, '.desk'), { recursive: true });
  execFileSync(process.execPath, ['scripts/today.mjs', list], { cwd: root });
  const settingsList = join(scratch, 'private', 'settings-list.json');
  writeFileSync(settingsList, JSON.stringify({ today: [said('site.door', 8)] }));
  writeFileSync(join(root, '.desk/settings.json'), JSON.stringify({ today: settingsList }));
  desk = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--no-app', '--log', '.desk/desk.log'], { cwd: root, stdio: 'ignore', env: { ...process.env, CODEX_PETS: pets, ART_DESK_TODAY: list, DESK_PORT: String(port), DESK_ORIGINS: '', ASEPRITE: fake } });
  const first = await until(async () => { const s = await state(); return s.sync.state === 'ok' && s; }, 'the desk');
  assert.deepEqual(first.today.slots.map(s => s.id), ['vt.body'], 'the environment list takes the place of the settings list');
  assert.equal(first.today.problem, 'Today\'s list names tomato.hands, which this desk does not have.');

  // Filed from another folder while the desk runs; here with the next pull, which comes by itself within two minutes.
  const hands = ['--product', 'tomato', '--by', 'hq', '--size', '32x24', '--name', 'hands', '--frame', 'both open @ 400', '--frame', 'both shut @ 300',
    '--need', 'The two hands of the tomato, open and shut.', '--done', 'Both read at 1x beside the face.'];
  file(...hands);
  file('--product', 'site', '--by', 'site', '--size', '24x48', '--name', 'door', '--need', 'A small wooden door.', '--done', 'It reads as a door without its handle.');
  assert.ok(Number(/PULL_EVERY = ([\d_]+)/.exec(readFileSync(join(home, 'lib/sync.mjs'), 'utf8'))[1].replaceAll('_', '')) <= 110_000);
  const published = JSON.parse(there('show', 'main:desk.json'));
  assert.deepEqual(published.slots.filter(s => s.ticket).map(s => [s.id, s.product, s.phase]), [['site.door', 'site', 'todo'], ['tomato.hands', 'tomato', 'todo']], 'the page has it in the same commit');
  await post('sync');
  const shown = await until(async () => { const s = await state(); return s.slots.some(x => x.id === 'tomato.hands') && s; }, 'the ticket on the desk');
  const ticket = shown.slots.find(s => s.id === 'tomato.hands');
  assert.deepEqual([ticket.product, ticket.w, ticket.h, ticket.frames, ticket.framed.ms, ticket.framed.poses, ticket.tool], ['tomato', 32, 48, 2, [400, 300], ['both open', 'both shut'], 'aseprite']);
  assert.deepEqual(shown.today.slots.map(s => [s.id, s.tip]), [['tomato.hands', 'zebratip 1'], ['vt.body', 'zebratip 2']]);
  assert.equal(shown.today.problem, null);
  console.log('ok    a ticket filed from another folder is on GitHub, its page\'s data and the desk');

  // Start working: the right canvas with the right times, one file for an animation, the PNG for one picture.
  const started = await post('start/tomato.hands');
  assert.deepEqual([started.created, started.file], [true, 'work/tomato.hands/tomato.hands.aseprite']);
  await post('start/site.door');
  await until(async () => readFileSync(opened, 'utf8').trim().split('\n').length === 2, 'Aseprite');
  assert.deepEqual(readFileSync(opened, 'utf8').trim().split('\n').map(f => f.replace(/^.*\/(?=(work|art)\/)/, '')).sort(), ['art/site.door@1x.png', started.file]);
  const doc = join(root, started.file), made = readAse(readFileSync(doc));
  assert.deepEqual([made.w, made.h, made.frames, made.ms], [32, 24, 2, [400, 300]]);
  const door = (await parsePNG(new Uint8Array(readFileSync(join(root, 'art/site.door@1x.png'))))).meta;
  assert.deepEqual([door.w, door.h], [24, 48]);
  // A blank canvas is local work and is not part of the branch for drawings in progress.
  rmSync(join(root, 'art/site.door@1x.png'));
  assert.match((await post('done/tomato.hands', 409)).error, /does not pass yet|Nothing drawn/);

  // Drawn here by a program, on a copy.
  const pal = [...loadPalette(readFileSync(join(root, 'palette/resurrect-64.hex'), 'utf8'))], px = new Uint8Array(32 * 24 * 4 * 2);
  for (let f = 0; f < 2; f++) for (let y = 4; y < 16; y++) for (let x = 6; x < 20 - f * 3; x++) px.set([174, 35, 52, 255], ((f * 24 + y) * 32 + x) * 4);
  writeFileSync(doc, writeAse({ id: 'tomato.hands', w: 32, h: 24, ms: [400, 300], px, palette: pal }));
  await until(async () => (await state()).slots.find(s => s.id === 'tomato.hands').phase === 'passing', 'a passing drawing');
  await post('sync');
  const names = ref => there('ls-tree', '-r', '--name-only', ref).toString().split('\n');
  assert.ok(names('desk-wip').includes('art/tomato.hands@1x.png') && !names('main').includes('art/tomato.hands@1x.png'), 'in progress it is on its own branch');
  const firstWip = there('rev-parse', 'desk-wip').toString().trim();
  px.set([174, 35, 52, 255], (5 * 32 + 21) * 4);
  writeFileSync(doc, writeAse({ id: 'tomato.hands', w: 32, h: 24, ms: [400, 300], px, palette: pal }));
  await until(async () => {
    await post('sync');
    return there('rev-parse', 'desk-wip').toString().trim() !== firstWip;
  }, 'a new save on the branch');
  await post('done/tomato.hands');
  await until(async () => names('main').includes('art/tomato.hands@1x.png'), 'the finished drawing on GitHub');
  assert.equal(JSON.parse(there('show', 'main:tickets/tomato.hands.json')).status, 'done');
  assert.deepEqual(JSON.parse(there('show', 'main:desk.json')).slots.filter(s => s.ticket).map(s => [s.id, s.phase]), [['site.door', 'todo'], ['tomato.hands', 'done']]);
  const same = await until(async () => (await state()).sync.state === 'ok' && git('status', '--porcelain', '--', 'tickets', 'slots', 'desk.json', 'README.md') === '' && 'clean', 'a clean folder');
  assert.equal(same, 'clean');
  console.log('ok    Start working, a save, Mark done: the drawing and its ticket are on main');

  // The website may ask how the desk stands, and is not told what is first today.
  const site = await state({ origin: 'https://shanejli.com' });
  assert.ok(site.slots.length && !('today' in site));
  assert.equal((await fetch(`${url}/events`, { headers: { origin: 'https://shanejli.com' } })).status, 403);
  // Every object GitHub was given, including old saves no branch names now.
  const entries = there('cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)').toString().trim().split('\n').map(line => line.split(' '));
  const objects = entries.map(([id]) => id);
  const all = execFileSync('git', ['--git-dir', github, 'cat-file', '--batch'], { input: objects.join('\n') + '\n', maxBuffer: 1e9 }).toString('latin1');
  assert.ok(objects.length > 50 && all.includes('Both read at 1x beside the face.'));
  // The source of this test names the words, but no second copy of them may be sent.
  for (const word of SECRET.slice(0, -1)) assert.equal(all.split(word).length - 1, readFileSync(fileURLToPath(import.meta.url), 'latin1').split(word).length - 1, `"${word}" reached GitHub`);
  assert.ok(!all.includes(scratch), 'a path of this computer reached GitHub');
  const clean = join(scratch, 'without-list');
  execFileSync('git', ['clone', '--quiet', github, clean]);
  const commits = entries.filter(([, type]) => type === 'commit').map(([id]) => id);
  const reachable = new Set(there('rev-list', '--all').toString().trim().split('\n'));
  assert.ok(commits.some(id => !reachable.has(id)), 'a save replaced on desk-wip is still read');
  const messages = new Set(['A copy', 'Ticket: tomato.hands', 'Ticket: site.door', 'Art desk: tomato.hands done', 'Art desk, in progress: tomato.hands', 'Art desk: nothing in progress']);
  for (const commit of commits) {
    const message = there('log', '-1', '--format=%B', commit).toString().trim();
    assert.ok(messages.has(message), `the desk sent an unknown message: ${message}`);
    const actual = there('show', `${commit}:desk.json`);
    const parsed = JSON.parse(actual);
    execFileSync('git', ['checkout', '--quiet', '--detach', commit], { cwd: clean });
    let extra = {};
    if (Object.hasOwn(parsed, 'wip')) {
      const base = there('rev-parse', `${commit}^`).toString().trim();
      const wip = there('diff', '--name-only', base, commit, '--', 'art').toString().trim().split('\n')
        .map(path => /^art\/(.+)@1x\.png$/.exec(path)?.[1]).filter(Boolean).sort();
      extra = { wip, base };
    }
    const expected = execFileSync(process.execPath, ['--input-type=module', '-e',
      "import { deskJson } from './lib/deskstate.mjs'; process.stdout.write(await deskJson(JSON.parse(process.argv[1])));", JSON.stringify(extra)],
    { cwd: clean, env: { ...process.env, ART_DESK_TODAY: '' }, maxBuffer: 1e9 });
    assert.ok(actual.equals(expected), `desk.json at ${commit} differs from a clone without a list`);
  }
  for (const f of ['desk.json', 'README.md']) assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), /zebra/);
  console.log(`ok    no words, chosen drawings or list order in ${objects.length} objects and ${commits.length} commits on GitHub`);

  // The list changes while the desk runs.
  put([said('site.door', 9)]);
  await until(async () => (await state()).today.slots[0]?.id === 'site.door', 'the new list');
  rmSync(list);
  await until(async () => /not where it was/.test((await state()).today.problem), 'the line that it is gone');
  console.log('ok    a changed list shows, and one that is gone is said');

  // The app's own copier, on a copy of its folder, with every drawing of this round there.
  const app = [process.env.MAYORLY_APP, '../app', '../Mayorly', '../mayorly-app', '../../..'].filter(Boolean).map(p => resolve(home, p)).find(p => existsSync(join(p, 'scripts', 'art.mjs')));
  if (!app) console.log('skip  the Mayorly app is not beside this repository: its copier was not asked');
  else {
    const copy = join(scratch, 'app'), art = 'src/renderer/src/assets/art';
    for (const d of ['scripts', 'build', art]) mkdirSync(join(copy, d), { recursive: true });
    for (const f of ['scripts/art.mjs', 'scripts/make-icon.mjs', 'build/tomato@1x.png']) copyFileSync(join(app, f), join(copy, f));
    writeFileSync(join(copy, 'package.json'), '{"type":"module"}');
    // The icon as the app has it, or the copier would make the app's icons anew.
    copyFileSync(join(root, 'art/icon.tomato@1x.png'), join(copy, art, 'icon.tomato.png'));
    execFileSync(process.execPath, ['scripts/art.mjs'], { cwd: copy, encoding: 'utf8', env: { ...process.env, MAYORLY_ASSETS: root } });
    const has = readdirSync(join(copy, art));
    assert.ok(has.includes('icon.coin.png') || has.length > 10, 'the copier took the app\'s own');
    assert.deepEqual(has.filter(f => /^(tomato|site)\./.test(f)), []);
    console.log(`ok    the Mayorly app's copier took ${has.length} of its own drawings and neither of these`);
  }
  console.log(`ok    round checks in ${((Date.now() - start) / 1000).toFixed(1)} seconds`);
} finally {
  desk?.kill();
  if (desk && desk.exitCode === null) await new Promise(ok => desk.once('exit', ok));
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
