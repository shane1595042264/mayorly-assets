/**
 * npm run app on a Mac. Build the desk here, then put a copy in Applications.
 * --no-install stops after signing the copy in .desk/app/.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePNG } from '../lib/png.mjs';
import { loadPalette, parsePNG } from '../lib/validate.mjs';

const script = fileURLToPath(import.meta.url);
const root = dirname(dirname(script));
const out = join(root, '.desk', 'app');
const name = 'Art Desk.app';
const id = 'app.mayorly.artdesk';

// Keep ~ and the version folders for launch time. Homebrew and nvm replace node on upgrade.
export function searchPaths(repo, node, mayorly) {
  const bins = ['/opt/homebrew/bin', '/usr/local/bin'];
  return {
    ArtDeskRepository: repo,
    ArtDeskNode: node,
    ArtDeskFolders: [
      '~/Documents/mayorly-assets', '~/mayorly-assets', '~/Developer/mayorly-assets',
      ...(mayorly ? [posix.join(posix.dirname(mayorly), 'mayorly-assets')] : []),
      '~/Documents/Mayorly/mayorly-assets', '~/Mayorly/mayorly-assets',
    ],
    ArtDeskNeighbors: ['~/Projects/Mayorly', '~/Code/Mayorly', '~/Documents/GitHub/Mayorly'],
    ArtDeskBins: [...bins, '~/.volta/bin'],
    ArtDeskVersions: ['~/.nvm/versions/node', '~/.local/share/mise/installs/node'],
    ArtDeskPath: [...bins, '/usr/bin', '/bin', '/usr/sbin', '/sbin'],
  };
}

export function infoPlist(paths) {
  const string = (s) => `<string>${s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</string>`;
  const values = {
    CFBundleName: 'Art Desk', CFBundleDisplayName: 'Art Desk', CFBundleExecutable: 'Art Desk',
    CFBundleIdentifier: id, CFBundlePackageType: 'APPL', CFBundleIconFile: 'ArtDesk.icns',
    CFBundleVersion: '1', CFBundleShortVersionString: '1.0', LSMinimumSystemVersion: '14.0',
    LSApplicationCategoryType: 'public.app-category.graphics-design',
    NSDocumentsFolderUsageDescription: 'Art Desk needs your Documents folder because the desk and your drawings are kept there.',
    ...paths,
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${Object.entries(values).map(([key, v]) => `  <key>${key}</key>${Array.isArray(v) ? '<array>' + v.map(string).join('') + '</array>' : string(v)}`).join('\n')}
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>CFBundleURLTypes</key>
  <array><dict>
    <key>CFBundleURLName</key><string>${id}</string>
    <key>CFBundleURLSchemes</key><array><string>mayorly-art</string></array>
  </dict></array>
</dict>
</plist>
`;
}

export async function iconSource() {
  const custom = join(root, 'art/icon.artdesk@1x.png');
  const file = existsSync(custom) ? custom : join(root, 'art/icon.tomato@1x.png');
  const drawing = await parsePNG(readFileSync(file));
  if (!drawing.px) throw new Error(`Could not read ${file}.`);
  const palette = [...loadPalette(readFileSync(join(root, 'palette/resurrect-64.hex'), 'utf8'))];
  if (palette.length !== 64) throw new Error('The desk icon needs all 64 colours.');
  return { drawing, palette };
}

// Compose every size separately. Resizing a finished icon would blur the drawing.
export function iconPNG(size, { drawing, palette }) {
  const { meta: { w, h }, px } = drawing;
  const scale = Math.max(1, Math.floor(size / (2 * Math.max(w, h))));
  const left = Math.floor((size - w * scale) / 2), top = Math.floor((size - h * scale) / 2);
  const pad = size / 16, side = size - 2 * pad, corner = side * 0.21;
  const disc = Math.max(side * 0.33, Math.max(w, h) * scale / 2);
  const board = palette.map((c) => [c >> 16, c >> 8 & 255, c & 255].map((v) => Math.round(v * 0.72)));
  const edge = (d) => Math.max(0, d - side / 2 + corner);
  const cell = (p) => Math.floor((p + 0.5 - pad) * 8 / side);
  return encodePNG(size, size, (x, y) => {
    const dx = Math.abs(x + 0.5 - size / 2), dy = Math.abs(y + 0.5 - size / 2);
    if (edge(dx) ** 2 + edge(dy) ** 2 > corner ** 2) return [0, 0, 0, 0];
    const u = Math.floor((x - left) / scale), v = Math.floor((y - top) / scale);
    const i = (v * w + u) * 4;
    if (u >= 0 && u < w && v >= 0 && v < h && px[i + 3]) return px.subarray(i, i + 4);
    if (dx * dx + dy * dy <= disc * disc) return [11, 12, 14, 255];
    return [...board[cell(y) * 8 + cell(x)], 255];
  });
}

async function makeIcon(resources, temp) {
  const source = await iconSource();
  const set = join(temp, 'ArtDesk.iconset');
  mkdirSync(set);
  const rendered = new Map();
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = size * scale;
      if (!rendered.has(pixels)) rendered.set(pixels, await iconPNG(pixels, source));
      const file = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`;
      writeFileSync(join(set, file), rendered.get(pixels));
    }
  }
  const file = join(resources, 'ArtDesk.icns');
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', '-o', file, set]);
  // Check that macOS can read the full size back out of the icon.
  const sizes = execFileSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
  if (!/pixelWidth: 1024/.test(sizes) || !/pixelHeight: 1024/.test(sizes)) throw new Error('The large desk icon is missing.');
}

export function signingIdentity(list) {
  const all = [...list.matchAll(/^\s*\d+\)\s+([0-9a-f]{40})\s+"([^"]+)"/gim)];
  return all.find(([, , n]) => n.startsWith('Developer ID Application:'))?.[1]
    ?? all.find(([, , n]) => n === 'Mayorly Local')?.[1] ?? '-';
}

function sign(app) {
  const result = spawnSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  const identity = signingIdentity(result.stdout ?? '');
  // Neither an error from codesign nor its command line should print an identity.
  const signed = spawnSync('/usr/bin/codesign', ['--force', '--timestamp=none', '--sign', identity, app], { stdio: 'ignore' });
  if (signed.status !== 0) throw new Error('Could not sign Art Desk.');
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', app], { stdio: 'ignore' });
  console.log(identity === '-' ? 'Signed Art Desk ad hoc.' : 'Signed Art Desk with a local certificate.');
}

// Both bundles are on the same volume. Keep the old one until its replacement is in place.
function replace(staged, folder) {
  const dest = join(folder, name);
  const previous = join(dirname(staged), 'previous');
  if (existsSync(dest)) {
    const plist = join(dest, 'Contents/Info.plist');
    const old = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', plist], { encoding: 'utf8' });
    if (old.stdout?.trim() !== id) throw new Error(`Another app is already at ${dest}.`);
    renameSync(dest, previous);
  }
  try {
    renameSync(staged, dest);
  } catch (e) {
    if (existsSync(previous)) renameSync(previous, dest);
    throw e;
  }
  rmSync(previous, { recursive: true, force: true });
  return dest;
}

// If both renames failed the previous copy is still in the staging folder.
function clean(temp) {
  if (!existsSync(join(temp, 'previous'))) rmSync(temp, { recursive: true, force: true });
}

/**
 * macOS notes every app that ran once, with the link it opens, and keeps the note when the app is gone.
 * One that is no longer to be opened is taken out, or the website's Start may reach it.
 */
