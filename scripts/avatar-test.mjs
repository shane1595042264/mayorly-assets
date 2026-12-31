// The stage reads only which drawings exist and how long each frame lasts. No pictures or page here.
import assert from 'node:assert/strict';
import { readSlots } from '../lib/queue.mjs';
import { FACES, STATES, MOVES } from '../desk/expressions.js';
import { avatarAt, blinkAt, isPart, needs, preview, speech, ALL_SOUNDS, uses, wearGroup } from '../desk/avatar.js';

const slots = readSlots('avatar');
const withArt = (drawn) => new Map(slots.map((s) => [s.id, { ...s, drawn: drawn(s) }]));
const all = withArt(() => true), first = withArt((s) => s.order <= 5), none = withArt(() => false);
const ids = (options, have = all) => avatarAt(have, options).pieces.map((p) => p.id);
const part = (name, options, have = all) => avatarAt(have, options).pieces.find((p) => p.id === name);
const xy = (...args) => { const { x, y } = part(...args); return [x, y]; };

assert.deepEqual(ids({}, none), []);
assert.deepEqual(ids({}, first), ['vt.body', 'vt.mouth.rest', 'vt.eyes.open']);
// A partial save shows on the stage right away. A strip that is only its base stays out.
const live = new Map(slots.map(({ ms, id, lift }) => [id, {
  framed: { ms }, lift, phase: id === 'vt.body' ? 'done' : id === 'vt.mouth.laugh' ? 'drawing' : 'blank', drawn: true,
}]));
assert.deepEqual(ids({ face: 'laughing' }, live), ['vt.body', 'vt.mouth.laugh']);
assert.equal(part('vt.mouth.laugh', { face: 'laughing', t: 100 }, live).frame, 1);
for (const [kind, presets] of [['face', FACES], ['state', STATES], ['move', MOVES]]) {
  for (const [key, preset] of Object.entries(presets)) {
    for (const have of [first, all]) {
      const { missing } = avatarAt(have, { [kind]: key });
      assert.deepEqual(missing, needs(preset).filter((id) => !have.get(id).drawn), key);
      for (const t of [0, 50, 90, 200, 340, 720, 2300, 2700, 5000]) {
        const { pieces } = avatarAt(have, { [kind]: key, t });
        assert.ok(pieces[0].id.startsWith('vt.body'), key);
        for (const p of pieces) {
          const s = have.get(p.id);
          assert.ok(s.drawn && Number.isInteger(p.frame) && p.frame >= 0 && p.frame < s.ms.length, key + ' ' + p.id);
          assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y));
        }
      }
    }
    for (const id of needs(preset)) assert.ok(uses(id)[kind + 's'].includes(key), id);
  }
}
console.log('ok    every face, state and move with the first five drawings and with all of them');

// Every part can be picked before or after it is drawn. The guides are relative to the editable cel.
for (const s of slots) {
  const slot = s.id;
  assert.equal(isPart(slot), s.class.startsWith('vt.part') && !slot.startsWith('vt.stream.'));
  if (!isPart(slot)) continue;
  assert.ok(part(slot, preview(slot)), slot);
  for (const frame of s.ms.keys()) {
    for (const have of [none, first, all]) {
      const p = part(slot, { slot, frame, guide: true }, have);
      assert.deepEqual(p, { id: slot, frame, x: 0, y: 0 }, slot);
    }
  }
}
assert.deepEqual(xy('vt.eyes.open', { slot: 'vt.body.hop', frame: 2, guide: true }), [0, -7]);
assert.deepEqual(xy('vt.eyes.open', { slot: 'vt.body.lean.left', frame: 1, guide: true }), [-3, 1]);
assert.deepEqual(ids({ slot: 'vt.body.in', frame: 2, guide: true }), ['vt.body.in']);
assert.deepEqual(xy('vt.eyes.open', { slot: 'vt.body.in', frame: 3, guide: true }), [0, -4]);
console.log('ok    every part in its pose and each frame of its guides');

