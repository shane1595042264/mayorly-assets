/**
 * The art desk: every slot on one page, live. What is left to draw in the order to draw it, what is
 * half drawn, what is done; each save in Aseprite re-checked against the standard and shown at once;
 * one button to start a slot, which makes its canvas (as `tf scaffold` does) and opens it in Aseprite
 * beside its sketch, ready to draw. With the app checked out beside this repo, every passing save is
 * also copied into it (the app's `npm run art -- --watch`), so the app shows it straight away.
 *
 * A strip of frames (a pet state that moves, the coin turning) is drawn one frame at a time: Start
 * working opens work/<id>/frame-1.png, Aseprite loads the frames as one animation, and every save is
 * stacked back into the strip in art/ (lib/frames.mjs). The page plays it at the app's speed and shows
 * each frame.
 *
 * Run: npm run desk   (or tf desk)        http://127.0.0.1:4780, opened in your browser
 *      --no-open      do not open the browser
 *      --no-app       do not copy into the app
 *      --quit-idle    stop once no page has been open, and nothing saved, for ten minutes
 *                     (the Art desk shortcut, bin/art-desk.vbs, starts it so, with no terminal)
 *      --log <file>   write what it says to this file instead of the terminal
 *
 * Node standard library only, like the rest of this repo. It listens on this computer alone.
 */
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync, statSync, truncateSync, watch, writeFileSync } from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';
import { canvasOf, isUntouched, loadPalette, validate } from '../lib/validate.mjs';
import { isBaseOnly, newCanvas } from '../lib/base.mjs';
import { extraFrames, frameFile, isFramed, syncFrames, watchFrames } from '../lib/frames.mjs';
import { loadQueue } from '../lib/queue.mjs';
import { findAseprite, openAseprite, openFile } from '../lib/open.mjs';
import { renderSketch } from '../lib/sketch.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const PORT = Number(process.env.DESK_PORT || 4780);
const URL_ = `http://127.0.0.1:${PORT}`;
const args = process.argv.slice(2);
const APP = resolve(root, '..', 'app');
const APP_ART = join(APP, 'src', 'renderer', 'src', 'assets', 'art');
const withApp = !args.includes('--no-app') && existsSync(join(APP, 'scripts', 'art.mjs'));
const IDLE_MS = args.includes('--quit-idle') ? 10 * 60_000 : 0;
const logFile = args.includes('--log') ? args[args.indexOf('--log') + 1] : null;
if (logFile) {
  // Started with no terminal: what it says goes to a file, a fresh one when the last grew past a megabyte.
  if (existsSync(logFile) && statSync(logFile).size > 1e6) truncateSync(logFile, 0);
  const write = (...a) => appendFileSync(logFile, format(...a).replace(/\x1b\[\d+m/g, '') + '\n');
  console.log = write;
  console.error = write;
}
const time = () => new Date().toTimeString().slice(0, 8);
const log = (...a) => console.log(`\x1b[2m${time()}\x1b[0m`, ...a);

/** The slot being drawn (the last one started or opened here), and the last save of each file. */
let working = null;
const saved = new Map();
/** The last time a page was open or anything was saved: with --quit-idle, the desk stops ten minutes after. */
let lastSeen = Date.now();

// ---------------------------------------------------------------- state

const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));

/**
 * Every slot as the page shows it. `phase`: todo (no canvas), blank (a canvas nobody has drawn on),
 * drawing (started, not passing yet), passing (passes, not marked done), done.
 */
