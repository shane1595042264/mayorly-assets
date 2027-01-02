/**
 * Self-test for the validator. Builds PNG bytes by hand, because a canvas
 * cannot produce the faults we most need to catch: it premultiplies alpha,
 * so it physically cannot emit a file with stale RGB under transparency.
 *
 * Run: node scripts/selftest.mjs
 */
import { validate } from '../lib/validate.mjs';
import { encodeIndexedPNG } from '../lib/png.mjs';

const CRC = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const u32 = n => new Uint8Array([n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
const chunk = (type, data) => {
  const t = new TextEncoder().encode(type);
  const body = new Uint8Array(t.length + data.length);
  body.set(t); body.set(data, t.length);
  return [u32(data.length), body, u32(crc32(body))];
};
const cat = arrs => {
  const n = arrs.reduce((s, a) => s + a.length, 0), o = new Uint8Array(n);
  let p = 0; for (const a of arrs) { o.set(a, p); p += a.length; }
  return o;
};

/** paint(x,y) returns [r,g,b,a] */
async function png(w, h, paint, { color = 6, iccp = false } = {}) {
  const rows = new Uint8Array(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const o = y * (1 + w * 4); rows[o] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = paint(x, y), p = o + 1 + x * 4;
      rows[p] = r; rows[p + 1] = g; rows[p + 2] = b; rows[p + 3] = a;
    }
  }
  const z = new Uint8Array(await new Response(
    new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    ...chunk('IHDR', new Uint8Array([...u32(w), ...u32(h), 8, color, 0, 0, 0]))];
  if (iccp) parts.push(...chunk('iCCP', new Uint8Array([110, 0, 0, 120, 156, 3, 0, 0, 0, 0, 1])));
  parts.push(...chunk('IDAT', z), ...chunk('IEND', new Uint8Array(0)));
  return cat(parts);
}

const SPEC = { id: 'test', w: 16, h: 16, frames: 1, colors: 20 };
const STRIP = { id: 'strip', w: 16, h: 16, frames: 4, strip: true, colors: 16 };
const solid = (x, y) => y < 10 ? [232, 193, 112, 255] : [0, 0, 0, 0];

let pass = 0, fail = 0;
const t = async (name, bytes, spec, expectOk, expectId) => {
  const r = await validate(bytes, spec);
  const hit = expectId ? r.blocking.some(c => c.id === expectId) : true;
  const good = r.ok === expectOk && hit;
  console.log(`${good ? 'ok  ' : 'FAIL'}  ${name}` +
    (good ? '' : `\n        expected ok=${expectOk}${expectId ? ` and ${expectId}` : ''}, ` +
      `got ok=${r.ok} [${r.blocking.map(c => c.id).join(', ')}]`));
  good ? pass++ : fail++;
};

await t('a clean 16x16 passes', await png(16, 16, solid), SPEC, true);
await t('wrong canvas size is rejected', await png(24, 16, solid), SPEC, false, 'canvas.size');
await t('soft alpha is rejected',
  await png(16, 16, (x, y) => y < 10 ? [232, 193, 112, 255] : [0, 0, 0, 128]), SPEC, false, 'alpha.binary');
await t('stale RGB under transparency is rejected',
  await png(16, 16, (x, y) => y < 10 ? [232, 193, 112, 255] : [255, 0, 0, 0]), SPEC, false, 'alpha.clean');
await t('the magenta sentinel is rejected',
  await png(16, 16, (x, y) => (x === 3 && y === 3) ? [255, 0, 255, 255] : solid(x, y)), SPEC, false, 'palette.sentinel');
await t('over the colour cap is rejected',
  await png(16, 16, (x, y) => [x * 16, y * 16, (x + y) * 8, 255]), SPEC, false, 'palette.cap');
await t('a blank canvas is rejected',
  await png(16, 16, () => [0, 0, 0, 0]), SPEC, false, 'content.notBlank');
await t('an embedded ICC profile is rejected',
  await png(16, 16, solid, { iccp: true }), SPEC, false, 'png.iccp');
await t('an RGB png with no alpha channel is rejected',
  await png(16, 16, () => [232, 193, 112, 255], { color: 2 }), SPEC, false, 'png.colorType');
await t('a 4-frame strip passes',
  await png(16, 64, (x, y) => (y % 16) < 12 ? [232, 193, 112, 255] : [0, 0, 0, 0]), STRIP, true);
await t('a strip with a blank frame is rejected',
  await png(16, 64, (x, y) => y < 48 && (y % 16) < 12 ? [232, 193, 112, 255] : [0, 0, 0, 0]), STRIP, false, 'frames.allDrawn');
await t('an indexed png with a transparent index passes',
  await encodeIndexedPNG(16, 16, [0x2e222f, 0x966c6c, 0xf9c22b], (x, y) => y < 10 ? 2 : 0), SPEC, true);
await t('an indexed png with no transparent index warns but passes for opaque tiles',
  await (async () => { const b = await encodeIndexedPNG(16, 16, [0x2e222f, 0x966c6c], () => 1);
    /* strip the tRNS chunk to simulate a lost transparent colour */
    const s = Buffer.from(b); const i = s.indexOf(Buffer.from('tRNS')); const len = s.readUInt32BE(i - 4);
    return new Uint8Array(Buffer.concat([s.subarray(0, i - 4), s.subarray(i + 4 + len + 4)])); })(),
  { ...SPEC, opaque: true }, true);
const SHELF = { id: 'shelf', w: 32, h: 64, frames: 1, colors: 24, bays: { holds: 'spine', spine: [6, 13], perBay: 3, rects: [[3, 7, 26, 15]] } };
const wood = () => [150, 108, 108, 255];
await t('a flat bay passes', await png(32, 64, wood), SHELF, true);
await t('a hole in a bay is rejected',
  await png(32, 64, (x, y) => (x === 10 && y === 10) ? [0, 0, 0, 0] : wood()), SHELF, false, 'bays.flat');
await t('detail inside a bay is rejected',
  await png(32, 64, (x, y) => (y === 12 && x > 4 && x < 20) ? [x * 9, 40, 40, 255] : wood()), SHELF, false, 'bays.flat');
await t('a bay too small for its spines is rejected',
  await png(32, 64, wood), { ...SHELF, bays: { ...SHELF.bays, rects: [[3, 7, 20, 15]] } }, false, 'bays.fit');
await t('a blank canvas with bays is only blank, not broken',
  await png(32, 64, () => [0, 0, 0, 0]), SHELF, false, 'content.notBlank');
{
  const { isUntouched } = await import('../lib/validate.mjs');
  const r = await validate(await encodeIndexedPNG(16, 64, [0x2e222f], () => 0), STRIP);
  const ok = isUntouched(r);
  console.log(`${ok ? 'ok   ' : 'FAIL '} a blank strip is untouched, not broken`);
  ok ? pass++ : fail++;
}
await t('a non-png is rejected', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), SPEC, false, 'png.signature');

// A pet state's new canvas starts from the tomato: placed in every frame, it passes but is not started.
{
  const { readFileSync, existsSync } = await import('node:fs');
  const { newCanvas, isBaseOnly } = await import('../lib/base.mjs');
  const { parsePNG, loadPalette } = await import('../lib/validate.mjs');
  if (existsSync('art/icon.tomato@1x.png')) {
    const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
    const slot = { id: 'pet.test', class: 'pet.anim', base: { from: 'icon.tomato', at: [4, 4] } };
    const cls = classes[slot.class];
    const canvas = await newCanvas(slot, cls, [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))]);
    const tomato = await parsePNG(new Uint8Array(readFileSync('art/icon.tomato@1x.png')));
    const P = await parsePNG(canvas);
    const placed = [0, 1].every((f) => [...Array(256).keys()].every((i) => {
      const x = i % 16, y = (i / 16) | 0, a = i * 4, b = ((f * 24 + 4 + y) * 24 + 4 + x) * 4;
      return !tomato.px[a + 3] || [0, 1, 2, 3].every((c) => tomato.px[a + c] === P.px[b + c]);
    }));
    const px = P.px.slice(); px[3] = 255;
    const drawnOn = await png(P.meta.w, P.meta.h, (x, y) => [...px.subarray((y * P.meta.w + x) * 4, (y * P.meta.w + x) * 4 + 4)]);
    const ok = placed && P.meta.color === 3 && await isBaseOnly(canvas, slot, cls) && !(await isBaseOnly(drawnOn, slot, cls));
    console.log(`${ok ? 'ok   ' : 'FAIL '} a pet canvas starts from the tomato, and counts as started only once drawn on`);
    ok ? pass++ : fail++;
  }
}

