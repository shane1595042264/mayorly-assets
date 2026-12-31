// Drawing panes shared by both tabs. Keep frames at a whole scale, including in the list.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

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

/** Every frame of a strip on its own, numbered as its file is, with what it is for: the example of it, and yours under it once there is one. */
export function framesHtml(src, s, ex) {
  const { poses, ms } = s.framed;
  const face = ex?.face ? `<figure>${ex.face(104)}<figcaption>facing like this</figcaption></figure>` : '';
  return `<div class="frames">${Array.from({ length: s.frames }, (_, f) => `
    <figure>${ex?.one ? ex.one(f, 104) : ''}${src ? pic(src, s, 100, { frame: f }).html : ex?.one ? '' : `<div class="frame checker empty">${f + 1}</div>`}
      <figcaption><b>${f + 1}</b>${poses?.[f] ? ` ${esc(poses[f])}` : ''}${ms ? `<span>${s.framed.turns ? '' : `${ms[f]} ms`}</span>` : ''}</figcaption></figure>`).join('')}${face}</div>`;
}

/** The example of a slot, playing, and what it is. */
export function exampleHtml(ex, box) {
  if (!ex) return '';
  return `<div class="pane"><div class="pane-label"><span>${esc(ex.title)}</span></div>
    <div class="pane-box">${ex.missing ? '<span class="dim">Install the ChatGPT app on this computer to see it here.</span>' : ex.all(box)}</div>
    <span class="saved">${esc(ex.say)}</span></div>`;
}

export function savedLine(s) {
  if (!s.mtime) return '<span class="saved">no canvas yet</span>';
  const at = new Date(s.saved ?? s.mtime).toTimeString().slice(0, 8);
  if (s.phase === 'blank') return `<span class="saved">${s.base ? `${esc(s.base)} placed` : s.letters ? 'ruled' : 'blank'}, made ${at}</span>`;
  const ok = s.checks?.ok;
  if (s.letters && !ok) return `<span class="saved">saved ${at}, ${s.letters.drawn} of ${s.letters.total} letters</span>`;
  return `<span class="saved ${ok ? 'ok' : 'bad'}">saved ${at}, ${ok ? 'passes' : `${s.checks?.blocking.length ?? 0} to fix`}</span>`;
}

export function checksHtml(s) {
  if (s.section === 'avatar' && s.phase === 'todo') return '<p>Start working opens a layered canvas with the palette ready. Draw on the bottom layer.</p>';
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
export function sheetHtml(s) {
  const left = new Set(s.letters.missing);
  return `<div class="d-section"><h3>Letters, ${s.letters.drawn} of ${s.letters.total}</h3>
    <p class="letters">${[...s.letters.chars].map((c) => `<span class="${left.has(c) ? '' : 'on'}">${esc(c)}</span>`).join('')}</p>
    <p>Each cell has its letter's name in small over it. Draw in the 8x12 under that, in any dark colour: the page it is ruled on is paper and never counts as ink. Letters stand on the bottom of the white band. A small letter is as tall as the white; a capital takes the pale band over it too; tails hang in the pale band under it. A letter is as wide as you draw it, with one pixel after it.</p></div>`;
}
