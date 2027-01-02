/**
 * Keeps this clone and GitHub in step while the art desk runs, so a drawing started on one computer
 * carries on on another and shanejli.com/art-desk (which reads GitHub) shows it. Nobody types a git
 * command: the desk does this by itself.
 *
 * - It pulls main when the desk starts and every 100 seconds: a rebase, local edits stashed around it.
 *   A file GitHub brings in that sits here untracked (a drawing that came back finished from another
 *   computer) is moved aside to .desk/kept/ first, never overwritten.
 * - Finished work goes to main: the slot and ticket files the desk itself changed (Mark done, Reopen) and the art
 *   of a slot marked done (a finished drawing, or a deletion of one). It is committed through the
 *   pre-commit hook like any commit, so it is checked and README and desk.json are refreshed, then
 *   pushed. Edits to slots made by hand are left for whoever made them to commit.
 * - Work in progress (a drawing on a slot not marked done, passing or not) never touches main, where
 *   every drawing must be finished: it goes up as one commit on top of main, with a desk.json saying
 *   which slots it carries, to the branch desk-wip, replaced at every sync. A desk starting on another
 *   computer puts those drawings into its art/, but only where the file there has not been changed
 *   since (it is main's, or the one this desk last sent).
 *
 * Git is never allowed to ask anything (there is no terminal): a push that needs a sign-in fails and
 * says so on the desk; the launcher's setup (launcher/install.ps1) is where the sign-in happens, once.
 * Commits are made as the clone's own user.name and user.email, or, when it has none, as the founder's
 * GitHub no-reply address, never as whatever the computer's global identity is (a work account).
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { deskJson, deskStates, slotStates } from './deskstate.mjs';

export const WIP_BRANCH = 'desk-wip';
const IDENTITY = { name: 'Juntao Li', email: '61711097+shane1595042264@users.noreply.github.com' };
// A ticket filed in another chat is here within two minutes, the pull itself included.
const PULL_EVERY = 100_000;

const lines = (s) => String(s).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const firstLine = (s) => lines(s).find((l) => !/^hint:/.test(l)) ?? '';
const time = () => new Date().toTimeString().slice(0, 5);

/**
 * @param {object} o
 * @param {string} [o.root]      the clone (the current directory by default)
 * @param {(...a) => void} [o.log]
 * @param {() => void} [o.onChange]   called whenever `status` changes
 */
