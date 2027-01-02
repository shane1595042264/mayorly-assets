// node scripts/site-test.mjs [https://shanejli.com] [--prove]
//
// The live website, looked at as anybody sees it. shanejli.com/art-desk shows this repo's desk/ and has no
// page of its own, and this is what notices if that ever changes: every file it serves has to be main's,
// and every drawing with frames has to show, for each frame, its number, what it is for, how long it lasts
// and the example over the frame as drawn. Run by .github/workflows/site.yml after a push and once a day,
// since the website changes without this repo.
//
// On a runner it also starts this desk, with a stand-in for the Codex pets, and presses Start on the site.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openPage } from '../lib/headless.mjs';
import { encodePNG } from '../lib/png.mjs';
import { cell } from '../desk/examples.js';
import { fromGitHub } from '../desk/source.js';
import { asSlot, classOf } from '../lib/tickets.mjs';

process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const SITE = (process.argv.slice(2).find(a => a !== '--prove') ?? 'https://shanejli.com').replace(/\/$/, '');
const PROVE = process.argv.includes('--prove');
const DESK = 'http://127.0.0.1:4780';
/** Where this script finds that desk, when Chrome is told another way to it (CHROME_FLAGS, to try a branch beside one's own desk). */
const HERE = process.env.DESK_AT ?? DESK;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 });

/** The commit the site goes by, once it is the one main is at (or the one in COMMIT, to try a branch). */
async function published() {
  for (let i = 0; ; i++) {
    const main = process.env.COMMIT ?? git('ls-remote', 'origin', 'refs/heads/main').slice(0, 40);
    const res = await fetch(`${SITE}/api/art-desk/heads`, { cache: 'no-store' });
    const sha = res.ok ? (await res.json()).main?.sha : null;
    if (sha === main) return sha;
    assert.ok(i < 20, `the site is at ${sha ?? `nothing (${res.status})`}, main at ${main}`);
    await sleep(10_000);
  }
}

async function sameFiles(sha) {
  if (!process.env.COMMIT) git('fetch', '--depth=1', 'origin', sha);
  const files = git('ls-tree', '--name-only', sha, 'desk/').trim().split('\n').map(f => f.slice(5));
  assert.ok(files.includes('index.html') && files.includes('desk.js'));
  await Promise.all(files.map(async f => {
    const res = await fetch(`${SITE}/art-desk/page/${sha}/${f}`);
    assert.equal(res.status, 200, `${f}: ${res.status}`);
    assert.equal(await res.text(), git('show', `${sha}:desk/${f}`), `${f} is not main's`);
    if (f === 'index.html') assert.match(res.headers.get('content-security-policy') ?? '', /^sandbox allow-scripts/, 'the page is not walled off from the site');
  }));
  const other = await fetch(`${SITE}/art-desk/page/${'0'.repeat(40)}/index.html`);
  assert.equal(other.status, 404, 'a commit that is not main\'s was served');
  console.log(`ok    ${files.length} files on the site are main's, ${sha.slice(0, 7)}`);
  return JSON.parse(git('show', `${sha}:desk.json`));
}

const framed = data => ({ app: data.slots.filter(s => s.framed), avatar: data.avatar.slots.filter(s => s.framed) });
const ids = groups => Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.map(s => s.id)]));