// A strip drawn one frame at a time: split into frames, stacked back, and the last save wins.
{
  const fs = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { parsePNG, loadPalette } = await import('../lib/validate.mjs');
  const F = await import('../lib/frames.mjs');
  const dir = fs.mkdtempSync(join(tmpdir(), 'frames-'));
  fs.mkdirSync(join(dir, 'palette'));
  fs.mkdirSync(join(dir, 'art'));
  fs.copyFileSync('palette/resurrect-64.hex', join(dir, 'palette', 'resurrect-64.hex'));
  const pal = [...loadPalette(fs.readFileSync('palette/resurrect-64.hex', 'utf8'))];
  const rgb = (c) => [c >> 16 & 255, c >> 8 & 255, c & 255, 255];
  const cls = { w: 8, h: 8, frames: 2, strip: true, colors: 16 };
  const id = 'test.anim';
  const strip = join(dir, 'art', `${id}@1x.png`);
  // Frame 1 a dot at (2,2), frame 2 a dot at (5,5); the rest transparent.
  const paint = (dots) => { const px = new Uint8Array(8 * 16 * 4); for (const [x, y, c] of dots) px.set(rgb(c), (y * 8 + x) * 4); return px; };
  const read = async (f) => (await parsePNG(new Uint8Array(fs.readFileSync(f)))).px;
  const at = (f, ms) => fs.utimesSync(f, new Date(ms), new Date(ms));
  const ok = [];
  const check = (name, cond) => { ok.push([name, cond]); };
  const t0 = Date.now() - 60_000;

  fs.writeFileSync(strip, await F.encodePixels(8, 16, paint([[2, 2, pal[0]], [5, 13, pal[1]]]), pal));
  at(strip, t0);
  check('frames are made from the strip', await F.syncFrames(id, cls, { dir }) === 'made');
  const f1 = await read(F.frameFile(id, 0, dir)), f2 = await read(F.frameFile(id, 1, dir));
  check('each frame is its slice of the strip', f1[(2 * 8 + 2) * 4 + 3] === 255 && f2[(5 * 8 + 5) * 4 + 3] === 255 && f1.length === 8 * 8 * 4);
  check('frames made, nothing to do again', await F.syncFrames(id, cls, { dir }) === 'same');

  // A save of frame 2 is stacked into the strip; frame 1's half is unchanged.
  fs.writeFileSync(F.frameFile(id, 1, dir), await F.encodePixels(8, 8, paint([[1, 6, pal[2]]]).subarray(0, 8 * 8 * 4), pal));
  check('a saved frame is stacked into the strip', await F.joinFrames(id, cls, dir) === true);
  const s1 = await read(strip);
  check('the strip has the new frame 2 and the old frame 1', s1[((8 + 6) * 8 + 1) * 4 + 3] === 255 && s1[((8 + 5) * 8 + 5) * 4 + 3] === 0 && s1[(2 * 8 + 2) * 4 + 3] === 255);
  check('stacking the same frames again writes nothing', await F.joinFrames(id, cls, dir) === false);

  // The strip saved after the frames wins: split again, the old frames kept.
  fs.writeFileSync(strip, await F.encodePixels(8, 16, paint([[0, 0, pal[3]], [7, 15, pal[3]]]), pal));
  at(F.frameFile(id, 0, dir), t0); at(F.frameFile(id, 1, dir), t0); at(strip, t0 + 10_000);
  check('a desk starting up never splits', await F.syncFrames(id, cls, { dir, split: false }) === 'same' && (await read(F.frameFile(id, 0, dir)))[0 + 3] === 0);
  check('a newer strip is split into the frames', await F.syncFrames(id, cls, { dir }) === 'split' && (await read(F.frameFile(id, 0, dir)))[3] === 255);
  check('the frames it replaced are kept', fs.readdirSync(F.framesDir(id, dir)).some((n) => n.startsWith('replaced-')));

  // Frames saved after the strip win: stacked into it.
  fs.writeFileSync(F.frameFile(id, 0, dir), await F.encodePixels(8, 8, paint([[4, 4, pal[4]]]).subarray(0, 8 * 8 * 4), pal));
  at(strip, t0); at(F.frameFile(id, 0, dir), t0 + 20_000);
  check('newer frames are stacked into the strip', await F.syncFrames(id, cls, { dir }) === 'joined' && (await read(strip))[(4 * 8 + 4) * 4 + 3] === 255);

  fs.writeFileSync(join(F.framesDir(id, dir), 'frame-3.png'), fs.readFileSync(F.frameFile(id, 0, dir)));
  check('a frame beyond the class is named, never stacked', F.extraFrames(id, cls, dir).join() === 'frame-3.png');
  check('only strips of frames are drawn frame by frame', F.isFramed(cls) && !F.isFramed({ ...cls, frames: 1 }) && !F.isFramed({ w: 8, h: 8, frames: 1 }));
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [name, good] of ok) { console.log(`${good ? 'ok   ' : 'FAIL '} ${name}`); good ? pass++ : fail++; }
}