async function snapshot() {
  const { state, queue } = await loadQueue();
  const rank = new Map(queue.map((x, i) => [x.s.id, i + 1]));
  const slots = state.map(({ s, cls, st, r }) => {
    const file = `art/${s.id}@1x.png`;
    const has = existsSync(file);
    const { w, h } = canvasOf(cls);
    const phase = st === 'todo' ? 'todo' : st === 'started' ? 'blank' : st === 'broken' ? 'drawing' : s.status === 'done' ? 'done' : 'passing';
    const check = (c) => ({ label: c.label, value: c.value, fix: c.fix ?? null });
    return {
      id: s.id,
      class: s.class,
      w, h,
      frames: cls.frames ?? 1,
      strip: !!cls.strip,
      // Drawn one frame at a time: where the frames are, how fast the app plays them, any frame beyond the class's.
      framed: isFramed(cls) ? { dir: `work/${s.id}`, fps: cls.fps ?? 4, extra: extraFrames(s.id, cls) } : null,
      colors: cls.colors,
      blocks: s.blocks,
      order: s.order ?? null,
      rank: rank.get(s.id) ?? null,
      phase,
      brief: s.brief ?? '',
      use: s.use ?? '',
      sketchNote: s.sketchNote ?? null,
      sketch: !!s.sketch,
      base: s.base?.from ?? null,
      bays: s.bays ? { holds: s.bays.holds, rects: s.bays.rects } : null,
      mtime: has ? Math.round(statSync(file).mtimeMs) : 0,
      saved: saved.get(s.id) ?? null,
      checks: r && phase !== 'blank' ? { ok: r.ok, blocking: r.blocking.map(check), warnings: r.warnings.map(check), used: r.palette?.length ?? null } : null,
      inApp: withApp && (phase === 'passing' || phase === 'done') ? same(file, join(APP_ART, `${s.id}.png`)) : null,
    };
  });
  return { at: Date.now(), working, aseprite: !!findAseprite(), app: withApp, slots };
}

// ---------------------------------------------------------------- live

const clients = new Set();
let last = null;
let timer = null;
/** Recompute and push to every open page, at most once per burst of file events. */
function refresh(delay = 160) {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      last = await snapshot();
      const msg = `data: ${JSON.stringify(last)}\n\n`;
      for (const res of clients) res.write(msg);
    } catch (e) {
      log('\x1b[31mcould not read the slots:\x1b[0m', e.message);
    }
  }, delay);
}

function watchDir(dir, onFile) {
  if (!existsSync(dir)) return;
  try {
    watch(dir, (_, name) => {
      if (name && !String(name).startsWith('.')) onFile?.(String(name));
      refresh();
    });
  } catch (e) {
    log(`not watching ${dir}: ${e.message}`);
  }
}

watchDir('art', (name) => {
  const m = /^(.+)@1x\.png$/.exec(name);
  if (m) saved.set(m[1], Date.now());
  lastSeen = Date.now();
});
watchDir('slots');
watchDir('.', (name) => name === 'classes.json');
if (withApp) watchDir(APP_ART);

/** Each strip's frames, stacked into it on every save while the desk runs (one watcher a slot). */
const framing = new Map();
function watchSlotFrames(id, cls) {
  if (framing.has(id)) return;
  framing.set(id, watchFrames(id, cls, {
    onJoin: () => { log(`${id}: frames saved, stacked into art/${id}@1x.png`); lastSeen = Date.now(); },
    onError: (e) => log(`\x1b[31m${id}: frames not stacked:\x1b[0m ${e.message}`),
  }));
}

/**
 * At start: every strip with frames on disk is stacked if they were saved while no desk ran, and
 * watched. Never split here: Aseprite may have the frames open, and only Start working splits.
 */
async function watchAllFrames() {
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const { state } = await loadQueue();
  for (const { s } of state) {
    const cls = classes[s.class];
    if (!isFramed(cls) || !existsSync(frameFile(s.id, 0)) || !existsSync(`art/${s.id}@1x.png`)) continue;
    try {
      if ((await syncFrames(s.id, cls, { split: false })) === 'joined') log(`${s.id}: frames saved while the desk was closed, stacked into the strip`);
    } catch (e) {
      log(`\x1b[31m${s.id}: frames not stacked:\x1b[0m ${e.message}`);
    }
    watchSlotFrames(s.id, cls);
  }
}

// ---------------------------------------------------------------- actions

function slotOf(id) {
  if (!/^[\w.-]+$/.test(id) || !existsSync(`slots/${id}.json`)) return null;
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const slot = JSON.parse(readFileSync(`slots/${id}.json`, 'utf8'));
  return { slot, classes, cls: classes[slot.class], file: `art/${id}@1x.png` };
}

