// File a drawing through a fresh main. The artist's clone is only asked for its origin.
import { execFile, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { AUTHOR } from '../lib/author.mjs';
import { FORMATS, LIMITS, PRODUCTS, TOOLS, UNITS, problems } from '../lib/tickets.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const env = { ...process.env };
// A caller's index, work tree or author must not follow us into the new clone.
for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
const pathKey = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH';
Object.assign(env, {
  [pathKey]: `${dirname(process.execPath)}${delimiter}${env[pathKey] ?? ''}`,
  GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes',
  GIT_ASKPASS: '', SSH_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never',
  GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C',
});

let stopped = false, workerChild = null, keeper = null;
const parent = process.ppid;
const linked = typeof process.send === 'function';
// A killed caller cannot read the last line, but the child must still clear its clone.
for (const stream of [process.stdout, process.stderr]) stream.on('error', error => { if (error.code !== 'EPIPE') throw error; });
function stop(signal) {
  stopped = true;
  if (workerChild) workerChild.kill(signal);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(signal));
if (linked) process.on('disconnect', () => { stopped = true; });
function checkParent() {
  if (stopped || (process.env.ART_DESK_TICKET_DIR && (process.ppid !== parent || (linked && !process.connected)))) {
    fail('Stopped. Nothing more filed.');
  }
}

async function workerFolder(folder) {
  const no = 'The ticket folder is not a fresh temp clone.';
  let root;
  try {
    root = realpathSync(folder);
    const scratch = dirname(root);
    if (basename(root) !== 'repo' || !/^art-desk-ticket-.+/.test(basename(scratch))
      || dirname(scratch) !== realpathSync(tmpdir()) || realpathSync(home) !== root
      || realpathSync(fileURLToPath(import.meta.url)) !== join(root, 'scripts', 'ticket.mjs')) fail(no);
  } catch { fail(no); }
  const [about, changes] = await Promise.all([
    must(root, ['rev-parse', '--show-toplevel', '--is-shallow-repository', 'HEAD', 'refs/remotes/origin/main'], no),
    must(root, ['status', '--porcelain', '--untracked-files=all', '--ignored'], no),
  ]);
  const [top, shallow, head, main] = about.split('\n');
  if (realpathSync(top) !== root || head !== main || shallow !== 'true' || changes) fail(no);
  return root;
}

function run(command, words, cwd, extra = {}, timeout = 120_000) {
  return new Promise(ok => {
    const child = execFile(command, words, { cwd, env: { ...env, ...extra }, timeout,
      windowsHide: true, maxBuffer: 4 << 20, encoding: 'utf8' },
    (error, out, err) => ok({ code: error ? (typeof error.code === 'number' ? error.code : 3) : 0,
      out: String(out), err: String(err), failed: !!error }));
    if (words.includes('clone')) keeper?.send({ pid: child.pid, clone: true });
    child.stdin.end();
  });
}
const git = (root, words, extra) => run('git', ['-c', 'core.hooksPath=.githooks', ...words], root, extra);
function fail(message, code = 1) { throw Object.assign(new Error(message), { exitCode: code }); }
async function must(root, words, message, code = 1, extra) {
  const r = await git(root, words, extra);
  // Git can repeat an address or a credential in its errors. Keep those out of the report.
  if (r.failed) fail(message, code);
  return r.out.trim();
}

function help() {
  console.log(`File one drawing, from any folder:
  node ~/Documents/mayorly-assets/scripts/ticket.mjs --product tomato --name hands --by hq --size 32x32 --frame "open @ 400" --frame "shut @ 300" --need "The two hands of the tomato, open and shut." --done "Both read at 1x beside the face."

Required:
  --product ID       ${PRODUCTS.map(p => `${p.id} (${p.name})`).join(', ')}
  --name NAME        Small letters, numbers, dots and hyphens. Id is product.name, at most 48 letters.
  --by UNIT          ${UNITS.map(u => `${u.id} (${u.name})`).join(', ')}
  --size WxH         One frame, each side ${LIMITS.side.join(' to ')} pixels.
  --need TEXT        What to draw, one plain line, at most ${LIMITS.need} letters.
  --done TEXT        How to tell it is done, one plain line, at most ${LIMITS.done} letters.
Optional:
  --frame "shows @ milliseconds"   Repeat 2 to ${LIMITS.frames} times for animation; omit for one picture.
                     Each description at most ${LIMITS.shows} letters, each time ${LIMITS.ms.join(' to ')} ms.
  --colors N         ${LIMITS.colors.join(' to ')}, default 24.
  --tool TOOL        ${TOOLS.join(', ')}, default aseprite.
  --format FORMAT    ${FORMATS.join(', ')}, default png.
  --dry-run          Check main on GitHub and print the ticket. File nothing.
  --help             Show this use.

Each option once except --frame. The date is today here. Tickets are public for good.
The word net catches slips: prices, dates, paths, addresses, quotations and plans; it is not a guard.
Whoever asks answers for the words, and a person at HQ reads each ticket before it is filed.
Exit 0: filed, checked or help. Exit 1: refused. Exit 3: could not reach or push to GitHub.`);
}

function parse() {
  const values = {}, frames = [], errors = [], seen = new Set();
  const flags = new Set(['help', 'dry-run']);
  const options = new Set(['product', 'name', 'by', 'size', 'frame', 'need', 'done', 'colors', 'tool', 'format', ...flags]);
  for (let i = 0; i < args.length; i++) {
    const word = args[i], key = word.slice(2);
    if (!word.startsWith('--') || !options.has(key)) { errors.push(`unknown option: ${word}`); continue; }
    if (seen.has(key) && key !== 'frame') errors.push(`${word} is given twice`);
    seen.add(key);
    if (flags.has(key)) { values[key] = true; continue; }
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) { errors.push(`${word} needs a value`); continue; }
    const value = args[++i];
    if (key === 'frame') {
      const match = /^(.*?) @ ([0-9]+)$/.exec(value);
      if (!match) errors.push('--frame is "what it shows @ milliseconds"');
      frames.push({ shows: match?.[1] ?? value, ms: match ? Number(match[2]) : NaN });
    } else values[key] = value;
  }
  if (values.help) {
    if (errors.length) fail(errors.join('\n'));
    help();
    return null;
  }
  for (const key of ['product', 'name', 'by', 'size', 'need', 'done']) if (!seen.has(key)) errors.push(`--${key} is missing`);
  const now = new Date();
  const on = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // Keep the order of FIELDS in lib/tickets.mjs. A still picture has no frames field.
  const ticket = {
    id: `${values.product ?? ''}.${values.name ?? ''}`, product: values.product, need: values.need,
    size: /^[0-9]+x[0-9]+$/.test(values.size ?? '') ? values.size.split('x').map(Number) : [],
    colors: values.colors === undefined ? 24 : /^[0-9]+$/.test(values.colors) ? Number(values.colors) : NaN,
    format: values.format ?? 'png', ...(frames.length ? { frames } : {}), tool: values.tool ?? 'aseprite',
    asked: { by: values.by, on }, done: values.done, status: 'open',
  };
  errors.push(...problems(ticket));
  if (errors.length) fail([...new Set(errors)].join('\n'));
  return { ticket, dry: !!values['dry-run'] };
}

