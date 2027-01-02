// A folder is GitHub. The artist keeps drawing while other chats file tickets.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readTickets } from '../lib/tickets.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const start = Date.now(), deadline = start + 240_000; // for what hangs: a busy computer is no failure
mkdirSync(join(home, '.desk'), { recursive: true });
const scratch = mkdtempSync(join(home, '.desk', 'ticket-test-'));
const seed = join(scratch, 'seed'), github = join(scratch, 'github.git'), artist = join(scratch, 'artist');
const elsewhere = join(scratch, 'elsewhere'), temp = join(scratch, 'temp');
const children = new Set();
const env = { ...process.env, ART_DESK_TICKET_SELF: '1', ART_DESK_TICKET_DIR: '',
  TMPDIR: temp, TMP: temp, TEMP: temp, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(scratch, 'gitconfig') };
for (const key of Object.keys(env)) {
  if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_COUNT|AUTHOR_|COMMITTER_)/.test(key)) delete env[key];
}
const remaining = () => Math.max(1, deadline - Date.now());
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', timeout: remaining(), stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
const remote = (...args) => git(scratch, '--git-dir', github, ...args);
const head = () => remote('rev-parse', 'main');
const words = name => ['--product', 'tomato', '--name', name, '--by', 'hq', '--size', '32x32',
  '--need', 'The two hands of the tomato, open and shut.', '--done', 'Both read at 1x beside the face.'];
function run(args, extra = {}) {
  return new Promise(ok => {
    const child = execFile(process.execPath, [join(artist, 'scripts/ticket.mjs'), ...args], {
      cwd: elsewhere, env: { ...env, ...extra }, timeout: remaining(), windowsHide: true, maxBuffer: 4 << 20,
    }, (error, out, err) => {
      children.delete(child);
      ok({ code: error ? error.code : 0, out: String(out), err: String(err) });
    });
    children.add(child);
    child.stdin.end();
  });
}
function passed(result, code = 0) { assert.equal(result.code, code, JSON.stringify(result)); return result; }
function unchangedTemp() { assert.deepEqual(readdirSync(temp).filter(f => f.startsWith('art-desk-ticket-')), [], 'no ticket clone stays'); }
function snapshot(root, prefix = '') {
  const rows = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) rows.push([name, 'directory'], ...snapshot(root, name));
    else if (entry.isSymbolicLink()) rows.push([name, 'link', readlinkSync(join(root, name))]);
    else rows.push([name, createHash('sha256').update(readFileSync(join(root, name))).digest('hex')]);
  }
  return rows;
}