const wear = ['vt.wear.scarf', 'vt.wear.headset', 'vt.wear.crown', 'vt.prop.desk', 'vt.wear.glasses', 'vt.prop.mug'];
assert.deepEqual(wear.map(wearGroup), ['scarf', 'headset', 'hat', 'desk', 'eyes', 'held']);
assert.deepEqual(ids({ face: 'crying', wear }), [
  'vt.body.breathe', 'vt.mouth.frown', 'vt.eyes.shut', 'vt.brows.sad', 'vt.tears.stream', 'vt.wear.glasses',
  'vt.wear.scarf', 'vt.prop.desk', 'vt.prop.mug', 'vt.arms.hold', 'vt.leaves.droop', 'vt.wear.headset', 'vt.wear.crown',
]);
assert.deepEqual(ids({ face: 'terrified', move: 'thanks' }).slice(0, 4), ['vt.body.breathe', 'vt.tint.pale', 'vt.cheeks.blush', 'vt.mouth.smile']);
assert.deepEqual(ids({ face: 'angry', move: 'hit', wear }).slice(-3), ['vt.wear.crown', 'vt.mark.vein', 'vt.body.flash']);
assert.equal(part('vt.body.flash', { move: 'hit', t: 50 }), undefined);
for (const hat of ['witch', 'santa', 'nightcap']) {
  const options = { wear: [...wear, 'vt.wear.' + hat] };
  assert.ok(!part('vt.leaves', options) && !part('vt.wear.crown', options) && part('vt.wear.' + hat, options));
}
assert.ok(!part('vt.prop.mic', { state: 'singing', off: new Set(['vt.prop.mic']) }));
assert.ok(part('vt.prop.pad', { state: 'reading', wear: ['vt.prop.pad'] }));
assert.ok(!part('vt.prop.tablet', { state: 'reading', wear: ['vt.prop.pad'] }));
assert.ok(!part('vt.mouth.rest', { face: 'offended' }));
assert.ok(!part('vt.cheeks.puff', { face: 'offended', mouth: 'ee' }));
assert.deepEqual(ids({ face: 'angry', wear }, first), ids({}, first));
assert.deepEqual(ids({ face: 'gloomy' }, first), ids({}, first));
assert.ok(part('vt.mouth.rest', { face: 'offended' }, first));
assert.ok(part('vt.leaves', { face: 'sad' }, withArt((s) => s.id !== 'vt.leaves.droop')));
console.log('ok    layer order, hats, hands, and absent pieces');

assert.deepEqual([-1, 0, 40, 139, 140, 180, 220, 260, 360, 400].map((t) => blinkAt(t, true)),
  [null, 'half', 'shut', 'shut', 'half', null, 'half', 'shut', 'half', null]);