function checkId(root, id) {
  for (const dir of ['tickets', 'slots', 'art']) {
    if (!existsSync(join(root, dir))) continue;
    for (const file of readdirSync(join(root, dir))) {
      const name = dir === 'art' ? file.replace(/(?:@[^.]*)?\.[^.]+$/, '') : file.replace(/\.json$/i, '');
      let stored;
      if (dir !== 'art' && /\.json$/i.test(file)) {
        try { stored = JSON.parse(readFileSync(join(root, dir, file), 'utf8')).id; } catch { /* The filename still reserves its id. */ }
      }
      if (name.toLowerCase() === id.toLowerCase() || (typeof stored === 'string' && stored.toLowerCase() === id.toLowerCase())) {
        fail(`${id} already exists in ${dir}/`);
      }
    }
  }
}

async function fileTicket(root, { ticket, dry }) {
  const json = JSON.stringify(ticket, null, 2) + '\n';
  const [name, email] = await Promise.all(['user.name', 'user.email'].map(async key =>
    (await git(root, ['config', '--local', key])).out.trim()));
  const who = {
    GIT_AUTHOR_NAME: name && email ? name : AUTHOR.name, GIT_AUTHOR_EMAIL: name && email ? email : AUTHOR.email,
    GIT_COMMITTER_NAME: name && email ? name : AUTHOR.name, GIT_COMMITTER_EMAIL: name && email ? email : AUTHOR.email,
  };
  const filed = commit => console.log(`Filed tickets/${ticket.id}.json\nCommit: ${commit}\nThe desk shows it within two minutes.`);
  const pause = Number(process.env.ART_DESK_TICKET_RETRY_MS ?? 1000);
  const retryMs = Number.isFinite(pause) && pause >= 0 ? pause : 1000;
  for (let attempt = 0; attempt < 10; attempt++) {
    checkParent();
    checkId(root, ticket.id);
    if (dry) { process.stdout.write(json); console.log('Checked main on GitHub. Nothing filed.'); return; }
    const base = await must(root, ['rev-parse', 'HEAD'], 'Could not read the base of the ticket.');
    mkdirSync(join(root, 'tickets'), { recursive: true });
    const path = `tickets/${ticket.id}.json`;
    writeFileSync(join(root, path), json, { flag: 'wx' });
    await must(root, ['add', '--', path], 'Could not stage the ticket.');
    checkParent();
    await must(root, ['-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', `Ticket: ${ticket.id}`],
      'The repository hook or commit refused the ticket.', 1, who);
    const commit = await must(root, ['rev-parse', 'HEAD'], 'Could not read the ticket commit.');
    for (let retry = 0; ; retry++) {
      // A push already under way must finish, even when the caller stops.
      checkParent();
      const pushed = await git(root, ['push', '--porcelain', 'origin', 'HEAD:refs/heads/main']);
      // Two identical tickets in the same second can have the same commit hash.
      if (/^=\t/m.test(pushed.out)) fail(`${ticket.id} already exists in tickets/`);
      if (!pushed.failed) {
        filed(commit);
        return;
      }
      await must(root, ['fetch', '--quiet', '--depth=1', 'origin', 'main'], 'Could not reach GitHub after the push failed.', 3);
      const next = await must(root, ['rev-parse', 'FETCH_HEAD'], 'Could not read main from GitHub.', 3);
      // The reply may be lost after GitHub takes the commit, with more commits on top.
      if (next !== base) {
        await must(root, ['fetch', '--quiet', '--unshallow', 'origin', 'main'], 'Could not read the history from GitHub.', 3);
        const own = await git(root, ['merge-base', '--is-ancestor', commit, 'FETCH_HEAD']);
        if (!own.failed && !/^!\t/m.test(pushed.out)) { filed(commit); return; }
        checkParent();
        await must(root, ['reset', '--hard', next], 'Could not use the new main from GitHub.', 3);
        await sleep(randomInt(30, 151));
        break;
      }
      checkParent();
      if (retry === 4) fail('Could not push the ticket to GitHub.', 3);
      await sleep(retryMs * 2 ** retry);
    }
  }
  fail('Could not push the ticket to GitHub after ten tries.', 3);
}