/** The slot and ticket files decide what must be shown, even if a snapshot has lost every strip. */
function required(sha) {
  const read = file => sha ? git('show', `${sha}:${file}`) : readFileSync(file, 'utf8');
  const { classes } = JSON.parse(read('classes.json'));
  const files = ['slots', 'tickets'].flatMap(dir => sha ? git('ls-tree', '--name-only', sha, `${dir}/`).trim().split('\n')
    : existsSync(dir) ? readdirSync(dir).map(f => `${dir}/${f}`) : []);
  const groups = { app: [], avatar: [] };
  for (const file of files.filter(f => f.endsWith('.json'))) {
    const raw = JSON.parse(read(file)), s = file.startsWith('tickets/') ? asSlot(raw) : raw, cls = classOf(s, classes);
    assert.ok(cls, `${s.id}: unknown class`);
    if (!cls.strip || cls.frames <= 1) continue;
    assert.equal(s.poses?.length, cls.frames, `${s.id}: one pose per frame`);
    assert.ok(s.poses.every(p => typeof p === 'string' && p.trim()), `${s.id}: empty pose`);
    const ms = s.ms ?? Array(cls.frames).fill(1000 / (cls.fps ?? 4));
    assert.equal(ms.length, cls.frames, `${s.id}: one time per frame`);
    assert.ok(ms.every(n => Number.isFinite(n) && n > 0), `${s.id}: bad time`);
    const place = (s.section ?? cls.section) === 'avatar' ? 'avatar' : 'app';
    groups[place].push({ ...s, w: cls.w, h: cls.h * cls.frames, frames: cls.frames,
      framed: { poses: s.poses, ms, turns: s.class === 'pet.look' } });
  }
  const all = Object.values(groups).flat();
  assert.ok(all.length > 0, 'no framed slots in the repo');
  for (const id of ['pet.tomato.idle', 'icon.coin.spin']) assert.ok(all.some(s => s.id === id), `${id}: required strip`);
  return groups;
}

function checkState(data, wanted, label) {
  for (const [place, slots] of Object.entries(framed(data))) {
    assert.deepEqual(slots.map(s => s.id).sort(), wanted[place].map(s => s.id).sort(), `${label}: ${place} framed ids`);
    for (const s of wanted[place]) {
      const got = slots.find(g => g.id === s.id), where = `${label}: ${s.id}`;
      assert.deepEqual([got.w, got.h, got.frames, got.strip], [s.w, s.h, s.frames, true], `${where}: strip size`);
      assert.deepEqual(got.framed.poses, s.framed.poses, `${where}: poses`);
      assert.deepEqual(got.framed.ms ?? Array(got.frames).fill(1000 / got.framed.fps), s.framed.ms, `${where}: times`);
      assert.equal(!!got.framed.turns, s.framed.turns, `${where}: directions`);
      assert.deepEqual(got.like, s.like ?? null, `${where}: example`);
    }
  }
}

