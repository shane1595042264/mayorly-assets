/**
 * The art desk: every slot on one page, live. What is left to draw in the order to draw it, what is
 * half drawn, what is done; each save in Aseprite re-checked against the standard and shown at once;
 * one button to start a slot, which makes its canvas (as `tf scaffold` does) and opens it in Aseprite
 * beside its sketch, ready to draw. With the app checked out beside this repo, every passing save is
 * also copied into it (the app's `npm run art -- --watch`), so the app shows it straight away.
 *
 * A strip opens as one timed Aseprite document. The visible layers of every frame
 * go to art/ on save. An older numbered PNG tab is still heard. Where two files of a drawing each hold
 * something the other has not, the desk shows every version and waits until one is picked; whatever gives
 * way is kept beside it with its day, and comes back from the page (lib/settle.mjs).
 *
 * It keeps this clone and GitHub in step while it runs (lib/sync.mjs): pulls at start and every two
 * minutes, commits and pushes what is finished (Mark done, Reopen, a done slot's art) to main, and
 * sends drawings in progress to the branch desk-wip, so another computer carries on from them and
 * shanejli.com/art-desk shows them. That page also talks to this desk directly when it runs on the
 * same computer (the origins in ORIGINS, and only with the X-Art-Desk header).
 *
 * Run: npm run desk   (or tf desk)        http://127.0.0.1:4780, opened in your browser
 *      --no-open      do not open the browser
 *      --no-app       do not copy into the app
 *      --no-sync      leave git alone
 *      --quit-idle    stop once no page has been open, and nothing saved, for ten minutes
 *                     (the Art desk shortcut, bin/art-desk.vbs, starts it so, with no terminal)
 *      --log <file>   write what it says to this file instead of the terminal
 *
 * Node standard library only, like the rest of this repo. It listens on this computer alone.
 */
