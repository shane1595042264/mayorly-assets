// The art desk's page: renders what scripts/desk.mjs pushes over /events, every time a file changes.
import { createStage } from '/alive.js';
import { example, lettersExample, turnExamples } from '/examples.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window: forget it */ } },
};

let state = null;
let sel = store.get('desk.sel');
let showBays = store.get('desk.bays') !== '0';
let doneOpen = store.get('desk.doneOpen') === '1';
const seenSave = new Map();
let words = store.get('desk.words') ?? 'Switched to Dishes, 25:00';
const SAVE = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd+S' : 'Ctrl+S';

const PHASE = {
  todo: ['to draw', 'todo'],
  blank: ['ready to draw', 'blank'],
  drawing: ['not passing yet', 'bad'],
  passing: ['passes', 'passing'],
  done: ['done', 'done'],
};

/** The slots in the order the page lists them, in their groups. */
function groups(slots) {
  const by = (f) => slots.filter(f);
  const now = by((s) => s.phase === 'blank' || s.phase === 'drawing' || s.phase === 'passing')
    .sort((a, b) => (b.id === state.working) - (a.id === state.working) || b.mtime - a.mtime);
  const rank = (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || (a.order ?? 999) - (b.order ?? 999) || a.id.localeCompare(b.id);
  const next = by((s) => s.phase === 'todo' && s.blocks === 'today').sort(rank);
  const pet = next.filter((s) => s.id.startsWith('pet.')), font = next.filter((s) => s.id.startsWith('font.'));
  const later = by((s) => s.phase === 'todo' && s.blocks !== 'today').sort(rank);
  const done = by((s) => s.phase === 'done').sort((a, b) => a.id.localeCompare(b.id));
  return [
    { key: 'now', title: 'Drawing now', rows: now, numbered: false },
    { key: 'pet', title: 'Your tomato, moving', rows: pet, numbered: true },
    { key: 'font', title: 'Your font', rows: font, numbered: true },
    { key: 'next', title: 'Icons and the rest', rows: next.filter((s) => !pet.includes(s) && !font.includes(s)), numbered: true },
    { key: 'later', title: 'Later', rows: later, numbered: false },
    { key: 'done', title: 'Done', rows: done, numbered: false, fold: true },
  ].filter((g) => g.rows.length);
}

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A drawing (or its sketch) at a whole scale that fits `box`, over a checkerboard: one frame of a
 * strip (`frame`), or with `play` the strip looping as long on each frame as the app stays (`tick`).
 */
function pic(src, s, box, { max = 16, bays = false, frame = 0, play = false } = {}) {
  const fh = s.strip ? s.h / s.frames : s.h;
  const k = Math.max(1, Math.min(max, Math.floor(Math.min(box / s.w, box / fh))));
  const w = s.w * k, h = fh * k;
  const loop = play && s.framed && s.frames > 1 && !still;
  const ms = loop ? s.framed.ms ?? Array(s.frames).fill(1000 / s.framed.fps) : null;
  const img = src ? `<div class="px"${loop ? ` data-ms="${ms.join()}" data-step="${fh * k}"` : ''} style="width:${w}px;height:${h}px;background-image:url('${src}');background-size:${w}px ${s.h * k}px;background-position:0 ${-frame * h}px"></div>` : '';
  const overlay = bays && s.bays ? s.bays.rects.map(([x, y, bw, bh]) => `<i class="bay" style="left:${x * k}px;top:${y * k}px;width:${bw * k}px;height:${bh * k}px"></i>`).join('') : '';
  return { html: `<div class="frame checker" style="width:${w}px;height:${h}px">${img}${overlay}</div>`, k };
}

/** Turn every strip on the page to the frame it is on now: one clock for all of them, so a row and its picture move together. */
function tick() {
  const t = performance.now();
  for (const el of document.querySelectorAll('.px[data-ms]')) {
    const ms = (el.ms ??= el.dataset.ms.split(',').map(Number));
    let at = t % ms.reduce((a, b) => a + b, 0), f = 0;
    while (at >= ms[f]) at -= ms[f++];
    if (el.f !== f) { el.f = f; el.style.backgroundPositionY = `${-f * el.dataset.step}px`; }
  }
  turnExamples(t);
  stage.draw();
}

/** Every frame of a strip on its own, numbered as its file is, with what it is for: the example of it, and yours under it once there is one. */
function framesHtml(src, s, ex) {
  const { poses, ms } = s.framed;
  const face = ex?.face ? `<figure>${ex.face(104)}<figcaption>facing like this</figcaption></figure>` : '';
  return `<div class="frames">${Array.from({ length: s.frames }, (_, f) => `
    <figure>${ex?.one ? ex.one(f, 104) : ''}${src ? pic(src, s, 100, { frame: f }).html : ex?.one ? '' : `<div class="frame checker empty">${f + 1}</div>`}
      <figcaption><b>${f + 1}</b>${poses?.[f] ? ` ${esc(poses[f])}` : ''}${ms ? `<span>${s.framed.turns ? '' : `${ms[f]} ms`}</span>` : ''}</figcaption></figure>`).join('')}${face}</div>`;
}

/** The example of a slot, playing, and what it is. */
function exampleHtml(ex, box) {
  if (!ex) return '';
  return `<div class="pane"><div class="pane-label"><span>${esc(ex.title)}</span></div>
    <div class="pane-box">${ex.missing ? '<span class="dim">Install the ChatGPT app on this computer to see it here.</span>' : ex.all(box)}</div>
    <span class="saved">${esc(ex.say)}</span></div>`;
}

/** The words in the box, in the letters there are; one not drawn yet is dim, in the page's own type. */
function linesHtml() {
  const have = new Set(state.font.have + ' ');
  const line = [...words].map((c) => (have.has(c) ? esc(c) : `<i>${esc(c)}</i>`)).join('');
  return `<p class="yours big">${line}</p><p class="yours">${line}</p>`;
}
/** What the founder's font looks like so far: any words, at the two sizes the app uses it most. */
function wordsHtml() {
  const left = state.font.missing;
  return `<div class="d-section specimen"><h3>Your font so far</h3>
    <input id="words" value="${esc(words)}" aria-label="Words to see in your font" spellcheck="false">
    <div id="lines">${linesHtml()}</div>
    <p>${left ? `The app wears it once every letter it needs is drawn: ${state.font.needed - left.length} of ${state.font.needed} so far. Letters still to draw show dim, in the page's own type.` : 'Every letter the app needs is here: it wears your font now.'}</p></div>`;
}
let fontAt = null;
/** The font file as it is now, under the name the specimen asks for; a save changes it on the page at once. */
async function loadFont() {
  if (fontAt === state.font.at) return;
  fontAt = state.font.at;
  try {
    const face = await new FontFace('Yours', `url(/font.ttf?v=${fontAt})`).load();
    for (const f of [...document.fonts]) if (f.family === 'Yours') document.fonts.delete(f);
    document.fonts.add(face);
  } catch { /* nothing drawn yet: the specimen is all dim */ }
}

const artUrl = (s) => (s.mtime ? `/art/${s.id}.png?v=${s.mtime}` : null);

function primary(s) {
  if (s.phase === 'todo') return { verb: 'start', label: 'Start working', cls: 'go' };
  if (s.phase === 'passing') return { verb: 'done', label: 'Mark done', cls: 'ok' };
  return { verb: 'start', label: 'Open in Aseprite', cls: s.phase === 'done' ? 'ghost' : 'go' };
}

function rowHtml(s, n) {
  const [label, cls] = PHASE[s.phase];
  const face = { 'font.upper': 'AB', 'font.lower': 'ab', 'font.digits': '25', 'font.marks': '&!' }[s.id];
  const ex = s.phase === 'todo' ? example(s, state, still) : null;
  const thumb = ex?.all ? `<div class="thumb-ex">${ex.all(66)}</div>` : face && s.mtime && s.phase !== 'blank' ? `<span class="yours-thumb">${face}</span>` : s.letters ? `<span class="none">${s.letters.total}<br>letters</span>` : s.mtime && (s.phase !== 'blank' || s.base) ? pic(artUrl(s), s, 64, { play: true }).html : s.sketch ? pic(`/sketch/${s.id}.png`, s, 64).html : `<span class="none">${s.w}x${s.h}</span>`;
  const p = primary(s);
  // A sheet with letters still to draw has nothing wrong with it.
  const going = s.letters && s.phase === 'drawing';
  const bad = going ? `${s.letters.drawn} of ${s.letters.total} letters` : s.phase === 'drawing' && s.checks ? `${s.checks.blocking.length} to fix` : label;
  return `
    <div class="row ${s.id === sel ? 'sel' : ''}" data-id="${esc(s.id)}" role="button" tabindex="-1">
      <div class="thumb">${thumb}</div>
      <div class="row-main">
        <div class="row-id">${n ? `<span class="n">${n}</span>` : ''}${esc(s.id)}</div>
        <div class="row-use">${esc(s.use)}</div>
        <div class="row-meta">
          ${s.id === state.working ? '<span class="chip working">on your desk</span>' : ''}
          <span class="chip ${going ? 'blank' : cls}">${esc(bad)}</span>
          <span class="chip">${esc(s.class)} ${s.w}x${s.h}${s.frames > 1 ? `, ${s.frames} frames` : ''}</span>
          ${s.framed ? '<span class="chip">frame by frame</span>' : ''}
          ${s.inApp === false ? '<span class="chip">not in the app yet</span>' : s.inApp ? '<span class="chip done">in the app</span>' : ''}
        </div>
      </div>
      <button class="btn ${p.cls}" data-act="${p.verb}" data-id="${esc(s.id)}">${p.label}</button>
    </div>`;
}

function renderList() {
  const gs = groups(state.slots);
  $('list').innerHTML = gs.map((g) => {
    const rows = g.rows.map((s, i) => rowHtml(s, g.numbered ? i + 1 : 0)).join('');
    const head = `<h2>${g.title} <span>${g.rows.length}</span></h2>`;
    return g.fold
      ? `<details class="group" data-key="${g.key}" ${doneOpen ? 'open' : ''}><summary>${head}</summary><div class="rows">${rows}</div></details>`
      : `<section class="group" data-key="${g.key}">${head}<div class="rows">${rows}</div></section>`;
  }).join('');
  const fold = $('list').querySelector('details.group');
  fold?.addEventListener('toggle', () => { doneOpen = fold.open; store.set('desk.doneOpen', doneOpen ? '1' : '0'); });
}

function savedLine(s) {
  if (!s.mtime) return '<span class="saved">no canvas yet</span>';
  const at = new Date(s.saved ?? s.mtime).toTimeString().slice(0, 8);
  if (s.phase === 'blank') return `<span class="saved">${s.base ? `${esc(s.base)} placed` : s.letters ? 'ruled' : 'blank'}, made ${at}</span>`;
  const ok = s.checks?.ok;
  if (s.letters && !ok) return `<span class="saved">saved ${at}, ${s.letters.drawn} of ${s.letters.total} letters</span>`;
  return `<span class="saved ${ok ? 'ok' : 'bad'}">saved ${at}, ${ok ? 'passes' : `${s.checks?.blocking.length ?? 0} to fix`}</span>`;
}

function checksHtml(s) {
  if (s.phase === 'todo') return `<p>Nothing drawn yet. Start working makes the canvas, the right size with the palette built in${s.base ? `, with ${esc(s.base)} already placed to draw from` : ''}, and opens it beside its sketch.</p>`;
  if (s.phase === 'blank') return s.base
    ? `<p>${esc(s.base)} is placed, nothing drawn on it yet. Draw over it; every save is checked here as soon as it lands.</p>`
    : s.letters ? '<p>A ruled sheet, waiting for its first letter. Every save shows here, and in the words above, as soon as it lands.</p>' : '<p>An empty canvas, waiting for you. Every save is checked here as soon as it lands.</p>';
  const c = s.checks;
  const li = (x, cls) => `<li class="${cls}"><b>${esc(x.label)}</b><span class="v">${esc(x.value)}</span>${x.fix ? `<span class="fix">${esc(x.fix)}</span>` : ''}</li>`;
  const used = c.used != null ? `${c.used} of ${s.colors} colours` : '';
  const good = c.ok ? `<li class="good"><b>Passes every check</b><span class="v">${used}</span></li>` : '';
  return `<ul class="checks">${c.blocking.map((x) => li(x, 'bad')).join('')}${good}${c.warnings.map((x) => li(x, 'warn')).join('')}</ul>`;
}

/** The letters of a sheet, the drawn ones lit. */
function sheetHtml(s) {
  const left = new Set(s.letters.missing);
  return `<div class="d-section"><h3>Letters, ${s.letters.drawn} of ${s.letters.total}</h3>
    <p class="letters">${[...s.letters.chars].map((c) => `<span class="${left.has(c) ? '' : 'on'}">${esc(c)}</span>`).join('')}</p>
    <p>Each cell has its letter's name in small over it. Draw in the 8x12 under that, in any dark colour: the page it is ruled on is paper and never counts as ink. Letters stand on the bottom of the white band. A small letter is as tall as the white; a capital takes the pale band over it too; tails hang in the pale band under it. A letter is as wide as you draw it, with one pixel after it.</p></div>`;
}

function renderDetail() {
  const s = state.slots.find((x) => x.id === sel);
  if (!s) { $('detail').innerHTML = '<p class="dim">Pick a slot.</p>'; return; }
  const [label, cls] = PHASE[s.phase];
  const p = primary(s);
  const box = s.letters ? 236 : s.framed ? 200 : 220;
  const drawn = s.mtime ? pic(artUrl(s), s, box, { bays: showBays, play: true }) : null;
  const sketch = s.sketch ? pic(`/sketch/${s.id}.png`, s, box, { bays: showBays }) : null;
  const k = drawn?.k ?? sketch?.k;
  const looping = drawn && s.framed && !still;
  const ex = example(s, state, still);
  const framesPane = s.framed
    ? `<div class="pane wide"><div class="pane-label"><span>${s.framed.turns ? 'Each way' : 'Each frame'}${ex?.one ? drawn ? ': the example over yours' : ': what to draw' : ''}</span></div><div class="pane-box">${framesHtml(drawn && artUrl(s), s, ex)}</div></div>`
    : '';
  const fh = s.h / s.frames;
  const extra = s.framed?.extra.length
    ? `<p class="note bad">${s.framed.extra.map(esc).join(', ')} ${s.framed.extra.length === 1 ? 'is' : 'are'} beyond this slot's ${s.frames} frames and left out of the strip. Delete the extra frame in Aseprite's timeline, then save.</p>`
    : '';
  const framed = s.framed
    ? `<div class="d-section"><h3>Drawn one frame at a time</h3>
        <p>${s.phase === 'todo' ? 'Start working' : 'Open in Aseprite'} opens <code>${esc(s.framed.dir)}/frame-1.png</code>, one ${s.w}x${fh} frame with its middle at the canvas's middle. Aseprite asks to load the ${s.frames} numbered frames as an animation: <b>Agree</b>, and they sit on one timeline. <kbd>F3</kbd> shows the other frames faintly while you draw, <kbd>Enter</kbd> plays the loop. Save with <kbd>${SAVE}</kbd> and Agree to write the ${s.frames} files: the desk stacks them into <code>art/${esc(s.id)}@1x.png</code> at once, top to bottom, and checks it here.</p>${extra}</div>`
    : '';
  const actions = [
    `<button class="btn ${p.cls}" data-act="${p.verb}" data-id="${esc(s.id)}">${p.label} <kbd>${p.verb === 'done' ? 'D' : 'Enter'}</kbd></button>`,
    p.verb === 'done' ? `<button class="btn ghost" data-act="start" data-id="${esc(s.id)}">Open in Aseprite</button>` : '',
    s.phase === 'done' ? `<button class="btn ghost" data-act="reopen" data-id="${esc(s.id)}">Reopen</button>` : '',
  ].join('');
  const bays = s.bays
    ? `<div class="d-section"><h3>What the app draws on it</h3><p>${esc(s.bays.holds)}, in ${s.bays.rects.length === 1 ? 'one area' : `${s.bays.rects.length} areas`}: ${s.bays.rects.map(([x, y, w, h]) => `${w}x${h} at (${x},${y})`).join(', ')}. Keep ${s.bays.rects.length === 1 ? 'it' : 'each'} flat: fully opaque, at most 3 colours.</p></div>`
    : '';
  $('detail').innerHTML = `
    <div class="d-head">
      <div>
        <h2>${esc(s.id)}</h2>
        <div class="chips">
          <span class="chip ${s.letters && s.phase === 'drawing' ? 'blank' : cls}">${esc(s.letters && s.phase === 'drawing' ? `${s.letters.drawn} of ${s.letters.total} letters` : label)}</span>
          <span class="chip">${esc(s.class)} ${s.w}x${s.h}${s.frames > 1 ? `, ${s.frames} frames` : ''}</span>
          <span class="chip">up to ${s.colors} colours</span>
          ${s.inApp === false ? '<span class="chip">not in the app yet</span>' : s.inApp ? '<span class="chip done">in the app</span>' : ''}
        </div>
      </div>
      <div class="d-actions">${actions}</div>
    </div>
    <div class="stage ${sketch || framesPane || ex || s.id.startsWith('font.') ? '' : 'one'}">
      <div class="pane">
        <div class="pane-label"><span>Your drawing${k ? `, ${k}x` : ''}${looping ? (s.framed.turns ? ', turning round' : ', at the app\'s own speed') : ''}</span></div>
        <div class="pane-box">${drawn ? drawn.html : '<span class="dim">No canvas yet</span>'}</div>
        ${savedLine(s)}
      </div>
      ${exampleHtml(ex, box)}
      ${lettersExample(s)}
      ${framesPane}
      ${ex?.others ? `<div class="pane wide"><div class="pane-label"><span>The other pets doing the same, every frame of theirs</span></div><div class="pane-box others">${ex.others}</div></div>` : ''}
      ${sketch ? `<div class="pane"><div class="pane-label"><span>The layout sketch</span>${s.bays ? `<label class="toggle" title="Outline the areas the app draws on"><input type="checkbox" id="bays" ${showBays ? 'checked' : ''}> areas</label>` : ''}</div><div class="pane-box">${sketch.html}</div></div>` : ''}
    </div>
    ${framed}
    ${s.letters ? sheetHtml(s) : ''}
    ${s.id.startsWith('font.') ? wordsHtml() : ''}
    <div class="d-section"><h3>Where it shows</h3><p>${esc(s.use)}</p></div>
    ${s.base ? `<div class="d-section"><h3>Starts from</h3><p>${esc(s.base)}, your drawing, placed on every new canvas where it sits in this one, so you draw over it.</p></div>` : ''}
    <div class="d-section"><h3>The brief</h3><p>${esc(s.brief)}</p></div>
    ${s.sketchNote ? `<div class="d-section"><h3>About the sketch</h3><p>${esc(s.sketchNote)}</p></div>` : ''}
    ${bays}
    <div class="d-section"><h3>Checks</h3>${checksHtml(s)}</div>`;
  $('bays')?.addEventListener('change', (e) => { showBays = e.target.checked; store.set('desk.bays', showBays ? '1' : '0'); renderDetail(); });
}

function renderTop() {
  const n = (f) => state.slots.filter(f).length;
  const today = n((s) => s.phase !== 'done' && s.blocks === 'today');
  const later = n((s) => s.phase !== 'done' && s.blocks !== 'today');
  const done = n((s) => s.phase === 'done');
  $('tally').innerHTML = `<span class="today"><b>${today}</b>to draw today</span><span><b>${later}</b>later</span><span><b>${done}</b>done</span>`;
  $('aseprite').textContent = state.aseprite ? 'Aseprite found' : 'Aseprite not found';
  $('aseprite').classList.toggle('off', !state.aseprite);
  $('app').textContent = state.app ? 'Copying into the app' : 'Not copying into the app';
  $('app').classList.toggle('off', !state.app);
  const sy = state.sync;
  const label = !sy || sy.state === 'off' ? `Not syncing${sy?.message ? `: ${sy.message}` : ''}`
    : sy.state === 'busy' ? `Syncing: ${sy.message}`
    : sy.state === 'error' ? `Not synced: ${sy.message}`
    : `Synced ${sy.at ? new Date(sy.at).toTimeString().slice(0, 5) : ''}${sy.wip?.length ? `, ${sy.wip.length} in progress` : ''}`;
  $('sync').textContent = label;
  $('sync').title = sy?.on ? 'Pull from GitHub and send everything now' : 'This desk is not syncing with GitHub';
  $('sync').classList.toggle('off', !sy || sy.state === 'off' || sy.state === 'error');
  $('sync').disabled = !sy?.on;
}

$('sync').addEventListener('click', async () => {
  toast('Syncing with GitHub');
  try {
    const res = await fetch('/api/sync', { method: 'POST', headers: { 'X-Art-Desk': '1' } });
    const body = await res.json();
    toast(res.ok && body.state !== 'error' ? 'In step with GitHub' : body.message ?? body.error ?? 'That did not work.', !(res.ok && body.state !== 'error'));
  } catch {
    toast('The desk is not answering.', true);
  }
});

function render() {
  stage.update(state.slots);
  void loadFont();
  if (!state.slots.some((s) => s.id === sel)) {
    const first = groups(state.slots)[0]?.rows[0];
    sel = state.working ?? first?.id ?? null;
  }
  renderTop();
  renderList();
  renderDetail();
  // A save that just landed: its row flashes.
  for (const s of state.slots) {
    if (s.saved && seenSave.has(s.id) && seenSave.get(s.id) !== s.saved) {
      document.querySelector(`.row[data-id="${CSS.escape(s.id)}"]`)?.classList.add('flash');
    }
    seenSave.set(s.id, s.saved);
  }
}

function pick(id, scroll = false) {
  sel = id;
  store.set('desk.sel', id);
  document.querySelectorAll('.row').forEach((r) => r.classList.toggle('sel', r.dataset.id === id));
  renderDetail();
  if (scroll) document.querySelector(`.row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
}

let toastTimer = 0;
function toast(text, bad = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('bad', bad);
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}

async function act(verb, id) {
  const say = { start: `Opening ${id} in Aseprite`, done: `Marking ${id} done`, reopen: `Putting ${id} back on the list` }[verb];
  toast(say);
  try {
    const res = await fetch(`/api/${verb}/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'X-Art-Desk': '1' } });
    const body = await res.json();
    if (!res.ok) return toast(body.error ?? 'That did not work.', true);
    if (verb === 'start' && body.frames) toast(`${id}: opening frame-1.png in Aseprite. Agree to load the ${body.frames} frames as an animation${body.split ? ' (the strip was newer, so the frames were made from it again)' : ''}`);
    else if (verb === 'start') toast(body.created ? `${id}: a fresh canvas, opening in Aseprite` : `${id}: opening in Aseprite`);
    if (verb === 'start' && !body.opened) toast('Aseprite was not found, so it opened with the default app. Set ASEPRITE to its path.', true);
    if (verb === 'done') toast(`${id} is done${body.issue ? `, issue #${body.issue} closed` : ''}`);
    if (verb === 'reopen') toast(`${id} is back on the list`);
  } catch {
    toast('The desk is not answering. Is npm run desk still running?', true);
  }
}

