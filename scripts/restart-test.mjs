// node scripts/restart-test.mjs. A real desk in a copy of this repo, with a folder as its GitHub: sent an
// address nobody can read, then started again in a quiet moment and in moments that are not.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { drawings, editors, restart, running, untouched, whyNot } from '../lib/restart.mjs';
import { programHash } from '../lib/version.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = new Map([['work/a/a.aseprite', { at: 0 }], ['art/b@1x.png', { at: 60_000 }]]);
assert.match(whyNot({ files, idle: 1e9, now: 60_000 * 30 }), /art\/b@1x\.png was saved 29 min ago/);
assert.match(whyNot({ files, idle: 60_000 * 9, now: 60_000 * 31 }), /touched 9 min ago/);
assert.match(whyNot({ files, idle: null, now: 60_000 * 31 }), /does not say/);
assert.equal(whyNot({ files, idle: 60_000 * 10, now: 60_000 * 31 }), null);
console.log('ok    a save in the last 30 minutes, or a touch in the last 10, and nothing is done');

const scratch = mkdtempSync(join(tmpdir(), 'art-desk-restart-'));
const root = join(scratch, 'desk'), github = join(scratch, 'github.git');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const url = `http://127.0.0.1:${port}`;
const children = [];
function start(origins = '') {
  const child = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--no-app', '--log', '.desk/desk.log'],
    { cwd: root, stdio: 'ignore', env: { ...process.env, DESK_PORT: String(port), DESK_ORIGINS: origins, ASEPRITE: join(root, 'no-aseprite') } });
  children.push(child);
  return child;
}
const state = async () => (await fetch(`${url}/api/state`)).json();
async function until(check, what) {
  for (let i = 0; i < 200; i++) { const r = await check().catch(() => null); if (r) return r; await sleep(100); }
  throw new Error(`${what} did not come.\n${existsSync(join(root, '.desk/desk.log')) ? readFileSync(join(root, '.desk/desk.log'), 'utf8') : ''}`);
}
/** Sent as it is written: fetch would mend it. */
const raw = path => new Promise((ok, no) => get({ host: '127.0.0.1', port, path }, res => { res.resume(); ok(res.statusCode); }).on('error', no));

