// Page controls and the clock. The same avatarAt stack also goes into the locked guides.
import { ALL_SOUNDS, avatarAt, blinkAt, isPart, needs, speech, uses, wearGroup } from './avatar.js';
import { FACES, STATES, MOVES } from './expressions.js';

const groups = { face: FACES, state: STATES, move: MOVES };
const titles = { face: 'Faces', state: 'States', move: 'Moves' };
const sentences = ['Hello, chat.', ALL_SOUNDS, '你好，今天怎么样？'];
const drawn = s => s?.art && s.phase !== 'todo' && s.phase !== 'blank';
const links = ids => ids.map(id => `<button class="jump" data-jump="${id}">${id}</button>`).join(' ');
const src = s => `url('${s.art}')`;
const button = (attr, name) => `<button class="alive-btn" ${attr}>${name}</button>`;

function controls() {
  return Object.entries(groups).map(([kind, list]) => `<div class="choices">
    <h3>${titles[kind]}</h3><div class="alive-row">${Object.entries(list).map(([key, p]) =>
      button(`data-kind="${kind}" data-key="${key}"`, p.name)).join('')}</div>
    </div>`).join('');
}

// Each piece is one whole frame. The two halves of a wink have independent source rectangles.
function paint(box, pose, slots, tomato, outline) {
  if (!box) return;
  const unit = n => `calc(${n} * var(--pixel))`;
  let html = '';
  if (!drawn(slots.get('vt.body')) && tomato?.art) {
    html = `<i class="px" style="left:${unit(8)};top:${unit(12)};width:${unit(48)};height:${unit(48)};background-image:${src(tomato)};background-size:100% 100%"></i>`;
  } else {
    for (const { id, x, y, frame, half } of pose.pieces) {
      const s = slots.get(id), crop = half === 'right' ? 32 : 0;
      html += `<i class="px" data-piece="${id}" style="left:${unit(x + crop)};top:${unit(y)};width:${unit(half ? 32 : 64)};height:${unit(64)};background-image:${src(s)};background-size:${unit(64)} ${unit(s.h)};background-position:${unit(-crop)} ${unit(-frame * 64)}"></i>`;
    }
  }
  if (outline) {
    const [x, y, w, h] = outline.at;
    const at = pose.pieces.find(p => p.id === outline.id);
    html += `<i class="bay" style="left:${unit(x + (at?.x ?? 0))};top:${unit(y + (at?.y ?? 0))};width:${unit(w)};height:${unit(h)}"></i>`;
  }
  if (html !== box.last) box.innerHTML = box.last = html;
}

