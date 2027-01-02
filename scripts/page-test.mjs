// node scripts/page-test.mjs. All network traffic goes to the two test servers.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { productNames, slotStates } from '../lib/deskstate.mjs';
import { chromePath } from '../lib/headless.mjs';
import { example } from '../desk/examples.js';
import { esc, framesHtml } from '../desk/panes.js';
import { fromDesk, fromGitHub } from '../desk/source.js';

process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const main = { products: productNames, slots: await slotStates(), avatar: { slots: await slotStates('avatar') } };
// A drawing another product asked for, whatever is really asked for just now.
const asked = 'tomato.test-hands';
main.slots.push({ ...main.slots.find(s => s.phase === 'todo' && !s.strip && !s.letters), id: asked, class: null, product: 'tomato', ticket: true, tool: 'aseprite',
  brief: 'Two hands, open and shut.', done: 'Both read at 1x.', asked: { by: 'hq', on: '2027-01-02', name: 'HQ' }, use: '', like: null, base: null, sketch: false, sketchNote: null,
  blocks: 'later', w: 32, h: 64, frames: 2, strip: true, framed: { dir: `work/${asked}`, file: `work/${asked}/${asked}.aseprite`, fps: 2.9, ms: [400, 300], poses: ['open', 'shut'], turns: false } });
const all = data => [...data.slots, ...data.avatar.slots];
const heads = {
  main: { sha: 'a'.repeat(40), date: new Date(Date.now() - 5 * 3600000).toISOString() },
  wip: { sha: 'b'.repeat(40), date: new Date(Date.now() - 3 * 3600000).toISOString() },
  stale: false,
};
const id = 'pet.tomato.idle';
const idle = main.slots.find(s => s.id === id);
const wip = structuredClone(main);
wip.wip = [id, 'vt.leaves', 'icon.tomato'];
for (const s of all(wip).filter(s => wip.wip.includes(s.id))) {
  Object.assign(s, { drawn: true, phase: 'passing', checks: { ok: true, blocking: [], warnings: [] } });
}
const local = structuredClone(wip);
Object.assign(local, {
  codex: ['stand-in'], stock: false, aseprite: true, app: true,
  font: { have: '', missing: '', at: 1 }, sync: { state: 'off' },
  desk: { hash: 'a', commit: 'abc1234', date: '2027-01-01T12:00:00Z', newer: { commit: 'def5678', date: '2027-01-02T12:00:00Z' }, update: true },
  today: { slots: [{ id: asked, number: 2, skill: 'Hands', tip: 'A mitten first.', check: 'Told apart at 1x.' }, { id: 'vt.leaves', number: 3, skill: 'Leaves', tip: null, check: null }], problem: 'Today\'s list names nobody, which this desk does not have.' },
});
const twice = 'pet.tomato.work', moving = 'pet.tomato.held', late = 'pet.tomato.ready';
for (const s of all(local)) {
  s.mtime = s.drawn ? Date.now() : 0;
  // Both the file and the old frames were saved.
  if (s.id === twice) Object.assign(s, { phase: 'passing', checks: { ok: true, blocking: [], warnings: [] }, mtime: 1, conflict: { frames: [2], file: 1000.5, numbered: 2000, key: '1000.5-2000' } });
  if (s.id === late) s.framed.fileMs = [333, 333];
  if (s.id === id) s.framed.file = `work/${id}/${id}.aseprite`;
  if (s.id === 'icon.coin.spin') delete s.framed.file; // b04b70c
}