// Better places to start from: a strip's own frames in turn, a mirror, the first base that is drawn.
{
  const fs = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { newCanvas, isBaseOnly, baseFrames } = await import('../lib/base.mjs');
  const { checkSlot } = await import('../lib/check.mjs');
  const { parsePNG, loadPalette } = await import('../lib/validate.mjs');
  const { encodePixels } = await import('../lib/frames.mjs');
  const pal = [...loadPalette(fs.readFileSync('palette/resurrect-64.hex', 'utf8'))];
  const dir = fs.mkdtempSync(join(tmpdir(), 'base-'));
  for (const d of ['art', 'slots']) fs.mkdirSync(join(dir, d));
  const classes = { two: { w: 8, h: 8, frames: 2, strip: true, colors: 16 }, four: { w: 8, h: 8, frames: 4, strip: true, colors: 16 }, one: { w: 8, h: 8, frames: 1, colors: 16 } };
  fs.writeFileSync(join(dir, 'classes.json'), JSON.stringify({ classes }));
  const slots = {
    plain: { id: 'plain', class: 'one' },
    right: { id: 'right', class: 'two', base: { from: 'plain' } },
    left: { id: 'left', class: 'four', base: [{ from: 'right', flip: true }, { from: 'plain' }] },
  };
  for (const s of Object.values(slots)) fs.writeFileSync(join(dir, 'slots', `${s.id}.json`), JSON.stringify(s));
  // Dots as [x, y] over the whole strip, each in a colour of its own row so rows tell apart.
  const save = async (id, h, dots) => { const px = new Uint8Array(8 * h * 4); for (const [x, y] of dots) px.set([pal[2] >> 16 & 255, pal[2] >> 8 & 255, pal[2] & 255, 255], (y * 8 + x) * 4); fs.writeFileSync(join(dir, 'art', `${id}@1x.png`), await encodePixels(8, h, px, pal)); };
  const dots = async (bytes) => { const P = await parsePNG(bytes); const out = []; for (let i = 0; i < P.px.length / 4; i++) if (P.px[i * 4 + 3]) out.push(`${i % 8},${(i / 8) | 0}`); return out.join(' '); };
  const ok = [];
  await save('plain', 8, [[1, 1], [2, 1], [1, 2]]);
  await save('right', 16, [[1, 1], [2, 1], [1, 2], [1, 9], [2, 9], [1, 10]]);
  const early = await newCanvas(slots.left, classes.four, pal, dir);
  ok.push(['a base nobody has drawn on yet is passed over for the next', await dots(early) === [0, 8, 16, 24].map((y) => `1,${y + 1} 2,${y + 1} 1,${y + 2}`).join(' ')]);
  await save('right', 16, [[0, 0], [1, 0], [2, 0], [0, 9], [1, 9]]);
  const later = await newCanvas(slots.left, classes.four, pal, dir);
  ok.push(['a strip starts another frame by frame, in a mirror', await dots(later) === '5,0 6,0 7,0 6,9 7,9 5,16 6,16 7,16 6,25 7,25']);
  ok.push(['a canvas made before a better base was drawn is still only a base', await isBaseOnly(early, slots.left, classes.four, dir) && await isBaseOnly(later, slots.left, classes.four, dir)]);
  const P = await parsePNG(later);
  P.px.set([0, 0, 0, 255], (12 * 8 + 3) * 4);
  const drawn = await encodePixels(8, 32, P.px, pal);
  const r = await checkSlot(drawn, slots.left, classes.four, { dir });
  ok.push(['frames still as they began are named, and block nothing', r.ok && r.warnings.some((c) => c.id === 'frames.moved' && c.value === 'frame 1, 3, 4 still as it began') && (await baseFrames(drawn, slots.left, classes.four, dir)).join() === '0,2,3']);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [name, good] of ok) { console.log(`${good ? 'ok   ' : 'FAIL '} ${name}`); good ? pass++ : fail++; }
}

