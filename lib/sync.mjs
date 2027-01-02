/**
 * Keeps this clone and GitHub in step while the art desk runs, so a drawing started on one computer
 * carries on on another and shanejli.com/art-desk (which reads GitHub) shows it. Nobody types a git
 * command: the desk does this by itself.
 *
 * - It pulls main when the desk starts and every 100 seconds. What was committed here is put on top of
 *   GitHub's, file by file; README.md's table and desk.json are worked out again. A file GitHub brings in
 *   that was changed here too (a drawing that came back finished from another computer) goes to
 *   .desk/kept/ first, never lost. Nothing stops halfway, and what fails is tried again by itself.
 * - Finished work goes to main: the slot and ticket files the desk itself changed (Mark done, Reopen) and the art
 *   of a slot marked done (a finished drawing, or a deletion of one). It is committed through the
 *   pre-commit hook like any commit, so it is checked and README and desk.json are refreshed, then
 *   pushed. Edits to slots made by hand are left for whoever made them to commit.
 * - Work in progress (a drawing on a slot not marked done, passing or not) never touches main, where
 *   every drawing must be finished: it goes up as one commit on top of main, with a desk.json saying
 *   which slots it carries, to the branch desk-wip, replaced at every sync. A desk starting on another
 *   computer puts those drawings into its art/, but only where the file there has not been changed
 *   since (it is main's, or the one this desk last sent). What it takes the place of is kept with its day
 *   where nothing else here has it; the next save from that other computer then needs no copy.
 *
 * Git is never allowed to ask anything (there is no terminal): a push that needs a sign-in fails and
 * says so on the desk; the launcher's setup (launcher/install.ps1) is where the sign-in happens, once.
 * Commits are made as the clone's own user.name and user.email, or, when it has none, as the founder's
 * GitHub no-reply address, never as whatever the computer's global identity is (a work account).
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { deskJson, deskStates, slotStates } from './deskstate.mjs';
import { AUTHOR as IDENTITY } from './author.mjs';
import { isFramed } from './frames.mjs';
import { withTable } from './readme.mjs';
import { onlyInArt } from './settle.mjs';
import { giveWay, keepBytes, put as putFile, slotNow } from './work.mjs';

export const WIP_BRANCH = 'desk-wip';
// A ticket filed in another chat is here within two minutes, the pull itself included.
const PULL_EVERY = 100_000;

const lines = (s) => String(s).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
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
  /** What went wrong in a pull or a save, until that goes through: in plain words on the page, with git's own in the log. */
  const trouble = new Map();
  let doing = null;
  const fail = (message, detail) => {
    if (trouble.get(doing) !== message) log(`\x1b[31msync:\x1b[0m ${message}${detail ? `\n${String(detail).trim()}` : ''}`);
    trouble.set(doing, message);
    return false;
  };
  const AGAIN = 'Nothing is lost, and the desk tries again by itself';
  /** What a failed fetch or push means to the founder. */
  const why = (err) => /could not read Username|Authentication failed|terminal prompts disabled|\b40[13]\b/i.test(err)
    ? 'GitHub wants a sign-in on this computer: run the Art desk setup again'
    : /Could not resolve host|unable to access|timed out|Failed to connect/i.test(err) ? 'offline, will try again'
      : `GitHub did not answer as it should. ${AGAIN}`;

  // ------------------------------------------------------------ what was sent from here
  const memoFile = join(root, '.desk', 'sync.json');
  let memo = {};
  try { memo = JSON.parse(readFileSync(memoFile, 'utf8')); } catch { /* the first time here */ }
  const sent = new Map(Object.entries(memo.sent ?? {}));
  /** What other computers put into art/ here: their own earlier saves. */
  const came = new Map(Object.entries(memo.came ?? {}));
  const remember = () => {
    mkdirSync(dirname(memoFile), { recursive: true });
    putFile(memoFile, JSON.stringify({ sent: Object.fromEntries(sent), came: Object.fromEntries(came), touched: Object.fromEntries(touched) }, null, 2));
  };

  // ------------------------------------------------------------ one thing at a time
  let chain = Promise.resolve();
  const run = (fn) => (chain = chain.then(async () => {
    doing = fn.name;
    try { unlock(); if (await fn()) trouble.delete(doing); } catch (e) { fail(`something went wrong here. ${AGAIN}`, e.stack); }
    if (trouble.size) return set('error', [...trouble.values()].at(-1));
    status.at = Date.now();
    set('ok', `in step with GitHub, ${time()}`);
  }));
  /** A lock a git left behind as the power went would stop every sync from then on. */
  function unlock() {
    const lock = join(root, '.git', 'index.lock');
    const s = statSync(lock, { throwIfNoEntry: false });
    if (s && Date.now() - s.mtimeMs > 10 * 60_000) { rmSync(lock); log('sync: a git that stopped halfway had left the folder locked'); }
  }

  /** The slot files the desk changed itself, with why: only these are committed from slots/. */
  const touched = new Map(Object.entries(memo.touched ?? {}));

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
  const committer = () => (identity.length ? { GIT_COMMITTER_NAME: IDENTITY.name, GIT_COMMITTER_EMAIL: IDENTITY.email } : {});

  const count = async (range) => Number((await git(['rev-list', '--count', range])).out) || 0;
  const blobOf = async (spec) => { const r = await git(['rev-parse', '--verify', '--quiet', spec]); return r.code ? null : r.out; };

  // ------------------------------------------------------------ GitHub's main, and what was committed here
  /** What a file holds at a commit or in a tree, and every file of one: path to [mode, blob]. */
  const bytesOf = async (blob) => (await git(['cat-file', 'blob', blob], { raw: true })).out;
  const store = async (bytes) => (await git(['hash-object', '-w', '--stdin'], { input: bytes })).out;
  async function treeOf(ref) {
    const { out } = await git(['ls-tree', '-r', '-z', ref], { raw: true });
    return new Map(String(out).split('\0').filter(Boolean).map((l) => { const [about, path] = l.split('\t'), [mode, , blob] = about.split(' '); return [path, [mode, blob]]; }));
  }
  /** The files two commits differ in, each as it is in the one and in the other (null where it is not). */
  async function between(a, b) {
    const [was, is] = [await treeOf(a), await treeOf(b)], out = new Map();
    for (const path of new Set([...was.keys(), ...is.keys()])) {
      const x = was.get(path) ?? null, y = is.get(path) ?? null;
      if (x?.join() !== y?.join()) out.set(path, { was: x, is: y });
    }
    return out;
  }

  /** The drawing whose picture this is, if it is one with files of its own in work/. */
  function pictured(path) {
    const id = /^art\/(.+)@1x\.png$/.exec(path)?.[1], found = id && slotNow(id);
    return found && (found.slot.section || isFramed(found.cls)) ? found : null;
  }
  /** A file that gives way is never lost: it lies in .desk/kept/, under the moment it was put there. */
  function keep(path, bytes) {
    // A picture of an animation lies with its others, where the desk shows it and brings it back.
    const drawing = pictured(path);
    if (drawing) return log(`sync: ${path} came from GitHub; the one that was here is kept as work/${drawing.slot.id}/${keepBytes(drawing.slot.id, bytes, '.png')}`);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'), to = join(root, '.desk', 'kept', stamp, path);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, bytes);
    log(`sync: ${path} came from GitHub; the copy that was here is kept in .desk/kept/${stamp}/`);
  }

  /** Two changes of one text file, line by line, or null where they meet in the same lines. */
  async function lineByLine(was, mine, theirs) {
    const dir = join(root, '.desk', 'merge');
    mkdirSync(dir, { recursive: true });
    const files = [mine, was, theirs].map((text, n) => { const f = join(dir, `${n}`); writeFileSync(f, text); return f; });
    const r = await git(['merge-file', '-p', ...files], { raw: true });
    rmSync(dir, { recursive: true, force: true });
    return r.code ? null : r.out;
  }

  /**
   * One file changed here and on GitHub since the two parted, as one. Where the two meet in the same
   * place, or it is a picture, GitHub's stands (null) and this one is kept beside it.
   */
  async function asOne(path, was, mine, theirs) {
    // Worked out again from the rest, once all of it is there.
    if (path === 'desk.json') return null;
    const gives = () => { if (mine) keep(path, mine); return null; };
    if (/^art\/.+\.png$/.test(path)) return gives();
    if (!mine || !theirs) return mine ?? null;
    if (/^(slots|tickets)\/.+\.json$/.test(path)) {
      // What this desk said of a drawing (done, back on the list) goes into what GitHub says of it.
      try {
        const [a, b, c] = [was ?? '{}', mine, theirs].map((x) => JSON.parse(x));
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
          if (k in b) c[k] = b[k]; else delete c[k];
        }
        return Buffer.from(JSON.stringify(c, null, 2) + '\n');
      } catch { return gives(); }
    }
    if (path === 'README.md') {
      const [a, b, c] = [was ?? '', mine, theirs].map((x) => withTable(String(x), '') ?? String(x));
      return await lineByLine(a, b, c) ?? gives();
    }
    return await lineByLine(was ?? '', mine, theirs) ?? gives();
  }

  const person = async (commit) => {
    const [name, email, date] = (await git(['log', '-1', '--format=%an%n%ae%n%aI', commit])).out.split('\n');
    return { ...committer(), GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date };
  };
  const record = async (tree, parent, like) =>
    (await git(['commit-tree', tree, '-p', parent, '-F', '-'], { env: await person(like), input: (await git(['log', '-1', '--format=%B', like])).out + '\n' })).out;

  /** `commit`, made here, put on top of `onto`: the new commit, or `onto` itself where nothing of it is left. */
  async function replay(commit, onto) {
    const env = { GIT_INDEX_FILE: join(root, '.desk', 'replay-index') };
    await git(['read-tree', onto], { env });
    const there = await treeOf(onto), lines = [];
    for (const [path, { was, is }] of await between(`${commit}^`, commit)) {
      const now = there.get(path) ?? null;
      let next = is;
      if (now?.join() !== was?.join() && now?.join() !== is?.join()) {
        const [a, b, c] = await Promise.all([was, is, now].map((x) => x && bytesOf(x[1])));
        const one = await asOne(path, a, b, c);
        next = one ? [(now ?? is)[0], await store(one)] : now;
      }
      lines.push(next ? `${next[0]} ${next[1]}\t${path}` : `0 ${'0'.repeat(40)}\t${path}`);
    }
    await git(['update-index', '-z', '--index-info'], { env, input: lines.map((l) => `${l}\0`).join('') });
    const tree = (await git(['write-tree'], { env })).out;
    return tree === (await blobOf(`${onto}^{tree}`)) ? onto : record(tree, onto, commit);
  }

  /** This folder from one commit to another: only what differs is touched, and a change not committed yet stays or is kept. */
  async function step(from, to) {
    await git(['update-index', '-q', '--refresh']);
    const st = String((await git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'], { raw: true })).out);
    const edited = new Set(st.split('\0').filter(Boolean).map((e) => e.slice(3)));
    for (const [path, { was, is }] of await between(from, to)) {
      const file = join(root, path), here = existsSync(file);
      if (!edited.has(path) && !(here && !was)) continue;
      const mine = here ? readFileSync(file) : null;
      let next = is ? await bytesOf(is[1]) : null;
      if (mine && !(next && mine.equals(next))) {
        const one = await asOne(path, was && await bytesOf(was[1]), mine, next);
        if (one) next = one;
      }
      // GitHub's in the index, and on the disk that or the two as one: git leaves both alone then.
      await git(is ? ['update-index', '--add', '--cacheinfo', `${is[0]},${is[1]},${path}`] : ['update-index', '--force-remove', '--', path]);
      if (next && !(mine && mine.equals(next))) { mkdirSync(dirname(file), { recursive: true }); putFile(file, next); }
      if (!next && here) rmSync(file);
    }
    await git(['update-index', '-q', '--refresh']);
    const r = await git(['read-tree', '-m', '-u', from, to]);
    if (r.code) return r.err || 'read-tree';
    await git(['update-ref', '-m', 'art desk: in step with GitHub', 'HEAD', to, from]);
    return null;
  }

  /** The two files worked out from the rest, as they are for the newest commit made here. */
  async function refreshMade() {
    const head = (await git(['rev-parse', 'HEAD'])).out, env = { GIT_INDEX_FILE: join(root, '.desk', 'replay-index') };
    await git(['read-tree', head], { env });
    await new Promise((ok) => execFile(process.execPath, ['scripts/made.mjs'], { cwd: root, env: { ...ENV, ...env }, windowsHide: true, timeout: 120_000 }, (e) => { if (e) log(`sync: ${e.message}`); ok(); }));
    const tree = (await git(['write-tree'], { env })).out;
    if (!tree || tree === (await blobOf(`${head}^{tree}`))) return;
    const next = await record(tree, (await git(['rev-parse', `${head}^`])).out, head);
    if (!next) return;
    for (const [path, { is }] of await between(head, next)) await git(['update-index', '--add', '--cacheinfo', `${is[0]},${is[1]},${path}`]);
    await git(['update-ref', '-m', 'art desk: desk.json', 'HEAD', next, head]);
  }

  /**
   * GitHub's main taken in, with what was committed here on top of it. A ticket may land at any moment,
   * and it and the desk both write README.md and desk.json: those are worked out again here, never merged.
   * Nothing is half done afterwards: it went through, or this folder is as it was.
   */
  async function bringIn() {
    const behind = await count('HEAD..origin/main');
    if (!behind) return true;
    set('busy', `bringing in ${behind} change${behind === 1 ? '' : 's'} from GitHub`);
    const [head, main] = [(await git(['rev-parse', 'HEAD'])).out, (await git(['rev-parse', 'origin/main'])).out];
    const base = (await git(['merge-base', head, main])).out;
    let onto = main;
    const mine = base ? lines((await git(['rev-list', '--reverse', '--first-parent', `${base}..${head}`])).out) : [];
    for (const commit of mine) {
      onto = await replay(commit, onto);
      if (!onto) return fail(`what was finished here could not be put together with what is new on GitHub just now. ${AGAIN}`);
    }
    const no = await step(head, onto);
    if (no) return fail(`this folder could not take in what is new on GitHub just now. ${AGAIN}`, no);
    if (mine.length && onto !== main) await refreshMade();
    log(`sync: brought in ${behind} commit${behind === 1 ? '' : 's'} from GitHub`);
    return true;
  }

  // ------------------------------------------------------------ pull
  async function pull() {
    set('busy', 'checking GitHub');
    const f = await git(['fetch', '--quiet', '--prune', 'origin']);
    if (f.code) return fail(why(f.err), f.err);
    const there = await bringIn();
    await restoreWip();
    return there && await push();
  }

  /** Commits on main made here and not on GitHub yet (the desk's, or the founder's own). */
  async function push() {
    for (let tries = 0; ; tries++) {
      if (!(await count('origin/main..HEAD'))) return true;
      set('busy', 'sending to GitHub');
      // Our own hook asks the tests before a push. A drawing on its way needs none of them.
      const p = await git(['push', '--quiet', '--no-verify', 'origin', 'HEAD:main']);
      if (!p.code) return true;
      // Someone pushed meanwhile: bring that in, then send again.
      if (!/rejected|fetch first|non-fast-forward|cannot lock ref|failed to update ref/i.test(p.err) || tries === 5) return fail(why(p.err), p.err);
      const f = await git(['fetch', '--quiet', 'origin']);
      if (f.code) return fail(why(f.err), f.err);
      if (!(await bringIn())) return false;
    }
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
      const file = join(root, p), here = existsSync(file) ? readFileSync(file) : null;
      const mine = here && (await git(['hash-object', '--stdin'], { input: here })).out;
      if (here) {
        if (mine === theirs) { sent.set(p, theirs); continue; }
        const head = await blobOf(`HEAD:${p}`);
        if (mine !== head && mine !== sent.get(p)) continue; // drawn here since: this computer's is newer
      }
      const blob = await git(['cat-file', 'blob', theirs], { raw: true });
      if (blob.code) continue;
      const id = /^art\/(.+)@1x\.png$/.exec(p)?.[1], found = here && mine !== came.get(p) ? slotNow(id) : null;
      const only = !!found && await onlyInArt(found, here);
      mkdirSync(dirname(file), { recursive: true });
      try {
        // Drawn in art/ itself, without a folder of its own: its copy is where the others of that kind are.
        if (only && !pictured(p)) keep(p, here);
        const kept = here && pictured(p) ? giveWay(id, p, here, blob.out, { keep: only }) : putFile(file, blob.out);
        if (kept) log(`sync: what was here is kept as work/${id}/${kept}`);
      } catch { continue; /* saved here in this very moment: this computer's is newer */ }
      sent.set(p, theirs);
      came.set(p, theirs);
      log(`sync: ${p}, in progress on another computer, put here to carry on`);
    }
    remember();
  }

  // ------------------------------------------------------------ save
  async function save() {
    set('busy', 'saving');
    const all = [...await deskStates(), ...await slotStates('avatar')];
    const slots = new Map(all.map((s) => [s.id, s])), pressed = [...touched.keys()];
    // Raw: each entry starts with its two status letters, the first often a space.
    const st = String((await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', 'art', 'slots', 'tickets'], { raw: true })).out);
    const changes = [];
    for (const e of st.split('\0').filter(Boolean)) changes.push({ xy: e.slice(0, 2), path: e.slice(3) });

    // Pressed and pressed back again: there is nothing of it to commit.
    for (const id of pressed) if (!changes.some((c) => c.path === `slots/${id}.json` || c.path === `tickets/${id}.json`)) touched.delete(id);

    const main = [], wip = [];
    for (const { xy, path } of changes) {
      const written = /^(?:slots|tickets)\/(.+)\.json$/.exec(path);
      if (written) {
        const id = written[1];
        if (touched.has(id)) main.push({ path, id });
        continue;
      }
      const m = /^art\/(.+)@1x\.png$/.exec(path);
      if (!m) continue;
      const s = slots.get(m[1]);
      if (xy.includes('D')) { main.push({ path, says: `${m[1]} removed` }); continue; }
      if (!s) continue;
      if (s.phase === 'done') main.push({ path, says: touched.has(s.id) ? null : `${s.id} redrawn` });
      else if (s.phase === 'drawing' || s.phase === 'passing') wip.push({ path, id: s.id });
      // blank: an empty canvas, or only its base. Nothing drawn, nothing to carry.
    }

    let whole = true;
    if (main.length) {
      const staged = lines((await git(['diff', '--cached', '--name-only'])).out).filter((p) => !main.some((m) => m.path === p));
      if (staged.length) whole = fail(`${staged[0]}${staged.length > 1 ? ` and ${staged.length - 1} more are` : ' is'} staged by hand in this folder, so what is finished waits until that is committed`);
      else whole = await commit(main);
    }
    const sent = await push();
    // What is in progress goes up whatever else did not.
    return await sendWip(wip) && sent && whole && await inStep();
  }

  /** What is finished, as one commit, through the hook that checks it. */
  async function commit(main) {
    const paths = main.map((m) => m.path), now = new Map(main.filter((m) => touched.has(m.id)).map((m) => [m.id, touched.get(m.id)]));
    const what = [...new Set(main.map((m) => (m.id ? `${m.id} ${now.get(m.id) ?? 'changed'}` : m.says)).filter(Boolean))].join(', ') || 'saved';
    // Ticked off before the files are taken: one pressed again from here on is a press of its own.
    for (const id of now.keys()) touched.delete(id);
    await git(['add', '-A', '--', ...paths]);
    const c = await git([...identity, 'commit', '--quiet', '-m', `Art desk: ${what}`]);
    if (c.code) {
      await git(['reset', '--quiet', '--', ...paths]);
      for (const [id, why] of now) if (!touched.has(id)) touched.set(id, why);
      return fail(`what is finished could not be committed just now. ${AGAIN}`, c.out || c.err);
    }
    remember();
    log(`sync: committed ${what}`);
    return true;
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
    if (commit.code) return fail(`the work in progress could not be recorded just now. ${AGAIN}`, commit.err);
    const p = await git(['push', '--quiet', '--no-verify', '--force', 'origin', `${commit.out}:refs/heads/${WIP_BRANCH}`]);
    if (p.code) return fail(why(p.err), p.err);
    for (const [path, b] of blobs) sent.set(path, b);
    remember();
    if (ids.length) log(`sync: sent ${ids.join(', ')} to GitHub (in progress, branch ${WIP_BRANCH})`);
    return true;
  }

  /** Nothing of GitHub's is missing here, and nothing of this folder's there. */
  const inStep = async () => !(await count('HEAD..origin/main')) && !(await count('origin/main..HEAD'));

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
      // After trouble the next one sends too: nobody has to save or press anything for it.
      pullTimer = setInterval(() => { const again = trouble.size; run(pull); if (again) run(save); }, PULL_EVERY);
      pullTimer.unref?.();
      return true;
    },
    /** A slot file the desk changed itself (`why`: done, reopened): committed at the next save. */
    touched(id, why) { touched.set(id, why); if (status.on) remember(); },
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