/**
 * Make the canvas if there is none (indexed, the palette built in, its base placed: the tomato for a
 * pet state), draw the sketch, open both. An empty canvas made before the slot had a base is made
 * again with it; anything with a pixel drawn on it is never touched. A strip of frames opens as its
 * frames: work/<id>/ put in step with the strip, frame-1.png opened (Aseprite offers the rest as one
 * animation), and watched.
 */
async function start(id) {
  const found = slotOf(id);
  if (!found) return { status: 404, body: { error: `no slot "${id}"` } };
  const { slot, classes, cls, file } = found;
  let created = false;
  const empty = async () => {
    if (!slot.base) return false;
    const bytes = new Uint8Array(readFileSync(file));
    return isUntouched(await validate(bytes, { ...cls, id, bays: slot.bays })) && !(await isBaseOnly(bytes, slot, cls));
  };
  if (!existsSync(file) || (await empty())) {
    const pal = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
    writeFileSync(file, await newCanvas(slot, cls, pal));
    created = true;
  }
  let target = file;
  let frames = null;
  if (isFramed(cls)) {
    try {
      frames = await syncFrames(id, cls);
    } catch (e) {
      return { status: 409, body: { error: `The frames could not be made: ${e.message}` } };
    }
    if (frames === 'joined') log(`${id}: frames saved while the desk was closed, stacked into the strip`);
    if (frames === 'split') log(`${id}: the strip was newer than its frames, split again (the old frames are in work/${id}/replaced-*)`);
    watchSlotFrames(id, cls);
    target = frameFile(id, 0);
  }
  const ref = slot.sketch ? await renderSketch(slot, classes) : null;
  const opened = openAseprite(ref ? [ref, target] : [target]);
  working = id;
  log(`${created ? 'started' : 'opened'} ${id}${frames ? `, frame by frame from ${target}` : ''}${opened ? ' in Aseprite' : ' (Aseprite not found: opened with the default app)'}`);
  refresh(0);
  return { status: 200, body: { created, opened, frames: frames ? cls.frames : 0, split: frames === 'split' } };
}

const gh = (...a) => new Promise((ok) => execFile('gh', a, { timeout: 8000, windowsHide: true }, (err, out) => ok(err ? null : String(out).trim())));

