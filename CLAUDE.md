# Mayorly assets: instructions for Claude

This is the art library for Mayorly, a zero-friction desk for power users (mayorly-app: Electron and React, and an iPhone app). Since 2026-11-23 there is no town: art goes only where it replaces something already on screen in the app and says something at a glance (the pet's states, the coin in motion, icons for Mayorly's own things), and every sprite drawn for the town has a place there, written in its slot's `use`. A slot's `blocks` is `today`, `later` or `app` (drawn and in use); `order` ranks the queue. One person draws everything by hand in Aseprite (on this PC from the Steam library on D:, which `lib/open.mjs` finds). Your job in this repo is to keep the loop tight, never to draw. The app copies what it uses with `npm run art` there.

## Rules that are not negotiable

- **No AI-generated art. Ever.** Do not generate, upscale, "clean up", or otherwise produce pixel art. Placeholders in `placeholders/` are deliberately ugly magenta checkerboards and that is the only synthetic art allowed.
- **`lib/validate.mjs` is the standard.** It is the single source of truth and it is vendored, byte for byte, into the `mayorly-workshop` repo. If you change it here, run `npm run sync` in the workshop repo. Never edit the workshop's copy directly.
- **Do not commit `manifest.json` or `placeholders/`.** Both are generated. The manifest is built at publish time and attached to a GitHub Release; committing it deadlocks CI.
- **Do not add dependencies.** Everything here is Node 18+ standard library on purpose, so it runs identically in a browser, in Node, and in CI.

## The loop the artist uses

```
npm run app         Mac: run once, then open Art Desk from Spotlight or the Dock
npm run desk        the art desk: every slot on one page at 127.0.0.1:4780, live;
                    Start working makes a slot's canvas and opens it in Aseprite
npm run scaffold    asks "did you finish X?" about any passing-but-unclosed slot,
                    marks it done if yes, then creates the next slot's canvas and opens it
npm run watch       validates on every save and names the fix for any failure
npm run done        validates, closes the GitHub issue, refreshes the tracker
npm run next        shows the ranked queue without touching anything
npm run frames -- <id>   one strip frame by frame without the desk (the desk, scaffold
                    and watch do it for every strip)
npm run shortcut    Windows: an Art desk shortcut on the desktop and in Start, the
                    desk with no terminal (bin/art-desk.vbs, --quit-idle)
irm https://shanejli.com/art-desk/install.ps1 | iex
                    Windows, any computer: launcher/ (finds or clones this repo,
                    registers mayorly-art://, the Start button on shanejli.com/art-desk)
```

The queue ranking lives in `lib/queue.mjs`: `today` before `later`, then each slot's `order` (the pet, the coin, then the icons), started before untouched.

## Where things are

| | |
|---|---|
| `classes.json` | the art classes, exact canvas sizes, colour caps, anchors |
| `slots/*.json` | one per sprite: brief, class, when (`today`, `later`, `app`), `use` (where it shows in the app), `order` |
| `art/<slot-id>@1x.png` | the only place art goes, the only filename shape |
| `lib/base.mjs`, `lib/check.mjs` | what a new canvas starts from (another drawing, its frames in turn, mirrored; a ruled sheet) and when it is still only that; `validate` and what only this library asks (`checkSlot`), which every script goes through |
| `lib/font.mjs` | the founder's font: the ruled sheet, the letters read back off it, the TrueType file; the app's `npm run art` uses it too |
| `desk/desk.js`, `desk/alive.js` | the desk's page; the tomato on its stage, doing what the app would (keep it as `hud/petMoves.ts` there is) |
| `scripts/app.mjs`, `launcher/mac/ArtDesk.swift` | the Mac build and the single window that hosts the desk |
| `palette/resurrect-64.*` | master palette, 64 colours, per-slot caps are drawn from it |
| `.githooks/pre-commit` | validates staged art, unstages blank scaffolds, refreshes README |
| `.github/workflows/` | `validate` on PR and push (read-only, fork-safe); `publish` on tag |