/** In the page: decode each address once, without fetch or a canvas in the opaque sandbox. */
async function readFrames(wanted) {
  const seen = el => !!el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    && el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().width > 0;
  const words = el => seen(el) ? el.innerText.trim() : null;
  const loaded = new Map();
  async function decode(img) {
    let timer;
    try {
      await Promise.race([img.decode(), new Promise((_, no) => { timer = setTimeout(() => no(Error('timeout')), 10000); })]);
      if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) throw Error('empty image');
      return { w: img.naturalWidth, h: img.naturalHeight };
    } catch { throw Error(`picture did not decode: ${img.src}`); }
    finally { clearTimeout(timer); }
  }
  async function pictures(root) {
    const out = [];
    if (!root) return out;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const css = getComputedStyle(el);
      const urls = [...css.backgroundImage.matchAll(/url\(["']?(.*?)["']?\)/g)].map(m => m[1]);
      if (el.tagName === 'IMG') {
        // Check the shown img as well as the address. A fresh Image cannot prove this one loaded.
        await decode(el);
        urls.push(el.currentSrc || el.src);
      }
      for (const url of urls) {
        if (!loaded.has(url)) {
          const img = new Image();
          img.src = url;
          loaded.set(url, decode(img));
        }
        out.push({ url, ...await loaded.get(url), visible: seen(el),
          x: parseFloat(css.backgroundPositionX), y: parseFloat(css.backgroundPositionY),
          width: el.offsetWidth, height: el.offsetHeight, size: css.backgroundSize, transform: css.transform });
      }
    }
    return out;
  }
  for (let i = 0; i < 200 && !document.querySelector('.row'); i++) await new Promise(r => setTimeout(r, 50));
  const out = {};
  for (const place of ['app', 'avatar']) {
    document.querySelector(`[data-place="${place}"]`).click();
    await new Promise(r => setTimeout(r, 0));
    for (const id of wanted[place]) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const row = document.querySelector(`.row[data-id="${id}"]`);
        for (let parent = row?.parentElement; parent; parent = parent.parentElement) {
          if (parent.tagName === 'DETAILS') parent.open = true;
        }
        if (!seen(row)) { out[id] = null; break; }
        row.click();
        const frames = [];
        const figures = [...document.querySelectorAll('#detail [data-frame]')];
        for (const f of figures) {
          const own = f.querySelector('.frame.checker'), sample = f.querySelector('.sample');
          const emoji = sample?.querySelector('.emoji'), cells = sample?.querySelector('.cells');
          const ink = cells && [...cells.children].some(c => seen(c) && !['transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(c).backgroundColor));
          frames.push({
            n: words(f.querySelector('b')), pose: words(f.querySelector('.pose')), time: words(f.querySelector('.time')),
            own: seen(own), drawing: await pictures(own), sample: await pictures(sample),
            example: seen(sample?.firstElementChild) && seen(own) && sample.getBoundingClientRect().bottom <= own.getBoundingClientRect().top + 1,
            content: !!words(emoji) || !!ink,
          });
        }
        // A live state can replace the detail while an image decodes. Read the new DOM.
        if (figures.some(f => !f.isConnected)) {
          if (attempt === 3) throw Error(`${id}: the desk kept changing while read`);
          continue;
        }
        out[id] = { title: words(document.querySelector('.d-head h2')), hint: words(document.querySelector('#detail .strip > .dim')), frames };
        break;
      }
    }
  }
  return out;
}

/** The page's boxes, words and pictures must all agree with the slot files. */
function check(shown, wanted, data, pets, sheetRows) {
  let frames = 0, examples = 0;
  const states = [...data.slots, ...data.avatar.slots];
  for (const s of Object.values(wanted).flat()) {
    const got = shown[s.id], state = states.find(g => g.id === s.id);
    assert.ok(got, `${s.id} is not in the list`);
    assert.equal(got.title, s.id);
    assert.equal(got.frames.length, s.frames, `${s.id}: how many frames`);
    const withExample = !!s.like && (pets || !s.like.pet);
    if (s.like?.pet && !pets) assert.match(got.hint ?? '', /example shows once the desk runs|Install the ChatGPT app/, `${s.id}: where its example is`);
    for (const [i, f] of got.frames.entries()) {
      const where = `${s.id}, frame ${i + 1}`;
      assert.equal(f.n, String(i + 1), `${where}: its number`);
      assert.equal(f.pose, s.framed.poses[i].trim(), `${where}: what it is for`);
      if (!s.framed.turns) assert.equal(f.time, `${Number(s.framed.ms[i].toFixed(2))} ms`, `${where}: how long it lasts`);
      assert.ok(f.own, `${where}: the frame as drawn`);
      if (['done', 'passing', 'drawing'].includes(state.phase)) assert.ok(f.drawing.length, `${where}: missing drawing picture`);
      if (state.phase === 'todo') assert.equal(f.drawing.length, 0, `${where}: its empty canvas`);
      for (const pic of f.drawing) {
        assert.ok(pic.visible, `${where}: hidden drawing picture`);
        assert.deepEqual([pic.w, pic.h], [s.w, s.h], `${where}: drawing natural size`);
        assert.equal(pic.x, 0, `${where}: drawing column`);
        assert.equal(pic.y, -i * pic.height || 0, `${where}: drawing row`);
      }
      if (withExample) {
        assert.ok(f.example, `${where}: the example over it`);
        assert.ok(f.content || f.sample.length, `${where}: empty example`);
        assert.ok(f.sample.every(p => p.visible), `${where}: hidden example picture`);
        if (s.like.pet) {
          assert.equal(f.sample.length, 1, `${where}: pet sheet`);
          const pic = f.sample[0], at = cell(s.like.frames[i]);
          assert.equal(pic.x, -at.col * pic.width || 0, `${where}: example column`);
          assert.equal(pic.y, -at.row * pic.height || 0, `${where}: example row`);
          assert.equal(pic.size, `${8 * pic.width}px auto`, `${where}: example sheet scale`);
          assert.equal(pic.transform, `matrix(${at.flip ? -1 : 1}, 0, 0, 1, 0, 0)`, `${where}: example mirror`);
          assert.equal(pic.w, 8 * 192, `${where}: example sheet width`);
          assert.ok(pic.h >= (at.row + 1) * 208, `${where}: example cell outside sheet`);
          if (sheetRows) assert.equal(pic.h, sheetRows * 208, `${where}: stand-in height`);
        }
        examples++;
      }
      frames++;
    }
  }
  assert.ok(frames > 0, 'no frames checked');
  return `${frames} frames with number, meaning, time and drawing, ${examples} with the example over it`;
}

async function inspect(page, frame, wanted, data, pets, sheetRows) {
  checkState(data, wanted, 'desk state');
  return check(await page.ask(frame, readFrames, ids(wanted)), wanted, data, pets, sheetRows);
}

/** Break only the browser's copy. Each failure must name the fault we put there. */
async function prove(page, frame, wanted, data, pets, sheetRows) {
  const cases = [
    ['numbers hidden', '#detail [data-frame] b', 'visibility:hidden', /its number/],
    ['meanings hidden', '#detail .pose', 'visibility:hidden', /what it is for/],
    ['times hidden', '#detail .time', 'visibility:hidden', /how long it lasts/],
    ['examples hidden', '#detail .sample', 'visibility:hidden', /the example over it/],
    ['drawings hidden', '#detail .frame.checker', 'visibility:hidden', /the frame as drawn/],
    ['example picture 404', '#detail .sample .ex', 'example', /picture did not decode:.*site-test-example.png/],
    ['drawing picture 404', '#detail .frame.checker .px', 'drawing', /picture did not decode:.*site-test-drawing.png/],
    ['no framed drawings in the list', null, null, /is not in the list/],
  ];
  for (const [name, selector, value, error] of cases) {
    const picture = value === 'example' || value === 'drawing';
    // A raw URL is allowed even in the GitHub frame's opaque sandbox. No data URL or local host.
    const url = picture ? `https://raw.githubusercontent.com/shane1595042264/mayorly-assets/site-test-${value}.png` : null;
    const stop = picture ? await page.intercept(frame, url, { responseCode: 404, body: '',
      responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }] }) : null;
    let hits;
    try {
      await page.ask(frame, (selector, css, wanted) => {
        if (selector) {
          const style = document.createElement('style');
          style.id = 'site-test-fault';
          style.textContent = `${selector} { ${css} !important; }`;
          document.head.append(style);
        } else {
          const remove = () => {
            for (const row of document.querySelectorAll('.row')) if (wanted.includes(row.dataset.id)) row.remove();
          };
          globalThis.siteTestObserver = new MutationObserver(remove);
          siteTestObserver.observe(document.querySelector('#list') ?? document.body, { childList: true, subtree: true });
          remove();
        }
      }, selector, picture ? `background-image:url("${url}")` : value, Object.values(ids(wanted)).flat());
      await assert.rejects(() => inspect(page, frame, wanted, data, pets, sheetRows), error, `${name}: was not caught`);
    } finally {
      await page.ask(frame, () => {
        document.querySelector('#site-test-fault')?.remove();
        globalThis.siteTestObserver?.disconnect();
        delete globalThis.siteTestObserver;
        document.querySelector('[data-place="app"]').click();
      });
      if (stop) hits = await stop();
    }
    if (picture) assert.ok(hits > 0, `${name}: the 404 was not requested`);
    console.log(`ok    caught ${name}`);
  }
  console.log(`ok    after proofs: ${await inspect(page, frame, wanted, data, pets, sheetRows)}`);
}

