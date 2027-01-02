/** npm test. The Mac checks run the program directly, unseen, with a private port and no sync. */
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { parsePNG } from '../lib/validate.mjs';
import { forget, iconPNG, iconSource, infoPlist, searchPaths, signingIdentity } from './app.mjs';

const read = (file) => readFileSync(file, 'utf8');

async function iconTest() {
  const source = await iconSource();
  const hex = read('palette/resurrect-64.hex').trim().split(/\s+/);
  assert.equal(hex.length, 64);
  assert.deepEqual(source.palette, hex.map((s) => parseInt(s, 16)));
  const tomato = await parsePNG(readFileSync('art/icon.tomato@1x.png'));
  const custom = 'art/icon.artdesk@1x.png';
  assert.deepEqual(source.drawing.px, existsSync(custom) ? (await parsePNG(readFileSync(custom))).px : tomato.px);
  const { meta, px } = await parsePNG(await iconPNG(1024, { ...source, drawing: tomato }));
  assert.deepEqual([meta.w, meta.h], [1024, 1024]);
  const pixel = (x, y) => [...px.subarray((y * 1024 + x) * 4, (y * 1024 + x + 1) * 4)];
  assert.equal(pixel(64, 64)[3], 0);
  assert.deepEqual(pixel(512, 240), [11, 12, 14, 255]);
  // The centre covers part of the board. Check each swatch wherever a corner is visible.
  let visible = 0;
  for (const [i, colour] of hex.entries()) {
    const x = 64 + 112 * (i % 8), y = 64 + 112 * Math.floor(i / 8);
    const rgb = colour.match(/../g).map((c) => Math.round(parseInt(c, 16) * 0.72));
    let seen = false;
    for (const dx of [2, 56, 109]) for (const dy of [2, 56, 109]) {
      const p = pixel(x + dx, y + dy);
      if (!p[3] || Math.hypot(x + dx - 512, y + dy - 512) < 298) continue;
      assert.deepEqual(p, [...rgb, 255]);
      seen = true;
    }
    if (seen) visible++;
  }
  assert.ok(visible >= 48);
  const { w, h } = tomato.meta;
  assert.deepEqual([w, h], [16, 16]);
  const pixels = Buffer.from(px.buffer, px.byteOffset, px.byteLength);
  // Every opaque pixel must be one solid 32 by 32 block in the middle.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    if (!tomato.px[i + 3]) continue;
    const expected = Buffer.from(tomato.px.slice(i, i + 4)).readUInt32BE();
    for (let row = 256 + 32 * y; row < 288 + 32 * y; row++) {
      for (let col = 256 + 32 * x; col < 288 + 32 * x; col++) {
        assert.equal(pixels.readUInt32BE(4 * (row * 1024 + col)), expected);
      }
    }
  }
  console.log('PASS  The palette and the original tomato at whole pixels');
}