## VTuber avatar

- The second tab has its own 137 slots in `slots/vt.*.json`. Both slot and class say `section: "avatar"`. The website reads the app's `slots` and `working`, so those stay app-only. The other list lives under `avatar` in the feed, the API and `desk.json`. Only callers asking for that section get it from `readSlots` or `loadQueue`. Sync takes both lists. A finished avatar slot keeps its order and `blocks: "later"`.
- `desk/expressions.js` holds the levels and poses. `desk/avatar.js` orders the parts for both the stage and the guides. Missing expressions use calm parts. A missing motion lifts the still body. Missing sounds use the nearest mouth, then the open or resting one. A blink can skip half shut. Optional pieces can be absent. `desk/speech.js` times silent speech. `desk/studio.js` runs the preview and `desk/levels.js` groups the list.
- `lib/ase.mjs` reads and writes Aseprite chunks. Aseprite selects the bottom layer on open, so **draw here** goes first. Each cel of the locked tomato above it has z-index -2. This puts the ink in front. The top guide is faint. Both guide names are reserved and excluded from the strip. The tiny marks on a whole 64x64 canvas are intentional. The part classes set `sparse`.
- `lib/avatar-work.mjs` watches `work/<id>/<id>.aseprite`. Only the visible drawing goes to `art/<id>@1x.png`. Only opening a slot refreshes the guides. A file saved in the last two minutes stays untouched. `source.json` in the work folder distinguishes local exports from an incoming strip. On opening a newer strip the old document stays in `replaced-*.aseprite`. Never put examples in a guide or a base.

## Things that look like bugs and are not

- **Art Desk on the Mac uses the same local server.** On macOS 14 or later, `npm run app` uses `swiftc` and installs the signed app in `/Applications` or `~/Applications`. Then use Spotlight, the Dock or the website's Start button. Begun by `mayorly-art://start` it is unseen, as on Windows: no window, no Dock icon, no page loaded (an open page would keep `--quit-idle` from ever ending the desk), the keyboard given back to the browser, and it leaves as its desk ends with 0. `open`, Spotlight, and anything that has to be asked or said bring the window. The link can come before or after `applicationDidFinishLaunching`, and macOS says "not a default launch" also when it restores windows after a restart, with no link to follow, so that wait ends after a second. Give it access to Documents for the desk and drawings. It checks `/api/state` for slots and leaves an existing desk running. Otherwise it starts Node with `--no-open --quit-idle --log .desk/desk.log`. Closing the window sends that desk SIGTERM and waits up to 28 seconds for it to finish.
- **Check the Mac app without opening a window.** Build with `npm run app -- --no-install`. The Mac checks in `scripts/app-test.mjs` run the executable under `.desk/app/` directly with `ART_DESK_UNSEEN=1`, `ART_DESK_SHOT` set to a PNG path, a private `DESK_PORT` and `ART_DESK_ARGS="--no-sync --no-app"`. The icon uses the palette and the original tomato. A hand-drawn `art/icon.artdesk@1x.png` takes its place if present.

