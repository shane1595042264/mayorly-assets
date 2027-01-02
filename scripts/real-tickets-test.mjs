// Every test also passes with open tickets and a finished drawing in the repository.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeIndexedPNG } from '../lib/png.mjs';
import { asSlot, problems } from '../lib/tickets.mjs';
import { loadPalette, validate } from '../lib/validate.mjs';

const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'art-desk-real-tickets-'));
const root = join(scratch, 'desk');
const env = { ...process.env, ASEPRITE: '/nonexistent', MAYORLY_APP: '/nonexistent', ART_DESK_SKIP_MAC_TESTS: '1',
  TMPDIR: scratch, TMP: scratch, TEMP: scratch, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(scratch, 'gitconfig') };
for (const key of Object.keys(env)) {
  if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_COUNT|AUTHOR_|COMMITTER_)/.test(key)) delete env[key];
}
const run = (program, args, cwd = root) => execFileSync(program, args, {
  cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 << 20,
});
const git = (...args) => run('git', args).trim();
const commit = message => git('-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', message);

try {
  mkdirSync(root);
  const files = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], home).split('\0');
  for (const file of new Set(files)) {
    if (!file || !existsSync(join(home, file))) continue;
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(home, file), join(root, file));
  }
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  git('add', '-A');
  commit('A copy');

  const ticket = (id, need, status = 'open') => ({
    id, product: id.split('.')[0], need, size: [16, 16], colors: 4, format: 'png', tool: 'aseprite',
    asked: { by: 'hq', on: '2027-01-02' }, done: 'It reads clearly at its own size.', status,
  });
  const fixtures = [
    { ...ticket('tomato.hands', 'Two hands, open and shut.'), frames: [{ shows: 'open', ms: 400 }, { shows: 'shut', ms: 300 }] },
    ticket('site.window', 'A small window with two panes.'),
    ticket('site.door', 'A small wooden door.', 'done'),
  ];
  for (const t of fixtures) {
    assert.deepEqual(problems(t), [], t.id);
    mkdirSync(join(root, 'tickets'), { recursive: true });
    writeFileSync(join(root, `tickets/${t.id}.json`), JSON.stringify(t, null, 2) + '\n');
    // These fixtures own their names, including any earlier pictures in the copy.
    rmSync(join(root, `art/${t.id}@1x.png`), { force: true });
  }
  const palette = [...loadPalette(readFileSync(join(root, 'palette/resurrect-64.hex'), 'utf8'))];
  const door = await encodeIndexedPNG(16, 16, palette, (x, y) =>
    x >= 5 && x <= 10 && y >= 3 && y <= 12 ? (x === 9 && y === 8 ? 2 : 1) : 0);
  const checked = await validate(door, { ...asSlot(fixtures[2]).canvas, masterPalette: new Set(palette) });
  assert.ok(checked.ok, JSON.stringify(checked.blocking));
  assert.deepEqual(checked.warnings, []);
  mkdirSync(join(root, 'art'), { recursive: true });
  writeFileSync(join(root, 'art/site.door@1x.png'), door);

  git('add', '-A');
  run(process.execPath, ['scripts/readme-status.mjs']);
  run(process.execPath, ['scripts/desk-state.mjs', '--staged']);
  git('add', 'README.md', 'desk.json');
  commit('Open tickets and a finished drawing');
  const desk = JSON.parse(readFileSync(join(root, 'desk.json'), 'utf8'));
  for (const t of fixtures) {
    const s = desk.slots.find(s => s.id === t.id);
    assert.ok(s?.ticket, t.id);
    assert.deepEqual([s.product, s.phase, s.frames], [t.product, t.status === 'done' ? 'done' : 'todo', t.frames?.length ?? 1], t.id);
  }
  assert.equal(git('status', '--porcelain'), '');

  const script = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts.test;
  const tests = script.split(/\s*&&\s*/).map(command => {
    const match = /^node (scripts\/[\w-]+\.mjs)$/.exec(command.trim());
    assert.ok(match, `Expected one Node test: ${command}`);
    return match[1];
  }).filter(file => file !== 'scripts/real-tickets-test.mjs');
  assert.ok(tests.length);
  const pending = [...tests], failures = [];
  async function worker() {
    for (let file; (file = pending.shift());) {
      await new Promise(ok => {
        execFile(process.execPath, [file], { cwd: root, env, timeout: 240_000, maxBuffer: 16 << 20 }, (error, out, err) => {
          if (error) failures.push(`${file}: ${error.message}\n${out}${err}`);
          ok();
        }).stdin.end();
      });
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, tests.length) }, worker));
  assert.equal(failures.length, 0, failures.join('\n\n'));
  console.log(`ok    ${tests.length} tests pass with two open tickets and a finished ticket drawing`);
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
