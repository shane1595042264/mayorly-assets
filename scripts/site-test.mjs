// node scripts/site-test.mjs [https://shanejli.com]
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
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openPage } from '../lib/headless.mjs';

process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const SITE = (process.argv[2] ?? 'https://shanejli.com').replace(/\/$/, '');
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

/** In the page: every drawing with frames is clicked, and what it says of each frame is read as it is seen. */
async function readFrames(wanted) {
  const seen = el => !!el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().width > 0;
  const words = el => (seen(el) ? el.innerText.trim() : null);
  for (let i = 0; i < 200 && !document.querySelector('.row'); i++) await new Promise(r => setTimeout(r, 50));
  const out = {};
  for (const place of ['app', 'avatar']) {
    document.querySelector(`[data-place="${place}"]`).click();
    for (const id of wanted[place]) {
      const row = document.querySelector(`.row[data-id="${id}"]`);
      if (!row) { out[id] = null; continue; }
      row.click();
      out[id] = {
        title: words(document.querySelector('.d-head h2')),
        hint: words(document.querySelector('#detail .strip > .dim')),
        frames: [...document.querySelectorAll('#detail [data-frame]')].map(f => {
          const own = f.querySelector('.frame.checker'), sample = f.querySelector('.sample');
          return {
            n: words(f.querySelector('b')), pose: words(f.querySelector('.pose')), time: words(f.querySelector('.time')), own: seen(own),
            example: seen(sample?.firstElementChild) && sample.getBoundingClientRect().bottom <= own.getBoundingClientRect().top + 1,
          };
        }),
      };
    }
  }
  return out;
}

const framed = data => ({ app: data.slots.filter(s => s.framed), avatar: data.avatar.slots.filter(s => s.framed) });
const ids = data => Object.fromEntries(Object.entries(framed(data)).map(([k, v]) => [k, v.map(s => s.id)]));

/** `pets`: this page may show the Codex pets, as only a desk on one's own computer does. */
function check(shown, data, pets) {
  let frames = 0, examples = 0;
  for (const s of Object.values(framed(data)).flat()) {
    const got = shown[s.id];
    assert.ok(got, `${s.id} is not in the list`);
    assert.equal(got.title, s.id);
    assert.equal(got.frames.length, s.frames, `${s.id}: how many frames`);
    const withExample = pets || !s.like?.pet;
    if (!withExample) assert.match(got.hint ?? '', /example shows once the desk runs/, `${s.id}: where its example is`);
    for (const [i, f] of got.frames.entries()) {
      const where = `${s.id}, frame ${i + 1}`;
      assert.equal(f.n, String(i + 1), `${where}: its number`);
      assert.equal(f.pose, s.framed.poses[i].trim(), `${where}: what it is for`);
      if (!s.framed.turns) assert.equal(f.time, `${Number((s.framed.ms?.[i] ?? 1000 / s.framed.fps).toFixed(2))} ms`, `${where}: how long it lasts`);
      assert.ok(f.own, `${where}: the frame as drawn`);
      if (withExample) { assert.ok(f.example, `${where}: the example over it`); examples++; }
      frames++;
    }
  }
  return `${frames} frames with number, meaning, time and drawing, ${examples} with the example over it`;
}

/** An app's packed file with one sheet in it, where the desk looks for the Codex pets. Nothing of OpenAI's. */
function standIn(dir) {
  const name = 'dewey-spritesheet-v1.0a.webp';
  const files = { [name]: { size: 1, unpacked: true } };
  const json = Buffer.from(JSON.stringify({ files })), head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(json.length + 8, 4);
  head.writeUInt32LE(json.length + 4, 8);
  head.writeUInt32LE(json.length, 12);
  const file = join(dir, 'app.asar');
  writeFileSync(file, Buffer.concat([head, json]));
  mkdirSync(`${file}.unpacked`);
  copyFileSync('art/tile.floor.wood@1x.png', join(`${file}.unpacked`, name));
  return file;
}

/** Start on the site, and the desk that answers, looked at in the site's page. */
async function withRunning(page, github) {
  if (github) await page.ask(github, () => document.querySelector('#start').click());
  const live = await page.frame(href => href.startsWith(`${DESK}/`), 'The desk on this computer');
  const data = await (await fetch(`${HERE}/api/state`)).json();
  console.log(`ok    Start puts the desk in the page: ${check(await page.ask(live, readFrames, ids(data)), data, !!data.codex.length)}`);
}

async function withDesk(page, github) {
  mkdirSync('.desk', { recursive: true });
  const dir = mkdtempSync(resolve('.desk', 'site-'));
  const desk = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--no-sync', '--no-app'], { stdio: 'ignore', env: { ...process.env, CODEX_PETS: standIn(dir), DESK_PORT: new URL(HERE).port } });
  try {
    for (let i = 0; i < 100; i++) {
      const up = await fetch(`${HERE}/api/state`).then(r => r.json(), () => null);
      if (up) { assert.deepEqual(up.codex, ['dewey'], 'the stand-in pet'); break; }
      await sleep(100);
    }
    await withRunning(page, github);
  } finally {
    desk.kill();
    rmSync(dir, { recursive: true, force: true });
  }
}

const sha = await published();
const data = await sameFiles(sha);
// The runner's Chrome has nobody to ask whether the site may reach this computer.
const page = await openPage(`${SITE}/art-desk`, { flags: ['--disable-features=LocalNetworkAccessChecks', ...(process.env.CHROME_FLAGS?.split('|') ?? [])] });
try {
  const running = await fetch(`${HERE}/api/state`).then(r => r.ok, () => false);
  const first = await page.frame(href => href.includes(`/art-desk/page/${sha}/index.html`) || href.startsWith(`${DESK}/`), 'The desk\'s page');
  const live = await page.ask(first, () => !location.pathname.startsWith('/art-desk/'));
  if (!live) console.log(`ok    from GitHub: ${check(await page.ask(first, readFrames, ids(data)), data, false)}`);
  // Somebody's own desk is up already: it is only looked at.
  await (running ? withRunning(page, live ? null : first) : withDesk(page, first));
} finally {
  await page.close();
}