function checkHtml(html, s, github) {
  const { poses, ms, fps, turns } = s.framed;
  const times = ms ?? Array(s.frames).fill(1000 / fps);
  assert.equal(poses?.length, s.frames, `${s.id}: what each frame is for (poses in its slot)`);
  const pet = s.like?.pet;
  const figures = [...html.matchAll(/<figure data-frame="(\d+)">([\s\S]*?)<\/figure>/g)];
  assert.equal(figures.length, s.frames, s.id);
  if (github) assert.doesNotMatch(html, /codex\//i, s.id);
  if (github && pet) assert.match(html, /example shows once the desk runs on your computer/, s.id);
  if (turns) assert.doesNotMatch(html, / ms<|a round/);
  else {
    const length = times.reduce((a, b) => a + b, 0) / 1000;
    assert.equal(html.split('a round').length, 2, s.id);
    assert.ok(html.includes(`>${length} s a round<`), s.id);
  }
  for (const [i, [, n, body]] of figures.entries()) {
    const where = `${s.id} frame ${i + 1}`;
    assert.equal(n, String(i + 1), where);
    assert.ok(body.includes(`<b>${i + 1}</b>`), where + ' number');
    assert.ok(poses[i].trim() && body.includes(`class="pose">${esc(poses[i])}<`), where + ' pose');
    if (!turns) assert.ok(body.includes(`>${times[i]} ms<`), where + ' time');
    const own = body.indexOf('class="frame checker"');
    assert.ok(own >= 0, where + ' drawing');
    // A ticket says in words what is needed.
    if (!s.ticket && (!github || !pet)) {
      const sample = body.slice(0, own);
      assert.match(sample, /class="sample"/, where + ' example above drawing');
      assert.match(sample, pet ? /\.\/codex\/stand-in\.webp/ : /class="emoji"|class="cells"|<img |class="ex is-own"/, where);
    }
  }
}

function htmlTests() {
  const desk = fromDesk(local), github = fromGitHub(heads, main, wip);
  const framed = all(main).filter(s => s.framed);
  assert.ok(framed.length);
  for (const state of [desk, github]) {
    for (const original of framed) {
      const s = all(state).find(o => o.id === original.id);
      const ex = example(s, { ...state, appSlots: state.slots }, false);
      checkHtml(framesHtml({ ...s, art: null }, ex), original, state === github);
      // Also exercise the saved frame, even for slots that are still blank.
      const art = './drawing.png';
      const html = framesHtml({ ...s, art }, ex);
      checkHtml(html, original, state === github);
      assert.equal(html.split(art).length - 1, s.frames, s.id);
    }
  }
  assert.ok(github.slots.find(s => s.id === 'icon.tomato').art.includes(heads.main.sha));
  assert.ok(github.avatar.slots.find(s => s.id === 'vt.leaves').art.includes(heads.wip.sha));
  assert.ok(!github.slots.find(s => s.id === 'icon.tomato').wip);
  console.log(`ok    HTML for ${framed.length} framed slots in both sources, with and without a drawing`);
}
htmlTests();

// These two functions run in Chrome. The host can't inspect the opaque frame,
// so a script inserted into the test response reports the actual painted DOM.
function probe(github, slot, sha) {
  const report = result => parent.postMessage({ probe: result }, '*');
  addEventListener('error', e => report(e.message || 'Resource error: ' + e.target.src), true);
  addEventListener('unhandledrejection', e => report(String(e.reason)));
  console.error = (...args) => report(args.join(' '));
  const $ = selector => document.querySelector(selector);
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const visible = el => el?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  function shown(el, label, text) {
    check(visible(el), label + ' missing or hidden');
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    check(el.contains(top), label + ' clipped or covered by ' + top?.className);
    if (text != null) check(el.innerText.trim() === text, label + ' expected ' + text);
  }
  async function compare() {
    const images = new Set();
    const figures = document.querySelectorAll('#detail .strip [data-frame]');
    check(figures.length === slot.frames, 'wrong frame count');
    check($('.round')?.innerText === '6.6 s a round', 'loop length');
    for (const [i, fig] of figures.entries()) {
      fig.scrollIntoView({ block: 'center' });
      const find = q => fig.querySelector(q);
      shown(find('b'), 'number', String(i + 1));
      shown(find('.pose'), 'pose', slot.framed.poses[i]);
      shown(find('.time'), 'duration', slot.framed.ms[i] + ' ms');
      const art = find('.frame .px');
      shown(art, 'own drawing');
      const bg = getComputedStyle(art);
      check(bg.backgroundImage.includes(github ? sha + '/art/' + slot.id + '@1x.png' : '/art/' + slot.id + '.png?v='), 'wrong drawing');
      images.add(bg.backgroundImage);
      check(parseFloat(bg.backgroundPositionY) === -i * art.offsetHeight, 'wrong frame');
      if (github) {
        shown($('.strip .dim'), 'local example hint', 'The example shows once the desk runs on your computer.');
      } else {
        const sample = find('.sample .ex');
        shown(sample, 'example');
        const ref = getComputedStyle(sample);
        images.add(ref.backgroundImage);
        check(ref.backgroundImage.includes('/codex/stand-in.webp'), 'wrong example');
        const cell = Number(slot.like.frames[i].split('/')[1]);
        check(parseFloat(ref.backgroundPositionX) === -cell * sample.offsetWidth, 'wrong idle example frame');
        check(sample.getBoundingClientRect().bottom <= art.getBoundingClientRect().top, 'example must be over drawing');
      }
    }
    for (const background of images) {
      const img = new Image();
      img.src = background.slice(5, -2); // computed url("...")
      await img.decode();
    }
  }

  function layout(width) {
    check(innerWidth === width, 'expected width ' + width + ', saw ' + innerWidth);
    for (const el of document.querySelectorAll('html, .detail, .pane-box, .studio-inner, .row, .top, #setup')) {
      check(el.scrollWidth <= el.clientWidth + 1, `${width}px overflow in ${el.className || el.tagName} (${el.scrollWidth} > ${el.clientWidth})`);
    }
  }
  const key = key => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }));
  addEventListener('message', async ({ data: m }) => {
    if (!m?.check) return;
    try {
      const text = selector => $(selector)?.innerText || '';
      if (m.check === 'frames') {
        check(text('.d-head h2') === slot.id, 'pick did not select idle');
        layout(m.width);
        await compare();
        check(text('#detail').includes('work/' + slot.id + '/' + slot.id + '.aseprite'), 'single file help');
        check(visible($('#local')) === !github && visible($('#start')) === github, 'wrong header');
        if (github) {
          check(text('#source') === 'From GitHub, updated 3 h ago', 'source date ' + text('#source'));
          check(text('.chips').includes('in progress'), 'missing draft chip');
          check(!text('#detail').includes('saved ') && !text('.chips').includes('in the app'), 'local status');
          check(!document.body.innerHTML.includes('codex/'), 'local pet url');
        }
      } else if (m.check === 'start') {
        $('#start').click();
        $('#detail [data-act="start"]').click();
        key('Enter');
        key('d');
        $('#detail [data-act="done"]').click();
      } else if (m.check === 'reopen') {
        $('.row[data-id="icon.tomato"]').click();
        $('#detail [data-act="reopen"]').click();
      } else if (m.check === 'banner') {
        check(text('#note') === '<Try again>' && visible($('#banner')), 'banner note');
        check(text('#command').includes('npm run app') && $('#steps').children.length === 4, 'Mac setup');
        $('#stop').click();
      } else if (m.check === 'stale') {
        check(!visible($('#banner')) && text('#command').includes('install.ps1'), 'Windows setup');
        check(text('#source') === 'Could not refresh, showing the last read from GitHub', 'failed refresh');
        check(text('.d-head h2') === slot.id, 'lost last read');
      } else if (m.check === 'toast') {
        for (let i = 0; i < 100 && !text('#toast').includes(m.expect); i++) await new Promise(r => setTimeout(r, 10));
        check(text('#toast').includes(m.expect), 'wrong toast ' + text('#toast'));
      } else if (m.check === 'coin') {
        $('.row[data-id="icon.coin.spin"]').click();
        check($('.time').textContent === '100 ms' && visible($('.sample .is-own')), 'coin timing and example');
        if (!github) {
          check(text('#detail').includes('frame-1.png'), 'legacy instructions');
          key('Enter');
        }
      } else if (m.check === 'first') {
        $('.row[data-id="pet.tomato.held"]').click();
        key('Enter');
        for (let i = 0; i < 100 && !$('.ask'); i++) await new Promise(r => setTimeout(r, 10));
        shown($('.ask h3'), 'the move to one file');
        check(text('.ask').includes('Save it there first') && text('.ask').includes('close that tab'), 'what to do with the old tab');
        check(document.activeElement === $('.ask [data-open="pet.tomato.held"]'), 'its button has the keyboard');
        $('.ask [data-open=""]').click();
        check(!$('.ask'), 'Not yet');
        key('Enter');
        for (let i = 0; i < 100 && !$('.ask'); i++) await new Promise(r => setTimeout(r, 10));
        document.activeElement.click();
      } else if (m.check === 'two') {
        $('.row[data-id="pet.tomato.work"]').click();
        layout(innerWidth);
        for (const el of document.querySelectorAll('.ask h3, .ask .pane-box .px, .ask [data-frame="2"] .px, .ask [data-keep]')) { el.scrollIntoView({ block: 'center' }); shown(el, 'two versions'); }
        const drawn = [...document.querySelectorAll('.ask .pane-box .px')].map(el => getComputedStyle(el).backgroundImage);
        check(drawn.length === 2 && drawn[0].includes('/file.png') && drawn[1].includes('/frames.png'), 'both versions');
        check(!$('#detail [data-act="done"]') && !$('.row[data-id="pet.tomato.work"] [data-act="done"]'), 'Mark done while two versions stand');
        key('d');
        $('.ask [data-keep="frames"]').click();
      } else if (m.check === 'asked') {
        const row = $('.row[data-id="tomato.test-hands"]'), group = row.closest('.group').querySelector('h2').innerText.replace(/\s+/g, ' ').toLowerCase();
        check(group === (github ? 'the tomato 1' : 'first today 2'), 'its group: ' + group);
        check(github === !document.querySelector('.list-note') && github === !text('#list').includes('Lesson'), 'the line about the list');
        row.click();
        const detail = text('#detail');
        for (const words of ['Two hands, open and shut.', 'Both read at 1x.', 'Asked for by HQ on January 2', 'The tomato', '32x32, 2 frames']) check(detail.includes(words), 'the ticket says ' + words);
        check(!detail.includes('null') && !text('#list').includes('null'), 'a class it has not');
        check(detail.includes('A mitten first.') === !github, 'the tip');
        check([...document.querySelectorAll('#detail .pose')].map(el => el.innerText).join() === 'open,shut', 'its frames');
        layout(innerWidth);
        if (github) check(text('#tally').includes('to draw today') && !visible($('#update')), 'the usual count');
        else {
          check(/^2\s*first today/i.test(text('#tally')), 'the count ' + text('#tally'));
          check(text('#version').startsWith('version abc1234') && visible($('#update')), 'the version and the newer one');
          $('#update').click();
          $('.row[data-id="vt.leaves"]').click();
          check(text('.d-head h2') === 'vt.leaves' && $('[data-place="avatar"]').getAttribute('aria-pressed') === 'true', 'one of the avatar\'s leads there');
          $('[data-place="app"]').click();
        }
      } else if (m.check === 'times') {
        $('.row[data-id="pet.tomato.ready"]').click();
        $('.times').scrollIntoView({ block: 'center' });
        shown($('.times button'), 'the button for the times');
        check(text('.times').includes('333, 333 ms') && text('.times').includes('The app plays them for'), 'times ' + text('.times'));
        $('.times button').click();
      } else if (m.check === 'avatar') {
        check(text('.d-head h2') === 'vt.leaves', 'avatar pick');
        if (github) check(text('.chips').includes('in progress'), 'avatar draft');
        await $('.sample img').decode();
        layout(m.width);
        $('.row[data-id="vt.stream.wipe"]').click();
        check(visible($('.sample .emoji')), 'emoji');
        layout(m.width);
        $('.row[data-id="vt.leaves"]').click();
      }
      report('ok');
    } catch (err) { report(m.check + ' ' + err.message); }
  });
}

