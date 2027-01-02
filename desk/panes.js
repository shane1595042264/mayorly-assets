// Drawing panes shared by both tabs. Keep frames at a whole scale, including in the list.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * A drawing (or its sketch) at a whole scale that fits `box`, over a checkerboard: one frame of a
 * strip (`frame`), or with `play` the strip looping as long on each frame as the app stays (`tick`).
 */
export function pic(src, s, box, { max = 16, bays = false, frame = 0, play = false } = {}) {
  const fh = s.strip ? s.h / s.frames : s.h;
  const k = Math.max(1, Math.min(max, Math.floor(Math.min(box / s.w, box / fh))));
  const w = s.w * k, h = fh * k;
  const loop = play && s.framed && s.frames > 1 && !still;
  const ms = loop ? s.framed.ms ?? Array(s.frames).fill(1000 / s.framed.fps) : null;
  const img = src ? `<div class="px"${loop ? ` data-ms="${ms.join()}" data-step="${fh * k}"` : ''} style="width:${w}px;height:${h}px;background-image:url('${src}');background-size:${w}px ${s.h * k}px;background-position:0 ${-frame * h}px"></div>` : '';
  const overlay = bays && s.bays ? s.bays.rects.map(([x, y, bw, bh]) => `<i class="bay" style="left:${x * k}px;top:${y * k}px;width:${bw * k}px;height:${bh * k}px"></i>`).join('') : '';
  return { html: `<div class="frame checker" style="width:${w}px;height:${h}px">${img}${overlay}</div>`, k };
}

/** The same numbered comparison for a blank canvas, a draft and a finished strip. */
export function framesHtml(s, ex) {
  const { poses, ms, turns } = s.framed;
  const round = turns ? '' : `<span class="round">${Number((ms.reduce((a, b) => a + b, 0) / 1000).toFixed(3))} s a round</span>`;
  const face = ex?.face ? `<figure>${ex.face(104)}<figcaption>facing like this</figcaption></figure>` : '';
  const title = turns ? 'Each way' : 'Each frame';
  const examples = ex?.one || ex?.all;
  const figures = Array.from({ length: s.frames }, (_, f) => {
    const sample = ex?.one ? ex.one(f, 104) : ex?.all?.(96);
    const time = turns ? '' : `<span class="time">${Number(ms[f].toFixed(2))} ms</span>`;
    return `<figure data-frame="${f + 1}">
      ${sample ? `<div class="sample">${sample}</div>` : ''}
      ${pic(s.art, s, 100, { frame: f }).html}
      <figcaption><b>${f + 1}</b> <span class="pose">${esc(poses?.[f])}</span>${time}</figcaption>
    </figure>`;
  }).join('');
  return `<div class="pane wide strip">
    <div class="pane-label"><span>${title}${examples ? s.art ? ': the example over yours' : ': what to draw' : ''}</span>${round}</div>
    ${ex?.hint ? `<span class="dim">${esc(ex.hint)}</span>` : ''}
    <div class="pane-box"><div class="frames">${figures}${face}</div></div>
  </div>`;
}

/** The example of a slot, playing, and what it is. */
export function exampleHtml(ex, box) {
  if (!ex) return '';
  const missing = ex.hint ?? 'Install the ChatGPT app on this computer to see it here.';
  return `<div class="pane"><div class="pane-label"><span>${esc(ex.title)}</span></div>
    <div class="pane-box">${ex.missing ? `<span class="dim">${esc(missing)}</span>` : ex.all(box)}</div>
    ${ex.say ? `<span class="saved">${esc(ex.say)}</span>` : ''}</div>`;
}

export function savedLine(s) {
  if (!s.art) return '<span class="saved">no canvas yet</span>';
  if (!s.modified) return '';
  const at = new Date(s.saved ?? s.modified).toTimeString().slice(0, 8);
  if (s.phase === 'blank') return `<span class="saved">${s.base ? `${esc(s.base)} placed` : s.letters ? 'ruled' : 'blank'}, made ${at}</span>`;
  const ok = s.checks?.ok;
  if (s.letters && !ok) return `<span class="saved">saved ${at}, ${s.letters.drawn} of ${s.letters.total} letters</span>`;
  return `<span class="saved ${ok ? 'ok' : 'bad'}">saved ${at}, ${ok ? 'passes' : `${s.checks?.blocking.length ?? 0} to fix`}</span>`;
}

/** The saved file plays at other times than the app will. */
export function timesHtml(s) {
  if (!s.framed?.fileMs) return '';
  const [who, whose] = s.ticket ? ['The ticket asks for', "ticket's"] : s.section === 'avatar' ? ['The avatar plays them for', "avatar's"] : ['The app plays them for', "app's"];
  return `<div class="note times"><p>The file plays its frames for ${s.framed.fileMs.join(', ')} ms. ${who} ${s.framed.ms.map((n) => Math.round(n)).join(', ')} ms.</p>
    <p><b>Is the file open in Aseprite? Save it there and close its tab first.</b> An open tab still has the old times and puts them back with its next save.</p>
    <p><button class="btn ghost" data-times>Put the ${whose} times in the file</button> Only the times change. The file as it is now is kept beside it.</p></div>`;
}

export function checksHtml(s) {
  if (s.section === 'avatar' && s.phase === 'todo') return '<p>Start working opens a layered canvas with the palette ready. Draw on the bottom layer.</p>';
  if (s.phase === 'todo') return `<p>Nothing drawn yet. Start working makes the canvas, the right size with the palette built in${s.base ? `, with ${esc(s.base)} already placed to draw from` : ''}, and opens it${s.sketchUrl ? ' beside its sketch' : ''}.</p>`;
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
export function sheetHtml(s) {
  const left = new Set(s.letters.missing);
  return `<div class="d-section"><h3>Letters, ${s.letters.drawn} of ${s.letters.total}</h3>
    <p class="letters">${[...s.letters.chars].map((c) => `<span class="${left.has(c) ? '' : 'on'}">${esc(c)}</span>`).join('')}</p>
    <p>Each cell has its letter's name in small over it. Draw in the 8x12 under that, in any dark colour: the page it is ruled on is paper and never counts as ink. Letters stand on the bottom of the white band. A small letter is as tall as the white; a capital takes the pale band over it too; tails hang in the pale band under it. A letter is as wide as you draw it, with one pixel after it.</p></div>`;
}
