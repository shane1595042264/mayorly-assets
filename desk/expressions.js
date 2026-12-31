export const LAYOUT = {
  size: 64,
  ground: 59, // the last row of the tomato; four rows stay free under it, so that it can squash and hop
  body: [10, 22, 44, 38],
  leaves: [17, 10, 30, 18],
  eyes: [[20, 35, 6, 7], [38, 35, 6, 7]],
  brows: [[18, 30, 9, 4], [37, 30, 9, 4]],
  cheeks: [[13, 43, 6, 4], [45, 43, 6, 4]],
  mouth: [26, 44, 12, 10],
  arms: [[1, 36, 13, 20], [50, 36, 13, 20]],
  marks: [[1, 4, 17, 17], [46, 4, 17, 17]],
};

export const LEVELS = [
  { key: 'alive', title: 'It is alive', brings: 'Five drawings, and it blinks and talks.' },
  { key: 'looks', title: 'It looks at you', brings: 'Leaves that sway, a softer blink, brows that say how it feels.' },
  { key: 'speaks', title: 'It speaks', brings: 'A mouth for every sound, so that its lips follow the words.' },
  { key: 'feels', title: 'It has feelings', brings: 'One face after another. Each one lights up as its last piece is drawn.' },
  { key: 'thinks', title: 'It thinks', brings: 'What only an AI needs: listening, thinking, being cut off, falling over.' },
  { key: 'hands', title: 'It has hands', brings: 'It waves, points, cheers and holds things.' },
  { key: 'moves', title: 'It moves', brings: 'The body alone. Its face goes along by itself, so every move works with every face.' },
  { key: 'wears', title: 'Things and clothes', brings: 'What it holds, what it wears, what chat throws at it.' },
  { key: 'emotes', title: 'Emotes', brings: 'For chat: 28x28, sharp at Twitch\'s 28, 56 and 112.' },
  { key: 'badges', title: 'Badges', brings: 'A seed that grows with every month: 18x18, sharp at 18, 36 and 72.' },
  { key: 'stream', title: 'The stream', brings: 'What stands round it on the screen.' },
];