try {
  mkdirSync(join(root, '.desk'), { recursive: true });
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: home, encoding: 'utf8' }).split('\n').filter(f => f && existsSync(join(home, f)));
  for (const f of tracked) cpSync(join(home, f), join(root, f));
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', github]);
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('add', '-A');
  git('commit', '--quiet', '--no-verify', '-m', 'A copy');
  git('remote', 'add', 'origin', github);
  git('push', '--quiet', 'origin', 'main');

  const first = start();
  await until(async () => (await state()).sync.state === 'ok', 'the first desk');
  for (const path of ['/%', '/api/state%E0%A4%A', '/art/%ff.png', '//', '/%2']) assert.equal(await raw(path), 400, path);
  assert.ok((await state()).slots.length > 10);
  assert.equal(first.exitCode, null);
  console.log('ok    an address nobody can read gets a 400, and the desk goes on');

  // Another program on this computer is nobody to the desk, until it is started with its address.
  const dev = 'http://localhost:3000', from = { origin: dev, 'x-art-desk': '1' };
  const head = async () => { const r = await fetch(`${url}/`); return [r.headers.get('content-security-policy'), await r.text()]; };
  assert.equal((await fetch(`${url}/api/sync`, { method: 'POST', headers: from })).status, 403);
  assert.equal((await fetch(`${url}/api/state`, { headers: from })).headers.get('access-control-allow-origin'), null);
  assert.ok(!(await head()).join().includes('localhost:3000'));
  // The folder of its log is gone: the next line makes it anew, and no request ends the desk.
  renameSync(join(root, '.desk'), join(scratch, 'desk-folder'));
  const done = (await state()).slots.find(s => s.phase === 'done');
  for (const verb of ['reopen', 'done']) assert.equal((await fetch(`${url}/api/${verb}/${done.id}`, { method: 'POST', headers: { 'x-art-desk': '1' } })).status, 200);
  assert.ok((await state()).slots.length && first.exitCode === null);
  first.kill();
  await new Promise(ok => first.once('exit', ok));
  const open = start(`${dev}, "><script>`);
  await until(async () => (await state()).sync.state === 'ok', 'the desk for the dev server');
  assert.match(readFileSync(join(root, '.desk/desk.log'), 'utf8'), /""><script>" is left out\. Write it like/);
  const [csp, html] = await head();
  assert.equal(csp, `frame-ancestors 'self' https://shanejli.com https://www.shanejli.com ${dev}`);
  assert.ok(html.includes(`<meta name="art-desk-sites" content="${dev}">`) && !html.includes('"><script>"'));
  assert.equal((await fetch(`${url}/api/state`, { headers: from })).headers.get('access-control-allow-origin'), dev);
  console.log('ok    only the website is trusted, and what the desk was started with');

  if (process.env.ART_DESK_SKIP_MAC_TESTS === '1' || process.platform !== 'darwin') {
    console.log('skip  the Mac restart is disabled or this is not a Mac');
  } else {
    assert.ok(untouched() === null || untouched() >= 0);
    // A drawing in progress that GitHub has not seen, and a newer program on the disk.
    const slot = (await state()).slots.find(s => s.phase === 'todo' && !s.framed && !s.letters);
    cpSync(join(root, 'art/icon.tomato@1x.png'), join(root, `art/${slot.id}@1x.png`));
    await until(async () => (await state()).slots.find(s => s.id === slot.id).phase !== 'todo', 'the save');
    const was = (await state()).desk;
    writeFileSync(join(root, 'lib/newer.mjs'), '// pulled meanwhile\n');
    assert.notEqual(programHash(root), was.hash);
    assert.deepEqual((await state()).desk, was);

    const go = options => restart({ root, port, idle: () => 1e9, start: async () => { start(); }, ...options });
    await assert.rejects(go(), /saved 0 min ago.*Nothing was touched/);
    const hourAgo = new Date(Date.now() - 3600_000);
    for (const path of drawings(root).keys()) utimesSync(join(root, path), hourAgo, hourAgo);
    await assert.rejects(go({ idle: () => 60_000 }), /touched 1 min ago.*Nothing was touched/);
    await assert.rejects(restart({ root: home, port, idle: () => 1e9, start }), /something else/);
    assert.equal(open.exitCode, null, 'the desk was left alone');

    const wip = () => { try { return execFileSync('git', ['--git-dir', github, 'ls-tree', '-r', '--name-only', 'desk-wip'], { encoding: 'utf8' }); } catch { return ''; } };
    assert.ok(!wip().includes(`art/${slot.id}@1x.png`), 'not sent yet');
    const before = drawings(root);
    const r = await go();
    assert.equal(open.exitCode, 0, 'a clean stop');
    assert.ok(wip().includes(`art/${slot.id}@1x.png`), 'what was unsent went out first');
    assert.notEqual(r.pid, r.old);
    assert.equal(r.now.hash, programHash(root));
    assert.notEqual(r.now.hash, was.hash);
    assert.deepEqual(drawings(root), before);
    assert.ok(r.aseprite.every(a => running('aseprite').includes(a)));
    await until(async () => (await state()).sync.state === 'ok', 'GitHub after the restart');
    assert.deepEqual(drawings(root), before);
    console.log('ok    the desk stops by itself, sends what is unsent, comes back with the newer program, and no drawing moved');

    // An Aseprite with a window that ends meanwhile is said; one a test runs without a window is nobody's.
    const named = (...words) => {
      const child = spawn('/bin/bash', ['-c', 'exec -a "$0/aseprite" /bin/sh -c "sleep 300; :" aseprite "$@"', scratch, ...words], { stdio: 'ignore', detached: true });
      children.push(child);
      return child;
    };
    const end = child => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } };
    const window = named('a.aseprite'), batch = named('-b', 'a.aseprite', '--save-as', 'b.png');
    const has = (list, child) => list.some(a => a.startsWith(`${child.pid} `));
    await until(async () => has(running('aseprite'), window) && has(running('aseprite'), batch), 'the two stand-ins');
    assert.deepEqual([has(editors(), window), has(editors(), batch)], [true, false]);
    await go({ start: async () => { end(batch); start(); } });
    await until(async () => (await state()).sync.state === 'ok', 'the desk beside a batch run');
    await assert.rejects(go({ start: async () => { end(window); start(); } }), new RegExp(`runs again, but Aseprite \\(${window.pid} since .*\\) does not run any more`));
    await until(async () => (await state()).sync.state === 'ok', 'the desk after that');
    console.log('ok    an Aseprite that is gone afterwards is said, a run without a window is not');

    // After the stop the message says how the desk stands.
    const truth = async (start, why) => { const e = await go({ start }).then(() => assert.fail('no error'), e => e); assert.match(e.message, why); assert.doesNotMatch(e.message, /Nothing was touched/); };
    await truth(async () => { throw new Error('open: no.'); }, /has stopped and could not be started again: open: no\. Press Start the desk/);
    start();
    await until(async () => (await state()).sync.state === 'ok', 'the desk again');
    let squatter;
    await truth(async () => { squatter = createServer(s => s.destroy()).listen(port, '127.0.0.1'); await sleep(300); }, /has stopped and could not be started again: Port \d+ belongs to something else/);
    await new Promise(ok => squatter.close(ok));
    const slow = start();
    await until(async () => (await state()).sync.state === 'ok', 'the desk once more');
    process.kill(slow.pid, 'SIGSTOP');
    const waits = go({ patience: 1500, start: async () => assert.fail('nothing to start') });
    await assert.rejects(waits, /was told to stop and has not ended in 1\.5 s.*ends by itself once it can/);
    process.kill(slow.pid, 'SIGCONT');
    await new Promise(ok => slow.exitCode !== null ? ok() : slow.once('exit', ok));
    start();
    await until(async () => (await state()).sync.state === 'ok', 'the last one');
    console.log('ok    what is said after the stop is true: stopped and not started, or still stopping');

    // Something that changes a drawing meanwhile is said, not passed over.
    await assert.rejects(go({ start: async () => { writeFileSync(join(root, 'art/icon.tomato@1x.png'), readFileSync(join(root, 'art/tile.floor.wood@1x.png'))); start(); } }), /changed meanwhile: art\/icon\.tomato@1x\.png/);
    console.log('ok    a drawing that is not as it was is said');

    // The page's button. A stand-in for the app: it starts the desk, and goes with it as the hidden one does.
    const post = path => fetch(`${url}${path}`, { method: 'POST', headers: { origin: url, 'x-art-desk': '1' } });
    assert.match((await (await post('/api/update')).json()).error, /newest desk already/);
    writeFileSync(join(root, 'lib/newer.mjs'), '// pulled once more\n');
    await post('/api/sync');
    await until(async () => (await state()).desk.newer, 'the newer one');
    assert.equal((await state()).desk.update, false);
    assert.match((await (await post('/api/update')).json()).error, /npm run desk/, 'a desk in a terminal is the terminal\'s');
    children.at(-1).kill();
    await until(async () => !(await state().catch(() => null)), 'the end of that one');
    const bin = join(scratch, 'bin'), app = join(scratch, 'app.mjs'), pids = join(scratch, 'pids');
    mkdirSync(bin);
    writeFileSync(app, `import { spawn } from 'node:child_process'; import { appendFileSync } from 'node:fs';
      const desk = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--no-app', '--log', '.desk/desk.log'], { cwd: ${JSON.stringify(root)}, stdio: 'ignore' });
      appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n' + desk.pid + '\\n');
      desk.on('exit', code => process.exit(code));`);
    writeFileSync(join(bin, 'open'), `#!/bin/sh\necho "$@" >> "${scratch}/opened"\nexec -a "/Applications/Art Desk" "${process.execPath}" "${app}" &\n`.replace('#!/bin/sh', '#!/bin/bash'), { mode: 0o755 });
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, DESK_PORT: String(port), DESK_ORIGINS: '', ASEPRITE: join(root, 'no-aseprite') };
    try {
      execFileSync(join(bin, 'open'), ['first'], { env, stdio: 'ignore' });
      const old = await until(async () => { const s = await state(); return s.sync.state === 'ok' && s; }, 'the desk under the app');
      assert.deepEqual([old.desk.update, old.desk.newer], [true, null]);
      assert.equal((await post('/api/update')).status, 409);
      writeFileSync(join(root, 'lib/newer.mjs'), '// and once more\n');
      await post('/api/sync');
      await until(async () => (await state()).desk.newer, 'the newer one');
      assert.equal((await fetch(`${url}/api/update`, { method: 'POST', headers: { origin: 'https://example.com', 'x-art-desk': '1' } })).status, 403);
      const held = drawings(root);
      assert.equal((await post('/api/update')).status, 200);
      const fresh = await until(async () => { const s = await state(); return s.desk.hash !== old.desk.hash && s; }, 'the newer desk');
      assert.equal(fresh.desk.hash, programHash(root));
      assert.equal(fresh.desk.newer, null);
      assert.deepEqual(readFileSync(join(scratch, 'opened'), 'utf8').trim().split('\n'), ['first', '-g mayorly-art://start']);
      assert.deepEqual(drawings(root), held);
      console.log('ok    the page says that a newer desk was pulled, and one press takes it');
    } finally {
      for (const pid of (existsSync(pids) ? readFileSync(pids, 'utf8').trim().split('\n') : []).map(Number)) try { process.kill(pid); } catch { /* gone */ }
      await sleep(500);
    }
  }
} finally {
  for (const c of children) c.kill();
  await Promise.all(children.map(c => c.exitCode ?? c.signalCode ?? new Promise(ok => c.once('exit', ok))));
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