/** An app's packed file with one sheet in it, where the desk looks for the Codex pets. Nothing of OpenAI's. */
async function standIn(dir) {
  // ROW also includes actions which need a second row, such as gaze.
  const source = readFileSync('desk/examples.js', 'utf8').match(/const ROW = \{([^;]+)\};/)[1];
  const rows = Math.max(...[...source.matchAll(/\[(\d+), (\d+)\]/g)].map(([, row, count]) => Number(row) + Math.ceil(Number(count) / 8)));
  assert.ok(rows > 0, 'example sheet rows');
  const png = await encodePNG(8 * 192, rows * 208, (x, y) => {
    const cell = Math.floor(y / 208) * 8 + Math.floor(x / 192);
    return [(cell * 47) % 256, (cell * 83) % 256, (cell * 131) % 256, 255];
  });
  const name = 'dewey-spritesheet-v1.0a.webp';
  const files = { [name]: { size: png.length, unpacked: true } };
  const json = Buffer.from(JSON.stringify({ files })), head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(json.length + 8, 4);
  head.writeUInt32LE(json.length + 4, 8);
  head.writeUInt32LE(json.length, 12);
  const file = join(dir, 'app.asar');
  writeFileSync(file, Buffer.concat([head, json]));
  mkdirSync(`${file}.unpacked`);
  writeFileSync(join(`${file}.unpacked`, name), png);
  return { file, rows };
}

