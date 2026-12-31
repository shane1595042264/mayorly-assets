/**
 * Open files. openFile() uses the OS default app. openInAseprite() finds
 * Aseprite itself, because the default app for .png is usually Preview or
 * Photos, which is useless for drawing and confusing to look at.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';

export function openFile(path) {
  const p = process.platform;
  const [cmd, args] = p === 'darwin' ? ['open', [path]]
    : p === 'win32' ? ['cmd.exe', ['/c', 'start', '', path]]
    : ['xdg-open', [path]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** Where Aseprite lives on this machine, or null. ASEPRITE env var wins. */
export function findAseprite() {
  const p = process.platform, H = homedir();
  const c = process.env.ASEPRITE ? [process.env.ASEPRITE]
    : p === 'darwin' ? ['/Applications/Aseprite.app',
        join(H, 'Library/Application Support/Steam/steamapps/common/Aseprite/Aseprite.app')]
    : p === 'win32' ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Aseprite', 'Aseprite.exe'),
        join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam', 'steamapps', 'common', 'Aseprite', 'Aseprite.exe'),
        join(H, 'AppData', 'Local', 'Programs', 'Aseprite', 'Aseprite.exe'),
        // A Steam library on another drive (the founder's is D:\SteamLibrary).
        ...'CDEFGH'.split('').map(d => `${d}:\\SteamLibrary\\steamapps\\common\\Aseprite\\Aseprite.exe`)]
    : [join(H, '.steam/steam/steamapps/common/Aseprite/aseprite'), join(H, '.local/share/Steam/steamapps/common/Aseprite/aseprite'), '/usr/bin/aseprite', '/usr/local/bin/aseprite'];
  return c.find(existsSync) || null;
}

/**
 * Open one or more files in Aseprite as tabs, LAST file active. Falls back
 * to the default app per file if Aseprite is not found.
 */
export function openInAseprite(files) {
  const app = findAseprite();
  if (!app) { files.forEach(openFile); return false; }
  const p = process.platform;
  // ASEPRITE can also point straight at an executable on a Mac.
  const [cmd, args] = p === 'darwin' && statSync(app).isDirectory() ? ['open', ['-a', app, ...files]] : [app, files];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return true;
}

/**
 * Aseprite with these files as tabs, the last one active, the way the desk, `tf scaffold` and
 * `npm run frames` all open it. On Windows it is started by Explorer, not as a child of this process:
 * a terminal inside a packaged app (the Claude desktop app's) hands its children a private copy of
 * AppData, and Aseprite would come up without your settings and palettes. Explorer's exit code means
 * nothing, so this cannot tell whether it opened. False when Aseprite was not found (the default app
 * opened each file instead).
 */
export function openAseprite(files) {
  const app = findAseprite();
  if (!app) { files.forEach(openFile); return false; }
  if (process.platform !== 'win32') return openInAseprite(files);
  mkdirSync('.desk', { recursive: true });
  for (const f of readdirSync('.desk')) if (f.endsWith('.vbs') && f.startsWith('open-') && Date.now() - statSync(join('.desk', f)).mtimeMs > 60_000) rmSync(join('.desk', f), { force: true });
  const line = [app, ...files.map((f) => resolve(f))].map((p) => `""${p}""`).join(' ');
  const vbs = resolve('.desk', `open-${Date.now()}.vbs`);
  writeFileSync(vbs, `CreateObject("WScript.Shell").Run "${line}", 1, False` + '\r\n');
  spawn('explorer.exe', [vbs], { detached: true, stdio: 'ignore' }).unref();
  return true;
}
