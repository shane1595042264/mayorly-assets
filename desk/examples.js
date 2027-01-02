// An example of what a drawing should show, beside each slot (`like` in its file). The pet's come from
// the Codex pets inside the ChatGPT app on this computer (lib/codexpets.mjs), the
// icons' are the stock ones the app shows meanwhile, the letters' a few cells filled in here.
//
// A Codex sheet is 192x208 a cell, eight to a row. A frame is told as action/number, counted from 0,
// with a ~ after it for its mirror.

import { petUrl, stockUrl } from './source.js';

const W = 192, H = 208;
const ROW = { idle: [0, 6], 'running-right': [1, 8], 'running-left': [2, 8], waving: [3, 4], jumping: [4, 5], failed: [5, 8], waiting: [6, 6], running: [7, 6], review: [8, 6], gaze: [9, 16] };
/** How Codex itself times a whole action, for the other pets doing the same (ms a frame). */
const PACE = { idle: 700, 'running-right': 120, 'running-left': 120, waving: 170, waiting: 220, running: 160, review: 220, gaze: 260 };
const NAMES = { bsod: 'BSOD', codex: 'Codex', 'null-signal': 'Null Signal' };
const nameOf = (pet) => NAMES[pet] ?? pet[0].toUpperCase() + pet.slice(1);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Where a frame is on the sheet, in cells, and whether it is shown in a mirror. */
export function cell(ref) {
  const flip = ref.endsWith('~');
  const [action, n] = (flip ? ref.slice(0, -1) : ref).split('/');
  const i = Number(n);
  return { col: i % 8, row: ROW[action][0] + Math.floor(i / 8), flip };
}

/** One frame of a pet, or several turning (`ms` for each), in a box so many pixels high. */
function petHtml(pet, refs, box, ms = null) {
  const k = box / H, w = Math.round(W * k);
  const at = refs.map(cell).map((c) => `${-c.col * w} ${-c.row * box} ${c.flip ? -1 : 1}`);
  const [x, y, f] = at[0].split(' ');
  return `<div class="ex"${ms && refs.length > 1 ? ` data-ms="${ms.join()}" data-at="${at.join()}"` : ''} style="width:${w}px;height:${box}px;background-image:url('${petUrl(pet)}');background-size:${8 * w}px auto;background-position:${x}px ${y}px;transform:scaleX(${f})"></div>`;
}
/** Your own coin and the like, squeezed to so much of its width. */
const turnHtml = (art, wide, box, ms = null) =>
  `<div class="ex is-own"${ms ? ` data-ms="${ms.join()}" data-wide="${wide.join()}"` : ''} style="width:${box}px;height:${box}px;background-image:url('${art}');background-size:100% 100%;transform:scaleX(${wide[0]})"></div>`;

/** What there is to show for a slot on this computer: `one(f, box)` a frame, `all(box)` the whole of it, playing. Null without any. */
export function example(s, state, still) {
  const l = s.like;
  if (!l) return null;
  const ms = still ? null : s.framed?.ms ?? (s.framed ? Array(s.frames).fill(1000 / s.framed.fps) : null);
  if (l.emoji) {
    const symbol = String.fromCodePoint(...l.emoji.split(' ').map(c => parseInt(c, 16)));
    return { title: l.near ? 'The nearest example' : 'For example', say: l.say,
      all: box => `<span class="emoji" style="font-size:${box < 80 ? 38 : 78}px">${esc(symbol)}</span>` };
  }
  if (l.cells) return { title: 'Cell by cell', say: l.say, all: box => diagram(l.cells, box) };
  if (l.own) {
    const own = (state.appSlots ?? state.slots).find(o => o.id === l.own && o.art && (o.phase === 'done' || o.phase === 'passing'));
    if (!own) return null;
    return { title: 'From the app', say: l.say, all: box => {
      const k = Math.max(1, Math.floor(box / Math.max(own.w, own.h)));
      return `<img class="px" width="${own.w * k}" height="${own.h * k}" crossorigin="anonymous" src="${own.art}" alt="${esc(own.id)}">`;
    } };
  }
  if (l.icon) return state.stock ? { title: 'What the app shows now', say: l.say, all: (box) => `<img class="ex-icon" src="${stockUrl(l.icon)}" width="${box * 0.7}" height="${box * 0.7}" alt="">` } : null;
  if (l.turn) {
    const art = state.slots.find(o => o.id === l.turn)?.art;
    if (!art) return null;
    return { title: 'For example', say: l.say, one: (f, box) => turnHtml(art, [l.wide[f]], box * 0.8), all: box => turnHtml(art, l.wide, box * 0.7, ms) };
  }
  if (!l.pet) return null;
  if (state.petHint) return { missing: true, hint: state.petHint, title: 'For example' };
  if (!state.codex?.length) return { missing: true, title: "Codex's, for example", say: l.say };
  const pet = state.codex.includes(l.pet) ? l.pet : state.codex[0];
  if (s.section === 'avatar') return {
    title: `${nameOf(pet)}, a Codex pet`, say: l.say,
    one: f => petHtml(pet, [l.frames[f]], H),
    all: () => petHtml(pet, l.frames, H, ms),
  };
  return {
    title: l.near ? `The nearest: ${nameOf(pet)}, a Codex pet` : `${nameOf(pet)}, one of Codex's pets`,
    say: l.say,
    face: l.face ? (box) => petHtml(pet, [l.face], box) : null,
    one: (f, box) => petHtml(pet, [l.frames[f]], box),
    all: (box) => petHtml(pet, l.frames, box, ms),
    others: l.action ? state.codex.filter((p) => p !== pet).map((p) => {
      const refs = Array.from({ length: ROW[l.action][1] }, (_, i) => `${l.action}/${i}`);
      return `<figure title="${esc(nameOf(p))}">${petHtml(p, refs, 52, still ? null : refs.map(() => PACE[l.action]))}<figcaption>${esc(nameOf(p))}</figcaption></figure>`;
    }).join('') : '',
  };
}