async function host(site, desk, heads, id) {
  const result = document.querySelector('output');
  let frame, mode;
  const inbox = [];
  const send = data => frame.contentWindow.postMessage({ artDesk: 1, ...data }, '*');
  const pause = ms => new Promise(r => setTimeout(r, ms));
  function check(ok, why) { if (!ok) throw Error(mode + ' ' + why); }
  addEventListener('message', e => {
    if (e.source !== frame.contentWindow) return;
    if (e.origin !== (mode === 'github' ? 'null' : desk)) return result.textContent = 'FAIL wrong frame origin';
    if (e.data.probe && e.data.probe !== 'ok') result.textContent = 'FAIL ' + mode + ' ' + e.data.probe;
    inbox.push(e.data);
  });
  async function receive(expected) {
    for (let i = 0; i < 300; i++) {
      if (result.textContent.startsWith('FAIL')) throw Error(result.textContent);
      const index = inbox.findIndex(m => Object.keys(expected).every(k => m[k] === expected[k]));
      if (index !== -1) {
        const [m] = inbox.splice(index, 1);
        check(Object.keys(m).length === Object.keys(expected).length, 'unexpected fields ' + JSON.stringify(m));
        return;
      }
      await pause(10);
    }
    throw Error(mode + ' waiting for ' + JSON.stringify(expected) + ' got ' + JSON.stringify(inbox));
  }
  const message = (type, fields) => receive({ artDesk: 1, type, ...fields });
  async function test(name, fields) {
    send({ check: name, ...fields });
    await receive({ probe: 'ok' });
  }
  async function widths(name) {
    for (const width of [1360, 900, 390]) {
      frame.width = width;
      frame.getBoundingClientRect();
      await test(name, { width });
    }
  }
  try {
    for (mode of ['github', 'desk']) {
      const github = mode === 'github';
      inbox.length = 0;
      frame = document.createElement('iframe');
      frame.width = 1360;
      frame.height = 1500;
      if (github) frame.sandbox = 'allow-scripts allow-popups';
      frame.src = github ? site + '/art-desk/page/' + heads.main.sha + '/index.html' : desk + '/';
      document.body.append(frame);
      await message('ready', { mode });
      send({ type: 'pick', place: 'app', id });
      send({ type: 'heads', heads });
      await message('picked', { place: 'app', id });
      send({ type: 'pick', place: 'avatar', id: 'icon.coin.spin' });
      send({ type: 'act', verb: 'invalid', id });
      send({ type: 'act', verb: 'start', id, surprise: true });
      send({ type: 'pick', place: 'app', id: 'icon.coin.spin', artDesk: 2 });
      send({ type: 'heads', heads: { ...heads, main: { sha: 'bad', date: heads.main.date } } });
      await widths('frames');
      if (github) {
        send({ type: 'heads', heads });
        await test('start');
        await message('start');
        for (const verb of ['start', 'start', 'done', 'done']) await message('start', { verb, id });
        send({ type: 'starting', state: 'blocked', computer: 'mac', note: '<Try again>' });
        await test('banner');
        await message('stop');
        send({ type: 'starting', state: 'idle', computer: 'windows' });
        send({ type: 'heads', heads: null, error: 'offline' });
        await test('stale');
        await test('reopen');
        await message('start', { verb: 'reopen', id: 'icon.tomato' });
      } else {
        send({ type: 'act', verb: 'start', id });
        await test('toast', { expect: 'one timeline' });
      }
      await test('asked');
      if (!github) {
        await test('toast', { expect: 'The newer desk is starting' });
        frame.width = 1360;
        frame.getBoundingClientRect();
      }
      await test('coin');
      if (!github) {
        await test('toast', { expect: 'Agree to load' });
        await test('first');
        await test('toast', { expect: 'one timeline' });
        await test('times');
        await test('toast', { expect: 'The times are in the file.' });
        for (const width of [1360, 390]) { frame.width = width; frame.getBoundingClientRect(); await test('two'); await test('toast', { expect: 'Kept.' }); }
      }
      send({ type: 'pick', place: 'avatar', id: 'vt.leaves' });
      await message('picked', { place: 'avatar', id: 'vt.leaves' });
      await widths('avatar');
      frame.remove();
    }
    if (!result.textContent) result.textContent = 'PASS';
  } catch (error) { result.textContent ||= 'FAIL ' + error.message; }
  if (document.querySelector('#hold')) await fetch('/finished');
}