// The font: a ruled sheet has no letters on it; ink is read cell by cell; the file is a font that says so.
{
  const { readFileSync } = await import('node:fs');
  const { newCanvas, isBaseOnly } = await import('../lib/base.mjs');
  const { checkSlot } = await import('../lib/check.mjs');
  const { parsePNG, loadPalette } = await import('../lib/validate.mjs');
  const { encodePixels } = await import('../lib/frames.mjs');
  const F = await import('../lib/font.mjs');
  const pal = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const cls = classes['font.sheet'];
  const ok = [];
  const sheets = ['font.upper', 'font.lower', 'font.marks'].map((id) => JSON.parse(readFileSync(`slots/${id}.json`, 'utf8')));
  ok.push(['every letter has one cell, and the sheets are the size the class says', sheets.every((s) => new Set(s.chars).size === s.chars.length && s.chars.length <= 26 && F.sheetSize(s.chars.length).w === cls.w && F.sheetSize(s.chars.length).h === cls.h)]);
  ok.push(['the sheets and the digits hold every letter the app waits for', F.NEEDED.every((c) => '0123456789:.'.includes(c) || sheets.some((s) => s.chars.includes(c)))]);
  const slot = sheets[0];
  const page = await newCanvas(slot, cls, pal);
  const blank = await checkSlot(page, slot, cls);
  ok.push(['a ruled sheet is a page, not a drawing', await isBaseOnly(page, slot, cls) && blank.letters.drawn === 0 && !blank.ok && blank.blocking.every((c) => c.id === 'letters.all')]);
  // An L in L's cell, three pixels wide and drawn off to the side; a smudge on the rule beside it.
  const P = await parsePNG(page);
  const ink = (x, y) => P.px.set([0x2e, 0x22, 0x2f, 255], (y * cls.w + x) * 4);
  const cx = 11 * F.CELL.w + F.CELL.x, cy = F.CELL.y;
  for (let r = 2; r <= 8; r++) ink(cx + 2, cy + r);
  ink(cx + 3, cy + 8); ink(cx + 4, cy + 8); ink(11 * F.CELL.w, cy + 3);
  const one = await checkSlot(await encodePixels(cls.w, cls.h, P.px, pal), slot, cls);
  const L = F.readSheet(P.px, cls.w, slot.chars);
  ok.push(['a letter is read from its cell, as wide as it is drawn, and the rule is never ink', one.letters.drawn === 1 && L.get('L').w === 3 && L.get('L').ink.length === 9 && one.letters.missing === slot.chars.replace('L', '')]);
  const paths = F.outline(L.get('L').ink);
  ok.push(['its outline is one closed path of six corners', paths.length === 1 && paths[0].length === 6]);
  const ring = F.outline([[0, 2], [1, 2], [2, 2], [0, 3], [2, 3], [0, 4], [1, 4], [2, 4]]);
  const area = (p) => p.reduce((n, [x, y], i) => { const [X, Y] = p[(i + 1) % p.length]; return n + x * Y - X * y; }, 0) / 2;
  ok.push(['a hole goes round the other way', ring.length === 2 && ring.map(area).sort((a, b) => a - b).join() === '-9,1']);
  const file = F.buildFont(L);
  const v = new DataView(file.buffer);
  let sum = 0;
  for (let i = 0; i < file.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  const sizes = Object.fromEntries([...Array(v.getUint16(4)).keys()].map((i) => [String.fromCharCode(...file.subarray(12 + i * 16, 16 + i * 16)), v.getUint32(12 + i * 16 + 12)]));
  ok.push(['the font file adds up', sum === 0xb1b0afba && sizes.head === 54 && sizes.hhea === 36 && sizes.maxp === 32 && sizes['OS/2'] === 96 && sizes.post === 32 && sizes.hmtx === 12]);
  const digits = new Uint8Array(72 * 8 * 4);
  for (let y = 0; y < 7; y++) { digits[(y * 72 + 6 + 2) * 4 + 3] = 255; digits[(y * 72 + 11 * 6) * 4 + 3] = y === 6 ? 255 : 0; }
  const D = F.readDigits(digits, 72);
  ok.push(['digits are all one width, a dot is its own', D.get('1').w === 5 && D.get('1').ink[0][1] === F.ROWS.cap && D.get('.').w === 1 && D.get('.').ink[0][1] === F.ROWS.base]);
  for (const [name, good] of ok) { console.log(`${good ? 'ok   ' : 'FAIL '} ${name}`); good ? pass++ : fail++; }
}

// Every slot says what the desk needs of it, and a strip that says how long its frames stay says so for each.
{
  const { readFileSync, readdirSync } = await import('node:fs');
  const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
  const bad = [];
  const slots = readdirSync('slots').map((f) => [f, JSON.parse(readFileSync(`slots/${f}`, 'utf8'))]);
  for (const [f, s] of slots) {
    const c = classes[s.class];
    if (`${s.id}.json` !== f || !c || !s.brief || !s.use) bad.push(f);
    else if ((s.ms && s.ms.length !== c.frames) || (s.poses && s.poses.length !== c.frames)) bad.push(`${f}: ${c.frames} frames`);
    else if ([s.base ?? []].flat().some((b) => b.from && !slots.some(([, o]) => o.id === b.from))) bad.push(`${f}: base`);
  }
  console.log(`${bad.length ? 'FAIL ' : 'ok   '} every slot is whole${bad.length ? `: ${bad.join(', ')}` : ''}`);
  bad.length ? fail++ : pass++;
}

// The desk's sync between two clones of one remote: work in progress travels on desk-wip and comes
// back on the other computer; a slot marked done goes to main; a drawing changed here is never
// overwritten by the other computer's.
{
  const fs = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { execFileSync } = await import('node:child_process');
  const { loadPalette } = await import('../lib/validate.mjs');
  const F = await import('../lib/frames.mjs');
  const { createSync, WIP_BRANCH } = await import('../lib/sync.mjs');
  const here = process.cwd();
  const top = fs.mkdtempSync(join(tmpdir(), 'sync-'));
  const remote = join(top, 'remote.git'), A = join(top, 'a'), B = join(top, 'b');
  const id = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const ok = [];
  const check = (name, good) => ok.push([name, !!good]);
  const quiet = () => {};
  try {
    git(top, 'init', '--quiet', '--bare', '-b', 'main', remote);
    fs.mkdirSync(join(A, 'slots'), { recursive: true });
    fs.mkdirSync(join(A, 'art'));
    fs.mkdirSync(join(A, 'palette'));
    fs.copyFileSync('classes.json', join(A, 'classes.json'));
    fs.copyFileSync('palette/resurrect-64.hex', join(A, 'palette', 'resurrect-64.hex'));
    const avatarSlot = { id: 'vt.test', section: 'avatar', class: 'vt.part', order: 1, status: 'open', blocks: 'later' };
    fs.writeFileSync(join(A, 'slots/vt.test.json'), JSON.stringify(avatarSlot));
    for (const s of ['icon.a', 'icon.b']) fs.writeFileSync(join(A, 'slots', `${s}.json`), JSON.stringify({ id: s, class: 'icon', status: 'open', blocks: 'today', brief: 'b', use: 'u' }, null, 2) + '\n');
    fs.writeFileSync(join(A, '.gitignore'), '.desk/\n');
    git(top, 'init', '--quiet', '-b', 'main', A);
    git(A, 'add', '-A');
    git(A, ...id, 'commit', '--quiet', '-m', 'start');
    git(A, 'remote', 'add', 'origin', remote);
    git(A, 'push', '--quiet', '-u', 'origin', 'main');
    git(top, 'clone', '--quiet', remote, B);

    const pal = [...loadPalette(fs.readFileSync('palette/resurrect-64.hex', 'utf8'))];
    // A 5x5 block (more than the 3% a canvas needs to count as drawn on) at (x, y), in colours from the palette.
    const draw = async (x0, y0, colours, alpha = 255) => {
      const px = new Uint8Array(16 * 16 * 4);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
        const c = colours[(x + y) % colours.length];
        px.set([c >> 16 & 255, c >> 8 & 255, c & 255, alpha], ((y0 + y) * 16 + x0 + x) * 4);
      }
      return F.encodePixels(16, 16, px, pal);
    };
    const passing = await draw(4, 4, [pal[1], pal[2], pal[3]]);
    const at = async (root, fn) => { process.chdir(root); try { return await fn(); } finally { process.chdir(here); } };
    const syncA = createSync({ root: A, log: quiet });
    const syncB = createSync({ root: B, log: quiet });

    // A draws icon.a (passes, not marked done): in progress, so desk-wip, never main.
    fs.writeFileSync(join(A, 'art', 'icon.a@1x.png'), passing);
    await at(A, () => syncA.start());
    const wipFiles = git(A, 'ls-tree', '-r', '--name-only', `origin/${WIP_BRANCH}`);
    const wipDesk = JSON.parse(git(A, 'show', `origin/${WIP_BRANCH}:desk.json`));
    check('sync: a drawing in progress goes to desk-wip with a desk.json naming it', syncA.status.state === 'ok' && wipFiles.includes('art/icon.a@1x.png') && wipDesk.wip.join() === 'icon.a' && wipDesk.slots.find((s) => s.id === 'icon.a').phase === 'passing');
    check('sync: main never gets work in progress', !git(A, 'ls-tree', '-r', '--name-only', 'origin/main').includes('art/icon.a'));

    // B starts: the drawing comes back, to carry on.
    await at(B, () => syncB.start());
    check('sync: another computer gets the drawing in progress', fs.existsSync(join(B, 'art', 'icon.a@1x.png')) && fs.readFileSync(join(B, 'art', 'icon.a@1x.png')).equals(passing));

    // B marks it done: the slot and its art go to main.
    const slotB = join(B, 'slots', 'icon.a.json');
    fs.writeFileSync(slotB, JSON.stringify({ ...JSON.parse(fs.readFileSync(slotB, 'utf8')), status: 'done', blocks: 'app' }, null, 2) + '\n');
    syncB.touched('icon.a', 'done');
    await at(B, () => syncB.now());
    const mainFiles = git(B, 'ls-tree', '-r', '--name-only', 'origin/main');
    check('sync: Mark done commits the slot and its art to main', syncB.status.state === 'ok' && mainFiles.includes('art/icon.a@1x.png') && git(B, 'log', '-1', '--format=%s', 'origin/main') === 'Art desk: icon.a done');
    check('sync: nothing is left in progress after', JSON.parse(git(B, 'show', `origin/${WIP_BRANCH}:desk.json`)).wip.length === 0);

    // A still has an untracked copy, drawn on since: pulling moves it aside rather than failing or overwriting.
    const drawnOn = await draw(6, 6, [pal[4], pal[5], pal[6]]);
    fs.writeFileSync(join(A, 'art', 'icon.a@1x.png'), drawnOn);
    await at(A, () => syncA.now());
    const kept = fs.existsSync(join(A, '.desk', 'kept')) ? fs.readdirSync(join(A, '.desk', 'kept')).map((d) => join(A, '.desk', 'kept', d, 'art', 'icon.a@1x.png')) : [];
    check('sync: a pull over an untracked copy keeps that copy aside', syncA.status.state === 'ok' && git(A, 'rev-parse', 'HEAD') === git(A, 'rev-parse', 'origin/main') && kept.some((f) => fs.existsSync(f) && fs.readFileSync(f).equals(drawnOn)) && fs.readFileSync(join(A, 'art', 'icon.a@1x.png')).equals(passing));

    const avatarFile = 'art/vt.test@1x.png';
    const dots = await encodeIndexedPNG(64, 64, pal, (x, y) => x === 29 && y === 47 ? 1 : 0);
    fs.writeFileSync(join(A, avatarFile), dots);
    await at(A, () => syncA.now());
    const wip = JSON.parse(git(A, 'show', `origin/${WIP_BRANCH}:desk.json`));
    check('sync: the avatar travels in desk-wip without joining the app list',
      wip.wip.join() === avatarSlot.id && wip.avatar.slots[0].phase === 'passing' && !wip.slots.some(s => s.id === avatarSlot.id));
    await at(B, () => syncB.now());
    check('sync: another computer gets the avatar strip', fs.readFileSync(join(B, avatarFile)).equals(dots));
    fs.writeFileSync(join(B, 'slots/vt.test.json'), JSON.stringify({ ...avatarSlot, status: 'done' }));
    syncB.touched(avatarSlot.id, 'done');
    await at(B, () => syncB.now());
    check('sync: a finished avatar strip goes to main', git(B, 'ls-tree', '-r', '--name-only', 'origin/main').includes(avatarFile));
    await at(A, () => syncA.now());

    // A draws icon.b, not passing (soft alpha); B has drawn its own icon.b meanwhile: B's stays.
    const broken = await draw(2, 2, [pal[5]], 128);
    const mineB = await draw(8, 8, [pal[6], pal[7]]);
    fs.writeFileSync(join(A, 'art', 'icon.b@1x.png'), broken);
    await at(A, () => syncA.now());
    check('sync: a drawing that does not pass yet travels too', git(A, 'ls-tree', '-r', '--name-only', `origin/${WIP_BRANCH}`).includes('art/icon.b@1x.png'));
    fs.writeFileSync(join(B, 'art', 'icon.b@1x.png'), mineB);
    await at(B, () => syncB.now());
    check('sync: a drawing changed here is never replaced by the other computer\'s', fs.readFileSync(join(B, 'art', 'icon.b@1x.png')).equals(mineB));
  } catch (e) {
    check(`sync: ${e.message.split('\n')[0]}`, false);
  } finally {
    process.chdir(here);
    fs.rmSync(top, { recursive: true, force: true });
  }
  for (const [name, good] of ok) { console.log(`${good ? 'ok   ' : 'FAIL '} ${name}`); good ? pass++ : fail++; }
}

