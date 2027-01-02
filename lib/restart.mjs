// Start the desk of this Mac again, so that it runs the program that was pulled. The artist may be in the
// middle of a drawing, so it asks the computer first and never forces anything: a stop the desk can
// refuse to hurry, no kill, no window, and every file in work/ and art/ compared before and after.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { programHash } from './version.mjs';

const MINUTE = 60_000;
export const QUIET = { saved: 30 * MINUTE, touched: 10 * MINUTE };

const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };

/** Every file of the drawings: its checksum and when it was saved. Not the desk's own notes, which a newer desk may write anew. */
export function drawings(root) {
  const files = new Map();
  const walk = dir => {
    if (!existsSync(join(root, dir))) return;
    for (const f of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = `${dir}/${f.name}`;
      if (f.isDirectory()) walk(path);
      else if (f.isFile() && f.name !== '.DS_Store' && !(dir !== 'work' && dir.startsWith('work') && f.name === 'source.json')) {
        files.set(path, { sum: createHash('sha256').update(readFileSync(join(root, path))).digest('hex'), at: statSync(join(root, path)).mtimeMs });
      }
    }
  };
  for (const dir of ['work', 'art']) walk(dir);
  return files;
}

/** Milliseconds since a key or the mouse was last touched, as macOS counts it; null when it does not say. */
export function untouched() {
  const ns = /"HIDIdleTime" = (\d+)/.exec(run('ioreg', ['-c', 'IOHIDSystem']))?.[1];
  return ns ? Number(ns) / 1e6 : null;
}

