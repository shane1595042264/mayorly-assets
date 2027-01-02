// For the tests that run whole desks: copies of this repository with a GitHub of their own, in the
// system's temp folder. Nothing here reaches the real one, Aseprite or the desk on port 4780.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Waits until `check` gives something, asking again and again. */
export async function until(check, what, seconds = 30) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(60)) {
    try { const r = await check(); if (r) return r; } catch (e) { last = e; }
  }
  throw new Error(`${what} did not come${last ? `: ${last.message}` : ''}`);
}

const given = new Set();
async function freePort() {
  for (;;) {
    const port = await new Promise(ok => {
      const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
    });
    if (!given.has(port)) { given.add(port); return port; }
  }
}

/**
 * One question to a desk, over a connection of its own. A test stands still while it runs git or files a
 * ticket, and a desk closes a line nobody used for five seconds: a press on that one would be lost.
 */
const ask = (url, { method = 'GET', headers = {} } = {}) => new Promise((ok, no) => {
  const r = request(url, { method, headers, agent: false }, async res => {
    let text = '';
    try { for await (const part of res.setEncoding('utf8')) text += part; ok({ status: res.statusCode, text }); } catch (e) { no(e); }
  });
  r.on('error', no).end();
});

/**
 * A GitHub with this repository in it, as it is on the disk now but for the real tickets and their
 * pictures. `undrawn` are drawings that nobody has begun there, however far they are by now.
 */
export function copies(name, undrawn = []) {
  const scratch = mkdtempSync(join(tmpdir(), `art-desk-${name}-`)), hub = join(scratch, 'github.git');
  const desks = new Set();
  const sh = (cwd, file, args, options = {}) => execFileSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e9, ...options });
  const first = join(scratch, 'first');
  mkdirSync(first);
  const files = sh(home, 'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(f => f && existsSync(join(home, f)));
  const asked = new Set(files.map(f => /^tickets\/(.+)\.json$/.exec(f)?.[1]).filter(Boolean));
  for (const f of files) if (!asked.has(/^(?:tickets\/(.+)\.json|art\/(.+)@1x\.png)$/.exec(f)?.slice(1).find(Boolean))) cpSync(join(home, f), join(first, f));
  for (const id of undrawn) {
    const slot = join(first, `slots/${id}.json`), raw = JSON.parse(readFileSync(slot, 'utf8'));
    writeFileSync(slot, JSON.stringify({ ...raw, status: 'open', blocks: raw.section ? 'later' : 'today' }, null, 2) + '\n');
    rmSync(join(first, `art/${id}@1x.png`), { force: true });
  }
  sh(scratch, 'git', ['init', '--quiet', '--bare', '-b', 'main', hub]);
  const identity = root => {
    for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['core.hooksPath', '.githooks'], ['gc.auto', '0']]) sh(root, 'git', ['config', k, v]);
  };
  sh(first, 'git', ['init', '--quiet', '-b', 'main']);
  identity(first);
  sh(first, process.execPath, ['scripts/readme-status.mjs']);
  sh(first, process.execPath, ['scripts/desk-state.mjs']);
  sh(first, 'git', ['add', '-A']);
  sh(first, 'git', ['-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'A copy']);
  sh(first, 'git', ['remote', 'add', 'origin', hub]);
  sh(first, 'git', ['push', '--quiet', '--no-verify', 'origin', 'main']);

  /** Another computer: its own clone. `git`, `node` run there, `file` is a path in it. */
  function clone(where) {
    const root = join(scratch, where);
    sh(scratch, 'git', ['clone', '--quiet', hub, root]);
    identity(root);
    mkdirSync(join(root, '.desk'), { recursive: true });
    const file = (...p) => join(root, ...p);
    return {
      root, file,
      git: (...a) => sh(root, 'git', a).trim(),
      node: (args, env) => sh(root, process.execPath, args, { env: { ...process.env, ...env } }),
      read: p => readFileSync(file(p)),
      /** Save a file as somebody would have `ago` seconds before now. */
      save(p, bytes, ago = 0) {
        mkdirSync(dirname(file(p)), { recursive: true });
        writeFileSync(file(p), bytes);
        if (ago) { const at = Date.now() / 1000 - ago; utimesSync(file(p), at, at); }
      },
      list: p => existsSync(file(p)) ? readdirSync(file(p)).sort() : [],
      at: p => statSync(file(p)).mtimeMs,
    };
  }

  /** The art desk of a clone, with a stand-in for Aseprite that only notes what it is given. */
  async function desk(computer, { args = [], env = {} } = {}) {
    const port = await freePort(), url = `http://127.0.0.1:${port}`, log = computer.file('.desk/desk.log');
    const stub = join(scratch, 'aseprite');
    if (!existsSync(stub)) writeFileSync(stub, `#!/bin/sh\necho "$@" >> '${stub}.log'\n`, { mode: 0o755 });
    const child = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--no-app', '--log', '.desk/desk.log', ...args],
      { cwd: computer.root, stdio: 'ignore', env: { ...process.env, ART_DESK_TODAY: '', DESK_ORIGINS: '', DESK_PORT: String(port), ASEPRITE: stub, ...env } });
    const d = {
      url, child,
      state: async headers => JSON.parse((await ask(`${url}/api/state`, { headers })).text),
      slot: async id => { const s = await d.state(); return [...s.slots, ...s.avatar.slots].find(x => x.id === id); },
      /** A press on the desk's own page, or as `from` says (null: a program that names no page). */
      async press(path, { from = url, status = 200, method = 'POST', headers = {} } = {}) {
        const r = await ask(`${url}/api/${path}`, { method, headers: { 'x-art-desk': '1', ...(from ? { origin: from } : {}), ...headers } }), { text } = r;
        if (status) assert.equal(r.status, status, `${path}: ${text}`);
        return status ? JSON.parse(text || '{}') : r.status;
      },
      sync: () => d.press('sync'),
      log: () => existsSync(log) ? readFileSync(log, 'utf8') : '',
      async stop() {
        desks.delete(d);
        if (child.exitCode !== null || child.signalCode) return;
        const gone = new Promise(ok => child.once('exit', ok));
        child.kill();
        await gone;
      },
    };
    desks.add(d);
    await until(async () => {
      if (child.exitCode !== null) throw new Error(`the desk ended: ${d.log()}`);
      const s = await d.state();
      return args.includes('--no-sync') || !['off', 'busy'].includes(s.sync.state);
    }, `the desk of ${computer.root}`);
    return d;
  }

  return {
    scratch, hub, clone, desk,
    /** What Aseprite was asked for so far. */
    aseprite: () => existsSync(join(scratch, 'aseprite.log')) ? readFileSync(join(scratch, 'aseprite.log'), 'utf8') : '',
    /** What GitHub holds: a file at a branch, or null. */
    github: (ref, path) => { try { return execFileSync('git', ['--git-dir', hub, 'show', `${ref}:${path}`], { maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } },
    onGitHub: (...a) => sh(scratch, 'git', ['--git-dir', hub, ...a]).trim(),
    async close() {
      await Promise.all([...desks].map(d => d.stop()));
      rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