// What it can do, by the pieces it takes. The page makes a button of each, dim until its pieces are drawn, and says which are missing.
// eyes, brows, mouth, cheeks, leaves, arms, tint, marks, body: slots. A mouth given here is the one at rest: while it speaks, the
// mouths for sounds take its place. The desk infers the parts each button needs from the slots named here.
export const FACES = {
  calm: { name: 'Calm' },
  happy: { name: 'Happy', eyes: 'vt.eyes.happy', brows: 'vt.brows.up', mouth: 'vt.mouth.smile' },
  laughing: { name: 'Laughing', eyes: 'vt.eyes.happy', brows: 'vt.brows.up', mouth: 'vt.mouth.laugh', body: 'vt.body.hop' },
  shy: { name: 'Shy', brows: 'vt.brows.sad', mouth: 'vt.mouth.smile', cheeks: 'vt.cheeks.blush', look: [2, 1] },
  smug: { name: 'Smug', eyes: 'vt.eyes.smug', brows: 'vt.brows.one', mouth: 'vt.mouth.smirk' },
  playful: { name: 'Playful', eyes: 'vt.eyes.happy', mouth: 'vt.mouth.cat' },
  silly: { name: 'Silly', eyes: 'wink', mouth: 'vt.mouth.blep' },
  sad: { name: 'Sad', brows: 'vt.brows.sad', mouth: 'vt.mouth.frown', leaves: 'vt.leaves.droop', look: [0, 1] },
  crying: { name: 'Crying', eyes: 'vt.eyes.shut', brows: 'vt.brows.sad', mouth: 'vt.mouth.frown', leaves: 'vt.leaves.droop', marks: ['vt.tears.stream'] },
  touched: { name: 'Touched', brows: 'vt.brows.sad', mouth: 'vt.mouth.smile', marks: ['vt.tears.pool'] },
  angry: { name: 'Angry', brows: 'vt.brows.angry', mouth: 'vt.mouth.grit', marks: ['vt.mark.vein'] },
  offended: { name: 'Offended', eyes: 'vt.eyes.shut', brows: 'vt.brows.angry', cheeks: 'vt.cheeks.puff', mouth: null },
  shocked: { name: 'Shocked', eyes: 'vt.eyes.shock', brows: 'vt.brows.up', mouth: 'vt.mouth.oh', leaves: 'vt.leaves.up', marks: ['vt.mark.exclaim'] },
  nervous: { name: 'Nervous', brows: 'vt.brows.sad', mouth: 'vt.mouth.grit', marks: ['vt.mark.sweat'], look: [-2, 0] },
  terrified: { name: 'Terrified', eyes: 'vt.eyes.shock', brows: 'vt.brows.sad', mouth: 'vt.mouth.ah', tint: 'vt.tint.pale', leaves: 'vt.leaves.up' },
  gloomy: { name: 'Gloomy', eyes: 'vt.eyes.half', mouth: 'vt.mouth.mbp', tint: 'vt.tint.gloom', leaves: 'vt.leaves.droop' },
  thrilled: { name: 'Thrilled', eyes: 'vt.eyes.star', brows: 'vt.brows.up', mouth: 'vt.mouth.laugh', marks: ['vt.mark.sparkle'], arms: 'vt.arms.up' },
  love: { name: 'In love', eyes: 'vt.eyes.heart', mouth: 'vt.mouth.smile', cheeks: 'vt.cheeks.blush', marks: ['vt.mark.hearts'] },
  confused: { name: 'Confused', brows: 'vt.brows.one', mouth: 'vt.mouth.oo', marks: ['vt.mark.question'] },
  dizzy: { name: 'Dizzy', eyes: 'vt.eyes.dizzy', mouth: 'vt.mouth.frown', leaves: 'vt.leaves.droop' },
  sleepy: { name: 'Sleepy', eyes: 'vt.eyes.half', mouth: 'vt.mouth.yawn', leaves: 'vt.leaves.droop' },
};
export const STATES = {
  listening: { name: 'Listening', brows: 'vt.brows.up', leaves: 'vt.leaves.up', marks: ['vt.mark.ear'], body: 'vt.body.nod', every: 2600 },
  thinking: { name: 'Thinking', brows: 'vt.brows.one', mouth: 'vt.mouth.oo', leaves: 'vt.leaves.spin', arms: 'vt.arm.chin', marks: ['vt.mark.dots'], look: [2, -2] },
  speaking: { name: 'Speaking', speaks: true },
  cutoff: { name: 'Cut off', eyes: 'vt.eyes.wince', mouth: 'vt.mouth.mbp', leaves: 'vt.leaves.up', for: 700, then: 'listening' },
  singing: { name: 'Singing', eyes: 'vt.eyes.happy', brows: 'vt.brows.up', marks: ['vt.mark.notes'], arms: 'vt.arms.hold', holds: 'vt.prop.mic', body: 'vt.body.lean', speaks: true },
  reading: { name: 'Reading chat', look: [2, 1], body: 'vt.body.lean', arms: 'vt.arms.hold', holds: 'vt.prop.tablet' },
  broken: { name: 'Something broke', eyes: 'vt.eyes.glitch', mouth: 'vt.mouth.mbp', marks: ['vt.mark.reboot'] },
  muted: { name: 'Muted', brows: 'vt.brows.sad', marks: ['vt.mark.muted'], speaks: true },
  asleep: { name: 'Asleep', eyes: 'vt.eyes.asleep', mouth: 'vt.mouth.rest', leaves: 'vt.leaves.droop', marks: ['vt.mark.zzz'], body: 'vt.body.sleep' },
};
export const MOVES = {
  wave: { name: 'Wave', arms: 'vt.arm.wave', eyes: 'vt.eyes.happy', for: 1760 },
  nod: { name: 'Nod', body: 'vt.body.nod', times: 2 },
  no: { name: 'No', shake: [2, -2, 2, -1, 0], ms: 80 },
  hop: { name: 'Hop', body: 'vt.body.hop', times: 1 },
  cheer: { name: 'Cheer', arms: 'vt.arms.up', eyes: 'vt.eyes.happy', mouth: 'vt.mouth.laugh', body: 'vt.body.hop', times: 3 },
  dance: { name: 'Dance', body: 'vt.body.dance', eyes: 'vt.eyes.happy', mouth: 'vt.mouth.smile', times: 8 },
  point: { name: 'Look there', arms: 'vt.arm.point', look: [3, 0], for: 1800 },
  hide: { name: 'Cannot watch', arms: 'vt.arms.cover', mouth: 'vt.mouth.grit', for: 1800 },
  thanks: { name: 'Thank you', arms: 'vt.arms.heart', eyes: 'vt.eyes.happy', mouth: 'vt.mouth.smile', cheeks: 'vt.cheeks.blush', for: 1800 },
  hit: { name: 'Hit it', flash: 'vt.body.flash', body: 'vt.body.hit', eyes: 'vt.eyes.wince', mouth: 'vt.mouth.grit', times: 1, then: 'dizzy' },
  arrive: { name: 'Arrive', body: 'vt.body.in', times: 1 },
  leave: { name: 'Leave', body: 'vt.body.out', times: 1 },
};
