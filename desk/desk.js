// The same lists, stages and drawing panes for both sources.
import { action, connect, embedded, keep, picked, setTimes, store, versionUrl } from './source.js';
import { setup, mark, starting } from './setup.js';
import { createStage } from './alive.js';
import { example, lettersExample, turnExamples } from './examples.js';
import { esc, still, pic, framesHtml, exampleHtml, savedLine, checksHtml, sheetHtml, timesHtml } from './panes.js';
import { createStudio } from './studio.js';
import { firstSlot, layerHelp, renderLevels, tally } from './levels.js';

const $ = (id) => document.getElementById(id);
let data, state = null;
let avatar = location.hash === '#avatar' || (!location.hash && store.get('desk.place') === 'avatar');
const selection = () => avatar ? 'desk.avatar.sel' : 'desk.sel';
let sel = store.get(selection());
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
    .sort((a, b) => (b.id === state.working) - (a.id === state.working) || b.modified - a.modified);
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
  if (avatar) studio.draw();
  else stage.draw();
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
  if (!state.font?.have || fontAt === state.font.at) return;
  fontAt = state.font.at;
  try {
    const face = await new FontFace('Yours', `url(${state.font.url})`).load();
    for (const f of [...document.fonts]) if (f.family === 'Yours') document.fonts.delete(f);
    document.fonts.add(face);
  } catch { /* nothing drawn yet: the specimen is all dim */ }
}

function primary(s) {
  if (s.error || s.conflict) return { verb: 'start', label: 'Open in Aseprite', cls: 'ghost' };
  if (s.phase === 'todo') return { verb: 'start', label: 'Start working', cls: 'go' };
  if (s.phase === 'passing') return { verb: 'done', label: 'Mark done', cls: 'ok' };
  return { verb: 'start', label: 'Open in Aseprite', cls: s.phase === 'done' ? 'ghost' : 'go' };
}

// The avatar opens on a single canvas. App strips still show their full PNG size.
const dimensions = s => `${s.w}x${avatar ? s.h / s.frames : s.h}`;