import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, truncateSync, watchFile, writeFileSync } from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';
import { isUntouched, loadPalette } from '../lib/validate.mjs';
import { checkSlot } from '../lib/check.mjs';
import { isBaseOnly, newCanvas } from '../lib/base.mjs';
import { petNames, petSheet } from '../lib/codexpets.mjs';
import { FONT_SLOTS, NEEDED, buildFont, loadFont } from '../lib/font.mjs';
import { encodePixels, extraFrames, isFramed } from '../lib/frames.mjs';
import { MOVE, bringBack, moves, pickVersion, prepareStrip, saveStrip, version as stripVersion, watchStrips } from '../lib/strip-work.mjs';
import { aseFile, inTurn, keptCopies, observe, palette, putTimes, strip, timesOf } from '../lib/work.mjs';
import { readSlots } from '../lib/queue.mjs';
import { avatarVersion, bringBackAvatar, pickAvatar, prepareAvatar, saveAvatar, watchDocuments } from '../lib/avatar-work.mjs';
import { deskStates, productNames, slotStates } from '../lib/deskstate.mjs';
import { changeSlot, findSlot } from '../lib/tickets.mjs';
import { createSync } from '../lib/sync.mjs';
import { findAseprite, openAseprite, openFile } from '../lib/open.mjs';
import { renderSketch } from '../lib/sketch.mjs';
import { programHash, programVersion } from '../lib/version.mjs';
import { appOf, startAfter } from '../lib/restart.mjs';
import { readToday, todayFile } from '../lib/today.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const PORT = Number(process.env.DESK_PORT || 4780);
const URL_ = `http://127.0.0.1:${PORT}`;
const args = process.argv.slice(2);
/** The app beside this repo, whatever its folder is called: `app` on the PC, `Mayorly` on the Mac. */
const APP = [process.env.MAYORLY_APP, '../app', '../Mayorly', '../mayorly-app'].filter(Boolean).map((p) => resolve(root, p)).find((p) => existsSync(join(p, 'scripts', 'art.mjs'))) ?? resolve(root, '..', 'app');
const APP_ART = join(APP, 'src', 'renderer', 'src', 'assets', 'art');
/** The stock icons the app shows until one is drawn, where the app is beside this repo with its packages in. */
const STOCK = join(APP, 'node_modules', '@phosphor-icons', 'react', 'dist', 'defs');
const withApp = !args.includes('--no-app') && existsSync(join(APP, 'scripts', 'art.mjs'));
const IDLE_MS = args.includes('--quit-idle') ? 10 * 60_000 : 0;
const logFile = args.includes('--log') ? args[args.indexOf('--log') + 1] : null;
if (logFile) {
  // Started with no terminal: what it says goes to a file, a fresh one when the last grew past a megabyte.
  if (existsSync(logFile) && statSync(logFile).size > 1e6) truncateSync(logFile, 0);
  // A log that cannot be written, its folder gone for one, ends no desk.
  const write = (...a) => { try { mkdirSync(dirname(logFile), { recursive: true }); appendFileSync(logFile, format(...a).replace(/\x1b\[\d+m/g, '') + '\n'); } catch { /* nobody to tell */ } };
  console.log = write;
  console.error = write;
}
const time = () => new Date().toTimeString().slice(0, 8);
const log = (...a) => console.log(`\x1b[2m${time()}\x1b[0m`, ...a);

/**
 * Pages elsewhere that may use this desk: the website's element, and what DESK_ORIGINS names (the site's
 * dev server while it is worked on, DESK_ORIGINS=http://localhost:3000). Nothing on this computer by itself.
 */
const given = (process.env.DESK_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
const MORE = given.filter((o) => /^https?:\/\/[\w.-]+(:\d+)?$/.test(o));
for (const o of given) if (!MORE.includes(o)) log(`DESK_ORIGINS: "${o}" is left out. Write it like http://localhost:3000, in small letters and without a path or a slash at the end.`);
const ORIGINS = new Set(['https://shanejli.com', 'https://www.shanejli.com', ...MORE]);
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const sync = args.includes('--no-sync') ? null : createSync({ root, log, onChange: () => refresh(60) });

/** The program this desk runs, whatever a pull has brought to the disk since, and the app that started it. */
const version = await programVersion();
const artDesk = process.platform === 'darwin' ? appOf(process.pid) : null;
let newest = version;
async function deskVersion() {
  // Half a pull may be on the disk: the next look has the whole of it.
  try { if (programHash() !== newest.hash) newest = await programVersion(); } catch { /* as it was */ }
  const newer = newest.hash === version.hash ? null : { commit: newest.commit, date: newest.date };
  return { ...version, newer, update: !!artDesk };
}
/** The drawings to do first, which somebody keeps in a file on this computer (lib/today.mjs). */
const TODAY = todayFile();

/** The slot being drawn (the last one started or opened here), and the last save of each file. */
let working = null, avatarWorking = null;
const documents = new Map();
const saved = new Map();
/** The last time a page was open or anything was saved: with --quit-idle, the desk stops ten minutes after. */
let lastSeen = Date.now();

// ---------------------------------------------------------------- state

const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));

