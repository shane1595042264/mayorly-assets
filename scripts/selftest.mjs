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

    // A still has its untracked copy: pulling moves it aside rather than failing or overwriting.
    await at(A, () => syncA.now());
    check('sync: a pull over an untracked copy keeps that copy aside', syncA.status.state === 'ok' && git(A, 'rev-parse', 'HEAD') === git(A, 'rev-parse', 'origin/main') && fs.existsSync(join(A, '.desk', 'kept')));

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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
