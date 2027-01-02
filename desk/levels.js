import { LEVELS } from './expressions.js';

const finished = s => s.phase === 'passing' || s.phase === 'done';
const current = s => ['blank', 'drawing', 'passing'].includes(s.phase);
export const tally = slots => `<span><b>${slots.filter(finished).length}</b>of ${slots.length} drawn</span>`;
export const firstSlot = slots => slots.find(current) ?? slots.find(s => !finished(s)) ?? slots[0];

export function renderLevels(list, slots, working, row) {
  const now = slots.filter(current).sort((a, b) => (b.id === working) - (a.id === working) || b.modified - a.modified);
  const rows = group => group.map(s => row(s, s.order)).join('');
  const active = now.length ? `<section class="group"><h2>Drawing now <span>${now.length}</span></h2><div class="rows">${rows(now)}</div></section>` : '';
  // Keep the artist's folds across live saves. When a level is finished, open the next one too.
  const open = new Map([...list.querySelectorAll('.level')].map(d => [d.dataset.key, d.open]));
  const first = slots.find(s => !finished(s))?.level;
  const levels = LEVELS.map(({ key, title, brings }) => {
    const group = slots.filter(s => s.level === key);
    const done = group.filter(finished).length;
    const ready = done === group.length;
    const show = open.get(key) || (first === key && list.dataset.first !== key);
    const left = group.filter(s => !current(s));
    return `<details class="group level" data-key="${key}" ${show ? 'open' : ''}>
      <summary><h2>${title} <span class="${ready ? 'complete' : ''}">${done} of ${group.length} ${ready ? 'done' : 'drawn'}</span></h2>
      <p>${brings}</p></summary>
      <div class="rows">${left.length ? rows(left) : '<span class="dim">All in Drawing now.</span>'}</div>
    </details>`;
  }).join('');
  list.dataset.first = first ?? '';
  list.innerHTML = active + levels;
}

export function layerHelp(s, save, esc, times = '') {
  const extra = s.extra?.length ? `<p class="note bad">${s.extra.join(', ')} left out of the PNG. This slot takes ${s.frames} ${s.frames === 1 ? 'frame' : 'frames'}.</p>` : '';
  const error = s.error ? `<p class="note bad">${esc(s.error)}</p>` : '';
  return `<div class="d-section"><h3>In Aseprite</h3>
    <p>Save <code>work/${s.id}/${s.id}.aseprite</code> with <kbd>${save}</kbd>.
    The desk takes your visible layers and leaves out the locked guides.${s.frames > 1 ? ' Use F3 for onion skin and Enter to play.' : ''}</p>${times}${extra}${error}</div>`;
}
