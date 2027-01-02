// The launcher counts slot files to check the app list. Give its unchanged test the app's
// view of the repository, and compare that view with this desk for each app-only command.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readSlots } from '../lib/queue.mjs';
import { deskJson } from '../lib/deskstate.mjs';
import { readTickets } from '../lib/tickets.mjs';

mkdirSync('.desk', { recursive: true });
const dir = mkdtempSync(resolve('.desk', 'sections-'));
const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8' });
const read = file => readFileSync(join(dir, file), 'utf8');
const table = () => read('README.md').split('<!-- STATUS:START -->')[1].split('<!-- STATUS:END -->')[0];
try {
  for (const name of ['scripts', 'lib', 'bin', 'desk', 'launcher/mac', 'palette', 'package.json', 'classes.json', 'README.md'])
    cpSync(name, join(dir, name), { recursive: true });
  for (const name of ['art', 'slots']) mkdirSync(join(dir, name));
  const app = readSlots();
  for (const s of app) {
    for (const file of [`slots/${s.id}.json`, `art/${s.id}@1x.png`]) if (existsSync(file)) cpSync(file, join(dir, file));
  }
  const next = run(dir, 'bin/tf.mjs', 'next', '999');
  const brief = run(dir, 'bin/tf.mjs', 'brief', 'all');
  run(dir, 'scripts/readme-status.mjs');
  const before = table();
  run(dir, 'scripts/build-manifest.mjs');
  const manifest = read('manifest.json');
  const desk = JSON.parse(await deskJson());
  assert.deepEqual(desk.slots.filter(s => !s.ticket).map(s => s.id).sort(), app.map(s => s.id).sort());
  assert.deepEqual(desk.slots.filter(s => s.ticket).map(s => s.id).sort(), readTickets().map(s => s.id).sort());
  assert.ok(desk.slots.every(s => !s.section && !s.id.startsWith('vt.')));
  assert.equal(desk.avatar.slots.length, 137);
  assert.equal(desk.avatar.working, null);
  execFileSync(process.execPath, ['scripts/app-test.mjs'], { cwd: dir, stdio: 'inherit' });

  cpSync('slots', join(dir, 'slots'), { recursive: true });
  for (const s of readSlots('avatar')) {
    const f = `art/${s.id}@1x.png`;
    if (existsSync(f)) cpSync(f, join(dir, f));
  }
  assert.equal(run(dir, 'bin/tf.mjs', 'next', '999'), next);
  assert.equal(run(dir, 'bin/tf.mjs', 'brief', 'all'), brief);
  assert.match(run(dir, 'bin/tf.mjs', 'brief', 'vt.body'), /44x38 at \(10,22\)/);
  run(dir, 'scripts/readme-status.mjs');
  assert.equal(table(), before);
  run(dir, 'scripts/build-manifest.mjs');
  assert.equal(read('manifest.json'), manifest);
  assert.ok(!next.includes('vt.') && !before.includes('vt.') && !manifest.includes('vt.'));
  console.log('ok    avatar slots leave the app queue, briefs, status table and manifest unchanged');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
