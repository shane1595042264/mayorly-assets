// The tomato on a stage of its own, doing what the app would have it do with the drawings there are:
// drag it and it runs that way, come near and it looks at you, press a button for the rest. What is
// not drawn yet falls back just as the app does (hud/petMoves.ts there), and the line under it says so.

/** The eight ways, clockwise from straight up: the frames of pet.tomato.look, and the runs by name. */
export const WAYS = ['up', 'up_right', 'right', 'down_right', 'down', 'down_left', 'left', 'up_left'];
/** The way from here to there: 0 is up, 2 is right. */
export const wayOf = (dx, dy) => (Math.round(Math.atan2(dx, -dy) / (Math.PI / 4)) + 8) % 8;

/** What each state shows, the best first, and what it does after its three rounds. */
const STATES = {
  idle: { name: 'Idle', show: ['idle'], after: 'loop' },
  work: { name: 'Working', show: ['work.loop', 'work'], after: 'slow' },
  ready: { name: 'Your turn', show: ['ready', 'hold.loop', 'hold'], after: 'still' },
  hold: { name: 'On hold', show: ['hold.loop', 'hold'], after: 'still' },
  rest: { name: 'Rest', show: ['rest.loop', 'rest'], after: 'slow' },
  couch: { name: 'Couch', show: ['couch.loop', 'couch'], after: 'slow' },
  gaming: { name: 'Gaming', show: ['gaming.loop', 'gaming'], after: 'still' },
  far: { name: 'Eye break', show: ['far', 'rest.loop', 'rest'], after: 'loop' },
};
const MOMENTS = { wave: 'Wave', cheer: 'Cheer', think: 'Think', oops: 'Oops' };

/** Which frame shows after `t` ms: three rounds at its own speed, then six times slower, still, or over (null). */
export function frameAt(ms, after, t) {
  const round = ms.reduce((a, b) => a + b, 0);
  let at = t;
  if (after !== 'loop' && t >= 3 * round) {
    if (after === 'still') return 0;
    if (after === 'end') return null;
    at = (t - 3 * round) / 6;
  }
  at %= round;
  for (let f = 0; f < ms.length; f++) if ((at -= ms[f]) < 0) return f;
  return ms.length - 1;
}

