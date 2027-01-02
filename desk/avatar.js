// The same stack of drawings for the stage and Aseprite. No clock, images or page needed.
import { FACES, STATES, MOVES } from './expressions.js';
import { ALL_SOUNDS, speech } from './speech.js';
export { ALL_SOUNDS, speech };

const CALM = { body: 'vt.body.breathe', eyes: 'vt.eyes.open', brows: 'vt.brows', mouth: 'vt.mouth.rest', arms: 'vt.arms', leaves: 'vt.leaves' };
const SOUNDS = {
  rest: [], ah: ['rest'], eh: ['ah', 'rest'], ee: ['eh', 'ah', 'rest'],
  oh: ['eh', 'ah', 'rest'], oo: ['oh', 'eh', 'ah', 'rest'], mbp: ['rest', 'ah'],
  fv: ['ee', 'eh', 'ah', 'rest'], l: ['ee', 'eh', 'ah', 'rest'],
};
const HIDES_LEAVES = ['vt.wear.witch', 'vt.wear.santa', 'vt.wear.nightcap'];

export const isPart = (id) => /^vt\.(arms?|body|brows|cheeks|eyes|leaves|mark|mouth|prop|tears|tint|wear)(\.|$)/.test(id);

/** Only one of each at a time. The desk stays put even when everything else hops. */
export function wearGroup(id) {
  if (id === 'vt.prop.desk') return 'desk';
  if (id?.startsWith('vt.prop.')) return 'held';
  if (!id?.startsWith('vt.wear.')) return null;
  if (id === 'vt.wear.glasses' || id === 'vt.wear.shades') return 'eyes';
  if (id === 'vt.wear.scarf' || id === 'vt.wear.headset') return id.slice(8);
  return 'hat';
}

/** Which drawings a button needs, beyond whatever is already there for the calm face. */
export function needs(preset) {
  const ids = Object.values(preset).flat().filter((v) => typeof v === 'string' && v.startsWith('vt.'));
  if (preset.eyes === 'wink') ids.push('vt.eyes.open', 'vt.eyes.shut');
  return ids;
}

/** Where a drawing is used, including the defaults each face and state keeps. */
export function uses(id) {
  const matches = (list) => Object.keys(list).filter((key) => {
    const pose = list[key];
    if (list === MOVES) return needs(pose).includes(id);
    if (id === 'vt.body') return !pose.body;
    return needs({ ...CALM, ...pose }).includes(id) || (pose.speaks && id.startsWith('vt.mouth.') && id.slice(9) in SOUNDS);
  });
  return { faces: matches(FACES), states: matches(STATES), moves: matches(MOVES) };
}

// Find a pose that shows this part. For a nod, prefer the move itself over waiting for a listener to nod.
const examples = new Map();
for (const [kind, list] of [['face', FACES], ['state', STATES], ['move', MOVES]]) {
  for (const [key, pose] of Object.entries(list)) {
    for (const id of needs(pose)) {
      const preferMove = kind === 'move' && !examples.get(id)?.move && /^vt\.(body|arms?)\./.test(id);
      if (!examples.has(id) || preferMove) examples.set(id, { [kind]: key });
    }
  }
}
export function preview(slot) {
  if (!isPart(slot)) return {};
  if (Object.values(CALM).includes(slot) || slot === 'vt.eyes.shut' || slot === 'vt.eyes.half' ||
      (slot.startsWith('vt.mouth.') && slot.slice(9) in SOUNDS)) return { slot, face: 'calm' };
  return { slot, ...examples.get(slot) };
}

/** Elapsed ms since the desk chose to start a blink. With a second blink it takes 400 ms. */
export function blinkAt(t, twice = false) {
  if (twice && t >= 220) t -= 220;
  if (t < 0 || t >= 180) return null;
  return t >= 40 && t < 140 ? 'shut' : 'half';
}