export function createStudio(root, { pick, still, store }) {
  root.innerHTML = `<div class="studio-inner">
    <div class="rehearsal">
      <div class="grounds alive-row" aria-label="Ground">${['Dark', 'Chequered', 'Green', 'Room'].map(name => button(`data-ground="${name}"`, name)).join('')}</div>
      <div class="backdrop"><div class="rig" id="rig" role="img" aria-label="Avatar on stage"></div>
        <div id="standalone" hidden></div><span class="caption" id="stand-in">Your small tomato until the body is drawn.</span>
      </div>
      <div id="waiting"></div>
      <div class="say">
        <input id="say" maxlength="400" placeholder="Say something" aria-label="Say something" autocomplete="off">
        <button class="btn" type="button" data-say>Play <kbd>Enter</kbd></button>
      </div>
      <div class="samples">${sentences.map((line, i) => button(`data-line="${i}"`, line)).join('')}</div>
      <output id="said" for="say"></output>
    </div>
    <div class="poses">${controls()}<div class="choices" id="outfit"></div></div>
  </div>`;
  const find = q => root.querySelector(q);
  const rig = find('#rig'), backdrop = find('.backdrop'), waiting = find('#waiting');
  const alone = find('#standalone'), input = find('#say'), output = find('#said');
  find('[data-line="1"]').title = 'Try every mouth shape';
  const choices = [...root.querySelectorAll('[data-kind]')];
  const wear = new Set(), off = new Set();
  let slots, tomato, selected, slot, face = 'calm', state, move, since = 0, moved = 0, picked = 0;
  let look = [0, 0], ground = store.get('desk.ground') || 'Dark', hover, chosen, spoken;
  let box = store.get('desk.outline') !== '0';
  const pause = () => 2000 + Math.random() * 3000;
  let blink = performance.now() + pause(), twice = false;

  function setGround() {
    const room = slots.get('vt.stream.room');
    const current = ground === 'Room' && !drawn(room) ? 'Dark' : ground;
    backdrop.className = 'backdrop' + (current === 'Chequered' ? ' checker' : '');
    backdrop.dataset.ground = current;
    backdrop.style.backgroundImage = current === 'Room' ? src(room) : '';
    for (const btn of root.querySelectorAll('button[data-ground]')) {
      btn.hidden = btn.dataset.ground === 'Room' && !drawn(room);
      btn.setAttribute('aria-pressed', btn.dataset.ground === current);
    }
  }

  function choose(kind, key) {
    slot = null;
    if (kind === 'move') { move = key; moved = performance.now(); }
    else {
      state = kind === 'state' ? key : null;
      face = kind === 'face' ? key : 'calm';
      since = performance.now();
      move = spoken = null;
      output.textContent = '';
    }
    draw();
  }

  function say(text) {
    if (!text.trim()) return input.focus();
    input.value = text;
    spoken = { text, start: performance.now(), steps: speech(text) };
    if (slot && !isPart(slot)) slot = null;
    draw();
  }

  function voice(t) {
    if (!spoken) return;
    let left = t - spoken.start;
    const step = spoken.steps.find(s => (left -= s.ms) < 0);
    const line = step ? spoken.text.slice(0, step.end) : spoken.text;
    if (output.textContent !== line) output.textContent = line;
    if (!step) spoken = null;
    return step?.mouth;
  }

  function toggle(id, active) {
    for (const item of wear) if (wearGroup(id) === wearGroup(item)) wear.delete(item);
    if (active) off.add(id);
    else { off.delete(id); wear.add(id); }
    if (wearGroup(slot) === wearGroup(id)) slot = null;
    const stack = document.getElementById('around');
    if (stack) stack.innerHTML = around(selected);
  }

  // No form: the page may stand in another one's frame, where a form need not be allowed.
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); say(input.value); } });
  root.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || !slots) return;
    const d = btn.dataset;
    if (d.jump) return pick(d.jump, true);
    if (d.kind) { chosen = btn; choose(d.kind, d.key); }
    if (d.line != null) say(sentences[d.line]);
    if (d.say != null) say(input.value);
    if (d.ground) { ground = d.ground; store.set('desk.ground', ground); setGround(); }
    if (d.wear) toggle(d.wear, btn.getAttribute('aria-pressed') === 'true');
    draw();
  });
  for (const b of choices) {
    b.addEventListener('pointerenter', () => { hover = b; });
    b.addEventListener('pointerleave', () => { hover = null; });
    b.addEventListener('focus', () => { hover = b; });
    b.addEventListener('blur', () => { hover = null; });
  }
  document.addEventListener('pointermove', e => {
    if (root.hidden || still) return;
    const r = rig.getBoundingClientRect();
    look = [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2].map(n => Math.max(-2, Math.min(2, Math.round(n / 95))));
  });
  document.documentElement.addEventListener('pointerleave', () => { look = [0, 0]; });

  function update(data) {
    slots = new Map(data.slots.map(s => [s.id, s]));
    tomato = data.appSlots.find(s => s.id === 'icon.tomato');
    for (const b of choices) {
      const preset = groups[b.dataset.kind][b.dataset.key];
      const missing = needs(preset).filter(id => !drawn(slots.get(id)));
      b.missing = missing;
      b.classList.toggle('waiting', !!missing.length);
      b.title = missing.length ? 'Still to draw: ' + missing.join(', ') : preset.name;
    }
    const items = data.slots.filter(s => wearGroup(s.id) && drawn(s));
    const outfit = find('#outfit');
    const html = items.length ? `<h3>Wear and hold</h3><div class="alive-row">${items.map(s =>
      button(`data-wear="${s.id}"`, s.id.split('.').pop())).join('')}</div>` : '';
    if (outfit.last !== html) outfit.innerHTML = outfit.last = html;
    setGround();
  }

  function select(id) {
    selected = slot = id;
    picked = since = performance.now();
    chosen = state = move = spoken = null;
    face = 'calm';
    off.delete(id);
    output.textContent = '';
    draw();
  }

  function draw() {
    if (!slots || root.hidden) return;
    const t = performance.now();
    if (t > blink + 400) { blink = t + pause(); twice = Math.random() < 0.17; }
    const options = { face, state, move, t: t - since, moveTime: move ? t - moved : undefined, slot, wear, off, still,
      blink: blinkAt(t - blink, twice), look, mouth: voice(t) };
    const pose = avatarAt(slots, options);
    const item = slots.get(slot);
    const single = item && !isPart(slot) && drawn(item);
    alone.hidden = !single;
    rig.hidden = !!single;
    find('#stand-in').hidden = !!single || drawn(slots.get('vt.body'));
    if (single) {
      const h = item.h / item.frames, k = Math.max(1, Math.floor(backdrop.clientWidth / Math.max(item.w, h)));
      const ms = item.framed?.ms;
      let f = 0, at = (t - picked) % (ms?.reduce((a, b) => a + b) || 1);
      if (!still && ms) while (at >= ms[f]) at -= ms[f++];
      const style = `width:${item.w * k}px;height:${h * k}px;background-image:${src(item)};background-size:${item.w * k}px ${item.h * k}px;background-position:0 ${-f * h * k}px`;
      if (alone.last !== style) alone.style.cssText = alone.last = style;
    } else paint(rig, pose, slots, tomato);

    for (const b of choices) {
      const { kind, key } = b.dataset;
      const active = !single && pose[kind] === key && (kind !== 'face' || !pose.state);
      if (b.active !== active) { b.active = active; b.setAttribute('aria-pressed', active); }
    }
    for (const b of root.querySelectorAll('[data-wear]')) {
      const active = pose.worn.includes(b.dataset.wear);
      if (b.active !== active) { b.active = active; b.setAttribute('aria-pressed', active); }
    }
    // A hop can finish before the pointer gets to its missing drawings.
    const missing = hover?.missing ?? chosen?.missing ?? pose.missing;
    const hint = missing.length ? `Still to draw ${links(missing)}` : '';
    if (waiting.last !== hint) waiting.innerHTML = waiting.last = hint;
    if (isPart(selected)) {
      const part = slot === selected ? pose : avatarAt(slots, { ...options, slot: selected, moveTime: undefined, t: t - picked, mouth: null });
      paint(document.getElementById('on-tomato'), part, slots, tomato, box && slots.get(selected));
    }
  }

  function around(id) {
    const { pieces } = avatarAt(slots, { slot: id, guide: true, wear, off, frame: id === 'vt.body.in' ? 4 : 0 });
    const ids = [...new Set(pieces.map(p => p.id))], index = ids.indexOf(id);
    return `<p><b>Under</b> ${links(ids.slice(0, index)) || 'Nothing yet'}</p>
        <p><b>Over</b> ${links(ids.slice(index + 1)) || 'Nothing yet'}</p>`;
  }

  function detail(s) {
    if (!isPart(s.id)) return '';
    const [x, y, w, h] = s.at;
    const list = uses(s.id);
    const lines = Object.entries(groups).map(([kind, group]) => {
      const keys = list[kind + 's'];
      return keys.length ? `<p><b>${titles[kind]}</b> ${keys.map(k => group[k].name).join(', ')}</p>` : '';
    }).join('');
    return `<div class="d-section">
      <div class="pane-label">On the tomato <label class="toggle"><input id="outline" type="checkbox" ${box ? 'checked' : ''}> Box ${w}x${h} at ${x}, ${y}</label></div>
      <div class="context">
        <div class="rig checker" id="on-tomato"></div>
        <div><div id="around">${around(s.id)}</div>${lines}</div>
      </div></div>`;
  }

  document.getElementById('detail').addEventListener('change', e => {
    if (e.target.id === 'outline') { box = e.target.checked; store.set('desk.outline', box ? '1' : '0'); draw(); }
  });
  return { update, select, draw, detail };
}