export function createSync({ root = process.cwd(), log = console.log, onChange = () => {} } = {}) {
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const ENV = {
    ...process.env,
    // The hook runs `node`: the one running this desk, whatever the PATH says.
    [pathKey]: `${dirname(process.execPath)}${delimiter}${process.env[pathKey] ?? ''}`,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    LC_ALL: 'C',
  };
  /** Run git in the clone. Never throws: { code, out, err } (out a Buffer with `raw`). */
  const git = (args, { input, env, raw = false } = {}) => new Promise((done) => {
    const child = execFile('git', args, { cwd: root, env: { ...ENV, ...env }, windowsHide: true, timeout: 120_000, maxBuffer: 64 << 20, encoding: raw ? 'buffer' : 'utf8' },
      (err, out, errOut) => done({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: raw ? out : String(out).trim(), err: String(errOut ?? err?.message ?? '').trim() }));
    if (input != null) child.stdin.end(input);
  });

  const status = { on: false, state: 'off', message: 'not started', at: null, wip: [] };
  const set = (state, message) => {
    if (status.state === state && status.message === message) return;
    Object.assign(status, { state, message });
    onChange();
  };
  const fail = (message) => { set('error', message); log(`\x1b[31msync:\x1b[0m ${message}`); };
  /** What a failed fetch or push means to the founder. */
  const why = (err) => /could not read Username|Authentication failed|terminal prompts disabled|403|401/i.test(err)
    ? 'GitHub wants a sign-in on this computer: run the Art desk setup again'
    : /Could not resolve host|unable to access|timed out|Failed to connect/i.test(err) ? 'offline, will try again' : firstLine(err);

  // ------------------------------------------------------------ what was sent from here
  const memoFile = join(root, '.desk', 'sync.json');
  const sent = new Map(Object.entries(existsSync(memoFile) ? JSON.parse(readFileSync(memoFile, 'utf8')).sent ?? {} : {}));
  const remember = () => {
    mkdirSync(dirname(memoFile), { recursive: true });
    writeFileSync(memoFile, JSON.stringify({ sent: Object.fromEntries(sent) }, null, 2));
  };

  // ------------------------------------------------------------ one thing at a time
  let chain = Promise.resolve();
  const run = (fn) => (chain = chain.then(fn).catch((e) => fail(e.message)));

  /** The slot files the desk changed itself, with why: only these are committed from slots/. */
  const touched = new Map();

  let identity = [];
  async function usable() {
    const top = await git(['rev-parse', '--show-toplevel']);
    if (top.code) return 'not a git clone';
    if ((await git(['remote', 'get-url', 'origin'])).code) return 'no GitHub remote';
    const branch = (await git(['symbolic-ref', '--short', 'HEAD'])).out;
    if (branch !== 'main') return `on branch ${branch || '(none)'}, syncs only on main`;
    if (['rebase-merge', 'rebase-apply', 'MERGE_HEAD'].some((f) => existsSync(join(root, '.git', f)))) return 'a rebase or merge is in progress';
    const email = (await git(['config', '--local', 'user.email'])).out;
    identity = email ? [] : ['-c', `user.name=${IDENTITY.name}`, '-c', `user.email=${IDENTITY.email}`];
    return null;
  }

  const count = async (range) => Number((await git(['rev-list', '--count', range])).out) || 0;
  const blobOf = async (spec) => { const r = await git(['rev-parse', '--verify', '--quiet', spec]); return r.code ? null : r.out; };

  // ------------------------------------------------------------ pull
  async function pull() {
    set('busy', 'checking GitHub');
    const f = await git(['fetch', '--quiet', '--prune', 'origin']);
    if (f.code) return fail(why(f.err));
    const behind = await count('HEAD..origin/main');
    if (behind) {
      set('busy', `bringing in ${behind} change${behind === 1 ? '' : 's'} from GitHub`);
      const incoming = lines((await git(['diff', '--name-only', 'HEAD', 'origin/main'])).out);
      const untracked = new Set(lines((await git(['ls-files', '--others', '--exclude-standard'])).out));
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      for (const p of incoming.filter((p) => untracked.has(p))) {
        const to = join(root, '.desk', 'kept', stamp, p);
        mkdirSync(dirname(to), { recursive: true });
        renameSync(join(root, p), to);
        log(`sync: ${p} came from GitHub; the copy that was here is kept in .desk/kept/${stamp}/`);
      }
      const r = await git([...identity, 'rebase', '--autostash', 'origin/main']);
      if (r.code) {
        await git(['rebase', '--abort']);
        return fail(`could not bring in GitHub's changes: ${firstLine(r.err)}`);
      }
      if (/conflict/i.test(r.err)) return fail('GitHub\'s changes clash with edits here; they are kept in git stash');
      log(`sync: brought in ${behind} commit${behind === 1 ? '' : 's'} from GitHub`);
    }
    await restoreWip();
    if (await count('origin/main..HEAD')) {
      if (!(await push())) return;
    }
    ok();
  }

  /** Commits on main made here and not on GitHub yet (the desk's, or the founder's own). */
  async function push() {
    set('busy', 'sending to GitHub');
    let p = await git(['push', '--quiet', 'origin', 'HEAD:main']);
    if (p.code && /rejected|fetch first|non-fast-forward/i.test(p.err)) {
      // Someone pushed meanwhile: bring that in, then send again.
      const f = await git(['fetch', '--quiet', 'origin']);
      const r = f.code ? f : await git([...identity, 'rebase', '--autostash', 'origin/main']);
      if (r.code) { await git(['rebase', '--abort']); fail(`could not bring in GitHub's changes: ${firstLine(r.err)}`); return false; }
      p = await git(['push', '--quiet', 'origin', 'HEAD:main']);
    }
    if (p.code) { fail(why(p.err)); return false; }
    return true;
  }

  /** The drawings in progress on desk-wip, put into art/ wherever nothing here has changed since. */
  async function restoreWip() {
    const wip = await blobOf(`refs/remotes/origin/${WIP_BRANCH}`);
    if (!wip || !(await blobOf(`${wip}^`))) return;
    const files = lines((await git(['diff', '--name-only', `${wip}^`, wip, '--', 'art'])).out);
    for (const p of files) {
      // main changed it since that work began: main's is newer.
      if ((await git(['diff', '--quiet', `${wip}^`, 'HEAD', '--', p])).code) continue;
      const theirs = await blobOf(`${wip}:${p}`);
      if (!theirs) continue;
      const file = join(root, p);
      if (existsSync(file)) {
        const mine = (await git(['hash-object', '--', p])).out;
        if (mine === theirs) { sent.set(p, theirs); continue; }
        const head = await blobOf(`HEAD:${p}`);
        if (mine !== head && mine !== sent.get(p)) continue; // drawn here since: this computer's is newer
      }
      const blob = await git(['cat-file', 'blob', theirs], { raw: true });
      if (blob.code) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, blob.out);
      sent.set(p, theirs);
      log(`sync: ${p}, in progress on another computer, put here to carry on`);
    }
    remember();
  }

  // ------------------------------------------------------------ save
  async function save() {
    set('busy', 'saving');
    const all = [...await deskStates(), ...await slotStates('avatar')];
    const slots = new Map(all.map((s) => [s.id, s]));
    // Raw: each entry starts with its two status letters, the first often a space.
    const st = String((await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', 'art', 'slots', 'tickets'], { raw: true })).out);
    const changes = [];
    for (const e of st.split('\0').filter(Boolean)) changes.push({ xy: e.slice(0, 2), path: e.slice(3) });

    const main = [], wip = [], said = [];
    for (const { xy, path } of changes) {
      const written = /^(?:slots|tickets)\/(.+)\.json$/.exec(path);
      if (written) {
        const id = written[1];
        if (touched.has(id)) { main.push(path); said.push(`${id} ${touched.get(id)}`); }
        continue;
      }
      const m = /^art\/(.+)@1x\.png$/.exec(path);
      if (!m) continue;
      const s = slots.get(m[1]);
      if (xy.includes('D')) { main.push(path); said.push(`${m[1]} removed`); continue; }
      if (!s) continue;
      if (s.phase === 'done') { main.push(path); if (!touched.has(s.id)) said.push(`${s.id} redrawn`); }
      else if (s.phase === 'drawing' || s.phase === 'passing') wip.push({ path, id: s.id });
      // blank: an empty canvas, or only its base. Nothing drawn, nothing to carry.
    }

    if (main.length) {
      const staged = lines((await git(['diff', '--cached', '--name-only'])).out).filter((p) => !main.includes(p));
      if (staged.length) return fail(`not committing: ${staged[0]}${staged.length > 1 ? ` and ${staged.length - 1} more are` : ' is'} staged by hand`);
      await git(['add', '-A', '--', ...main]);
      const c = await git([...identity, 'commit', '--quiet', '-m', `Art desk: ${[...new Set(said)].join(', ') || 'saved'}`]);
      if (c.code) {
        await git(['reset', '--quiet', '--', ...main]);
        return fail(`could not commit: ${firstLine(c.out || c.err)}`);
      }
      for (const p of main) { const id = /^(?:slots|tickets)\/(.+)\.json$/.exec(p)?.[1]; if (id) touched.delete(id); }
      log(`sync: committed ${[...new Set(said)].join(', ')}`);
    }
    if (await count('origin/main..HEAD')) {
      if (!(await push())) return;
    }
    if (!(await sendWip(wip))) return;
    ok();
  }

  /** Work in progress: one commit on top of main, force-pushed to desk-wip, only when it changed. */
  async function sendWip(wip) {
    const head = (await git(['rev-parse', 'HEAD'])).out;
    const env = { GIT_INDEX_FILE: join(root, '.desk', 'wip-index') };
    mkdirSync(join(root, '.desk'), { recursive: true });
    if ((await git(['read-tree', 'HEAD'], { env })).code) return true;
    const blobs = [];
    for (const { path } of wip) {
      const b = (await git(['hash-object', '-w', '--', path])).out;
      blobs.push([path, b]);
      await git(['update-index', '--add', '--cacheinfo', `100644,${b},${path}`], { env });
    }
    const ids = wip.map((w) => w.id).sort();
    const json = (await git(['hash-object', '-w', '--stdin'], { input: await deskJson({ wip: ids, base: head }) })).out;
    await git(['update-index', '--add', '--cacheinfo', `100644,${json},desk.json`], { env });
    const tree = (await git(['write-tree'], { env })).out;
    status.wip = ids;
    if (tree && tree === (await blobOf(`refs/remotes/origin/${WIP_BRANCH}^{tree}`))) return true;
    set('busy', ids.length ? `sending ${ids.join(', ')} (in progress)` : 'sending to GitHub');
    const who = { GIT_AUTHOR_NAME: IDENTITY.name, GIT_AUTHOR_EMAIL: IDENTITY.email, GIT_COMMITTER_NAME: IDENTITY.name, GIT_COMMITTER_EMAIL: IDENTITY.email };
    const mine = identity.length ? who : {};
    const commit = await git(['commit-tree', tree, '-p', head, '-m', ids.length ? `Art desk, in progress: ${ids.join(', ')}` : 'Art desk: nothing in progress'], { env: mine });
    if (commit.code) { fail(`could not record the work in progress: ${firstLine(commit.err)}`); return false; }
    const p = await git(['push', '--quiet', '--force', 'origin', `${commit.out}:refs/heads/${WIP_BRANCH}`]);
    if (p.code) { fail(why(p.err)); return false; }
    for (const [path, b] of blobs) sent.set(path, b);
    remember();
    if (ids.length) log(`sync: sent ${ids.join(', ')} to GitHub (in progress, branch ${WIP_BRANCH})`);
    return true;
  }

  function ok() {
    status.at = Date.now();
    set('ok', `in step with GitHub, ${time()}`);
  }

  // ------------------------------------------------------------ the desk's side
  let saveTimer = null;
  let pullTimer = null;
  return {
    status,
    async start() {
      const no = await usable();
      if (no) { set('off', no); return false; }
      status.on = true;
      await run(pull);
      await run(save);
      pullTimer = setInterval(() => run(pull), PULL_EVERY);
      pullTimer.unref?.();
      return true;
    },
    /** A slot file the desk changed itself (`why`: done, reopened): committed at the next save. */
    touched(id, why) { touched.set(id, why); },
    /** Save after `ms` of quiet (each call restarts the wait). */
    saveSoon(ms = 30_000) {
      if (!status.on) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => run(save), ms);
      saveTimer.unref?.();
    },
    /** Pull and save now (the page's Sync now). */
    now() {
      if (!status.on) return Promise.resolve();
      clearTimeout(saveTimer);
      run(pull);
      return run(save);
    },
    /** Save what is left, waiting at most `ms` (the desk stopping). */
    async flush(ms = 25_000) {
      clearInterval(pullTimer);
      if (!status.on) return;
      clearTimeout(saveTimer);
      await Promise.race([run(save), new Promise((r) => setTimeout(r, ms))]);
    },
  };
}
