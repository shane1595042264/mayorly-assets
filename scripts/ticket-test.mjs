// A folder is GitHub. The artist keeps drawing while other chats file tickets.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readTickets } from '../lib/tickets.mjs';

import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { AUTHOR } from '../lib/author.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const start = Date.now(), deadline = start + 240_000; // for what hangs: a busy computer is no failure
const scratch = mkdtempSync(join(tmpdir(), 'art-desk-command-test-'));
const seed = join(scratch, 'seed'), github = join(scratch, 'github.git'), artist = join(scratch, 'artist');
const elsewhere = join(scratch, 'elsewhere'), temp = join(scratch, 'temp');
const children = new Set();
const env = { ...process.env, ART_DESK_TICKET_RETRY_MS: '10', ART_DESK_TICKET_DIR: '',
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
  let child;
  const result = new Promise(ok => {
    child = execFile(process.execPath, [join(artist, 'scripts/ticket.mjs'), ...args], {
      cwd: elsewhere, env: { ...env, ...extra }, timeout: remaining(), windowsHide: true, maxBuffer: 4 << 20,
    }, (error, out, err) => {
      children.delete(child);
      ok({ code: error ? error.code : 0, out: String(out), err: String(err) });
    });
    children.add(child);
    child.stdin.end();
  });
  result.child = child;
  return result;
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

async function until(check, what) {
  while (Date.now() < deadline) { if (check()) return; await sleep(20); }
  assert.fail(`${what} did not come`);
}
const bin = join(scratch, 'bin'), gate = join(scratch, 'gate');
function controls(mode) {
  rmSync(gate, { recursive: true, force: true });
  mkdirSync(gate);
  return { PATH: `${bin}${delimiter}${env.PATH}`, TEST_GATE: gate, TEST_MODE: mode };
}
const ready = n => until(() => readdirSync(gate).filter(f => f.startsWith('ready-')).length >= n, 'git at the gate');
const release = () => writeFileSync(join(gate, 'go'), 'go');

try {
  for (const dir of [seed, elsewhere, temp, bin]) mkdirSync(dir, { recursive: true });
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Not the author\n\temail = not-the-author@example.org\n');
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(bin, 'git-run.mjs'), `#!${process.execPath}
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const args = process.argv.slice(2), mode = process.env.TEST_MODE, gate = process.env.TEST_GATE;
const run = (words, more = {}, input) => spawnSync(${JSON.stringify(realGit)}, words, { input, encoding: 'utf8', env: { ...process.env, ...more }, maxBuffer: 8 << 20 });
const pause = async () => {
  writeFileSync(join(gate, 'ready-' + process.pid), String(process.ppid));
  for (const end = Date.now() + 30000; !existsSync(join(gate, 'go')) && !existsSync(join(gate, 'go-' + process.pid)); await sleep(10)) if (Date.now() > end) process.exit(9);
};
if (args.includes('commit') && mode === 'before') await pause();
if (args.includes('clone') && mode === 'clone') await pause();
if (args.includes('push') && mode === 'same') await pause();
const result = run(args, args.includes('commit') ? { GIT_AUTHOR_DATE: '2027-01-02T12:00:00Z', GIT_COMMITTER_DATE: '2027-01-02T12:00:00Z' } : {});
if (args.includes('push')) {
  if (mode === 'lock' && result.status) {
    writeFileSync(join(gate, 'refused'), 'yes');
    await pause();
  }
  if (mode === 'during') await pause();
  if (mode === 'lost' || mode === 'covered') {
    if (result.status) process.exit(result.status);
    if (mode === 'covered') {
      const hub = process.env.TEST_HUB;
      const old = run(['--git-dir', hub, 'rev-parse', 'main']).stdout.trim();
      const index = join(gate, 'index');
      const extra = { GIT_INDEX_FILE: index };
      run(['--git-dir', hub, 'read-tree', old], extra);
      const ticket = JSON.parse(run(['--git-dir', hub, 'show', 'main:tickets/tomato.covered.json']).stdout);
      ticket.id = 'tomato.on-top';
      const blob = run(['--git-dir', hub, 'hash-object', '-w', '--stdin'], {}, JSON.stringify(ticket)).stdout.trim();
      run(['--git-dir', hub, 'update-index', '--add', '--cacheinfo', '100644,' + blob + ',tickets/tomato.on-top.json'], extra);
      const tree = run(['--git-dir', hub, 'write-tree'], extra).stdout.trim();
      const next = run(['--git-dir', hub, 'commit-tree', tree, '-p', old, '-m', 'Ticket: tomato.on-top'], {
        GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.org', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.org'
      });
      if (next.status) process.exit(8);
      if (run(['--git-dir', hub, 'update-ref', 'refs/heads/main', next.stdout.trim(), old]).status) process.exit(8);
    }
    process.stderr.write('lost reply from private.example.org');
    process.exit(1);
  }
}
process.stdout.write(result.stdout ?? '');
process.stderr.write(result.stderr ?? '');
process.exit(result.status ?? 1);
`, { mode: 0o755 });
  const quote = text => "'" + text.replaceAll("'", "'\"'\"'") + "'";
  writeFileSync(join(bin, 'git'), `#!/bin/sh
case "$TEST_MODE:$*" in
  before:*\\ commit\\ *|same:*\\ commit\\ *|clone:*\\ clone\\ *|*:*\\ push\\ *) exec ${quote(process.execPath)} ${quote(join(bin, 'git-run.mjs'))} "$@" ;;
  *) exec ${quote(realGit)} "$@" ;;
esac
`, { mode: 0o755 });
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
  writeFileSync(join(artist, 'staged'), 'a staged file');
  git(artist, 'add', 'staged');
  writeFileSync(join(artist, 'art', 'icon.tomato@1x.png'), 'changed picture');
  const before = snapshot(artist), caller = snapshot(elsewhere), first = head();
  passed(await run(words('unsafe'), { ART_DESK_TICKET_DIR: artist }), 1);
  assert.deepEqual(snapshot(artist), before);
  assert.equal(head(), first);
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
    [AUTHOR.name, AUTHOR.email, AUTHOR.name, AUTHOR.email].join('|'));
  assert.ok(r.out.includes(head()));
  assert.match(r.out, /The desk shows it within two minutes\./);
  assert.deepEqual(snapshot(artist), before, 'artist files and all of .git stay byte for byte');
  assert.deepEqual(snapshot(elsewhere), caller);
  unchangedTemp();
  console.log('ok    one ticket, one commit, public identity, no change to the artist or the caller');

  for (let i = 0; i < 2; i++) {
    const current = head();
    const refused = passed(await run(words('unsafe'), { ART_DESK_TICKET_DIR: artist }), 1);
    assert.equal(refused.err.trim().split('\n').length, 1);
    assert.match(refused.err, /not a fresh temp clone/);
    assert.deepEqual(snapshot(artist), before);
    assert.equal(head(), current);
    if (!i) passed(await run(words('moved')));
  }
  const named = join(temp, 'art-desk-ticket-work', 'repo');
  git(scratch, 'clone', '--quiet', '--depth=1', pathToFileURL(github).href, named);
  writeFileSync(join(named, 'mine'), 'work');
  const namedBefore = snapshot(named);
  const namedResult = await new Promise(ok => execFile(process.execPath, [join(named, 'scripts/ticket.mjs'), ...words('unsafe')],
    { env: { ...env, ART_DESK_TICKET_DIR: named } }, (error, out, err) => ok({ code: error?.code ?? 0, out, err })));
  passed(namedResult, 1);
  assert.deepEqual(snapshot(named), namedBefore);
  rmSync(dirname(named), { recursive: true });
  console.log('ok    a caller folder and a temp folder with work are left alone');

  const fourBase = head();
  const four = await Promise.all(['one', 'two', 'three', 'four'].map(name => run(words(`parallel-${name}`))));
  four.forEach(r => passed(r));
  assert.equal(remote('rev-list', '--count', `${fourBase}..main`), '4');
  for (const name of ['one', 'two', 'three', 'four']) assert.equal(JSON.parse(remote('show', `main:tickets/tomato.parallel-${name}.json`)).id, `tomato.parallel-${name}`);
  unchangedTemp();
  console.log('ok    four chats at once all get in');

  const sameBase = head(), sameEnv = controls('same');
  const one = run(words('same'), sameEnv), two = run(words('same'), sameEnv);
  await ready(2);
  // One push finishes before the other asks, so the second gets the equals line.
  const waiting = readdirSync(gate).filter(f => f.startsWith('ready-'));
  writeFileSync(join(gate, 'go-' + waiting[0].slice(6)), 'go');
  await until(() => head() !== sameBase, 'the first copy of the ticket');
  release();
  const same = await Promise.all([one, two]);
  assert.deepEqual(same.map(r => r.code).sort(), [0, 1], JSON.stringify(same));
  assert.match(same.find(r => r.code === 1).err, /already exists/);
  assert.equal(remote('rev-list', '--count', `${sameBase}..main`), '1');
  unchangedTemp();
  console.log('ok    two chats with the same commit file it once');

  for (const mode of ['lost', 'covered']) {
    const result = passed(await run(words(mode), { ...controls(mode), TEST_HUB: github }));
    assert.match(result.out, /Filed/);
    assert.doesNotMatch(result.out + result.err, /already exists|private.example.org/);
    assert.equal(JSON.parse(remote('show', `main:tickets/tomato.${mode}.json`)).id, `tomato.${mode}`);
    unchangedTemp();
  }
  const lock = join(github, 'refs/heads/main.lock');
  writeFileSync(lock, 'locked');
  const locked = run(words('unlocked'), controls('lock'));
  await ready(1);
  assert.ok(existsSync(join(gate, 'refused')));
  rmSync(lock);
  release();
  assert.match(passed(await locked).out, /Filed/);
  writeFileSync(lock, 'locked');
  const lockBase = head();
  passed(await run(words('locked')), 3);
  assert.equal(head(), lockBase);
  rmSync(lock);
  unchangedTemp();
  console.log('ok    a lost reply, more commits on top, and a lock that clears or stays');

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL']) {
    const base = head(), job = run(words(signal.toLowerCase()), controls('before'));
    await ready(1);
    job.child.kill(signal);
    release();
    const result = await job;
    assert.notEqual(result.code, 0);
    await until(() => !readdirSync(temp).some(f => f.startsWith('art-desk-ticket-')), 'the stopped clone to go');
    assert.equal(head(), base);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const base = head(), job = run(words(`child-${signal.toLowerCase()}`), controls('before'));
    await ready(1);
    const note = readdirSync(gate).find(f => f.startsWith('ready-'));
    process.kill(Number(readFileSync(join(gate, note), 'utf8')), signal);
    release();
    passed(await job, 1);
    unchangedTemp();
    assert.equal(head(), base);
  }
  const cloneBase = head(), cloning = run(words('clone-stopped'), controls('clone'));
  await ready(1);
  cloning.child.kill('SIGKILL');
  await cloning;
  await until(() => !readdirSync(temp).some(f => f.startsWith('art-desk-ticket-')), 'the clone folder to go');
  assert.equal(head(), cloneBase);
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    const name = `during-${signal.toLowerCase()}`, pushing = run(words(name), controls('during'));
    await ready(1);
    pushing.child.kill(signal);
    release();
    const result = await pushing;
    if (signal === 'SIGTERM') passed(result);
    assert.match(result.out, new RegExp(`Filed tickets/tomato.${name}.json`));
    assert.equal(JSON.parse(remote('show', `main:tickets/tomato.${name}.json`)).id, `tomato.${name}`);
    await until(() => !readdirSync(temp).some(f => f.startsWith('art-desk-ticket-')), 'the sent clone to go');
  }
  console.log('ok    stopped parents and children file nothing, and a push under way finishes');

  const currentProgram = readFileSync(join(artist, 'scripts/ticket.mjs'));
  writeFileSync(join(artist, 'scripts/ticket.mjs'), `
import { execFileSync, execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const scratch = mkdtempSync(join(tmpdir(), 'art-desk-ticket-')), root = join(scratch, 'repo');
try {
  execFileSync('git', ['clone', '--quiet', '--no-local', '--depth=1', '--branch', 'main', ${JSON.stringify(pathToFileURL(github).href)}, root]);
  await new Promise(ok => {
    const child = execFile(process.execPath, [join(root, 'scripts/ticket.mjs'), ...process.argv.slice(2)],
      { env: { ...process.env, ART_DESK_TICKET_DIR: root } }, (error, out, err) => {
        process.stdout.write(out); process.stderr.write(err); process.exitCode = error?.code ?? 0; ok();
      });
    child.stdin.end();
  });
} finally { rmSync(scratch, { recursive: true, force: true }); }
`);
  try { assert.match(passed(await run(words('old-parent'))).out, /Filed/); }
  finally { writeFileSync(join(artist, 'scripts/ticket.mjs'), currentProgram); }
  unchangedTemp();
  console.log('ok    a parent that closes stdin can still file through the new child');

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
  // The clone's own program must run even when the caller is elsewhere.
  const fresh = passed(await run([...words('fresh'), '--dry-run']));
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
  const newChild = readFileSync(program, 'utf8');
  // An older child knows only the folder flag and has no parent link.
  const oldChild = newChild.replace("const linked = typeof process.send === 'function';", 'const linked = false;');
  writeFileSync(program, oldChild);
  git(seed, 'add', 'scripts/ticket.mjs');
  git(seed, '-c', 'core.hooksPath=off', '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'An older child');
  git(seed, '-c', 'core.hooksPath=off', 'push', '--quiet', 'origin', 'main');
  const old = passed(await run([...words('old-child'), '--dry-run']));
  assert.match(old.out, /Nothing filed/);
  unchangedTemp();
  console.log('ok    a child without a parent link still finishes');
  git(seed, 'rm', '--quiet', 'scripts/ticket.mjs');
  git(seed, '-c', 'core.hooksPath=off', '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'Main before the ticket command');
  git(seed, '-c', 'core.hooksPath=off', 'push', '--quiet', 'origin', 'main');
  const oldMain = head();
  const fallback = passed(await run([...words('fallback'), '--dry-run']));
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
