/**
 * An "Art desk" shortcut on the desktop and in the Start menu (type "Art desk" after the Windows key),
 * so the desk opens with a click: no folder, no terminal. It runs bin/art-desk.vbs, which starts the
 * desk hidden and opens it in your browser; that desk stops by itself ten minutes after its last page
 * closes. Run again any time to remake both (after moving the repo, or another node).
 *
 * Run: npm run shortcut      (Windows; on a Mac, npm run app)
 *
 * The shortcuts are made by a script Explorer runs, not by this process: a terminal inside a packaged
 * app (the Claude desktop app's) sees a private copy of AppData, where the Start menu lives, and a
 * shortcut made there would never show up in yours.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findAseprite } from '../lib/open.mjs';

if (process.platform !== 'win32') {
  console.log(process.platform === 'darwin' ? 'On a Mac, use npm run app.' : 'The shortcut is for Windows. Use npm run desk.');
  process.exit(0);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, '.desk', 'shortcut.txt');
const part = `${out}.part`;
const vbs = resolve(root, '.desk', 'shortcut.vbs');
mkdirSync(resolve(root, '.desk'), { recursive: true });
rmSync(out, { force: true });
rmSync(part, { force: true });

/** A VBScript string literal. */
const str = (s) => `"${s.replace(/"/g, '""')}"`;
const icon = findAseprite();
const args = `"${resolve(root, 'bin', 'art-desk.vbs')}" "${process.execPath}"`;

// Errors are written to the file, never shown: a script error would leave a dialog on the screen.
// The result is renamed into place only once complete, so the waiting side never reads it half written.
writeFileSync(vbs, [
  'On Error Resume Next',
  'Set sh = CreateObject("WScript.Shell")',
  'Set fs = CreateObject("Scripting.FileSystemObject")',
  `Set res = fs.CreateTextFile(${str(part)}, True)`,
  'For Each place In Array(sh.SpecialFolders("Desktop"), sh.SpecialFolders("Programs"))',
  '  Err.Clear',
  '  Set lnk = sh.CreateShortcut(place & "\\Art desk.lnk")',
  '  lnk.TargetPath = sh.ExpandEnvironmentStrings("%WINDIR%") & "\\System32\\wscript.exe"',
  `  lnk.Arguments = ${str(args)}`,
  `  lnk.WorkingDirectory = ${str(root)}`,
  icon ? `  lnk.IconLocation = ${str(`${icon},0`)}` : '',
  '  lnk.Description = "The art desk: every slot, live, in your browser"',
  '  lnk.Save',
  '  If Err.Number = 0 Then',
  '    res.WriteLine "made " & place & "\\Art desk.lnk"',
  '  Else',
  '    res.WriteLine "failed " & place & ": " & Err.Description',
  '  End If',
  'Next',
  'res.Close',
  `fs.MoveFile ${str(part)}, ${str(out)}`,
].filter(Boolean).join('\r\n') + '\r\n');
spawn('explorer.exe', [vbs], { detached: true, stdio: 'ignore' }).unref();

// Explorer's exit code means nothing: the script writes what it did.
const until = Date.now() + 15_000;
while (!existsSync(out) && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
const lines = existsSync(out) ? readFileSync(out, 'utf8').trim().split(/\r?\n/).filter(Boolean) : [];
const made = lines.filter((l) => l.startsWith('made ')).map((l) => l.slice(5));
for (const l of lines.filter((l) => l.startsWith('failed '))) console.log(l);
if (!made.length) {
  console.log(`No shortcut was made${lines.length ? '' : ' (the script did not finish)'}. Run ${vbs} by double-clicking it.`);
  process.exit(1);
}
console.log('Art desk shortcut:');
for (const m of made) console.log(`  ${m}`);
console.log('Click it, or press the Windows key and type "Art desk".');