const duration = (ms) => ms.reduce((a, b) => a + b, 0);
const times = (slot) => slot?.ms ?? slot?.framed?.ms ?? [100];
function frameAt(ms, t) {
  let at = t % duration(ms);
  for (let i = 0; i < ms.length; i++) if ((at -= ms[i]) < 0) return i;
  return 0;
}
const sample = speech(ALL_SOUNDS), pace = sample.map((s) => s.ms);

/** A state replaces the face. A move runs once on top, or repeats while studying one of its parts. */
function poseAt(slots, options, t) {
  const { slot, frame, still } = options;
  let { face = 'calm', state = null, move = null } = slot ? preview(slot) : options;
  let mt = options.moveTime ?? t;
  if (still) t = mt = 0;
  if (!slot && state && STATES[state].then && t >= STATES[state].for) {
    t -= STATES[state].for;
    state = STATES[state].then;
  }
  if (move) {
    const m = MOVES[move];
    const length = m.for ?? (m.shake ? m.shake.length * m.ms : m.times * duration(times(slots.get(m.body))));
    if (slot) mt %= length;
    else if (mt >= length) {
      // The impact leaves it dizzy for a moment, then its previous face returns.
      if (m.then && mt < length + 1500) { face = m.then; state = null; t = mt - length; }
      move = null;
    }
  }
  // Give the guides the same instant as the frame being drawn, even for parts with different timings.
  if (frame != null) t = mt = duration(times(slots.get(slot)).slice(0, frame));
  const pose = { ...(STATES[state] ?? FACES[face]), ...MOVES[move] };
  if (isPart(slot) && !wearGroup(slot)) {
    const kind = slot.split('.')[1];
    if (kind === 'tears' || kind === 'mark') pose.marks = [slot];
    else if (slot === 'vt.body.flash') pose.flash = slot;
    else pose[kind === 'arm' ? 'arms' : kind] = slot;
  }
  return { pose, face, state, move, t, mt };
}

/**
 * `slots` maps all ids to their timing and phase, including undrawn ones. `t` counts milliseconds
 * since choosing a face or state, `moveTime` since the move. `slot` previews one piece in context.
 * Pieces are back to front, frames from zero. A wink clips a source layer at its vertical middle.
 */