// These are the cells from the brief. They never become a layer or an image file.
function diagram(rows, box) {
  const size = Math.min(14, Math.floor(box / Math.max(rows.length, rows[0].length)));
  const ink = { '#': '#2e222f', '-': '#45293f', w: '#fff', t: '#ed8099', r: '#f68181', b: '#8ff8e2', y: '#f9c22b' };
  return `<span class="cells" style="grid-template-columns:repeat(${rows[0].length}, ${size}px);grid-auto-rows:${size}px">${[...rows.join('')].map(c => `<i style="background:${ink[c] ?? 'transparent'}"></i>`).join('')}</span>`;
}

/** Turns every example that plays to the frame it is on. */
export function turnExamples(t) {
  for (const el of document.querySelectorAll('.ex[data-ms]')) {
    const ms = (el.ms ??= el.dataset.ms.split(',').map(Number));
    let at = t % ms.reduce((a, b) => a + b, 0), f = 0;
    while (at >= ms[f]) at -= ms[f++];
    if (el.f === f) continue;
    el.f = f;
    if (el.dataset.wide) { el.style.transform = `scaleX(${(el.wide ??= el.dataset.wide.split(','))[f]})`; continue; }
    const [x, y, flip] = (el.at ??= el.dataset.at.split(',').map((p) => p.split(' ')))[f];
    el.style.backgroundPosition = `${x}px ${y}px`;
    el.style.transform = `scaleX(${flip})`;
  }
}

// ---------------------------------------------------------------- letters

/** A few cells filled in, to show where a letter stands and how big it is: rows from the top of the 8x12, # is ink. */
const LETTERS = {
  A: ['', '', ' ###', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  H: ['', '', '#   #', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  n: ['', '', '', '', '# ##', '##  #', '#   #', '#   #', '#   #'],
  h: ['', '', '#', '#', '# ##', '##  #', '#   #', '#   #', '#   #'],
  g: ['', '', '', '', ' ####', '#   #', '#   #', ' ####', '    #', '    #', ' ###'],
  ',': ['', '', '', '', '', '', '', ' #', ' #', '#'],
  '!': ['', '', '#', '#', '#', '#', '#', '', '#'],
  '(': ['', '', '  #', ' #', '#', '#', '#', ' #', '  #'],
};
const SHOWN = { 'font.upper': 'AH', 'font.lower': 'nhg', 'font.marks': ',!(', 'font.digits': '25:' };
/** The numerals have cells of their own, 6x8, light on nothing: drawn from the very corner. */
const DIGITS = {
  2: [' ###', '#   #', '    #', '   #', '  #', ' #', '#####'],
  5: ['#####', '#', '####', '    #', '    #', '#   #', ' ###'],
  ':': ['', '  #', '  #', '', '  #', '  #'],
};
const BANDS = ['#9babb2', '#9babb2', '#c7dcd0', '#c7dcd0', '#fff', '#fff', '#fff', '#fff', '#fff', '#c7dcd0', '#c7dcd0', '#9babb2'];

/** Those cells for a sheet, each with what its bands are for; nothing for any other slot. */
export function lettersExample(s) {
  const chars = SHOWN[s.id];
  if (!chars) return '';
  const K = s.id === 'font.digits' ? 9 : 12;
  const px = (rows, dx, ink) => rows.flatMap((row, y) => [...row].map((c, x) => (c === '#' ? `<rect x="${x + dx}" y="${y}" width="1" height="1" fill="${ink}"/>` : ''))).join('');
  const pic = (ch) => s.id === 'font.digits'
    ? `<svg width="${6 * K}" height="${8 * K}" viewBox="0 0 6 8" shape-rendering="crispEdges"><rect width="6" height="8" fill="#241d2b"/><rect width="5" height="7" fill="#3a3044"/>${px(DIGITS[ch], 0, '#fff')}</svg>`
    : `<svg width="${8 * K}" height="${12 * K}" viewBox="0 0 8 12" shape-rendering="crispEdges">${BANDS.map((c, y) => `<rect x="0" y="${y}" width="8" height="1" fill="${c}"/>`).join('')}${px(LETTERS[ch], 1, '#2e222f')}</svg>`;
  return `<div class="pane"><div class="pane-label"><span>Cells filled in, for example</span></div>
    <div class="pane-box"><div class="frames">${[...chars].map((ch) => `<figure>${pic(ch)}<figcaption>${esc(ch)}</figcaption></figure>`).join('')}</div></div>
    <span class="saved">${s.id === 'font.digits' ? 'The lighter part is the 5x7 to draw in; the edge right and below stays empty.' : 'Where a letter stands and how tall it is.'} The shapes are yours to make.</span></div>`;
}