function newest(root, script) {
  return new Promise(ok => {
    const child = spawn(process.execPath, [script, ...args], { cwd: root,
      env: { ...env, ART_DESK_TICKET_DIR: root }, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    workerChild = child;
    keeper?.send({ pid: child.pid, clone: false });
    child.on('error', () => ok(3));
    child.on('close', code => { workerChild = null; ok(code ?? 1); });
    if (stopped) child.kill('SIGTERM');
  });
}

// The parent may be killed while cloning, before main's child can clear the folder itself.
async function keepFolder(scratch) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { rmSync } from 'node:fs';
    import { setTimeout as sleep } from 'node:timers/promises';
    let active;
    process.on('message', message => { active = message; });
    process.on('disconnect', async () => {
      if (active?.clone) { try { process.kill(active.pid, 'SIGTERM'); } catch {} }
      while (active?.pid) {
        try { process.kill(active.pid, 0); } catch { break; }
        await sleep(25);
      }
      rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    });
    process.send('ready');
  `, scratch], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  await new Promise((ok, no) => { child.once('message', ok); child.once('error', no); });
  return child;
}

async function main() {
  const worker = process.env.ART_DESK_TICKET_DIR;
  // Refuse before parsing too, so a forged folder can never take any other path.
  const checked = worker ? await workerFolder(worker) : null;
  if (checked) {
    try { const parsed = parse(); if (parsed) await fileTicket(checked, parsed); }
    finally {
      rmSync(dirname(checked), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      if (linked && process.connected) process.disconnect();
    }
    return;
  }
  const parsed = parse();
  if (!parsed) return;
  checkParent();
  let origin = await must(home, ['remote', 'get-url', 'origin'], 'Could not reach GitHub: this clone has no origin.', 3);
  // Git permits a relative folder as a remote. It is relative to this clone, not to the caller.
  if (!isAbsolute(origin) && !/^[\w+.-]+:/.test(origin) && !/^[^/]+@[^/]+:/.test(origin)) origin = resolve(home, origin);
  const scratch = mkdtempSync(join(tmpdir(), 'art-desk-ticket-'));
  try {
    keeper = await keepFolder(scratch);
    const root = join(scratch, 'repo');
    await must(scratch, ['clone', '--quiet', '--no-local', '--depth=1', '--single-branch', '--branch', 'main', '--', origin, root],
      'Could not reach GitHub or read main. Nothing filed.', 3);
    checkParent();
    const script = join(root, 'scripts', 'ticket.mjs');
    if (!existsSync(script)) await fileTicket(root, parsed);
    else {
      const code = await newest(root, script);
      if (code) process.exitCode = code === 1 ? 1 : 3;
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    if (keeper?.connected) {
      const gone = new Promise(ok => keeper.once('exit', ok));
      keeper.disconnect();
      await gone;
    }
  }
}

try { await main(); } catch (error) { console.error(error.exitCode ? error.message : 'Could not file the ticket.'); process.exitCode = error.exitCode ?? 1; }
finally { if (linked && process.connected) process.disconnect(); }