/** Running programs by the name of their file, each as its process and its start, so that a program restarted is another one. */
export function running(name) {
  return run('ps', ['-axo', 'pid=,lstart=,comm=']).split('\n').flatMap(line => {
    const m = /^\s*(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
    return m && m[3].split('/').at(-1).toLowerCase() === name ? [`${m[1]} since ${m[2].replace(/\s+/g, ' ')}`] : [];
  });
}

/** The Aseprites somebody draws in: a run without a window, as a test makes them, comes and goes by itself. */
export const editors = () => running('aseprite').filter(one => {
  const command = run('ps', ['-o', 'args=', '-p', one.split(' ')[0]]).trim();
  return command && !/\s(-b|--batch|--version|--help|-\?)(\s|$)/.test(command);
});

/** The desk that listens on `port`: its process, and the Art Desk app where that started it. Throws for anything that is not this folder's desk. */
export function deskOn(port, root) {
  const pid = Number(run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']).split('\n')[0]);
  if (!pid) return null;
  const command = run('ps', ['-o', 'command=', '-p', String(pid)]).trim();
  const folder = /^n(.*)$/m.exec(run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']))?.[1];
  if (!/scripts\/desk\.mjs(\s|$)/.test(command) || !folder || realpathSync(folder) !== realpathSync(root)) {
    throw new Error(`Port ${port} belongs to something else, not to the desk of this folder.`);
  }
  return { pid, app: appOf(pid) };
}

const AGAIN = 'Press Start the desk on the website, or open the Art Desk app.';
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const minutes = ms => `${Math.floor(ms / MINUTE)} min`;

/** Why this is no moment for it, or null. */
export function whyNot({ files, idle, now = Date.now() }) {
  const [path, last] = [...files].sort((a, b) => b[1].at - a[1].at)[0] ?? [];
  if (last && now - last.at < QUIET.saved) return `${path} was saved ${minutes(now - last.at)} ago, it takes ${minutes(QUIET.saved)} without a save.`;
  if (idle === null) return 'This Mac does not say when it was last touched.';
  if (idle < QUIET.touched) return `A key or the mouse was touched ${minutes(idle)} ago, it takes ${minutes(QUIET.touched)}.`;
  return null;
}

/** The Art Desk app that started process `pid`, or null. */
export function appOf(pid) {
  const parent = Number(run('ps', ['-o', 'ppid=', '-p', String(pid)]));
  return parent && /\/Art Desk$/.test(run('ps', ['-o', 'comm=', '-p', String(parent)]).trim()) ? parent : null;
}

/**
 * For a desk that is about to stop because the artist asked for the newer one: whoever is left starts it
 * again once the app that had it has gone, as the website's Start does. An app in a window does it itself.
 */
export function startAfter(app) {
  const wait = 'i=0; while kill -0 "$1" 2>/dev/null && [ $i -lt 150 ]; do sleep 0.2; i=$((i + 1)); done; exec open -g mayorly-art://start';
  spawn('/bin/sh', ['-c', wait, 'art-desk', String(app)], { cwd: '/', detached: true, stdio: 'ignore' }).unref();
}

export const startDesk = () => new Promise((ok, no) => execFile('open', ['-g', 'mayorly-art://start'], e => e ? no(e) : ok()));

/**
 * Stop the desk and start it again. Returns what was compared; throws where nothing was done or something
 * is not as before, and says which of the two it is: from the stop on there may be no desk any more.
 */
export async function restart({ root, port = 4780, idle = untouched, start = startDesk, log = () => {}, patience = 40_000 }) {
  const url = `http://127.0.0.1:${port}`;
  const answer = async () => { try { return await (await fetch(`${url}/api/state`, { signal: AbortSignal.timeout(5000) })).json(); } catch { return null; } };
  let old;
  try { old = deskOn(port, root); } catch (e) { throw new Error(`${e.message} Nothing was touched.`); }
  if (!old) throw new Error(`No desk runs on port ${port}. Start it from the website or the Art Desk app.`);
  const was = (await answer())?.desk ?? null;
  const aseprite = editors();
  // Measured last, right before the stop.
  const before = drawings(root);
  const no = whyNot({ files: before, idle: idle() });
  if (no) throw Object.assign(new Error(`${no} Nothing was touched.`), { wait: true });

  log(`stopping the desk (${old.pid}); it sends what is unsent first`);
  process.kill(old.pid, 'SIGTERM');
  const until = async (check, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const r = await check(); if (r) return r; } return null; };
  if (!await until(() => !alive(old.pid) && !run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']), patience)) {
    throw new Error(`The desk (${old.pid}) was told to stop and has not ended in ${patience / 1000} s. It was not forced. It still ends by itself once it can, and then nothing starts it again: ${AGAIN} Look at .desk/desk.log.`);
  }
  // The app that had it hidden goes with it. One in a window starts its desk again by itself.
  const back = () => { const d = deskOn(port, root); return d && d.pid !== old.pid ? d : null; };
  if (old.app) await until(() => !alive(old.app) || back(), 8000);
  let fresh;
  try {
    fresh = back();
    for (let tries = 0; tries < 2 && !fresh; tries++) {
      await start();
      fresh = await until(back, 20_000);
    }
  } catch (e) { throw new Error(`The desk has stopped and could not be started again: ${e.message.trim()} ${AGAIN}`); }
  if (!fresh) throw new Error(`The desk has stopped and did not start again. ${AGAIN}`);
  const state = await until(answer, 30_000);
  if (!state) throw new Error(`The desk (${fresh.pid}) started and does not answer. Look at .desk/desk.log.`);

  const after = drawings(root);
  const changed = [...before].filter(([path, f]) => after.get(path)?.sum !== f.sum || after.get(path)?.at !== f.at).map(([path]) => path);
  // One opened meanwhile is the artist's. One that is gone should not be.
  const still = editors(), ended = aseprite.filter(a => !still.includes(a));
  const wrong = [];
  if (state.desk?.hash !== programHash(root)) wrong.push('it is not the program on disk');
  if (changed.length) wrong.push(`changed meanwhile: ${changed.join(', ')}`);
  if (ended.length) wrong.push(`Aseprite (${ended.join(', ')}) does not run any more`);
  const result = { old: old.pid, pid: fresh.pid, was, now: state.desk, files: before.size, aseprite: still, sync: state.sync };
  if (wrong.length) throw Object.assign(new Error(`The desk runs again, but ${wrong.join('; ')}.`), { result });
  return result;
}