// ---- examples: what each drawing should show, beside its slot
{
  const fs = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { execFileSync } = await import('node:child_process');
  const { cell, example, lettersExample } = await import('../desk/examples.js');
  const { petNames, petSheet, sheetsIn } = await import('../lib/codexpets.mjs');
  const { slotStates } = await import('../lib/deskstate.mjs');
  const say = (name, good) => { console.log(`${good ? 'ok   ' : 'FAIL '} ${name}`); good ? pass++ : fail++; };

  const open = (await slotStates()).filter((s) => s.phase !== 'done');
  const none = open.filter((s) => !s.like && !s.sketch && !lettersExample(s)).map((s) => s.id);
  say(`examples: every slot still to draw has a picture of what it should show${none.length ? `, but ${none.join(', ')}` : ''}`, !none.length);
  const pets = open.filter((s) => s.like?.pet);
  const bad = pets.filter((s) => (s.framed && s.like.frames.length !== s.frames) || s.like.frames.concat(s.like.face ?? []).some((r) => { const c = cell(r); return !(c.row >= 0 && c.row < 11 && c.col >= 0 && c.col < 8); })).map((s) => s.id);
  say(`examples: one cell of the sheet for every frame${bad.length ? `, but ${bad.join(', ')}` : ''}`, pets.length > 0 && !bad.length);
  say('examples: a look past the eighth is on the row under, a ~ is a mirror', JSON.stringify([cell('gaze/10'), cell('jumping/2~')]) === JSON.stringify([{ col: 2, row: 10, flip: false }, { col: 2, row: 4, flip: true }]));
  const idle = pets.find((s) => s.id === 'pet.tomato.idle') ?? pets[0];
  say('examples: a computer without the app says so and breaks nothing', example(idle, { codex: [] }, false).missing === true && example(idle, { codex: ['dewey'] }, false).one(0, 100).includes('/codex/dewey.webp'));

  // The packed file they come out of, made here: a header, then the bytes, the whole sheet beside its first row.
  const dir = fs.mkdtempSync(join(tmpdir(), 'pets-'));
  const small = Buffer.from('RIFF0000WEBPsmall'), big = Buffer.from('RIFF0000WEBPthe whole sheet');
  const header = Buffer.from(JSON.stringify({ files: { webview: { files: { assets: { files: { 'null-signal-spritesheet-v5.0a1b.webp': { size: small.length, offset: '0' }, 'null-signal-spritesheet-v5.ffee.webp': { size: big.length, offset: String(small.length) }, 'other.webp': { size: 4, offset: '0' } } } } } } }));
  const padded = Math.ceil(header.length / 4) * 4;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(padded + 8, 4); head.writeUInt32LE(padded + 4, 8); head.writeUInt32LE(header.length, 12);
  const file = join(dir, 'webview.asar');
  fs.writeFileSync(file, Buffer.concat([head, header, Buffer.alloc(padded - header.length), small, big]));
  const found = sheetsIn(file);
  const at = found.get('null-signal');
  say('examples: the whole sheet is found in the app, not its small one', found.size === 1 && fs.readFileSync(file).subarray(at.at, at.at + at.size).equals(big));
  fs.rmSync(dir, { recursive: true, force: true });
  if (petNames().length) say('examples: the pets of the ChatGPT app on this computer can be read', petNames().every((n) => petSheet(n)?.length > 100_000));

  const kept = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => /\.(webp|asar)$|spritesheet/i.test(f));
  say(`examples: none of Codex's drawings is in this repository${kept.length ? `, but ${kept.join(', ')}` : ''}`, !kept.length);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
