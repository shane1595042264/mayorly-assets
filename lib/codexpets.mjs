/**
 * The pets of OpenAI's Codex, as an example of what a drawing here should show: read out of the ChatGPT
 * app on this computer each time the desk's page asks, and never written anywhere. They are OpenAI's
 * drawings and this repository is public, so none of them is ever copied into it.
 *
 * A pet is one sheet, 192x208 a cell, eight to a row, a row an action (desk/desk.js, ROW).
 */
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where the app keeps its pages, the likeliest first. */
function places() {
  const out = [process.env.CODEX_PETS];
  const inside = (dir) => { for (const f of ['webview.asar', 'app.asar']) out.push(join(dir, f)); };
  if (process.platform === 'darwin') for (const base of ['/Applications', join(homedir(), 'Applications')]) for (const app of ['ChatGPT', 'Codex']) inside(join(base, `${app}.app`, 'Contents', 'Resources'));
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? '';
    for (const app of ['ChatGPT', 'Codex']) inside(join(local, 'Programs', app, 'resources'));
    try {
      // From the Microsoft Store it sits in a folder only the system can list, and says where.
      const at = execFileSync('powershell.exe', ['-NoProfile', '-Command', "(Get-AppxPackage | Where-Object { $_.Name -match 'ChatGPT|Codex' }).InstallLocation"], { encoding: 'utf8', timeout: 15_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      for (const dir of at.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) { inside(join(dir, 'app', 'resources')); inside(join(dir, 'resources')); }
    } catch { /* no such package */ }
  }
  return out.filter((f) => f && existsSync(f));
}

/** Every pet's sheet in one packed file (Electron's asar): name to where its bytes are; the bigger of two is the whole sheet. */
export function sheetsIn(file) {
  const fd = openSync(file, 'r');
  try {
    const head = Buffer.alloc(16);
    readSync(fd, head, 0, 16, 0);
    const base = 8 + head.readUInt32LE(4);
    const json = Buffer.alloc(head.readUInt32LE(12));
    readSync(fd, json, 0, json.length, 16);
    const found = new Map();
    const walk = (node, path) => {
      for (const [name, v] of Object.entries(node.files ?? {})) {
        if (v.files) { walk(v, `${path}/${name}`); continue; }
        const m = /^([a-z][a-z-]*?)-spritesheet-v\d+\.[0-9a-f]+\.webp$/.exec(name);
        if (!m || v.size <= (found.get(m[1])?.size ?? 0)) continue;
        found.set(m[1], v.unpacked ? { file: `${file}.unpacked${path}/${name}`, at: 0, size: v.size } : { file, at: base + Number(v.offset), size: v.size });
      }
    };
    walk(JSON.parse(json.toString('utf8')), '');
    return found;
  } finally {
    closeSync(fd);
  }
}

let known = null;
/** The pets on this computer, looked for once a desk; empty without the app. */
function sheets() {
  if (known) return known;
  known = new Map();
  for (const f of places()) {
    try { known = sheetsIn(f); } catch { /* not what it was: the desk goes on without examples */ }
    if (known.size) break;
  }
  return known;
}

/** Their names, for the page. */
export const petNames = () => [...sheets().keys()].sort();

/** One pet's sheet, a WebP, or null. An app updated since is looked at afresh. */
export function petSheet(name) {
  for (const again of [false, true]) {
    if (again) known = null;
    const s = sheets().get(name);
    if (!s) continue;
    try {
      if (s.at === 0) return readFileSync(s.file);
      const fd = openSync(s.file, 'r');
      const out = Buffer.alloc(s.size);
      try { readSync(fd, out, 0, s.size, s.at); } finally { closeSync(fd); }
      if (out.toString('latin1', 0, 4) === 'RIFF' && out.toString('latin1', 8, 12) === 'WEBP') return out;
    } catch { /* moved or replaced */ }
  }
  return null;
}