$('list').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (btn) { e.stopPropagation(); pick(btn.dataset.id); return void act(btn.dataset.act, btn.dataset.id); }
  const row = e.target.closest('.row');
  if (row) pick(row.dataset.id);
});
$('detail').addEventListener('input', (e) => {
  if (e.target.id !== 'words') return;
  words = e.target.value;
  store.set('desk.words', words);
  $('lines').innerHTML = linesHtml();
});
$('detail').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (btn) act(btn.dataset.act, btn.dataset.id);
});

document.addEventListener('keydown', (e) => {
  if (!state || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea')) return;
  const ids = [...document.querySelectorAll('.row')].filter((r) => r.offsetParent).map((r) => r.dataset.id);
  const i = ids.indexOf(sel);
  const s = state.slots.find((x) => x.id === sel);
  if (e.key === 'j' || e.key === 'ArrowDown') pick(ids[Math.min(ids.length - 1, i + 1)] ?? ids[0], true);
  else if (e.key === 'k' || e.key === 'ArrowUp') pick(ids[Math.max(0, i - 1)] ?? ids[0], true);
  else if (e.key === 'Enter' && s) act('start', s.id);
  else if (e.key === 'd' && s?.phase === 'passing') act('done', s.id);
  else return;
  e.preventDefault();
});

function connect() {
  const live = $('live');
  const es = new EventSource('/events');
  let gone = 0;
  es.onopen = () => { clearTimeout(gone); gone = 0; live.classList.add('on'); live.lastElementChild.textContent = 'live'; };
  es.onmessage = (m) => { state = JSON.parse(m.data); render(); };
  es.onerror = () => {
    live.classList.remove('on');
    if (gone) return;
    live.lastElementChild.textContent = 'reconnecting';
    // Still gone a few seconds on: the desk stopped (it does by itself ten minutes after its last page closed).
    gone = setTimeout(() => {
      live.lastElementChild.textContent = 'stopped';
      toast('The desk has stopped. Open it again from the Art desk shortcut, or npm run desk.', true);
    }, 5000);
  };
}
const stage = createStage($('alive'));
setInterval(tick, 40);
connect();