function rowHtml(s, n) {
  const [label, cls] = PHASE[s.phase];
  const face = { 'font.upper': 'AB', 'font.lower': 'ab', 'font.digits': '25', 'font.marks': '&!' }[s.id];
  const ex = s.phase === 'todo' ? example(s, state, still) : null;
  const size = `<span class="none">${dimensions(s)}</span>`;
  const thumb = avatar && (ex?.one || (!ex && s.w > 72)) ? size
    : ex?.all ? `<div class="thumb-ex">${ex.all(66)}</div>`
    : face && state.font && s.art && s.phase !== 'blank' ? `<span class="yours-thumb">${face}</span>`
    : s.letters ? `<span class="none">${s.letters.total}<br>letters</span>`
    : s.art && (s.phase !== 'blank' || s.base) ? pic(s.art, s, 64, { play: true }).html
    : s.sketchUrl ? pic(s.sketchUrl, s, 64).html : size;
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
          <span class="chip ${s.error || s.conflict ? 'bad' : going ? 'blank' : cls}">${s.error ? 'check file' : s.conflict ? 'two versions' : esc(bad)}</span>
          <span class="chip">${esc(s.class)} ${dimensions(s)}${s.frames > 1 ? `, ${s.frames} frames` : ''}</span>
          ${s.framed ? '<span class="chip">frame by frame</span>' : ''}
          ${s.wip ? '<span class="chip drawing">in progress</span>' : ''}
          ${s.inApp === false ? '<span class="chip">not in the app yet</span>' : s.inApp ? '<span class="chip done">in the app</span>' : ''}
        </div>
      </div>
      <button class="btn ${p.cls}" data-act="${p.verb}" data-id="${esc(s.id)}">${p.label}</button>
    </div>`;
}

function renderList() {
  if (avatar) return renderLevels($('list'), state.slots, state.working, rowHtml);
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

/** Said once, before a drawing made as numbered frames gets its one file (the desk holds the first press back). */
let first = null;
const firstHtml = (s) => `
  <div class="ask" role="alertdialog" aria-label="Before the new file opens">
    <h3>This drawing moves into one file now</h3>
    <p>Did you draw in the old <code>frame-1</code> tab since you last saved it? Save it there first. Then close that tab, and draw in the new file from now on. Your old frames stay where they are.</p>
    <div class="ask-do"><button class="btn go" data-open="${esc(s.id)}">Saved and closed, open the new file</button>
    <button class="btn ghost" data-open="">Not yet</button></div>
  </div>`;

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The file and the old frames hold different drawings: both, playing, and one to pick. */
function conflictHtml(s, box) {
  const { frames, key } = s.conflict;
  const still = (src) => frames.slice(0, 4).map((n) => `<figure data-frame="${n}">${pic(src, s, 72, { frame: n - 1 }).html}<figcaption>${n}</figcaption></figure>`).join('');
  const side = (which, title, at) => `
    <div class="pane"><div class="pane-label"><span>${title}, saved ${clock(at)}</span></div>
      <div class="pane-box">${pic(versionUrl(s.id, which, key), s, box, { play: true }).html}</div>
      <div class="ask-frames">${still(versionUrl(s.id, which, key))}</div>
      <button class="btn go" data-keep="${which}">Keep this one</button></div>`;
  return `
  <div class="ask" role="group" aria-label="Two versions of this drawing">
    <h3>There are two versions of this drawing</h3>
    <p>The new file and the old frame tab were both saved, and ${frames.length === 1 ? `frame ${frames[0]} is` : `frames ${frames.slice(0, -1).join(', ')} and ${frames.at(-1)} are`} different. Pick the one to keep. Neither is thrown away, and Mark done waits until you have picked.</p>
    <div class="stage versions">${side('file', 'The new file', s.conflict.file)}${side('frames', 'The old frames', s.conflict.numbered)}</div>
    <p>After that, close both tabs in Aseprite and press Open in Aseprite. The file opens with the version you kept.</p>
  </div>`;
}

function renderDetail() {
  const s = state.slots.find((x) => x.id === sel);
  if (!s) { $('detail').innerHTML = '<p class="dim">Pick a slot.</p>'; return; }
  const [label, cls] = PHASE[s.phase];
  const p = primary(s);
  const box = avatar ? ($('detail').clientWidth >= 505 ? 192 : 128) : s.letters ? 236 : s.framed ? 200 : 220;
  const drawn = s.art ? pic(s.art, s, box, { bays: showBays, play: true }) : null;
  const sketch = s.sketchUrl ? pic(s.sketchUrl, s, box, { bays: showBays }) : null;
  const k = drawn?.k ?? sketch?.k;
  const looping = drawn && s.framed && !still;
  const ex = example(s, state, still);
  const framesPane = s.framed ? framesHtml(s, ex) : '';
  const beside = ex?.hint && framesPane ? null : ex;
  const fh = s.h / s.frames;
  const extra = s.framed?.extra?.length
    ? `<p class="note bad">${s.framed.extra.map(esc).join(', ')} ${s.framed.extra.length === 1 ? 'is' : 'are'} beyond this slot's ${s.frames} frames and left out of the strip. Delete the extra frame in Aseprite's timeline, then save.</p>`
    : '';
  const framed = avatar ? layerHelp(s, SAVE, esc, timesHtml(s)) : s.framed?.file
    ? `<div class="d-section"><h3>One file in Aseprite</h3>
        <p>${s.phase === 'todo' ? 'Start working' : 'Open in Aseprite'} opens <code>${esc(s.framed.file)}</code>.
        Every frame is on the timeline with its time set and a tag naming the pose.
        <kbd>F3</kbd> turns on onion skin and <kbd>Enter</kbd> plays the loop.
        Save with <kbd>${SAVE}</kbd>. The desk puts the frames into <code>art/${esc(s.id)}@1x.png</code> and checks it.</p>${timesHtml(s)}${extra}</div>`
    : s.framed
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
  // News from the desk draws this anew: a question keeps the keyboard.
  const held = document.activeElement?.closest?.('.ask button');
  const again = held && (held.dataset.keep ? `[data-keep="${held.dataset.keep}"]` : `[data-open="${held.dataset.open}"]`);
  $('detail').innerHTML = `
    <div class="d-head">
      <div>
        <h2>${esc(s.id)}</h2>
        <div class="chips">
          <span class="chip ${s.letters && s.phase === 'drawing' ? 'blank' : cls}">${esc(s.letters && s.phase === 'drawing' ? `${s.letters.drawn} of ${s.letters.total} letters` : label)}</span>
          ${s.conflict ? '<span class="chip bad">two versions</span>' : ''}
          <span class="chip">${esc(s.class)} ${dimensions(s)}${s.frames > 1 ? `, ${s.frames} frames` : ''}</span>
          <span class="chip">up to ${s.colors} colours</span>
          ${s.wip ? '<span class="chip drawing">in progress</span>' : ''}
          ${s.inApp === false ? '<span class="chip">not in the app yet</span>' : s.inApp ? '<span class="chip done">in the app</span>' : ''}
        </div>
      </div>
      <div class="d-actions">${actions}</div>
    </div>
    ${s.conflict ? conflictHtml(s, box) : first === s.id ? firstHtml(s) : ''}
    ${avatar ? `<div class="d-section"><h3>The brief</h3><p>${esc(s.brief)}</p></div>` : ''}
    <div class="stage ${avatar && (s.w > 128 || (s.like?.pet && box < 192)) ? 'one' : sketch || beside || s.id.startsWith('font.') ? '' : 'one'}">
      <div class="pane">
        <div class="pane-label"><span>Your drawing${k ? `, ${k}x` : ''}${looping && !avatar ? (s.framed.turns ? ', turning round' : ', at the app\'s own speed') : ''}</span></div>
        <div class="pane-box">${drawn ? drawn.html : avatar ? pic(null, s, box).html : '<span class="dim">No canvas yet</span>'}</div>
        ${savedLine(s)}
      </div>
      ${exampleHtml(beside, box)}
      ${lettersExample(s)}
      ${avatar ? '' : framesPane}
      ${ex?.others ? `<div class="pane wide"><div class="pane-label"><span>The other pets doing the same, every frame of theirs</span></div><div class="pane-box others">${ex.others}</div></div>` : ''}
      ${sketch ? `<div class="pane"><div class="pane-label"><span>The layout sketch</span>${s.bays ? `<label class="toggle" title="Outline the areas the app draws on"><input type="checkbox" id="bays" ${showBays ? 'checked' : ''}> areas</label>` : ''}</div><div class="pane-box">${sketch.html}</div></div>` : ''}
    </div>
    ${avatar ? studio.detail(s) + (framesPane ? `<div class="stage one ${s.like?.pet ? 'pets' : ''}">${framesPane}</div>` : '') : ''}
    ${framed}
    ${s.letters ? sheetHtml(s) : ''}
    ${state.font && s.id.startsWith('font.') ? wordsHtml() : ''}
    <div class="d-section"><h3>Where it shows</h3><p>${esc(s.use)}</p></div>
    ${s.base ? `<div class="d-section"><h3>Starts from</h3><p>${esc(s.base)}, your drawing, placed on every new canvas where it sits in this one, so you draw over it.</p></div>` : ''}
    ${avatar ? '' : `<div class="d-section"><h3>The brief</h3><p>${esc(s.brief)}</p></div>`}
    ${s.sketchNote ? `<div class="d-section"><h3>About the sketch</h3><p>${esc(s.sketchNote)}</p></div>` : ''}
    ${bays}
    <div class="d-section"><h3>Checks</h3>${checksHtml(s)}</div>`;
  if (again) $('detail').querySelector(`.ask ${again}`)?.focus({ preventScroll: true });
  $('bays')?.addEventListener('change', (e) => { showBays = e.target.checked; store.set('desk.bays', showBays ? '1' : '0'); renderDetail(); });
  if (avatar) studio.draw();
}

function renderTop() {
  const n = (f) => state.slots.filter(f).length;
  const today = n((s) => s.phase !== 'done' && s.blocks === 'today');
  const later = n((s) => s.phase !== 'done' && s.blocks !== 'today');
  const done = n((s) => s.phase === 'done');
  $('tally').innerHTML = avatar ? tally(state.slots) : `<span class="today"><b>${today}</b>to draw today</span><span><b>${later}</b>later</span><span><b>${done}</b>done</span>`;
  $('app').hidden = avatar && !embedded;
  for (const tab of document.querySelectorAll('[data-place]')) tab.setAttribute('aria-pressed', (tab.dataset.place === 'avatar') === avatar);
  if ($('local').hidden) return;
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
    const res = await action('sync');
    const body = await res.json();
    toast(res.ok && body.state !== 'error' ? 'In step with GitHub' : body.message ?? body.error ?? 'That did not work.', !(res.ok && body.state !== 'error'));
  } catch {
    toast('The desk is not answering.', true);
  }
});

function changePlace(next, id) {
  if (!data || avatar === next) return;
  avatar = next;
  const place = avatar ? 'avatar' : 'app';
  store.set('desk.place', place);
  if (!embedded) history.replaceState(null, '', avatar ? '#avatar' : '#app');
  sel = id ?? store.get(selection());
  $('list').replaceChildren();
  delete $('list').dataset.first;
  render(true);
  $('detail').scrollTop = 0;
  window.scrollTo(0, 0);
  if (!id && sel) picked(place, sel);
}
document.querySelectorAll('[data-place]').forEach(tab => tab.addEventListener('click', () => changePlace(tab.dataset.place === 'avatar')));
window.addEventListener('hashchange', () => changePlace(location.hash === '#avatar'));

function render(initial = false) {
  state = avatar ? { ...data, ...data.avatar, appSlots: data.slots } : data;
  document.body.classList.toggle('avatar', avatar);
  $('alive').hidden = avatar;
  $('studio').hidden = !avatar;
  if (avatar) studio.update(state);
  else stage.update(state.slots);
  void loadFont();
  if (!state.slots.some((s) => s.id === sel)) {
    const first = avatar ? firstSlot(state.slots) : groups(state.slots)[0]?.rows[0];
    sel = state.working ?? first?.id ?? null;
  }
  if (initial && avatar) studio.select(sel);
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
  if (!id) return;
  sel = id;
  store.set(selection(), id);
  picked(avatar ? 'avatar' : 'app', id);
  if (avatar) studio.select(id);
  document.querySelectorAll('.row').forEach((r) => r.classList.toggle('sel', r.dataset.id === id));
  renderDetail();
  $('detail').scrollTop = 0;
  // On a phone the list sits below the detail. Bring the picked drawing
  // back into view instead of leaving the user at a row far down the page.
  if (embedded && matchMedia('(max-width: 874px)').matches) {
    $('detail').scrollIntoView({ block: 'start' });
  } else if (scroll) {
    const row = document.querySelector(`.row[data-id="${CSS.escape(id)}"]`);
    const level = row?.closest('details');
    if (level) level.open = true;
    row?.scrollIntoView({ block: 'nearest' });
  }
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
  try {
    const request = action(verb, id);
    if (!request) return;
    toast(say);
    const res = await request;
    const body = await res.json();
    if (body.first && data) {
      first = id;
      if (sel !== id) pick(id);
      else renderDetail();
      $('toast').classList.remove('on');
      const ask = $('detail').querySelector('.ask');
      ask?.scrollIntoView({ block: 'nearest' });
      return ask?.querySelector('button').focus({ preventScroll: true });
    }
    first = null;
    if (!res.ok) return toast(body.error ?? 'That did not work.', true);
    if (verb === 'start' && body.one === true) toast(`Opening ${id} in Aseprite with every frame on one timeline. Save with ${SAVE}.`);
    else if (body.layered) toast(`Opening ${id}. Draw on “draw here” and save with ${SAVE}.`);
    else if (verb === 'start' && body.frames) toast(`${id}: opening frame-1.png in Aseprite. Agree to load the ${body.frames} frames as an animation${body.split ? ' (the strip was newer, so the frames were made from it again)' : ''}`);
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
/** Something the desk does to the file of a drawing, and what the artist does next. */
async function change(request, next) {
  try {
    const res = await request;
    const body = await res.json();
    toast(res.ok ? next : body.error, !res.ok);
  } catch {
    toast('The desk is not answering. Is npm run desk still running?', true);
  }
}

$('detail').addEventListener('click', (e) => {
  const link = e.target.closest('[data-jump]');
  if (link) return pick(link.dataset.jump, true);
  const open = e.target.closest('[data-open]');
  if (open) {
    first = null;
    renderDetail();
    return open.dataset.open ? void act('start', open.dataset.open) : undefined;
  }
  const which = e.target.closest('[data-keep]')?.dataset.keep;
  const s = state.slots.find((x) => x.id === sel);
  // As they were shown: saved again meanwhile, the desk shows both anew.
  if (which && s?.conflict) return void change(keep(s.id, which, s.conflict.key), 'Kept. Close both tabs in Aseprite, then press Open in Aseprite.');
  if (e.target.closest('[data-times]') && s) return void change(setTimes(s.id), 'The times are in the file. If it is open in Aseprite, close its tab and open it again from here.');
  const btn = e.target.closest('[data-act]');
  if (btn) act(btn.dataset.act, btn.dataset.id);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.id === 'say') return e.target.blur();
  if (!state || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea')) return;
  if (e.key === '1' || e.key === '2') return changePlace(e.key === '2');
  if (e.key === 'Enter' && e.target.closest?.('button, summary, a')) return;
  const ids = [...document.querySelectorAll('.row')].filter((r) => avatar || r.offsetParent).map((r) => r.dataset.id);
  const i = ids.indexOf(sel);
  const s = state.slots.find((x) => x.id === sel);
  if (e.key === 'j' || e.key === 'ArrowDown') pick(ids[Math.min(ids.length - 1, i + 1)] ?? ids[0], true);
  else if (e.key === 'k' || e.key === 'ArrowUp') pick(ids[Math.max(0, i - 1)] ?? ids[0], true);
  else if (e.key === 'Enter' && s) act('start', s.id);
  else if (e.key === 'd' && s?.phase === 'passing' && !s.error && !s.conflict) act('done', s.id);
  else return;
  if (e.target.closest?.('button, summary')) e.target.blur();
  e.preventDefault();
});

// The parent can restore a selection and replay an action before the first
// snapshot arrives. Resolve both against actual slots, including the other tab.
let pendingPick, pendingAct;
function select(place, id, verb) {
  if (!data) {
    if (verb) pendingAct = { id, verb };
    else pendingPick = { place, id };
    return;
  }
  const inAvatar = place ? place === 'avatar' : data.avatar.slots.some(s => s.id === id);
  const slot = (inAvatar ? data.avatar : data).slots.find(s => s.id === id);
  if (!slot || (verb === 'done' && (slot.phase !== 'passing' || slot.error || slot.conflict)) ||
      (verb === 'reopen' && slot.phase !== 'done')) return;
  changePlace(inAvatar, id);
  pick(id, true);
  if (verb) void act(verb, id);
}

function update(snapshot) {
  const initial = !data;
  data = snapshot;
  if (initial) store.set('desk.place', avatar ? 'avatar' : 'app');
  render(initial);
  if (pendingPick) select(pendingPick.place, pendingPick.id);
  if (pendingAct) select(null, pendingAct.id, pendingAct.verb);
  pendingPick = pendingAct = null;
}

function live(status) {
  $('local').hidden = false;
  $('live').classList.toggle('on', status === 'live');
  $('live').lastElementChild.textContent = status;
  if (status === 'stopped') toast('The desk has stopped. Open it again from the Art desk shortcut, or npm run desk.', true);
}

if (embedded) {
  document.body.classList.add('embedded');
  for (const a of document.links) { a.target = '_blank'; a.rel = 'noreferrer'; }
}
const stage = createStage($('alive'));
const studio = createStudio($('studio'), { pick, still, store });
setInterval(tick, 40);
connect({ update, live, setup: () => setup(toast), mark, starting, select });