/** Every slot as the page shows it (lib/deskstate.mjs), with what only this computer knows. */
async function snapshot() {
  const local = (s) => {
    const file = `art/${s.id}@1x.png`;
    const has = existsSync(file);
    const doc = documents.get(s.id);
    const extra = s.section ? doc?.extra ?? [] : s.framed && [...(doc?.extra ?? []), ...extraFrames(s.id, { frames: s.frames })];
    return {
      ...s,
      // Any frame beyond the class's, sitting in work/ and left out of the strip.
      // The times in the saved file, where they are not the slot's: the app plays the slot's.
      framed: s.framed ? { ...s.framed, extra, fileMs: !s.framed.turns && doc?.ms?.length === s.frames && doc.ms.join() !== timesOf({ ms: s.framed.ms }, { frames: s.frames, fps: s.framed.fps }).join() ? doc.ms : undefined } : null,
      ...(s.section ? { extra } : {}),
      error: doc?.error,
      // More than one version of it (lib/settle.mjs): nothing goes on until one is picked.
      conflict: doc?.conflict,
      // Old frame files that are no frames of it, and the versions that gave way.
      left: doc?.left,
      kept: s.framed || s.section ? keptCopies(s.id).slice(0, 20) : [],
      mtime: has ? Math.round(statSync(file).mtimeMs) : 0,
      saved: saved.get(s.id) ?? null,
      inApp: !s.section && !s.ticket && withApp && (s.phase === 'passing' || s.phase === 'done') ? same(file, join(APP_ART, `${s.id}.png`)) : null,
    };
  };
  const slots = (await deskStates()).map(local);
  const avatar = { slots: (await slotStates('avatar')).map(local), working: avatarWorking };
  const font = await fontState();
  const syncState = sync ? { ...sync.status } : { on: false, state: 'off', message: 'started with --no-sync', at: null, wip: [] };
  const today = readToday(TODAY, new Set([...slots, ...avatar.slots].map((s) => s.id)));
  return { at: Date.now(), host: hostname(), desk: await deskVersion(), today, working, aseprite: !!findAseprite(), app: withApp, sync: syncState, font, codex: petNames(), stock: existsSync(STOCK), products: productNames, slots, avatar };
}

