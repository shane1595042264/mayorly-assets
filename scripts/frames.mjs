/**
 * A strip's frames as PNGs of their own, so each frame is drawn on a canvas its own size, its middle
 * the canvas's middle:
 *
 *   npm run frames -- pet.tomato.work
 *
 * Splits art/<id>@1x.png into work/<id>/frame-1.png, frame-2.png... (once: a frame already there is
 * never overwritten), opens the first in Aseprite, which offers to load the numbered files as one
 * animation (every frame on the timeline, onion skin, playback; saving writes each frame's file
 * back), then stacks them back into art/<id>@1x.png on every save, top to bottom, so the validator, the desk, the hook and the app read the strip as before.
 * The frames are working copies (work/ is ignored by git); the strip in art/ is the drawing. Pixels
 * are moved whole, never changed. Ctrl+C stops it.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { canvasOf, loadPalette, parsePNG } from '../lib/validate.mjs';
import { encodeIndexedPNG, encodePNG } from '../lib/png.mjs';
import { findAseprite, openFile } from '../lib/open.mjs';

const id = process.argv[2];
const noOpen = process.argv.includes('--no-open');
if (!id || !/^[\w.-]+$/.test(id) || !existsSync(`slots/${id}.json`)) {
  console.error(`usage: npm run frames -- <slot id>   (no slot "${id ?? ''}")`);
  process.exit(1);
}
const { classes } = JSON.parse(readFileSync('classes.json', 'utf8'));
const slot = JSON.parse(readFileSync(`slots/${id}.json`, 'utf8'));
const cls = classes[slot.class];
if (!cls?.strip || !(cls.frames > 1)) {
  console.error(`${id} is one picture, not a strip of frames: draw art/${id}@1x.png as it is.`);
  process.exit(1);
}
const { w, h } = canvasOf(cls);
const fh = h / cls.frames;
const strip = `art/${id}@1x.png`;
const dir = join('work', id);
const frameFile = (f) => join(dir, `frame-${f + 1}.png`);
const master = [...loadPalette(readFileSync('palette/resurrect-64.hex', 'utf8'))];
const log = (m) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${m}`);

/** RGBA pixels as an indexed PNG with the master palette (and any colour beyond it after), or RGBA when that cannot hold them. */
async function encode(width, height, px) {
  const rgba = () => encodePNG(width, height, (x, y) => [...px.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]);
  const pal = [...master];
  const at = new Map(pal.map((c, i) => [c, i + 1]));
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a !== 0 && a !== 255) return rgba();
    const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    if (a && !at.has(c)) { pal.push(c); at.set(c, pal.length); }
  }
  if (pal.length > 255) return rgba();
  return encodeIndexedPNG(width, height, pal, (x, y) => {
    const o = (y * width + x) * 4;
    return px[o + 3] ? at.get((px[o] << 16) | (px[o + 1] << 8) | px[o + 2]) : 0;
  });
}

async function pixels(file, width, height) {
  const P = await parsePNG(new Uint8Array(readFileSync(file)));
  if (P.error || !P.px) throw new Error(`${file}: ${P.error ?? P.noPixels}`);
  if (P.meta.w !== width || P.meta.h !== height) throw new Error(`${file} is ${P.meta.w}x${P.meta.h}, not ${width}x${height}: keep the canvas size`);
  return P.px;
}

/** The strip into one PNG per frame, each frame that has none yet. */
async function split() {
  mkdirSync(dir, { recursive: true });
  const px = existsSync(strip) ? await pixels(strip, w, h) : new Uint8Array(w * h * 4);
  for (let f = 0; f < cls.frames; f++) {
    if (existsSync(frameFile(f))) continue;
    writeFileSync(frameFile(f), await encode(w, fh, px.subarray(f * fh * w * 4, (f + 1) * fh * w * 4)));
    log(`made ${frameFile(f)} (${w}x${fh}) from frame ${f + 1} of the strip`);
  }
}

/** The frames stacked back into the strip, when they make a different picture from the one there. */
async function join_() {
  const px = new Uint8Array(w * h * 4);
  for (let f = 0; f < cls.frames; f++) px.set(await pixels(frameFile(f), w, fh), f * fh * w * 4);
  const now = existsSync(strip) ? await pixels(strip, w, h).catch(() => null) : null;
  if (now && now.length === px.length && now.every((v, i) => v === px[i])) return false;
  writeFileSync(strip, await encode(w, h, px));
  return true;
}

function openAseprite(files) {
  const app = findAseprite();
  if (!app) { files.forEach(openFile); return; }
  if (process.platform !== 'win32') {
    spawn(process.platform === 'darwin' ? 'open' : app, process.platform === 'darwin' ? ['-a', app, ...files] : files, { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  // Through Explorer, as the desk does: a terminal inside a packaged app gives its children a private AppData.
  mkdirSync('.desk', { recursive: true });
  for (const f of readdirSync('.desk')) if (f.endsWith('.vbs') && Date.now() - statSync(join('.desk', f)).mtimeMs > 60_000) rmSync(join('.desk', f), { force: true });
  const line = [app, ...files.map((f) => resolve(f))].map((p) => `""${p}""`).join(' ');
  const vbs = resolve('.desk', `open-${Date.now()}.vbs`);
  writeFileSync(vbs, `CreateObject("WScript.Shell").Run "${line}", 1, False\r\n`);
  spawn('explorer.exe', [vbs], { detached: true, stdio: 'ignore' }).unref();
}

await split();
const files = Array.from({ length: cls.frames }, (_, f) => frameFile(f));
if (!noOpen) {
  // The first frame only: Aseprite sees the numbered files and offers to load them as one animation,
  // every frame on the timeline (Agree), with onion skin and playback; saving writes each frame back.
  openAseprite([files[0]]);
  log(`opened ${files[0]} in Aseprite: Agree to load the ${cls.frames} frames as an animation. Close the ${strip} tab if it is open, so it is not saved over`);
}
let timer = null;
const run = async (tries = 3) => {
  try {
    if (await join_()) log(`saved: ${strip} stacked from ${cls.frames} frames`);
  } catch (err) {
    // A save caught halfway reads short: try again a moment later.
    if (tries > 1) setTimeout(() => run(tries - 1), 400);
    else log(`not stacked: ${err.message}`);
  }
};
watch(dir, () => { clearTimeout(timer); timer = setTimeout(run, 250); });
log(`watching ${dir}: every save there is stacked into ${strip}. Ctrl+C stops it.`);