function launcherTest() {
  const paths = searchPaths('/A & B/assets', '/tools/node', '/projects/Mayorly');
  assert.equal(paths.ArtDeskRepository, '/A & B/assets');
  assert.equal(paths.ArtDeskNode, '/tools/node');
  assert.deepEqual(paths.ArtDeskFolders.slice(0, 4), [
    '~/Documents/mayorly-assets', '~/mayorly-assets', '~/Developer/mayorly-assets', '/projects/mayorly-assets',
  ]);
  assert.deepEqual(paths.ArtDeskBins, ['/opt/homebrew/bin', '/usr/local/bin', '~/.volta/bin']);
  assert.ok(paths.ArtDeskNeighbors.includes('~/Projects/Mayorly'));
  assert.deepEqual(paths.ArtDeskVersions, ['~/.nvm/versions/node', '~/.local/share/mise/installs/node']);
  assert.deepEqual(paths.ArtDeskPath, ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']);
  const plist = infoPlist(paths);
  for (const s of ['Art Desk', 'app.mayorly.artdesk', 'ArtDesk.icns', 'mayorly-art', 'public.app-category.graphics-design',
    '/A &amp; B/assets', '/tools/node']) assert.ok(plist.includes(`<string>${s}</string>`), s);
  assert.match(plist, /LSMinimumSystemVersion<\/key><string>14\.0</);
  assert.match(plist, /NSHighResolutionCapable<\/key><true\/>/);
  assert.match(plist, /NSDocumentsFolderUsageDescription<\/key><string>[^<]*Documents[^<]*drawings/);
  assert.doesNotMatch(plist, /NSAllowsArbitraryLoads/);
  const local = `  1) ${'A'.repeat(40)} "Mayorly Local"`;
  const first = `  2) ${'B'.repeat(40)} "Developer ID Application: Test"`;
  const next = `  3) ${'C'.repeat(40)} "Developer ID Application: Other"`;
  assert.equal(signingIdentity([local, first, next].join('\n')), 'B'.repeat(40));
  assert.equal(signingIdentity(local), 'A'.repeat(40));
  assert.equal(signingIdentity(''), '-');
  console.log('PASS  App settings, path search and signing order');

  const shortcut = read('scripts/shortcut.mjs');
  assert.match(shortcut, /darwin.*npm run app/);
  assert.match(shortcut, /SpecialFolders\("Desktop"\).*SpecialFolders\("Programs"\)/);
  assert.match(shortcut, /'bin', 'art-desk.vbs'.*process.execPath/);
  assert.match(shortcut, /spawn\('explorer.exe', \[vbs\]/);
  const run = read('bin/art-desk.vbs').split(/\r?\n/).find((s) => s.startsWith('sh.Run'));
  assert.equal(run, String.raw`sh.Run """" & node & """ scripts\desk.mjs --quit-idle --log .desk\desk.log", 0, False`);
  console.log('PASS  The Windows shortcut still starts the hidden desk in a browser');
}

const host = '127.0.0.1';

async function listen(server, port = 0) {
  server.listen(port, host);
  await once(server, 'listening');
  return server.address().port;
}

async function close(server) {
  server.close();
  server.closeAllConnections();
  await once(server, 'close');
}

async function freePort(port) {
  const server = createServer();
  const chosen = await listen(server, port);
  await close(server);
  return chosen;
}

async function state(port) {
  const response = await fetch(`http://${host}:${port}/api/state`, { redirect: 'error', signal: AbortSignal.timeout(3000) });
  return response.json();
}

async function macTest() {
  execFileSync(process.execPath, ['scripts/app.mjs', '--no-install'], { stdio: 'inherit' });
  const built = resolve('.desk/app');
  const contents = join(built, 'Art Desk.app/Contents');
  const executable = join(contents, 'MacOS/Art Desk');
  const plist = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(contents, 'Info.plist')]));
  assert.equal(plist.CFBundleIdentifier, 'app.mayorly.artdesk');
  assert.equal(plist.CFBundleExecutable, 'Art Desk');
  assert.deepEqual(plist.CFBundleURLTypes[0].CFBundleURLSchemes, ['mayorly-art']);
  assert.equal(plist.ArtDeskNode, process.execPath);
  assert.equal(plist.ArtDeskRepository, process.cwd());
  assert.ok(existsSync(join(contents, 'Resources', plist.CFBundleIconFile)));
  const temp = mkdtempSync(join(built, 'test-'));
  const slots = readdirSync('slots').filter((s) => s.endsWith('.json')).length;
  const title = read('desk/index.html').match(/<title>([^<]+)<\/title>/)[1];
  const args = ['--no-sync', '--no-app'];

  function startLink(port) {
    const shot = join(temp, 'background.png');
    const app = spawn(executable, [], {
      env: { ...process.env, PATH: '/usr/bin:/bin', DESK_PORT: String(port), ART_DESK_UNSEEN: '1',
        ART_DESK_LINK: 'mayorly-art://start/ignored?argument=ignored#ignored',
        ART_DESK_SHOT: shot, ART_DESK_ARGS: args.join(' ') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    app.stdout.on('data', (data) => { stdout += data; });
    app.stderr.on('data', (data) => { stderr += data; });
    const ended = once(app, 'exit');
    return { app, ended, shot, output: () => stdout, errors: () => stderr };
  }

  async function linkExit(link) {
    const timeout = AbortSignal.timeout(10_000);
    if (link.app.exitCode == null && link.app.signalCode == null) await once(link.app, 'exit', { signal: timeout });
    assert.deepEqual(await link.ended, [0, null], link.errors());
    assert.ok(!existsSync(link.shot), 'A start link must not load or capture the page');
  }

  async function stopLink(link) {
    if (link.app.exitCode != null || link.app.signalCode != null) return;
    link.app.kill('SIGTERM');
    try {
      await once(link.app, 'exit', { signal: AbortSignal.timeout(5000) });
    } finally {
      if (link.app.exitCode == null && link.app.signalCode == null) link.app.kill('SIGKILL');
      await link.ended;
    }
  }

  async function launch(port, expected) {
    const shot = join(temp, expected + '.png');
    const env = { ...process.env, PATH: '/usr/bin:/bin', DESK_PORT: String(port), ART_DESK_UNSEEN: '1',
      ART_DESK_SHOT: shot, ART_DESK_ARGS: args.join(' ') };
    const { stdout } = await promisify(execFile)(executable, [], { env, timeout: 40_000 });
    assert.equal(stdout.trim().split('\n').length, 1);
    const result = JSON.parse(stdout);
    assert.equal(result.desk, expected, stdout);
    if (expected === 'conflict') {
      assert.match(result.error, new RegExp(`Another app.*${port}`));
      assert.ok(!existsSync(shot));
    } else {
      assert.deepEqual(result, { desk: expected, slots, title });
      const png = readFileSync(shot);
      assert.equal(png.readUInt32BE(0), 0x89504e47);
      assert.ok(png.readUInt32BE(16) >= 900 && png.readUInt32BE(20) >= 600 && png.length > 20000);
    }
  }

  try {
    const port = await freePort();
    await launch(port, 'started');
    await freePort(port);
    console.log('PASS  Started a private desk, drew its slots and released its port');

    const background = startLink(port);
    try {
      for (let i = 0; i < 100 && !background.output().includes('\n') && background.app.exitCode == null; i++) await wait(100);
      const ready = JSON.parse(background.output());
      assert.equal(ready.desk, 'background');
      assert.equal(ready.page, false);
      assert.equal(ready.window, false);
      assert.ok(Number.isInteger(ready.pid) && ready.pid > 0);
      assert.equal((await state(port)).slots.length, slots);
      await wait(200);
      assert.equal(background.app.exitCode, null, background.errors());
      // The desk handles SIGTERM with the same stop() and exit(0) used by --quit-idle.
      process.kill(ready.pid, 'SIGTERM');
      await linkExit(background);
      assert.equal(background.output().trim().split('\n').length, 1, 'No second child was started');
      await freePort(port);
      assert.throws(() => process.kill(ready.pid, 0), { code: 'ESRCH' });
      console.log('PASS  A start link kept its private desk alive without a page, then quit on its clean exit');
    } finally {
      await stopLink(background);
    }

    const existing = spawn(process.execPath, ['scripts/desk.mjs', '--no-open', '--quit-idle', ...args], {
      env: { ...process.env, DESK_PORT: String(port) }, stdio: 'ignore',
    });
    const ended = once(existing, 'exit');
    try {
      for (let i = 0; i < 100 && existing.exitCode == null; i++) {
        if (await state(port).catch(() => null)) break;
        await wait(100);
      }
      assert.equal((await state(port)).slots.length, slots);
      await launch(port, 'found');
      assert.equal(existing.exitCode, null);
      assert.equal((await state(port)).slots.length, slots);
      console.log('PASS  Used a running desk and left it running');
      const background = startLink(port);
      try {
        await linkExit(background);
        assert.equal(background.output(), '', 'An existing desk needs no hidden parent');
        assert.equal(existing.exitCode, null);
        assert.equal((await state(port)).slots.length, slots);
        console.log('PASS  A start link quit quietly and left an existing desk alone');
      } finally {
        await stopLink(background);
      }
    } finally {
      existing.kill('SIGTERM');
      await ended;
    }

    const requests = [];
    let redirect = false;
    const other = createServer((req, res) => {
      requests.push(req.url);
      if (redirect && req.url === '/api/state') {
        res.writeHead(302, { Location: '/elsewhere' });
        return res.end();
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ status: 'online' }));
    });
    await listen(other, port);
    try {
      await launch(port, 'conflict');
      assert.deepEqual(requests, ['/api/state']);
      console.log('PASS  Refused another program on the port without loading its page');
      redirect = true;
      await launch(port, 'conflict');
      assert.deepEqual(requests, ['/api/state', '/api/state']);
      console.log('PASS  The desk check did not follow a redirect');
    } finally {
      await close(other);
    }
  } finally {
    forget(join(built, 'Art Desk.app'));
    rmSync(temp, { recursive: true, force: true });
  }
}

await iconTest();
launcherTest();
if (process.env.ART_DESK_SKIP_MAC_TESTS !== '1' && process.platform === 'darwin' && spawnSync('xcrun', ['--find', 'swiftc']).status === 0) await macTest();
else console.log('SKIP  The Mac app test is disabled or needs a Mac with swiftc.');