async function serve() {
  const requests = [], errors = [];
  let presses = 0;
  const website = createServer(handle), computer = createServer(handle);
  async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  const site = await listen(website), desk = await listen(computer);
  const prefix = '/art-desk/page/' + heads.main.sha + '/';
  let release;
  const png = readFileSync('art/icon.tomato@1x.png');
  // Use an opaque tile so every fake sheet cell contains visible pixels.
  const standIn = readFileSync('art/tile.floor.wood@1x.png');
  function handle(req, res) {
    const published = req.socket.server === website;
    const path = new URL(req.url, site).pathname;
    const send = (type, body) => {
      res.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' });
      res.end(body);
    };
    requests.push(path);
    if (path === '/favicon.ico') return send('image/png', png);
    // --dump-dom takes its snapshot at load. Hold one image open while the
    // asynchronous frame checks run, without speeding up the page's timers.
    if (published && path === '/hold') { release = () => send('image/png', png); return; }
    if (published && path === '/finished') { release(); return send('text/plain', 'ok'); }
    if (published && path === '/') {
      return send('text/html', `<!doctype html><meta charset="utf-8"><output></output>
        ${typeof WebSocket === 'undefined' ? '<img id="hold" src="/hold">' : ''}<script>
        (${host})('${site}', '${desk}', ${JSON.stringify(heads)}, '${id}');
        </script>`);
    }
    const name = published ? path.startsWith(prefix) && path.slice(prefix.length) : path.slice(1) || 'index.html';
    if (name === 'index.html') {
      const script = `<script>(${probe})(${published}, ${JSON.stringify(idle)}, '${heads.wip.sha}')</script>`;
      // The desk writes the address of a dev server it was started with into its page (DESK_ORIGINS).
      const sites = published ? '' : `<meta name="art-desk-sites" content="${site}">`;
      return send('text/html', readFileSync('desk/index.html', 'utf8').replace('<head>', '<head>' + sites + script));
    }
    if (/^\w+\.(js|css)$/.test(name)) {
      let file = readFileSync('desk/' + name, 'utf8');
      // Only this in-memory copy knows the random host port and fake raw origin.
      if (name === 'source.js') file = file.replace('https://raw.githubusercontent.com/shane1595042264/mayorly-assets', desk + '/raw');
      return send(name.endsWith('.js') ? 'text/javascript' : 'text/css', file);
    }
    if (!published && path.startsWith('/raw/')) {
      if (path.endsWith('/desk.json') && req.headers.origin !== 'null') errors.push('expected opaque origin');
      for (const [branch, data] of [['main', main], ['wip', wip]]) {
        if (path === '/raw/' + heads[branch].sha + '/desk.json') return send('application/json', JSON.stringify(data));
      }
      if (/^\/raw\/[ab]{40}\/art\/[\w.-]+@1x\.png$/.test(path)) return send('image/png', png);
    }
    if (!published && path === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.write('data: ' + JSON.stringify(local) + '\n\n');
    }
    if (!published && /^\/(art|sketch)\/[\w.-]+\.png$/.test(path)) return send('image/png', png);
    if (!published && path === '/codex/stand-in.webp' && req.headers['sec-fetch-site'] === 'same-origin') return send('image/png', standIn);
    if (!published && path.startsWith('/api/start/') && req.method === 'POST' && req.headers['x-art-desk'] === '1') {
      if (path.endsWith(moving) && presses++ < 2) return send('application/json', JSON.stringify({ error: 'old tab', first: true }));
      return send('application/json', JSON.stringify({ opened: true, frames: 4, one: path.endsWith(id) || path.endsWith(moving) }));
    }
    if (!published && path.startsWith('/version/' + twice + '/') && /\/(file|frames)\.png$/.test(path)) return send('image/png', png);
    if (!published && path === '/api/update' && req.method === 'POST' && req.headers['x-art-desk'] === '1') return send('application/json', '{"updating":true}');
    if (!published && path === '/api/times/' + late && req.method === 'POST' && req.headers['x-art-desk'] === '1') return send('application/json', '{"times":true}');
    if (!published && path === '/api/keep/' + twice + '/frames/1000.5-2000' && req.method === 'POST' && req.headers['x-art-desk'] === '1') return send('application/json', '{"kept":"frames"}');
    errors.push('unexpected request ' + path);
    res.writeHead(404).end();
  }
  return {
    site,
    verify() {
      assert.deepEqual(errors, []);
      for (const head of [heads.main, heads.wip]) {
        assert.equal(requests.filter(p => p === '/raw/' + head.sha + '/desk.json').length, 1, 'one read per sha');
      }
      const firstLocal = requests.indexOf('/events');
      assert.ok(firstLocal > 0);
      assert.ok(!requests.slice(0, firstLocal).some(p => p.includes('codex/')), 'GitHub requested Codex');
      assert.ok(requests.includes('/codex/stand-in.webp'), 'desk did not load its example');
      assert.deepEqual(requests.filter(p => p.startsWith('/api/')), ['/api/start/' + id, '/api/update', '/api/start/icon.coin.spin',
        ...Array(3).fill('/api/start/' + moving), '/api/times/' + late, ...Array(2).fill('/api/keep/' + twice + '/frames/1000.5-2000')]);
    },
    close() {
      for (const server of [website, computer]) { server.close(); server.closeAllConnections(); }
    },
  };
}