assert.ok(part('vt.eyes.half', { blink: blinkAt(10) }));
assert.ok(part('vt.eyes.open', { blink: blinkAt(10) }, first));
assert.ok(part('vt.eyes.shut', { blink: blinkAt(80) }, first));
assert.ok(part('vt.eyes.open', { blink: blinkAt(260) }, first));
assert.ok(part('vt.eyes.asleep', { state: 'asleep', blink: 'shut' }));
assert.equal(part('vt.eyes.shut', { face: 'silly' }, first).half, 'left');
assert.equal(part('vt.eyes.open', { face: 'silly' }, first).half, 'right');
assert.deepEqual(xy('vt.eyes.open', { look: [-4.5, 1.2] }), [-2, 1]);
assert.deepEqual(xy('vt.leaves', { look: [-2, 1] }), [1, -1]);
assert.deepEqual(xy('vt.body', { t: 901 }, first), [0, 1]);
assert.deepEqual(xy('vt.body', { move: 'hop', t: 80 }, first), [0, -5]);
assert.deepEqual(xy('vt.body.hop', { move: 'hop', t: 80 }), [0, 0]);
assert.deepEqual(xy('vt.eyes.open', { move: 'hop', t: 80 }), [0, -5]);
assert.deepEqual(xy('vt.leaves', { move: 'hop', t: 80 }), [0, 3]);
assert.deepEqual(xy('vt.leaves', { move: 'cheer', t: 330 }), [0, 2]);
assert.deepEqual(xy('vt.prop.desk', { move: 'hop', t: 80, wear }), [0, 0]);
assert.equal(part('vt.body.hop', { move: 'hop', t: 320 }), undefined);
assert.ok(part('vt.body.nod', { move: 'nod', t: 619 }) && !part('vt.body.nod', { move: 'nod', t: 620 }));
assert.ok(part('vt.body.nod', { state: 'listening', t: 2600 }) && !part('vt.body.nod', { state: 'listening', t: 2599 }));
assert.deepEqual(xy('vt.body.breathe', { move: 'no', t: 80 }), [-2, 0]);
assert.ok(part('vt.leaves.spin', { state: 'thinking', t: 2000 }) && !part('vt.leaves.spin', { state: 'thinking', t: 1999 }));
assert.equal(avatarAt(all, { state: 'cutoff', t: 700 }).state, 'listening');
assert.equal(avatarAt(all, { face: 'smug', move: 'hit', t: 500 }).face, 'dizzy');
assert.equal(avatarAt(all, { face: 'smug', move: 'hit', t: 2200 }).face, 'smug');
assert.ok(part('vt.mouth.smirk', { face: 'smug', move: 'wave', t: 9000, moveTime: 240 }));
assert.equal(part('vt.arm.wave', { face: 'smug', move: 'wave', t: 9000, moveTime: 240 }).frame, 2);
assert.ok(part('vt.eyes.asleep', { face: 'smug', state: 'asleep' }));
assert.deepEqual(avatarAt(all, { still: true, blink: 'shut', look: [2, 2], t: 990 }), avatarAt(all));
assert.ok(part('vt.mouth.ah', { still: true, mouth: 'ah' }));
console.log('ok    blinks and winks, whole-pixel lifts, moves, states and reduced motion');

const say = (text) => speech(text).map((s) => s.mouth).join(' ');
for (const [word, expected] of Object.entries({
  moon: 'mbp oo ee', cheese: 'oh ee ee', phone: 'fv oh ee', when: 'oo eh ee', sing: 'ee ah ee',
  sheep: 'oh ee mbp', tea: 'ee ee', loud: 'l oo ee', low: 'l oo', rain: 'ee eh ee', play: 'mbp l eh',
  coin: 'ee oh ee', thin: 'l ah ee', ball: 'mbp ah l', Five: 'fv ah fv',
})) {
  assert.equal(say(word), expected, word);
  assert.equal(speech(word).at(-1).end, word.length);
}
assert.equal(say('你好42'), 'ah rest ah rest ah rest ah rest');
assert.equal(say('A, B. C'), 'ah rest mbp rest ee');
const pauses = speech('a b, c.').filter((s) => s.mouth === 'rest').map((s) => s.ms);
assert.ok(pauses[0] < pauses[1] && pauses[1] < pauses[2]);
assert.ok(speech('hi')[0].ms < speech('hi')[1].ms);
assert.deepEqual(new Set(say(ALL_SOUNDS).split(' ')), new Set(['ah', 'oh', 'oo', 'ee', 'eh', 'fv', 'mbp', 'l', 'rest']));
for (const chain of ['oo oh eh ah rest', 'ee eh ah rest', 'fv ee eh ah rest', 'l ee eh ah rest', 'mbp rest ah']) {
  const names = chain.split(' ');
  const have = new Map(all);
  for (const name of names) {
    const id = 'vt.mouth.' + name;
    assert.ok(part(id, { mouth: names[0], face: 'happy' }, have), chain + ' to ' + name);
    have.delete(id);
  }
  assert.ok(!ids({ mouth: names[0] }, have).some((id) => id.startsWith('vt.mouth.')));
}
console.log('ok    speech, every sound and fallback, punctuation, digits and other scripts');