- **A pet state's new canvas already has the tomato on it.** A slot with `base` (`{ "from": "icon.tomato", "at": [4, 4] }` on every `pet.tomato.*`) starts from that drawing, copied in at whole pixels in every frame (`lib/base.mjs`, `newCanvas`), so the founder draws over his own tomato. A canvas still exactly its base passes every check but is not a drawing yet (`isBaseOnly`): the queue calls it started, `tf watch` says it is waiting, the pre-commit hook leaves it out like an empty scaffold, and the app's `npm run art` does not copy it. A blank strip is untouched too (`isUntouched` ignores `frames.allDrawn`), not broken.
- **`base` may be a list, and may be a mirror.** The first that is drawn is what a canvas starts from: `pet.tomato.run.left` is `run.right` with `flip` once there is one, the plain tomato until then. A strip starts another frame by frame, the frames over again when there are more. A canvas made before a better base was drawn is still only a base, and Start working makes it again from the better one. A frame left as it began is named by a check that never blocks.
- **A pet's frames have their own times.** `ms` in a slot is how long each frame stays, `poses` what each is, both shown on the desk; the class's `fps` is for strips without them. The app has its own copy of `ms` (`lib/art.ts`), and a test there holds the two together when this folder is beside it. The set of states and the times follow the newest format of Codex's pets (four frames an action, eight ways to run, played three times and then almost still); the nine pets in the app itself are older, with four to eight frames an action, and run only left and right. Their drawings never come here (next).
- **Every slot has an example, and Codex's are never saved.** `like` in a slot says what stands beside it on the desk (`desk/examples.js`): `pet` and `frames`, one cell of a Codex sheet for each frame (`action/number` from 0, `~` a mirror, rows in `ROW`), `action` to show the other pets doing the same, `near` where Codex has no such thing and this is only the nearest, `face` one more picture of where it looks; `turn` the founder's own drawing squeezed; `icon` the stock icon the app shows meanwhile. The words in `poses` say what is in those cells: change both together. The sheets are OpenAI's and this repo is public, so `lib/codexpets.mjs` reads them out of the installed ChatGPT app at each request (`webview.asar`, found by name since names change with its versions; `CODEX_PETS` names another file), `/codex/<pet>.webp` answers this desk's own page alone, and nothing is ever written, not even under `.desk/`. A self-test holds that none is in the repo. They are something to look at, never a base for a canvas.
- **A sheet of letters is one opaque canvas with the ruling drawn into it.** The guide's five colours (`GUIDE`) are paper: any other pixel inside a cell's 8x12 is ink. So a sheet with nothing on it passes the validator and is still not a drawing (`isBaseOnly`), and one half drawn has a blocking check (`Every letter is drawn`) that the desk shows as progress. `chars` is the order of its cells: never reorder it once drawn, only add at the end. In the font an em is ten of its pixels.
- **The app's strips start in `work/`.** Every app class with `strip` and more than one frame (`isFramed`, `lib/frames.mjs`) opens as `work/<id>/frame-1.png`... from the desk, `tf scaffold` and `npm run frames`; Aseprite loads the numbered files as one animation and writes each back on save, and the desk (or `tf watch`, or `npm run frames`) stacks them into `art/<id>@1x.png`, which stays the drawing: checked, committed, copied into the app. `work/` is ignored. `syncFrames` settles a difference by whichever side was saved last; a desk starting up only ever stacks (Aseprite may have the frames open), and only Start working or Open splits a newer strip again, keeping the frames it replaces in `work/<id>/replaced-*`. A class's `fps` (or a slot's `ms`) is the speed the app plays it, for the desk's preview only.
- **The desk started from the shortcut has no terminal.** `bin/art-desk.vbs` runs it hidden with `--quit-idle` (it stops ten minutes after its last page closes, once nothing is being saved) and `--log .desk/desk.log`; a second click finds the port taken and only opens the page. `npm run shortcut` makes the shortcuts through a script Explorer runs, since this terminal's AppData (where the Start menu lives) is a private copy.
- **The desk commits and pushes by itself** (`lib/sync.mjs`, off with `--no-sync`). Only what the desk changed (Mark done, Reopen) and the art of slots marked done go to `main`, through the hook. Work in progress goes to the branch `desk-wip`, force-pushed, one commit on `main` carrying the drawings and a `desk.json` with `wip` and `base`; never merge it, and never commit that work to `main` by hand. A desk starting elsewhere copies those drawings into its `art/` unless the file there changed since (`.desk/sync.json` remembers what it sent). It never prompts (no terminal): a push needing a sign-in shows on the desk. Commits use the clone's own identity, else the founder's GitHub no-reply address. Pulls move an untracked file that main now brings in to `.desk/kept/`.
- **`desk.json` is generated** (`scripts/desk-state.mjs --staged` in the hook, from the index so it describes the commit). shanejli.com/art-desk reads it from GitHub through shaneBackend's `/api/art-desk/heads`, and talks to a desk on the same computer at 127.0.0.1:4780: the desk allows the origins in `ORIGINS`, answers Chrome's private-network preflight, refuses other Host headers, and takes POSTs only with `X-Art-Desk: 1`.
- **The art desk opens Aseprite through Explorer on Windows.** `openAseprite` in `lib/open.mjs` (the desk, `tf scaffold`, `npm run frames`) writes a one-line `.desk/open-<time>.vbs` and hands it to `explorer.exe`, so Aseprite is never a child of the desk: a terminal inside a packaged app (the Claude desktop app's) gives its children a private copy of AppData, and Aseprite would come up without the founder's settings and palettes. Explorer's exit code is ignored. The desk's Mark done writes `status: done` and `blocks: app` into the slot and closes its issue only when `gh` answers; Reopen puts it back as `today`.
- **The camera shows two sides, top and front, never a side face.** Vertical edges stay vertical. Isometric is wrong. See STANDARD.md, Camera and projection.
- **Scaffolds are indexed PNGs with the palette baked in.** Colour type 3 with a tRNS transparent index 0 is the preferred format, not a mistake; the validator accepts 3 and 6 and rejects 2. Do not "fix" scaffold back to RGBA.
- **A ground tile with no transparency is correct.** `tile` and `tile.anim` carry `opaque: true` in `classes.json`, which suppresses the transparency advisory.
- **A blank scaffold in `art/` failing validation is expected.** The hook leaves it out of commits; `isUntouched()` distinguishes it from broken art.
- **CI never posts PR comments.** It reports through the job summary so it needs no write token and works from forks.

## Things that are bugs, seen before

- The validator once used a canvas to read pixels. Canvas premultiplies alpha, so the stale-RGB check could never fail. It now parses PNG bytes itself. Do not reintroduce canvas.
- A visible Background layer in Aseprite exports PNG-24 with no alpha. The `png.colorType` failure message names the exact menu item. Keep that message.
- The README status table used to require a manual regenerate and CI gated on it, which failed every real commit. The hook regenerates it now. Do not add another gate that depends on a human remembering something.

## When touching the palette

Resurrect 64 by Kerrie Lake. Commercial use confirmed by the author on the Lospec page, no formal licence file. Credit her in the game. Off-palette colours are a warning, never a block; do not promote that to blocking.

## Cross-platform, verified against Git and Aseprite sources

- The hook shebang must stay `#!/bin/sh`. Git for Windows runs it through its bundled `usr\bin\sh.exe` from any shell or GUI. `#!/bin/bash` breaks under MinGit, which is what GitHub Desktop ships.
- The hook must be committed as mode `100755`. Windows ignores the executable bit, but macOS and Linux silently skip a `100644` hook. Fix with `git add --chmod=+x .githooks/pre-commit`, never with `chmod` on a Windows checkout (`core.fileMode=false` there).
- `.gitattributes` pins `.githooks/* text eol=lf`. A CRLF hook fails with `set: -: invalid option`. Anyone with a CRLF checkout runs `git add --renormalize .`.
- `core.hooksPath` is per clone, which is why `npm run setup` exists. Keep it relative (`.githooks`): JetBrains only detects hooks at relative or native `C:/` paths.
- GitHub Desktop 3.5.5+ needs Options > Git > Hooks > *Load Git hook environment variables from shell* or `node` is not on PATH inside the hook.
- Aseprite presets live in `<user config>/palettes`: `%APPDATA%\Aseprite`, `~/Library/Application Support/Aseprite`, `$XDG_CONFIG_HOME/aseprite`. `ASEPRITE_USER_FOLDER` overrides all three. Steam is the same binary. The presets list is cached on first open; the refresh button (F5) rescans, no restart.
- `lib/open.mjs` uses `cmd.exe /c start "" <file>` with an EMPTY title arg. A literal `'""'` gets escaped by libuv and breaks. `explorer.exe` always exits 1 and is unusable from Node.