async function devtools(profile, url, child) {
  let port;
  while (!port && child.exitCode == null && !child.signalCode) {
    await sleep(25);
    try { port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* starting */ }
  }
  if (!port) throw Error('Chrome stopped before opening DevTools');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  const calls = new Map(), errors = [];
  let serial = 0;
  function call(method, params) {
    const id = ++serial;
    return new Promise(resolve => {
      calls.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  ws.onmessage = e => {
    const { id, method, params, result, error } = JSON.parse(e.data);
    if (id) { calls.get(id)(result); calls.delete(id); }
    if (error || method === 'Runtime.exceptionThrown' ||
        (method === 'Runtime.consoleAPICalled' && params.type === 'error') ||
        (method === 'Log.entryAdded' && params.entry.level === 'error')) errors.push(error ?? params);
  };
  await once(ws, 'open');
  try {
    await call('Runtime.enable');
    await call('Log.enable');
    await call('Page.navigate', { url });
    while (true) {
      await sleep(50);
      assert.deepEqual(errors, [], 'Chrome errors: ' + JSON.stringify(errors));
      const response = await call('Runtime.evaluate', { expression: "document.querySelector('output')?.textContent" });
      if (response?.result.value) return response.result.value;
    }
  } finally { ws.close(); }
}

async function browser(chrome) {
  const server = await serve();
  // A short path: Chrome keeps a socket in its profile, whose name may not be long.
  const scratch = mkdtempSync(join(tmpdir(), 'desk-page-'));
  const profile = join(scratch, 'profile');
  const cdp = typeof WebSocket !== 'undefined';
  const child = spawn(chrome, [
    '--headless=new', '--user-data-dir=' + profile, '--window-size=1460,1650',
    '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--use-mock-keychain', '--password-store=basic', '--disable-dev-shm-usage', '--disable-extensions',
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ...(cdp ? ['--remote-debugging-port=0', 'about:blank'] : ['--dump-dom', server.site]),
  ], { env: { ...process.env, HOME: scratch, TMPDIR: scratch, XDG_CONFIG_HOME: scratch, XDG_CACHE_HOME: scratch } });
  let out = '', err = '';
  child.stdout.on('data', bytes => { out += bytes; });
  child.stderr.on('data', bytes => { err += bytes; });
  const closed = once(child, 'close');
  const timer = setTimeout(() => child.kill('SIGKILL'), 15000);
  try {
    const result = await Promise.race([
      ...(cdp ? [devtools(profile, server.site, child)] : []),
      closed.then(() => out.match(/<output>(.*?)<\/output>/s)?.[1] || 'Chrome stopped: ' + err.slice(-800)),
    ]);
    assert.equal(result, 'PASS');
    server.verify();
    console.log('ok    Chrome, sandboxed GitHub and cross-origin desk at 1360, 900 and 390 px');
  } finally {
    child.kill();
    await closed;
    clearTimeout(timer);
    server.close();
    rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
  }
}

const chrome = chromePath();
if (chrome) await browser(chrome);
else if (process.env.CI !== undefined) throw Error('Chrome or Chromium is required in CI');
else console.log('skip  Chrome or Chromium not found');