/** Done: it passes, so the slot is drawn and in use; its GitHub issue is closed when gh can reach it. */
async function done(id) {
  const found = slotOf(id);
  if (!found) return { status: 404, body: { error: `no slot "${id}"` } };
  const { slot, cls, file } = found;
  if (!existsSync(file)) return { status: 409, body: { error: 'Nothing drawn yet.' } };
  const master = loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'));
  const r = await validate(new Uint8Array(readFileSync(file)), { ...cls, id, masterPalette: master, bays: slot.bays });
  if (!r.ok) return { status: 409, body: { error: `It does not pass yet: ${r.blocking.map((c) => c.label).join(', ')}.` } };
  slot.status = 'done';
  slot.blocks = 'app';
  delete slot.order;
  writeFileSync(`slots/${id}.json`, JSON.stringify(slot, null, 2) + '\n');
  if (working === id) working = null;
  let issue = null;
  const list = await gh('issue', 'list', '--state', 'open', '--limit', '200', '--json', 'number,title');
  const hit = list ? JSON.parse(list).find((i) => i.title === id) : null;
  if (hit && (await gh('issue', 'close', String(hit.number), '-c', `Drawn and passing. ${r.palette?.length ?? '?'} colours.`)) !== null) issue = hit.number;
  log(`done ${id}${issue ? `, closed #${issue}` : ''}`);
  refresh(0);
  return { status: 200, body: { done: true, issue } };
}

/** Back on the list: a slot marked done by mistake, or one to redraw. */
function reopen(id) {
  const found = slotOf(id);
  if (!found) return { status: 404, body: { error: `no slot "${id}"` } };
  const { slot } = found;
  slot.status = 'open';
  slot.blocks = 'today';
  writeFileSync(`slots/${id}.json`, JSON.stringify(slot, null, 2) + '\n');
  log(`reopened ${id}`);
  refresh(0);
  return { status: 200, body: { reopened: true } };
}

// ---------------------------------------------------------------- server

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, URL_);
  const path = decodeURIComponent(url.pathname);
  try {
    if (req.method === 'GET' && path === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      clients.add(res);
      lastSeen = Date.now();
      req.on('close', () => { clients.delete(res); lastSeen = Date.now(); });
      res.write(`data: ${JSON.stringify(last ?? (last = await snapshot()))}\n\n`);
      return;
    }
    if (req.method === 'GET' && path === '/api/state') return send(res, 200, last ?? (last = await snapshot()));
    if (req.method === 'POST' && /^\/api\/(start|done|reopen)\/[\w.-]+$/.test(path)) {
      const [, , verb, id] = path.split('/');
      const out = verb === 'start' ? await start(id) : verb === 'done' ? await done(id) : reopen(id);
      return send(res, out.status, out.body);
    }
    let m = /^\/art\/([\w.-]+)\.png$/.exec(path);
    if (req.method === 'GET' && m) {
      const f = `art/${m[1]}@1x.png`;
      return existsSync(f) ? send(res, 200, readFileSync(f), TYPES['.png']) : send(res, 404, { error: 'not drawn' });
    }
    m = /^\/sketch\/([\w.-]+)\.png$/.exec(path);
    if (req.method === 'GET' && m) {
      const found = slotOf(m[1]);
      if (!found?.slot.sketch) return send(res, 404, { error: 'no sketch' });
      const f = `sketches/${m[1]}.sketch.png`;
      if (!existsSync(f) || statSync(f).mtimeMs < statSync(`slots/${m[1]}.json`).mtimeMs) await renderSketch(found.slot, found.classes);
      return send(res, 200, readFileSync(f), TYPES['.png']);
    }
    const file = path === '/' ? 'desk/index.html' : /^\/[\w.-]+\.(css|js)$/.test(path) ? `desk${path}` : null;
    if (req.method === 'GET' && file && existsSync(file)) return send(res, 200, readFileSync(file), TYPES[file.slice(file.lastIndexOf('.'))]);
    send(res, 404, { error: 'not found' });
  } catch (e) {
    log('\x1b[31merror\x1b[0m', e.message);
    send(res, 500, { error: e.message });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`The art desk is already running at ${URL_}.`);
    if (!args.includes('--no-open')) openFile(URL_);
    process.exit(0);
  }
  throw e;
});

let appCopier = null;
function stop(why) {
  if (why) log(why);
  appCopier?.kill();
  process.exit(0);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

server.listen(PORT, '127.0.0.1', async () => {
  await watchAllFrames();
  last = await snapshot();
  const todo = last.slots.filter((s) => s.phase !== 'done').length;
  console.log(`\x1b[1mArt desk\x1b[0m  ${URL_}   ${todo} to draw, ${last.slots.length - todo} done`);
  console.log(`\x1b[2mAseprite: ${findAseprite() ?? 'not found (set ASEPRITE)'}\x1b[0m`);
  if (withApp) {
    // The app's own copier: it copies only what passes, and remakes the icons when the tomato changes.
    appCopier = spawn(process.execPath, ['scripts/art.mjs', '--watch'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const pipe = (b) => String(b).split(/\r?\n/).filter(Boolean).forEach((l) => log(`\x1b[36mapp\x1b[0m ${l}`));
    appCopier.stdout.on('data', pipe);
    appCopier.stderr.on('data', pipe);
    console.log(`\x1b[2mCopying passing saves into ${APP_ART}\x1b[0m`);
  }
  if (IDLE_MS) {
    console.log('\x1b[2mStops by itself ten minutes after its last page closes, once nothing is being saved.\x1b[0m');
    setInterval(() => {
      if (clients.size) lastSeen = Date.now();
      else if (Date.now() - lastSeen > IDLE_MS) stop('no page open and nothing saved for ten minutes: the desk stops');
    }, 30_000);
  } else {
    console.log('\x1b[2mCtrl+C to stop.\x1b[0m');
  }
  if (!args.includes('--no-open')) openFile(URL_);
});