const K = 3;
const NEAR = 170;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createStage(root) {
  root.innerHTML = `
    <div class="alive-stage" id="alive-stage"><div class="alive-pet" id="alive-pet" title="Drag it"></div></div>
    <div class="alive-side">
      <div class="alive-row">${Object.entries(STATES).map(([k, s]) => `<button class="alive-btn" data-state="${k}">${s.name}</button>`).join('')}</div>
      <div class="alive-row">${Object.entries(MOMENTS).map(([k, n]) => `<button class="alive-btn is-moment" data-moment="${k}">${n}</button>`).join('')}</div>
      <p class="alive-say" id="alive-say"></p>
    </div>`;
  const stage = root.querySelector('#alive-stage'), pet = root.querySelector('#alive-pet'), say = root.querySelector('#alive-say');
  let slots = new Map();
  let state = 'idle', since = performance.now(), moment = null, look = null, side = 'right';
  let at = null, grab = null, hop = 0;
  const drawn = (name) => { const s = slots.get(`pet.tomato.${name}`); return s && (s.phase === 'passing' || s.phase === 'done') ? s : null; };
  const first = (names) => names.map(drawn).find(Boolean) ?? null;

  /** What it shows now: the wish by name, the drawing that answers it, and how it plays. */
  function now(t) {
    // It looks away with you, whatever else goes on, but not while it is carried.
    const base = STATES[state].show.filter((n) => n !== 'far' || !grab?.moved);
    if (state === 'gaming' || (base[0] === 'far' && drawn('far'))) return { want: base[0], s: first(base), after: STATES[state].after, t: t - since };
    if (grab?.moved) {
      if (t - grab.at < 180) {
        const w = WAYS[grab.way];
        return { want: `run.${w}`, s: first([`run.${w}`, `run.${side}`, 'held', ...base]), after: 'loop', t: t - grab.since };
      }
      return { want: 'held', s: first(['held', ...base]), after: 'loop', t: t - grab.since };
    }
    if (moment) return { want: moment.name, s: first([moment.name, ...base]), after: moment.name === 'think' ? 'loop' : 'end', t: t - moment.at };
    if (look !== null) { const s = drawn('look'); if (s) return { want: 'look', s, frame: look }; }
    return { want: base[0], s: first(base), after: STATES[state].after, t: t - since };
  }

  let shown = '', said = '';
  function draw() {
    const t = performance.now();
    let n = now(t);
    const s = n.s ?? slots.get('icon.tomato');
    if (!s?.art) return;
    const ms = s.framed?.ms ?? (s.framed ? Array(s.frames).fill(1000 / s.framed.fps) : [1000]);
    // The first two frames of working were made to go on as they are.
    let f = n.frame ?? (still ? 0 : frameAt(ms, s.id === 'pet.tomato.work' ? 'loop' : n.after, n.t));
    if (f === null) { moment = null; since = t; return draw(); }
    // A moment that is not drawn is over after a second and a half, on whatever shows instead.
    if (moment && !drawn(moment.name) && t - moment.at > 1500) { moment = null; since = t; }
    const fh = s.h / s.frames;
    const up = hop ? Math.round(6 * Math.sin(Math.min(1, (t - hop) / 320) * Math.PI)) : 0;
    if (hop && t - hop > 320) hop = 0;
    const key = [s.art, f, at.x, at.y, up].join();
    if (key !== shown) {
      shown = key;
      pet.style.cssText = `left:${at.x - (s.w * K) / 2}px;top:${at.y - (fh * K) / 2 - up}px;width:${s.w * K}px;height:${fh * K}px;background-image:url('${s.art}');background-size:${s.w * K}px ${s.h * K}px;background-position:0 ${-f * fh * K}px`;
    }
    const id = `pet.tomato.${n.want}`;
    const line = s.id === id ? `<b>${id}</b>${s.frames > 1 ? `, frame ${f + 1}` : ''}` : `<b>${id}</b> is not drawn yet: this is ${s.id}`;
    if (line !== said) say.innerHTML = said = line;
    root.querySelectorAll('[data-state]').forEach((b) => b.classList.toggle('on', b.dataset.state === state));
  }

  const point = (e) => { const r = stage.getBoundingClientRect(); return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top) }; };
  stage.addEventListener('pointerdown', (e) => {
    if (!at) return;
    const p = point(e);
    if (Math.hypot(p.x - at.x, p.y - at.y) > 36) return;
    try { stage.setPointerCapture(e.pointerId); } catch { /* gone already: the moves still arrive over the stage */ }
    grab = { from: p, start: at, last: p, moved: false, way: 2, at: 0, since: performance.now() };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!at) return;
    const p = point(e), t = performance.now();
    if (grab) {
      const r = stage.getBoundingClientRect();
      if (!grab.moved && Math.hypot(p.x - grab.from.x, p.y - grab.from.y) < 4) return;
      if (!grab.moved) { grab.moved = true; grab.since = t; }
      at = { x: Math.max(36, Math.min(r.width - 36, grab.start.x + p.x - grab.from.x)), y: Math.max(36, Math.min(r.height - 36, grab.start.y + p.y - grab.from.y)) };
      const dx = p.x - grab.last.x, dy = p.y - grab.last.y;
      if (Math.hypot(dx, dy) >= 8) {
        const way = wayOf(dx, dy);
        if (WAYS[way].includes('right')) side = 'right';
        if (WAYS[way].includes('left')) side = 'left';
        Object.assign(grab, { way, last: p, at: t });
      } else if (dx || dy) grab.at = Math.max(grab.at, t - 90);
      return;
    }
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    const over = d < 26;
    if (over && look !== 'over') hop = t;
    look = over ? 'over' : d < NEAR ? wayOf(p.x - at.x, p.y - at.y) : null;
    if (look === 'over') look = null;
    stage.style.cursor = over ? 'grab' : '';
  });
  const drop = () => { grab = null; since = performance.now(); };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);
  stage.addEventListener('pointerleave', () => { look = null; });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.state) { state = b.dataset.state; since = performance.now(); moment = null; }
    if (b.dataset.moment) moment = { name: b.dataset.moment, at: performance.now() };
  });

  return {
    /** The slots as the desk knows them now. */
    update(list) {
      slots = new Map(list.map((s) => [s.id, s]));
      at ??= { x: Math.round(stage.clientWidth / 2), y: Math.round(stage.clientHeight / 2) };
      draw();
    },
    draw: () => { if (slots.size && at) draw(); },
  };
}