/** Start on the site, and the desk that answers, looked at in the site's page. */
async function withRunning(page, github, sheetRows) {
  if (github) await page.ask(github, () => document.querySelector('#start').click());
  const live = await page.frame(href => href.startsWith(`${DESK}/`), 'The desk on this computer');
  const data = await (await fetch(`${HERE}/api/state`)).json();
  const wanted = required();
  console.log(`ok    Start puts the desk in the page: ${await inspect(page, live, wanted, data, !!data.codex.length, sheetRows)}`);
  if (PROVE) await prove(page, live, wanted, data, !!data.codex.length, sheetRows);
}

async function withDesk(page, github) {
  mkdirSync('.desk', { recursive: true });
  const dir = mkdtempSync(resolve('.desk', 'site-'));
  const stand = await standIn(dir);
  const desk = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--no-sync', '--no-app'], { stdio: 'ignore', env: { ...process.env, CODEX_PETS: stand.file, DESK_PORT: new URL(HERE).port } });
  try {
    for (let i = 0; i < 100; i++) {
      const up = await fetch(`${HERE}/api/state`).then(r => r.json(), () => null);
      if (up) { assert.deepEqual(up.codex, ['dewey'], 'the stand-in pet'); break; }
      await sleep(100);
    }
    await withRunning(page, github, stand.rows);
  } finally {
    desk.kill();
    rmSync(dir, { recursive: true, force: true });
  }
}

const sha = await published();
const data = await sameFiles(sha);
const wanted = required(sha);
checkState(data, wanted, 'desk.json');
// The runner's Chrome has nobody to ask whether the site may reach this computer.
const page = await openPage(`${SITE}/art-desk`, { flags: ['--disable-features=LocalNetworkAccessChecks', ...(process.env.CHROME_FLAGS?.split('|') ?? [])] });
try {
  const running = await fetch(`${HERE}/api/state`).then(r => r.ok, () => false);
  const first = await page.frame(href => href.includes(`/art-desk/page/${sha}/index.html`) || href.startsWith(`${DESK}/`), 'The desk\'s page');
  const live = await page.ask(first, () => !location.pathname.startsWith('/art-desk/'));
  if (!live) {
    const heads = await (await fetch(`${SITE}/api/art-desk/heads`)).json();
    assert.equal(heads.main.sha, sha, 'main changed during the check');
    const wip = heads.wip && await (await fetch(`https://raw.githubusercontent.com/shane1595042264/mayorly-assets/${heads.wip.sha}/desk.json`)).json();
    const shown = fromGitHub(heads, data, wip);
    console.log(`ok    from GitHub: ${await inspect(page, first, wanted, shown, false)}`);
    if (PROVE) await prove(page, first, wanted, shown, false);
  }
  // Somebody's own desk is up already: it is only looked at.
  await (running ? withRunning(page, live ? null : first) : withDesk(page, first));
} finally {
  await page.close();
}