/** The founder's font as far as it is drawn: how many letters, what the app still waits for, and when it last changed. */
async function fontState() {
  const at = Math.max(0, ...FONT_SLOTS.map((id) => `art/${id}@1x.png`).filter((f) => existsSync(f)).map((f) => Math.round(statSync(f).mtimeMs)));
  const { glyphs, missing } = await loadFont();
  return { at, have: [...glyphs.keys()].join(''), missing: missing.join(''), needed: NEEDED.length };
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

function watchDir(dir, onFile, files = [dir]) {
  if (!existsSync(dir)) return;
  observe(dir, files, name => {
    if (name && !String(name).startsWith('.')) onFile?.(String(name));
    refresh();
  });
}

mkdirSync('tickets', { recursive: true });
watchDir('art', (name) => {
  const m = /^(.+)@1x\.png$/.exec(name);
  if (m) saved.set(m[1], Date.now());
  lastSeen = Date.now();
  // Sent to GitHub once the saving stops for half a minute.
  sync?.saveSoon(30_000);
}, ['art', ...[...readSlots(), ...readSlots('tickets'), ...readSlots('avatar')].map(s => strip(s.id))]);
watchDir('slots');
watchDir('tickets');
// Looked at by the clock: it may be replaced whole, or not be there yet.
if (TODAY) watchFile(TODAY, { interval: 3000 }, () => refresh());
watchDir('.', null, ['classes.json']);
if (withApp) watchDir(APP_ART);

/** Export saves made while the desk was closed. Only Start working writes a document. */
async function watchAllFrames() {
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const callbacks = {
    onSave(id, { joined, ...result }) {
      if (joined) log(`${id} saved to art/${id}@1x.png`);
      noted(id, result);
      refresh();
    },
    onError(id, error) {
      log(`${id}: ${error.message}`);
      documents.set(id, { error: error.message });
      refresh();
    },
  };
  await watchDocuments(callbacks);
  await watchStrips(callbacks);
}

/** What the page shows of a drawing's files, and a line in the log for each thing that is new. */
function noted(id, { extra, ms, conflict, left, kept }) {
  const was = documents.get(id);
  for (const name of kept ?? []) log(`${id}: what gave way is kept as work/${id}/${name}`);
  if (conflict && was?.conflict?.key !== conflict.key) log(`${id}: ${conflict.versions.map((v) => v.which).join(' and ')} differ (frame ${conflict.frames.join(', ')}): waiting for a pick`);
  for (const { name, why } of left ?? []) if (!was?.left?.some((l) => l.name === name && l.why === why)) log(`${id}: ${name} ${why}, so it is left out`);
  documents.set(id, { extra, ms, conflict, left });
}

// ---------------------------------------------------------------- actions

function slotOf(id) {
  const found = findSlot(id);
  return found && { ...found, file: `art/${id}@1x.png` };
}

/**
 * Open a drawing. One that was drawn in numbered frames gets its one file first, and an old tab is
 * probably still open, with strokes in it that were never saved. Every press is answered with that, and
 * only the one that says it was read (`sure`, the page's own button under the sentence) makes the file.
 */
async function start(id, sure = false) {
  const found = slotOf(id);
  if (!found) return { status: 404, body: { error: `no slot "${id}"` } };
  const { slot, classes, cls, file } = found;
  if (slot.section === 'avatar' || isFramed(cls)) {
    try {
      const avatar = slot.section === 'avatar';
      if (!sure && moves(slot, cls)) return { status: 409, body: { error: MOVE, first: true } };
      const { file: target, created, replaced, ...result } = await (avatar ? prepareAvatar : prepareStrip)(slot, cls);
      noted(id, result);
      const opened = openAseprite([target]);
      if (avatar) avatarWorking = id;
      else working = id;
      refresh(0);
      return { status: 200, body: avatar ? { created, opened, layered: true }
        : { created, opened, frames: cls.frames, file: target, split: false, one: true, ...(replaced ? { replaced } : {}) } };
    } catch (e) {
      documents.set(id, { error: e.message });
      refresh(0);
      if (e.open) openAseprite([e.open]);
      return { status: 409, body: { error: e.message } };
    }
  }
  let created = false;
  const empty = async () => {
    if (!slot.base) return false;
    const bytes = new Uint8Array(readFileSync(file));
    // Blank, or still only a base that a better one has come in place of since (running right drawn, for running left).
    const r = await checkSlot(bytes, slot, cls);
    return isUntouched(r) || (!r.letters && (await isBaseOnly(bytes, slot, cls)));
  };
  if (!existsSync(file) || (await empty())) {
    const pal = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
    const canvas = Buffer.from(await newCanvas(slot, cls, pal));
    if (!existsSync(file) || !readFileSync(file).equals(canvas)) {
      writeFileSync(file, canvas);
      created = true;
    }
  }
  const ref = slot.sketch ? await renderSketch(slot, classes) : null;
  const opened = openAseprite(ref ? [ref, file] : [file]);
  working = id;
  log(`${created ? 'started' : 'opened'} ${id}${opened ? ' in Aseprite' : ' (Aseprite not found: opened with the default app)'}`);
  refresh(0);
  return { status: 200, body: { created, opened, frames: 0, split: false } };
}

/** A drawing that has files of its own in work/, or null. */
function inWork(id) {
  const found = slotOf(id);
  return found && (found.slot.section || isFramed(found.cls)) ? found : null;
}

/** One version of a drawing for all of it: one of a question (`pickVersion`), or a copy that gave way (`bringBack`). */
async function settled(id, what, work) {
  const found = inWork(id);
  if (!found) return { status: 404, body: { error: `no animation "${id}"` } };
  try {
    const { away } = await work(found);
    noted(id, await (found.slot.section ? saveAvatar : saveStrip)(found.slot, found.cls));
    log(`${id}: ${what}${away.map((a) => `; the other one is work/${id}/${a.name}`).join('')}`);
    refresh(0);
    return { status: 200, body: { kept: what, away } };
  } catch (e) {
    refresh(0);
    return { status: 409, body: { error: e.message } };
  }
}
const keep = (id, which, key) => settled(id, `kept the ${which}`, ({ slot, cls }) => (slot.section ? pickAvatar : pickVersion)(slot, cls, which, key));
const back = (id, name) => settled(id, `${name} is back`, ({ slot, cls }) => (slot.section ? bringBackAvatar : bringBack)(slot, cls, name));

/** The right times put into a drawing's file, and nothing else (`putTimes`). */
async function times(id) {
  const found = slotOf(id);
  const file = aseFile(id);
  if (!found || !isFramed(found.cls) || !existsSync(file)) return { status: 404, body: { error: `no animation file for "${id}"` } };
  try {
    const { kept, ms } = await inTurn(id, () => putTimes(found.slot, found.cls));
    documents.set(id, { ...documents.get(id), ms });
    log(`${id}: the frame times are in ${file}; the file as it was is ${kept}`);
    refresh(0);
    return { status: 200, body: { times: true, kept } };
  } catch (e) { return { status: 409, body: { error: e.message } }; }
}

const gh = (...a) => new Promise((ok) => execFile('gh', a, { timeout: 8000, windowsHide: true }, (err, out) => ok(err ? null : String(out).trim())));

/** Done: it passes, so the slot is drawn and in use; its GitHub issue is closed when gh can reach it. */
async function done(id) {
  const found = slotOf(id);
  if (!found) return { status: 404, body: { error: `no slot "${id}"` } };
  const { slot, cls, file } = found;
  if (slot.section ? existsSync(aseFile(id)) : isFramed(cls)) {
    try { noted(id, await (slot.section ? saveAvatar : saveStrip)(slot, cls)); }
    catch (e) {
      documents.set(id, { error: e.message });
      refresh(0);
      return { status: 409, body: { error: e.message } };
    }
  }
  if (documents.get(id)?.conflict) {
    refresh(0);
    return { status: 409, body: { error: 'There is more than one version of this drawing. Pick the one to keep first.' } };
  }
  if (!existsSync(file)) return { status: 409, body: { error: 'Nothing drawn yet.' } };
  const master = loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'));
  const r = await checkSlot(new Uint8Array(readFileSync(file)), slot, cls, { master });
  if (!r.ok) return { status: 409, body: { error: `It does not pass yet: ${r.blocking.map((c) => c.label).join(', ')}.` } };
  if (slot.section && await isBaseOnly(readFileSync(file), slot, cls)) return { status: 409, body: { error: 'Only the starting drawing is here.' } };
  changeSlot(found, (raw) => {
    raw.status = 'done';
    if (slot.ticket) return;
    raw.blocks = slot.section ? 'later' : 'app';
    if (!slot.section) delete raw.order;
  });
  sync?.touched(id, 'done');
  sync?.saveSoon(1500);
  if (working === id) working = null;
  if (avatarWorking === id) avatarWorking = null;
  let issue = null;
  const list = slot.section || slot.ticket ? null : await gh('issue', 'list', '--state', 'open', '--limit', '200', '--json', 'number,title');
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
  changeSlot(found, (raw) => {
    raw.status = 'open';
    if (!slot.ticket) raw.blocks = slot.section ? 'later' : 'today';
  });
  sync?.touched(id, 'reopened');
  sync?.saveSoon(1500);
  log(`reopened ${id}`);
  refresh(0);
  return { status: 200, body: { reopened: true } };
}

// ---------------------------------------------------------------- server

const TYPES = { '.ttf': 'font/ttf', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

function send(res, status, body, type = 'application/json; charset=utf-8', cache = 'no-store') {
  if (type === TYPES['.html']) res.setHeader('content-security-policy', `frame-ancestors 'self' ${[...ORIGINS].join(' ')}`);
  res.writeHead(status, { 'content-type': type, 'cache-control': cache });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

/**
 * Who may ask what. Only this computer's own name for the desk (a page that renamed itself to
 * 127.0.0.1 through DNS is turned away); reads for this desk's page and the website's; and anything
 * that changes something only with X-Art-Desk, a header no page can send without the browser asking
 * here first (the preflight below), which only those origins pass. The website presses what its own
 * buttons are for (SITE) and nothing else, and what is the artist's alone to press (OWN) comes from this
 * desk's page or from nowhere.
 */
const SITE = /^\/api\/(start|done|reopen)\//, OWN = /^\/api\/(update|times|keep|back|first)(\/|$)/;
/** Whether this desk's own page asks, or a program on this computer: not another page, and not one that hides which it is. */
function ownPage(req) {
  const site = req.headers['sec-fetch-site'];
  return (!req.headers.origin || req.headers.origin === URL_) && (!site || site === 'same-origin' || site === 'none');
}
function guard(req, res, path) {
  if (!HOSTS.has(req.headers.host ?? '')) return send(res, 421, { error: 'not this desk' }), false;
  const origin = req.headers.origin, own = origin === URL_;
  const allowed = own || (origin ? ORIGINS.has(origin) : true);
  const press = own || (origin ? allowed && SITE.test(path) : !OWN.test(path));
  if (origin && ORIGINS.has(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    if (!allowed || (req.headers['access-control-request-method'] === 'POST' && !press)) return send(res, 403, { error: 'origin not allowed' }), false;
    const h = { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'X-Art-Desk, Content-Type', 'access-control-max-age': '600' };
    // Chrome asks before a public page reaches this computer (Private Network Access).
    if (req.headers['access-control-request-private-network']) h['access-control-allow-private-network'] = 'true';
    res.writeHead(204, h);
    res.end();
    return false;
  }
  if (req.method === 'POST' && (!press || req.headers['x-art-desk'] !== '1')) return send(res, 403, { error: 'ask from the art desk page' }), false;
  return true;
}

/** The path asked for, or null where the address cannot be read: anything on this computer can send one. */
function pathOf(req) {
  try { return decodeURIComponent(new URL(req.url, URL_).pathname); }
  catch { return null; }
}

const server = createServer(async (req, res) => {
  try {
    const path = pathOf(req);
    if (!guard(req, res, path ?? '')) return;
    if (path === null) return send(res, 400, { error: 'that address cannot be read' });
    if (req.method === 'GET' && path === '/events') {
      // For this desk's own page alone: it also says what is first today.
      if (!ownPage(req)) return send(res, 403, { error: 'only for the desk itself' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      clients.add(res);
      lastSeen = Date.now();
      req.on('close', () => { clients.delete(res); lastSeen = Date.now(); });
      res.write(`data: ${JSON.stringify(last ?? (last = await snapshot()))}\n\n`);
      return;
    }
    if (req.method === 'GET' && path === '/api/state') {
      last ??= await snapshot();
      // Today's list is for this desk's own page: the website may ask how the desk stands, not for that.
      const { today, ...rest } = last;
      return send(res, 200, ownPage(req) ? last : rest);
    }
    if (req.method === 'POST' && path === '/api/update') {
      if (!(await deskVersion()).newer) return send(res, 409, { error: 'This is the newest desk already.' });
      if (!artDesk) return send(res, 409, { error: process.platform === 'win32' ? 'Close this page, wait ten minutes, and open the Art desk shortcut again.' : 'Stop the desk in its terminal (Ctrl+C) and run npm run desk again.' });
      send(res, 200, { updating: true });
      // Every open page waits for the new one instead of saying that the desk has stopped.
      for (const page of clients) page.write('event: restarting\ndata: 1\n\n');
      startAfter(artDesk);
      return void stop('the newer desk was asked for');
    }
    if (req.method === 'POST' && path === '/api/sync') {
      if (!sync) return send(res, 409, { error: 'This desk was started with --no-sync.' });
      await sync.now();
      return send(res, 200, sync.status);
    }
    if (req.method === 'POST' && /^\/api\/(start|done|reopen|times)\/[\w.-]+$/.test(path)) {
      const [, , verb, id] = path.split('/');
      const out = await { start, done, reopen, times }[verb](id);
      return send(res, out.status, out.body);
    }
    let m = /^\/api\/(first|keep|back)\/([\w.-]+)(?:\/([\w.-]+))?(?:\/(\w+))?$/.exec(path);
    if (req.method === 'POST' && m) {
      const [, verb, id, which, key] = m;
      const out = verb === 'first' && !which ? await start(id, true)
        : verb === 'keep' && key && ['file', 'frames', 'picture'].includes(which) ? await keep(id, which, key)
        : verb === 'back' && which && !key ? await back(id, which) : { status: 404, body: { error: 'not found' } };
      return send(res, out.status, out.body);
    }
    // The versions of a drawing that has more than one to choose between, and those that gave way.
    m = /^\/version\/([\w.-]+)\/(?:(file|frames|picture)|(replaced-[\w.-]+))\.png$/.exec(path);
    if (req.method === 'GET' && m) {
      if (!ownPage(req)) return send(res, 403, { error: 'only for the desk itself' });
      const [, id, which, copy] = m, found = (copy ? keptCopies(id).some((k) => k.name === copy) : documents.get(id)?.conflict) && inWork(id);
      if (!found) return send(res, 404, { error: 'no such version' });
      const { cls, slot } = found, px = await (slot.section ? avatarVersion : stripVersion)(slot, cls, which ?? copy).catch(() => null);
      return px ? send(res, 200, Buffer.from(await encodePixels(cls.w, cls.h * cls.frames, px, palette())), TYPES['.png']) : send(res, 404, { error: 'no such version' });
    }
    m = /^\/art\/([\w.-]+)\.png$/.exec(path);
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
    // An example for the page alone: a sheet of Codex's pets out of the ChatGPT app here, or a stock icon out of our own.
    m = /^\/codex\/([a-z-]+)\.webp$/.exec(path);
    if (req.method === 'GET' && m) {
      // OpenAI's drawings: for this desk's own page, never another's, the website's included.
      if (!ownPage(req)) return send(res, 403, { error: 'only for the desk itself' });
      const sheet = petSheet(m[1]);
      return sheet ? send(res, 200, sheet, 'image/webp', 'private, max-age=3600') : send(res, 404, { error: 'no such pet here' });
    }
    m = /^\/stock\/(\w+)\.svg$/.exec(path);
    if (req.method === 'GET' && m) {
      const f = join(STOCK, `${m[1]}.es.js`);
      const d = existsSync(f) ? /"regular",[\s\S]*?\bd: "([^"]+)"/.exec(readFileSync(f, 'utf8'))?.[1] : null;
      return d ? send(res, 200, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="#edf0f1"><path d="${d}"/></svg>`, 'image/svg+xml') : send(res, 404, { error: 'no such icon here' });
    }
    // Your own font, made of the letters drawn so far, every time it is asked for.
    if (req.method === 'GET' && path === '/font.ttf') return send(res, 200, Buffer.from(buildFont((await loadFont()).glyphs)), TYPES['.ttf']);
    const file = path === '/' ? 'desk/index.html' : /^\/[\w.-]+\.(css|js)$/.test(path) ? `desk${path}` : null;
    if (req.method === 'GET' && path === '/' && MORE.length) {
      // The page takes messages from the site alone, and from what this desk was started with.
      return send(res, 200, readFileSync(file, 'utf8').replace('<head>', `<head><meta name="art-desk-sites" content="${MORE.join(' ')}">`), TYPES['.html']);
    }
    if (req.method === 'GET' && file && existsSync(file)) return send(res, 200, readFileSync(file), TYPES[file.slice(file.lastIndexOf('.'))]);
    send(res, 404, { error: 'not found' });
  } catch (e) {
    log('\x1b[31merror\x1b[0m', e.message);
    if (res.headersSent) return res.end();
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
let stopping = false;
/** Stop: what is unsent goes to GitHub first (waiting at most 25 seconds). */
async function stop(why) {
  if (stopping) return;
  stopping = true;
  if (why) log(why);
  appCopier?.kill();
  await sync?.flush().catch(() => {});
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
    appCopier = spawn(process.execPath, ['scripts/art.mjs', '--watch'], { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MAYORLY_ASSETS: root } });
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
  if (sync) {
    console.log('\x1b[2mKeeping this clone and GitHub in step (pull, commit what is done, send what is in progress).\x1b[0m');
    sync.start().then((on) => { if (!on) log(`sync off: ${sync.status.message}`); });
  }
  if (!args.includes('--no-open')) openFile(URL_);
});