export function forget(app) {
  spawnSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-u', app], { stdio: 'ignore' });
}

function install(app, folder) {
  mkdirSync(folder, { recursive: true });
  const temp = mkdtempSync(join(folder, '.art-desk-'));
  try {
    const copy = join(temp, name);
    cpSync(app, copy, { recursive: true });
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', copy], { stdio: 'ignore' });
    return replace(copy, folder);
  } finally {
    clean(temp);
  }
}

async function build() {
  mkdirSync(out, { recursive: true });
  const temp = mkdtempSync(join(out, 'build-'));
  try {
    const app = join(temp, name), contents = join(app, 'Contents');
    const resources = join(contents, 'Resources'), bin = join(contents, 'MacOS');
    mkdirSync(resources, { recursive: true });
    mkdirSync(bin);
    const paths = searchPaths(root, process.execPath, process.env.MAYORLY_APP && resolve(process.env.MAYORLY_APP));
    writeFileSync(join(contents, 'Info.plist'), infoPlist(paths));
    await makeIcon(resources, temp);
    const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
    execFileSync('swiftc', [
      '-parse-as-library', '-target', `${arch}-apple-macosx14.0`, '-strict-concurrency=complete',
      '-module-cache-path', join(out, 'modules'), '-j1', join(root, 'launcher/mac/ArtDesk.swift'),
      '-o', join(bin, 'Art Desk'),
    ], { stdio: 'inherit', env: { ...process.env, TMPDIR: temp } });
    sign(app);
    return replace(app, out);
  } finally {
    clean(temp);
  }
}

async function main() {
  if (process.platform !== 'darwin') {
    console.log('Art Desk.app needs a Mac. Run npm run desk for the browser, or npm run shortcut on Windows.');
    return;
  }
  const hooks = spawnSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: root, stdio: 'ignore' });
  if (hooks.status !== 0) console.warn('Warning: Could not set up the art commit hook. Run npm run setup to try again.');
  const app = await build();
  if (process.argv.includes('--no-install')) return console.log(`Built ${app}`);
  let dest;
  try {
    dest = install(app, '/Applications');
  } catch (e) {
    if (!['EACCES', 'EPERM', 'EROFS'].includes(e.code)) throw e;
    dest = install(app, join(homedir(), 'Applications'));
  }
  // Only the installed one opens the link.
  forget(app);
  rmSync(app, { recursive: true, force: true });
  console.log(`Installed ${dest}. Open Art Desk from Spotlight or the Dock.`);
}

if (process.argv[1] && resolve(process.argv[1]) === script) main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