try {
  for (const dir of [seed, elsewhere, temp]) mkdirSync(dir, { recursive: true });
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Not the author\n\temail = not-the-author@example.org\n');
  const files = git(home, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0');
  // This test owns its tickets and their pictures.
  const pictures = new Set(readTickets(home).map(s => `art/${s.id}@1x.png`));
  for (const file of new Set(files)) {
    if (!file || !existsSync(join(home, file))) continue;
    if (/^tickets\/.*\.json$/.test(file) || pictures.has(file)) continue;
    mkdirSync(dirname(join(seed, file)), { recursive: true });
    cpSync(join(home, file), join(seed, file));
  }
  const program = join(seed, 'scripts', 'ticket.mjs');
  writeFileSync(program, readFileSync(program, 'utf8') + "\nif (process.env.ART_DESK_TICKET_DIR) console.log('main ticket program');\n");
  // A slot and an art filename reserve their names in any letter case.
  mkdirSync(join(seed, 'art'), { recursive: true });
  writeFileSync(join(seed, 'art', 'Tomato.Reserved-Art@1x.PNG'), 'reserved');
  mkdirSync(join(seed, 'slots'), { recursive: true });
  const slot = JSON.parse(readFileSync(join(seed, 'slots', 'icon.tomato.json'), 'utf8'));
  writeFileSync(join(seed, 'slots', 'Tomato.Reserved-Slot.json'), JSON.stringify({ ...slot, id: 'Tomato.Reserved-Slot' }));
  git(scratch, 'init', '--quiet', '--bare', '-b', 'main', github);
  git(seed, 'init', '--quiet', '-b', 'main');
  git(seed, 'config', 'user.name', 'Test');
  git(seed, 'config', 'user.email', 'test@example.org');
  git(seed, 'add', '-A');
  git(seed, '-c', 'core.hooksPath=off', '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'A copy');
  git(seed, 'remote', 'add', 'origin', pathToFileURL(github).href);
  git(seed, '-c', 'core.hooksPath=off', 'push', '--quiet', 'origin', 'main');
  git(scratch, 'clone', '--quiet', pathToFileURL(github).href, artist);
  git(artist, 'fetch', '--quiet', 'origin');
  writeFileSync(join(artist, 'README.md'), readFileSync(join(artist, 'README.md'), 'utf8') + '\nAn unsaved change.\n');
  writeFileSync(join(artist, 'art', 'untracked.png'), 'unfinished drawing');
  mkdirSync(join(artist, 'work'), { recursive: true });
  writeFileSync(join(artist, 'work', 'hands.aseprite'), 'unfinished source');
  const before = snapshot(artist), caller = snapshot(elsewhere), first = head();
  const r = passed(await run([...words('hands'), '--frame', 'open @ 400', '--frame', 'shut @ 300']));
  assert.equal(remote('rev-list', '--count', `${first}..main`), '1');
  assert.equal(remote('log', '-1', '--format=%B'), 'Ticket: tomato.hands');
  const json = remote('show', 'main:tickets/tomato.hands.json') + '\n', ticket = JSON.parse(json);
  assert.equal(json, JSON.stringify(ticket, null, 2) + '\n');
  assert.deepEqual(Object.keys(ticket), ['id', 'product', 'need', 'size', 'colors', 'format', 'frames', 'tool', 'asked', 'done', 'status']);
  assert.deepEqual(ticket.frames, [{ shows: 'open', ms: 400 }, { shows: 'shut', ms: 300 }]);
  const today = new Date();
  assert.equal(ticket.asked.on, `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
  assert.equal(remote('log', '-1', '--format=%an|%ae|%cn|%ce'),
    'Juntao Li|61711097+shane1595042264@users.noreply.github.com|Juntao Li|61711097+shane1595042264@users.noreply.github.com');
  assert.ok(r.out.includes(head()));
  assert.match(r.out, /The desk shows it within two minutes\./);
  assert.deepEqual(snapshot(artist), before, 'artist files and all of .git stay byte for byte');
  assert.deepEqual(snapshot(elsewhere), caller);
  unchangedTemp();
  console.log('ok    one ticket, one commit, public identity, no change to the artist or the caller');

  const fourBase = head();
  const four = await Promise.all(['one', 'two', 'three', 'four'].map(name => run(words(`parallel-${name}`))));
  four.forEach(r => passed(r));
  assert.equal(remote('rev-list', '--count', `${fourBase}..main`), '4');
  for (const name of ['one', 'two', 'three', 'four']) assert.equal(JSON.parse(remote('show', `main:tickets/tomato.parallel-${name}.json`)).id, `tomato.parallel-${name}`);
  unchangedTemp();
  console.log('ok    four chats at once all get in');

  const sameBase = head();
  const same = await Promise.all([run(words('same')), run(words('same'))]);
  assert.deepEqual(same.map(r => r.code).sort(), [0, 1], JSON.stringify(same));
  assert.match(same.find(r => r.code === 1).err, /already exists/);
  assert.equal(remote('rev-list', '--count', `${sameBase}..main`), '1');
  unchangedTemp();
  console.log('ok    two chats with the same id file it once');

  const refusedBase = head();
  for (const name of ['hands', 'reserved-slot', 'reserved-art']) assert.match(passed(await run(words(name)), 1).err, /already exists/);
  const bad = passed(await run([...words('bad'), '--tool', 'node draw.mjs', '--colors', '49', '--size', '--unknown']), 1);
  for (const pattern of [/tool is one of/, /colors is/, /--size is given twice/, /--size needs a value/, /unknown option/]) assert.match(bad.err, pattern);
  for (const extra of [['--by', 'hq'], ['--dry-run', '--dry-run'], ['--help', '--help'], ['--need'], ['--frame', 'bad'], ['--frame', 'open @ 400']]) {
    passed(await run([...words('bad'), ...extra]), 1);
  }
  const injection = 'A cup; $(node nope.mjs) `node nope.mjs`';
  const dry = passed(await run([...words('dry'), '--dry-run']));
  assert.match(dry.out, /"id": "tomato.dry"/);
  assert.doesNotMatch(dry.out, /"frames"/);
  assert.match(dry.out, /Nothing filed/);
  const literal = words('literal');
  literal[literal.indexOf('--need') + 1] = injection;
  assert.ok(passed(await run([...literal, '--dry-run'])).out.includes(injection));
  assert.equal(head(), refusedBase);
  unchangedTemp();
  console.log('ok    existing ids, bad options and dry runs leave main alone; words stay words');

  const usage = passed(await run(['--help']));
  assert.match(usage.out, /--frame/);
  assert.match(usage.out, /art-desk/);
  // Main's own program is used unless the test asks to keep this one.
  const fresh = passed(await run([...words('fresh'), '--dry-run'], { ART_DESK_TICKET_SELF: '' }));
  assert.match(fresh.out, /"id": "tomato.fresh"/);
  assert.match(fresh.out, /main ticket program/);
  unchangedTemp();
  console.log('ok    help and main\'s own ticket program');

  assert.deepEqual(snapshot(artist), before, 'every run leaves the artist files and all of .git alone');
  assert.deepEqual(snapshot(elsewhere), caller);
  git(artist, 'remote', 'set-url', 'origin', join(scratch, 'gone.git'));
  const goneBefore = snapshot(artist);
  passed(await run(words('gone')), 3);
  passed(await run([...words('gone'), '--dry-run']), 3);
  const noFetch = words('bad');
  noFetch[noFetch.indexOf('--need') + 1] = 'A cup for $20';
  assert.match(passed(await run(noFetch), 1).err, /a price/);
  assert.deepEqual(snapshot(artist), goneBefore);
  assert.equal(head(), refusedBase);
  unchangedTemp();
  console.log('ok    missing GitHub is exit 3; bad input is refused before reaching it');

  git(artist, 'remote', 'set-url', 'origin', pathToFileURL(github).href);
  git(seed, 'fetch', '--quiet', 'origin', 'main');
  git(seed, 'reset', '--hard', 'origin/main');
  git(seed, 'rm', '--quiet', 'scripts/ticket.mjs');
  git(seed, '-c', 'core.hooksPath=off', '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'Main before the ticket command');
  git(seed, '-c', 'core.hooksPath=off', 'push', '--quiet', 'origin', 'main');
  const oldMain = head();
  const fallback = passed(await run([...words('fallback'), '--dry-run'], { ART_DESK_TICKET_SELF: '' }));
  assert.match(fallback.out, /"id": "tomato.fallback"/);
  assert.doesNotMatch(fallback.out, /main ticket program/);
  assert.equal(head(), oldMain);
  unchangedTemp();
  console.log('ok    main without the command uses the caller\'s code');

  const reject = join(github, 'hooks', 'pre-receive');
  writeFileSync(reject, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const rejected = passed(await run(words('rejected')), 3);
  assert.match(rejected.err, /Could not push the ticket to GitHub/);
  assert.equal(head(), oldMain);
  unchangedTemp();
  console.log('ok    a refused push is exit 3 and leaves no temporary clone');
  console.log(`ok    ticket checks in ${((Date.now() - start) / 1000).toFixed(1)} seconds; no temporary clone stays`);
} finally {
  for (const child of children) child.kill();
  await Promise.all([...children].map(child => child.exitCode !== null || child.signalCode !== null ? null : new Promise(ok => child.once('exit', ok))));
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