export function avatarAt(slots, options = {}) {
  const { slot, guide, still, wear = [], off, blink, look = [0, 0] } = options;
  const { pose, face, state, move, t, mt } = poseAt(slots, options, options.t ?? 0);
  const have = (id) => {
    if (!id) return false;
    if (guide && id === slot) return true;
    const s = slots.get(id);
    // Browser slots have a resolved image. The offline guide builder uses drawn.
    if (s?.art === null) return false;
    return s?.phase ? s.phase !== 'todo' && s.phase !== 'blank' : !!s?.drawn;
  };
  const at = (id, elapsed = t) => {
    if (slot === id && options.frame != null) return options.frame;
    const ms = times(slots.get(id));
    return frameAt(ms, elapsed);
  };
  const pieces = [], outfit = {};
  for (const id of [pose.holds, ...wear, slot]) {
    const group = wearGroup(id);
    if (group && have(id) && !off?.has(id)) outfit[group] = id;
  }
  if (guide && wearGroup(slot)) outfit[wearGroup(slot)] = slot;
  if (slot?.startsWith('vt.leaves') && HIDES_LEAVES.includes(outfit.hat)) delete outfit.hat;
  const missing = needs(pose).filter((id) => !have(id));
  if (wearGroup(slot) && !have(slot) && !missing.includes(slot)) missing.push(slot);
  const result = { pieces, missing, face, state, move, worn: Object.values(outfit) };
  if (!have('vt.body') && !guide) return result;

  // A moving body is already in the right place on its canvas. Without it the same lifts move
  // the still drawing. Listening has a single nod every few seconds with breaths between.
  const bodyOnly = slot === 'vt.body' && !guide;
  let body = bodyOnly ? CALM.body : pose.body ?? CALM.body;
  let clock = MOVES[move]?.body ? mt : t;
  if (pose.every && !MOVES[move]?.body) {
    clock %= pose.every;
    if (clock >= duration(times(slots.get(body)))) body = CALM.body;
  }
  const motion = slots.get(body);
  if (body.startsWith('vt.body.lean') && !slot) clock = Math.min(clock, duration(times(motion)) - 1);
  const f = at(body, clock);
  const [dx, dy] = motion?.lift?.[f] ?? [0, 0];
  const shake = pose.shake?.[Math.floor(mt / pose.ms)] ?? 0;
  const x = dx + shake, y = dy;
  function put(id, x = 0, y = 0, frame = at(id), half) {
    if (have(id)) pieces.push({ id, x, y, frame, ...(half && { half }) });
  }
  if (!bodyOnly && have(body)) put(body, shake, 0, f);
  else put('vt.body', x, y);
  if (motion?.draw?.[f] === false) return result;

  const [lx, ly] = pose.look ?? (still || guide ? [0, 0] : look.map((n) => Math.max(-2, Math.min(2, Math.round(n)))));
  const fx = x + lx, fy = y + ly;
  const choice = (key) => have(pose[key]) ? pose[key] : CALM[key];
  const held = slot?.startsWith('vt.mouth.') && slot.slice(9) in SOUNDS ? slot.slice(9) : null;
  const sound = options.mouth ?? held ?? (pose.speaks && !guide ? sample[frameAt(pace, options.t ?? 0)].mouth : null);
  const marks = pose.marks ?? [];

  put(pose.tint, x, y);
  // The puffed cheeks already have their own mouth.
  const puff = pose.cheeks === 'vt.cheeks.puff' && have(pose.cheeks);
  if (!puff || (!sound && pose.mouth === null)) put(pose.cheeks, fx, fy);
  if (sound) {
    const mouth = [sound, ...(SOUNDS[sound] ?? ['ah', 'rest'])].map((name) => 'vt.mouth.' + name).find(have);
    put(mouth, fx, fy);
  } else if (pose.mouth !== null || !puff) {
    const id = choice('mouth');
    put(id, fx, fy, at(id, MOVES[move]?.mouth ? mt : t));
  }
  if (pose.eyes === 'wink' && have('vt.eyes.shut') && have('vt.eyes.open')) {
    put('vt.eyes.shut', fx, fy, 0, 'left');
    put('vt.eyes.open', fx, fy, 0, 'right');
  } else {
    let eyes = choice('eyes');
    if (!still && !guide && blink && eyes === CALM.eyes && have('vt.eyes.' + blink)) eyes = 'vt.eyes.' + blink;
    put(eyes, fx, fy);
  }
  put(choice('brows'), fx, fy);
  for (const id of marks) if (id.startsWith('vt.tears.')) put(id, fx, fy);
  put(outfit.eyes, fx, fy);
  put(outfit.scarf, x, y);
  put(outfit.desk);
  put(outfit.held, x, y);
  const arms = pose.arms ?? (outfit.held ? 'vt.arms.hold' : CALM.arms);
  put(arms, x, y, at(arms, MOVES[move]?.arms ? mt : t));
  if (!HIDES_LEAVES.includes(outfit.hat)) {
    const waiting = pose.leaves === 'vt.leaves.spin' && t < 2000 && slot !== pose.leaves;
    const leaves = waiting ? CALM.leaves : choice('leaves');
    const previous = f === 0 && clock >= duration(times(motion)) ? motion?.lift?.at(-1) : motion?.lift?.[f - 1];
    const [ax, ay] = body === 'vt.body.hop' ? previous ?? [0, 0] : [dx, dy];
    put(leaves, ax + shake - Math.sign(lx), ay - Math.sign(ly));
  }
  put(outfit.headset, x, y);
  put(outfit.hat, x, y);
  for (const id of marks) if (id.startsWith('vt.mark.')) put(id, x, y);
  if (mt < 50 && (!still || slot === pose.flash)) put(pose.flash, x, y);

  // Aseprite's editable cel stays at its own origin. Move the other parts around it.
  if (guide) {
    const target = pieces.find((piece) => piece.id === slot);
    if (target) {
      const { x, y } = target;
      for (const piece of pieces) { piece.x -= x; piece.y -= y; }
    }
  }
  return result;
}
