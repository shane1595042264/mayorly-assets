# Mayorly assets

The art library for **Mayorly**, a zero-friction desk for people who want to max out their output: a pet in the corner of the screen, a desk timer, ledgers a mute clerk files into, coins earned at the desk and spent on the couch. The app is [mayorly-app](https://github.com/shane1595042264/mayorly-app).

Since 2026-11-23 there is no town to walk around ([decision](https://github.com/shane1595042264/mayorly-design/blob/main/docs/04-decisions.md)). Art goes only where it replaces something already on screen and says something at a glance: the pet's states, the coin in motion, icons for Mayorly's own things. Every sprite drawn for the town has a place in the app; the table below says where.

Every sprite here is **hand-drawn**. No AI-generated art, ever.

---

## Where art goes

**One folder: [`art/`](art/)**

**One filename: `<slot-id>@1x.png`**

So the pet at rest is exactly this path, no other:

```
art/pet.tomato.rest@1x.png
```

The name is not decoration. The tooling matches the filename against `slots/<slot-id>.json` to find the spec it should be checked against. A file named `chest.png` validates against nothing and is ignored.

## What format

**Only PNGs go in `art/`.** JPG is rejected on sight, because it cannot hold a real alpha channel and it destroys hard pixel edges.

`tf scaffold` opens a PNG for a still picture or one **timed Aseprite file** for an animation. New canvases start in Indexed mode with Resurrect 64 loaded. Leave the desk or `tf watch` running and just save.

| rule | what it means when you are drawing |
|---|---|
| **Indexed or RGBA** | The scaffold is indexed with the palette baked in; keep it that way. RGBA also passes. RGB *without* alpha is rejected, which is what a visible Background layer produces. |
| **Binary alpha** | Every pixel is either fully solid or fully see-through. **Turn anti-aliasing off.** Soft edges look blurry once the game scales the sprite up 3&times;. |
| **No Background layer** | In Aseprite, a visible Background layer makes the export drop its alpha channel entirely. See [ASEPRITE.md](ASEPRITE.md). This is the single most common first failure. |
| **Exact canvas** | Not "about 16 wide". Exactly the size the slot says. `tf scaffold` makes the canvas for you so you cannot get this wrong. |
| **Colour cap** | Between 8 and 24 colours depending on the slot. This is a feature, not a restriction, and it is most of what makes pixel art look professional. |
| **Transparent means empty** | Erase properly. Do not paint white behind a sprite. |
| **No `#FF00FF` magenta** | That exact pink is reserved as the "art is missing" marker. |
| **No colour profile** | Do not tick "embed colour profile" on export. It shifts your colours between your editor and the game. |

You do not have to memorise any of this. `tf watch` tells you the moment you break one, **and how to fix it**:

```
FAIL  prop1x1.chest.wooden.closed
      x PNG-32 (colour type 6, RGBA)   RGB
        Your sprite has a visible Background layer. In Aseprite: Layer menu >
        Background > Convert to Layer. Aseprite drops the alpha channel
        whenever a Background layer is visible.
```

Aseprite specifics, including the three settings to get right once: **[ASEPRITE.md](ASEPRITE.md)**.

---

## What to draw

<!-- STATUS:START -->
**21 of 62 drawn. 25 of today's still to draw.**

| | slot | canvas | frames | max colours | when | where it shows in the app | state |
|---|---|---|---|---|---|---|---|
| &#9745; | `icon.coin` | **16&times;16** | 1 | 12 | app | every coin: the counter, the flights, the market prices | 6/12 colours |
| &#9745; | `icon.ledger.closed` | **16&times;16** | 1 | 12 | app | the spines on the shelf in the Shelf tab, the Ledgers tab on the phone | 4/12 colours |
| &#9745; | `icon.ledger.locked` | **16&times;16** | 1 | 12 | app | the spine of a hand-written ledger on the shelf, and its lock on the Shelf tab's cards | 5/12 colours |
| &#9745; | `icon.ledger.open` | **16&times;16** | 1 | 12 | app | the Ledgers tab on the phone while it is open | 4/12 colours |
| &#9745; | `icon.tomato` | **16&times;16** | 1 | 12 | app | the pet, the tray and menu bar, the app icon, a tomato beside every count, the pomodoro mode in the Plus menu, the Desk tab on the phone | 5/12 colours |
| &#9745; | `pet.tomato.couch` | **24&times;24** | 1 | 16 | app | the pet while a couch item runs | 9/16 colours |
| &#9745; | `pet.tomato.gaming` | **24&times;24** | 1 | 16 | app | the pet in gaming mode | 9/16 colours |
| &#9745; | `pet.tomato.hold` | **24&times;24** | 1 | 16 | app | the pet while the desk is on hold | 7/16 colours |
| &#9745; | `pet.tomato.rest` | **24&times;24** | 1 | 16 | app | the pet during a rest | 9/16 colours |
| &#9745; | `pet.tomato.work` | **24&times;48** | 2 stacked | 16 | app | the pet while a focus block runs | 7/16 colours |
| &#9745; | `prop1x1.mailtray` | **16&times;16** | 1 | 20 | app | Capture in the Plus menu, and on the desk in the shelf scene while the tray holds entries | 4/20 colours |
| &#9745; | `prop2x2.desk.idle` | **32&times;32** | 1 | 24 | app | the desk in the shelf scene, and the empty Flow | 8/24 colours |
| &#9745; | `prop2x4.bookshelf` | **32&times;64** | 1 | 24 | app | the Shelf tab: your ledgers stand on it as spines, up to the nine it holds | 5/24 colours |
| &#9745; | `prop3x2.sofa` | **48&times;32** | 1 | 24 | app | the sofa in the Shelf tab, between the bookshelf and the desk: the way into Leisure | 6/24 colours |
| &#9745; | `prop4x3.ledger.open` | **64&times;48** | 1 | 24 | app | the Shelf tab: the ledger you point at or pick, out of the shelf and open beside it, with its name and numbers written on the pages | 5/24 colours |
| &#9745; | `tile.floor.wood` | **16&times;16** | 1 | 16 | app | the floor of the shelf scene | 4/16 colours |
| &#9745; | `tile.terrain.dirt_path` | **16&times;16** | 1 | 16 | app | the path through the Leisure tab's band | 2/16 colours |
| &#9745; | `tile.terrain.grass_a` | **16&times;16** | 1 | 16 | app | the band along the top of the Leisure tab | 1/16 colours |
| &#9745; | `tile.wall.plaster` | **16&times;16** | 1 | 16 | app | the wall of the shelf scene | 3/16 colours |
| &#9745; | `ui9.panel.parchment` | **24&times;24** | 1 | 8 | app | the frame of the clerk's question card | 4/8 colours |
| &#9745; | `ui9.panel.wood` | **24&times;24** | 1 | 8 | app | the frames of the Keymap and What's New screens | 3/8 colours |
| &#9744; | `char.clerk.stand` | **16&times;32** | 1 | 24 | later | beside the shelf in the Shelf tab | not started |
| &#9744; | `icon.eye.due` | **16&times;16** | 1 | 12 | later | the eye stat while a break is due and waits | not started |
| &#9744; | `icon.eye.low` | **16&times;16** | 1 | 12 | later | the eye stat in its last two minutes, when the bar turns amber | not started |
| &#9744; | `icon.eye.rest` | **16&times;16** | 1 | 12 | later | the eye stat while a rest fills the bar, in blue, and on the black screen of an eye break | not started |
| &#9744; | `pet.tomato.couch.loop` | **24&times;96** | 4 stacked | 16 | later | the pet while a couch item runs, in place of the still one | not started |
| &#9744; | `pet.tomato.far` | **24&times;96** | 4 stacked | 16 | later | the pet for the 20 seconds of an eye break, when the tomato tells you instead of the screen going black | not started |
| &#9744; | `pet.tomato.gaming.loop` | **24&times;96** | 4 stacked | 16 | later | the pet in gaming mode, in place of the still one: three times, then it stands still | not started |
| &#9744; | `pet.tomato.hold.loop` | **24&times;96** | 4 stacked | 16 | later | the pet while the desk is on hold, in place of the still one: three times, then it stands still | not started |
| &#9744; | `pet.tomato.rest.loop` | **24&times;96** | 4 stacked | 16 | later | the pet during a rest, in place of the still one | not started |
| &#9744; | `pet.tomato.run.down` | **24&times;96** | 4 stacked | 16 | later | the pet while you drag it straight down | not started |
| &#9744; | `pet.tomato.run.down_left` | **24&times;96** | 4 stacked | 16 | later | the pet while you drag it down and to the left | not started |
| &#9744; | `pet.tomato.run.down_right` | **24&times;96** | 4 stacked | 16 | later | the pet while you drag it down and to the right | not started |
| &#9744; | `pet.tomato.run.up` | **24&times;96** | 4 stacked | 16 | later | the pet while you drag it straight up | not started |
| &#9744; | `pet.tomato.run.up_left` | **24&times;96** | 4 stacked | 16 | later | the pet while you drag it up and to the left | not started |
| &#9744; | `pet.tomato.run.up_right` | **24&times;96** | 4 stacked | 16 | later | the pet while you drag it up and to the right | not started |
| &#9744; | `prop2x2.desk.working` | **32&times;32** | 1 | 24 | later | the desk in the shelf scene while a block runs: the lamp lit | not started |
| &#9744; | `font.digits` | **72&times;8** | 1 | 4 | **today** | the timer, the pet's number, the coin count, and the numbers of your own font | not started |
| &#9744; | `font.lower` | **118&times;39** | 1 | 8 | **today** | your own font: the small letters | not started |
| &#9744; | `font.marks` | **118&times;39** | 1 | 8 | **today** | your own font: the marks | not started |
| &#9744; | `font.upper` | **118&times;39** | 1 | 8 | **today** | your own font: the capitals | not started |
| &#9744; | `glyph.barbell` | **16&times;16** | 1 | 12 | **today** | everywhere EXE shows its glyph | not started |
| &#9744; | `glyph.briefcase` | **16&times;16** | 1 | 12 | **today** | everywhere CAR shows its glyph | not started |
| &#9744; | `glyph.briefcase_metal` | **16&times;16** | 1 | 12 | **today** | everywhere PRO shows its glyph | not started |
| &#9744; | `icon.clerk` | **16&times;16** | 1 | 12 | **today** | in place of the stock AI sparkle (Capture, Ask, Calendar, Flow, What's New), and at 3x on the clerk's question card | not started |
| &#9744; | `icon.coin.spin` | **16&times;64** | 4 stacked | 12 | **today** | every coin in flight, in and out | not started |
| &#9744; | `icon.couch` | **16&times;16** | 1 | 12 | **today** | the Couch tile in the Plus menu, the Leisure tab, the phone's Couch tab | not started |
| &#9744; | `icon.eye` | **16&times;16** | 1 | 12 | **today** | the eye stat over the tomato while the eye break is on, and on its black screen, in Immersive and on the phone's Desk | not started |
| &#9744; | `icon.letter` | **16&times;16** | 1 | 12 | **today** | Capture's prompt, and an unfiled entry in the tray | not started |
| &#9744; | `icon.market` | **16&times;16** | 1 | 12 | **today** | the Market tab | not started |
| &#9744; | `icon.stamp` | **16&times;16** | 1 | 12 | **today** | Clear in the Plus menu: the stamp on a finished entry | not started |
| &#9744; | `pet.tomato.cheer` | **24&times;96** | 4 stacked | 16 | **today** | the pet when a task is done | not started |
| &#9744; | `pet.tomato.held` | **24&times;48** | 2 stacked | 16 | **today** | the pet picked up and not going anywhere (and dragged, until running is drawn) | not started |
| &#9744; | `pet.tomato.idle` | **24&times;96** | 4 stacked | 16 | **today** | the pet while the desk is idle | not started |
| &#9744; | `pet.tomato.look` | **24&times;192** | 8 stacked | 16 | **today** | the pet while the pointer is near it: it looks at it | not started |
| &#9744; | `pet.tomato.oops` | **24&times;96** | 4 stacked | 16 | **today** | the pet when something did not work: a shortcut another app holds, no coin for the couch | not started |
| &#9744; | `pet.tomato.ready` | **24&times;96** | 4 stacked | 16 | **today** | the pet when a block waits for you to start it (pet.tomato.hold until then) | not started |
| &#9744; | `pet.tomato.run.left` | **24&times;96** | 4 stacked | 16 | **today** | the pet while you drag it to the left | not started |
| &#9744; | `pet.tomato.run.right` | **24&times;96** | 4 stacked | 16 | **today** | the pet while you drag it to the right (and up or down, until those are drawn) | not started |
| &#9744; | `pet.tomato.think` | **24&times;96** | 4 stacked | 16 | **today** | the pet while an AI reads what you said to it | not started |
| &#9744; | `pet.tomato.wave` | **24&times;96** | 4 stacked | 16 | **today** | the pet as Mayorly opens, and when a block has ended and the next one waits for you | not started |
| &#9744; | `pet.tomato.work.loop` | **24&times;96** | 4 stacked | 16 | **today** | the pet while a focus block runs, in place of the two frames of pet.tomato.work | not started |
<!-- STATUS:END -->

## The app is not waiting for you

Every slot the app shows falls back to what it showed before (the plain tomato, the stock icon) until its PNG exists, so you never draw ahead of the code or code ahead of the drawing. In the app, `npm run art` copies what is in `art/` across, and `npm run art -- --watch` keeps doing it on every save while `localhost:5199/?art` shows each sprite where it lives, at its real scale. The issues, the tracker, `tf done`, placeholders, the manifest and the Release publishing were for outside artists and a game that fetched its art; drawing alone, skip them.

---

## The art desk

**On a Mac**, run `npm run app` once in this folder. Then open **Art Desk** from Spotlight or the Dock. To keep it in the Dock, choose **Options > Keep in Dock**. Allow access to Documents when asked. That is where the desk and the drawings live.

The app needs macOS 14 or later. Building it needs Apple's Command Line Tools (`swiftc`). It installs in `/Applications`, or in `~/Applications` if needed. Run the command again to update it. Use `npm run app -- --no-install` to build only in `.desk/app/`.

Art Desk remembers the window and zoom. The **Desk** menu opens the drawings, the log or the page in your browser. Closing the window quits the app and gives the desk time to send your work. A desk you started elsewhere stays running.

```bash
npm run desk       # or tf desk: http://127.0.0.1:4780, opened in your browser
npm run shortcut   # once, on Windows: an Art desk shortcut on the desktop and in Start
```

On Windows, click the shortcut or press the Windows key and type "Art desk". It runs hidden and writes to `.desk/desk.log`. It stops ten minutes after its last page closes once nothing is being saved. Clicking it while a desk runs just opens the page.

Every slot on one page, live: what you are drawing now, what is up next in the order to draw it, what can wait, what is done. Pick one and you see your drawing beside its sketch at a whole scale, the brief, where it shows in the app, and every check the validator makes, red for what blocks and amber for advice. Each save in Aseprite lands on the page within a moment, re-checked.

**What to draw** is shown, not only told: beside every slot is an example of what it should show, and beside a strip one for each of its frames, with the same number, over your own frame once there is one. The tomato's are the pets of OpenAI's Codex doing the same thing, playing at your slot's speed, with the other pets under them for comparison. Where Codex has no such action, the page says that it is the nearest thing and what differs. They are OpenAI's drawings: the desk reads them out of the ChatGPT app on this computer each time (`lib/codexpets.mjs`) and shows them only in the frame of a desk running on your own computer. They are not in this repository. The website sends them to nobody, and a computer without that app has the words only. `like` in a slot says which.

**Start working** makes a canvas at the right size with the palette built in. A new pet state starts with your tomato in every frame. For a still picture with a sketch, Aseprite opens the sketch in a second tab. **Open in Aseprite** returns to a drawing you have started.

For a moving pet or a spinning coin, **Start working** opens just `work/<id>/<id>.aseprite`. Draw on **draw here**. Each frame fills the canvas and already lasts as long as it does in the app. The tag above the timeline lists the poses in order. Press **F3** for onion skin and **Enter** to play the whole loop.

Save normally. The desk stacks the visible layers of each frame into `art/<id>@1x.png`, top to bottom. That PNG is checked, committed and copied into the app. **Mark done** appears once it passes. Without the desk, run `tf watch` for every animation or `npm run frames -- <id>` to open and watch just one.

The layered document stays on this computer. Old numbered PNGs stay where they are. Before such a drawing gets its one file the desk says so at every press: save any old frame tab you drew in, close it, then draw in the new file. Only the button under that makes the file; in a terminal it is `--closed` behind `tf scaffold` or `npm run frames`. The app plays the slot's times: where the file has others, the desk says so and can put the slot's in, which changes nothing else. If another computer sent a newer picture, close the document and reopen it from the desk at least two minutes after your last save.

**Nothing you drew is written over.** A drawing can be in up to three files here: the Aseprite file, the picture in `art/` and old numbered frames. The desk goes by what is in them, never by when they were saved. Where two of them each have something of their own (an old tab was saved, another computer drew on, a stroke went straight into the strip), it changes nothing: it shows every version with its day, time and every frame that differs, and **Mark done** waits until you pick one. A pick is for the whole drawing. Whatever gives way is kept as `work/<id>/replaced-<day>-<time>.aseprite` or `.png`, and **Kept copies** on the desk brings it back. Only the next save of the very file the picture was made from makes no copy. An old frame of another size, or a damaged one, is named and left out.

Desk keys are **j** and **k** (or the arrows) to move, **Enter** to open and **d** to mark done.

**Your tomato, alive** is the box at the top of the page. It does what the app will have the tomato do, with the drawings there are: drag it and it runs that way, bring the pointer near and it looks at it, press a state or a moment to see it. The line beside it names the drawing you are looking at, or the one that is still missing. A save shows there at once.

With the app checked out beside this repo (as `app`, `Mayorly` or `mayorly-app`, or wherever `MAYORLY_APP` says), the desk also runs the app's `npm run art -- --watch`, so every passing save is in the app straight away (`--no-app` turns that off). It replaces `tf scaffold` and `tf watch` while you draw alone; they still work.

### VTuber avatar

Press **2** or open [VTuber avatar](http://127.0.0.1:4780/#avatar) while the desk runs. Press **1** for the app. The desk remembers your tab. The avatar has its own list and count.

Start with `vt.body`, then `vt.eyes.open`, `vt.eyes.shut`, `vt.mouth.rest` and `vt.mouth.ah`. Pick a slot and press **Enter**. Draw on **draw here** in Aseprite. The other layers show where the part fits. Save the layered file and the desk updates the PNG and the stage. Press **d** when it passes.

Those five drawings let the tomato blink and talk. Type in **Say something** and press **Enter** for a silent preview. Dim buttons work with the drawings you have. Pick one to see which pieces it still needs.

### The tomato's states, moments and ways

Modelled on how OpenAI's Codex animates its desktop pets (their format, never their art): four frames an action, each with its own time on screen, played three times and then left almost still, so a pet that is up all day is not a flicker in the corner of the eye.

| | |
|---|---|
| states, for as long as they last | `idle`, `work.loop`, `ready` (a block waits for you), `hold.loop`, `rest.loop`, `couch.loop`, `gaming.loop`, `far` (the 20 seconds of an eye break) |
| moments, once | `wave` (Mayorly opens), `cheer` (a task done), `think` (it is working out what you said), `oops` (something did not work) |
| dragged | `held` (picked up, not going anywhere), `run.right`, `run.left`, then `run.up`, `run.down` and the four diagonals |
| looking | `look`: eight ways, clockwise from straight up |

A slot says what each frame is (`poses`) and how long it stays (`ms`); the desk shows both. Nothing waits for the whole set: what is not drawn falls back to the nearest thing that is. Draw `run.right` before `run.left`, which starts as its mirror.

### Your font

Three sheets of letters, `font.upper`, `font.lower` and `font.marks`, and the digits on their own strip, `font.digits`. Start working makes a ruled page: 26 cells, each with its letter's name in small on top and 8x12 to draw in under it. Letters stand on the bottom of the white band; small letters are as tall as the white (5 pixels), capitals take the pale band over it as well (7), tails hang into the band under it (2). Draw in any dark colour. The page's own pale colours are paper and never count as ink, so nothing needs erasing. (The digits are the exception: they also show on the pet's dark sign just as drawn, so draw those light.) A letter is as wide as you draw it, with one pixel after it.

The desk makes a real font file out of them on every save (`lib/font.mjs`, served at `/font.ttf`) and sets any words you type in it. The app wears it once A to Z, a to z, the digits and `: . , ! ? ' - + / ( ) &` are drawn. A letter stays pixels at any size, and falls exactly on the screen's own at 10, 20, 30, 40 px and so on.

### On any computer, from the website

[shanejli.com/art-desk](https://shanejli.com/art-desk) is this desk, on any computer or phone: every slot, every drawing and every check. It is the very page in `desk/`, not a copy of it. While the desk runs on the computer you are at, the site shows that one, and everywhere else the same files from GitHub. On a Windows computer you draw on, set it up once, in PowerShell:

```powershell
irm https://shanejli.com/art-desk/install.ps1 | iex
```

That gets Git and Node.js if they are missing (winget asks first), finds this repo on the computer or clones it to `Documents\Mayorly\mayorly-assets`, signs git in to GitHub once, makes the Art desk shortcuts and registers the `mayorly-art://` link (`launcher/`). From then on **Start** on the website starts the desk hidden, and the page turns into it, live: the same buttons, Aseprite opening on this computer.

**Drawings for everything else.** The desk is not the app's alone. Any product can ask for a drawing with a ticket (`tickets/`), and the desk lists it under that product's name. One command files it, from any folder, without touching this one: it goes to GitHub in one commit and the desk has it within two minutes.

```
node scripts/ticket.mjs --product tomato --name hands --by hq --size 32x32 \
  --frame "open @ 400" --frame "shut @ 300" \
  --need "The two hands of the tomato, open and shut." --done "Both read at 1x beside the face."
```

`--help` lists the products and who can ask; both are short lists in `lib/tickets.mjs` that hold only what is public. A ticket is public for good, so it says what to draw and nothing else. The word net catches slips: prices, dates, paths, addresses, quotations and plans; it is not a guard. Whoever asks answers for the words, and a person at HQ reads each ticket before it is filed. The app copies what has a slot in `slots/`, so a drawing with a ticket never reaches it.

**First today.** A computer can keep a list of the drawings to do first, three at most, in a file of its own. `node scripts/today.mjs <path>` says where it is. The desk shows them on top with their tip and check, and the file is read for the desk's own page only: nothing of it is committed, sent or told to the website.

**Frame times.** If a file plays its frames at other times than the slot or the ticket says, the desk shows both and a button puts the right ones in. Save and close the file's tab in Aseprite first. Only the times change, and the file as it was stays beside it as `replaced-<day>-<time>.aseprite`.

**A newer desk.** The header says which version runs. When the desk has pulled a newer one, a button beside it takes it: the desk sends what is unsent, starts again and the page comes back by itself. It never does this on its own.

The desk keeps the clone and GitHub in step by itself (`lib/sync.mjs`; `--no-sync` turns it off). It pulls when it starts and every 100 seconds. **Mark done** and **Reopen** are committed and pushed to `main` straight away, through the hook like any commit. A drawing in progress (on a slot not marked done, passing or not) never goes to `main`: half a minute after your last save it goes to the branch `desk-wip`, one commit on top of `main` that is replaced every time, so the website shows it and a desk starting on another computer puts it into its `art/` to carry on (only where that computer has not drawn on the file since). The header says where the sync is; click it to sync now. Hand edits to `slots/` are left for you to commit. Of the pages elsewhere only shanejli.com may use the desk. To work on that site, start the desk with its address, `DESK_ORIGINS=http://localhost:3000 npm run desk`. `desk.json` is what the website reads: the hook writes it from what is staged, like the README table. A ticket or another computer's drawing may land at any moment: the desk puts its own commits on top and works out the table below and `desk.json` again. Where the same picture was finished in two places, GitHub's stands and this computer's goes to `.desk/kept/`. If something goes wrong, the page says so and the next sync tries again.

On a Mac the same **Start** works once Art Desk is installed with `npm run app`: `mayorly-art://start` starts the desk with no window and the page turns live, as on Windows. The page's own set-up section has the one line for a Mac that has no clone yet. Open Art Desk from Spotlight at any time for the desk in a window of its own; closing that window leaves a desk the website started running, and it ends by itself ten minutes after its last page. A desk runs the program it was started with. `npm run restart` starts it again with the one that was pulled, in a quiet moment only: it does nothing when a drawing was saved in the last 30 minutes or the Mac was touched in the last 10, and it compares every drawing before and after. The desk finds Aseprite in Applications or Steam's folder, or where `ASEPRITE` says.

## The four commands

```bash
tf scaffold        # open the next canvas or timed animation
tf watch           # leave running beside your editor; every save is checked
tf done            # validates, closes the issue, ticks the tracker
tf brief           # what it is, the brief, and the sketch, for what you are on
tf sketch          # the same, plus the sketch as a PNG opened beside your canvas
tf next            # the ranked queue
tf help            # everything else
```

`tf` works from any directory once `npm run setup` has run. Every command also exists as `npm run <name>` if you prefer.

No slot name needed. **`scaffold` is the front door:** it first asks *"did you finish X?"* about anything you drew that passes but is not closed yet. Say **y** and it marks it done and opens the next canvas. Say **n** and it does nothing, so you cannot accidentally move on from unfinished work. Pass a slot id to either command if you want to jump around.

The loop: `tf scaffold <slot>` &rarr; draw &rarr; `watch` says PASS &rarr; look at it in the app's `?art` bench &rarr; next. Commit at the end.

```
11:32:47  ....  icon.coin   empty canvas, waiting for you
11:32:48  PASS  icon.coin   2/12 colours
11:33:02  FAIL  icon.coin
          x Canvas is exactly 16x16      20x16
          x Colours within the cap of 12   320 used
```

### One-time setup, on every machine you draw on

Works the same on macOS, Windows and Linux.

1. Install [Node 18+](https://nodejs.org), [GitHub CLI](https://cli.github.com) (`gh auth login`), and [Aseprite](https://www.aseprite.org).
2. Clone this repo, then:

```bash
npm run setup
```

That enables the git hooks (validate art on commit, refresh the README table), and **installs the master palette into Aseprite's presets folder** for whichever OS you are on. In Aseprite, open the palette Presets popup and press its refresh button (or F5) and Resurrect 64 appears. No restart.

Nothing else to install. There are no dependencies.

**If you commit from GitHub Desktop:** go to Options &rarr; Git &rarr; Hooks and turn on *Load Git hook environment variables from shell* (Desktop 3.5.5 or newer). Without it, Desktop's bundled Git cannot find `node`, the hook fails, and Desktop offers to bypass it. Committing from a terminal has no such problem.

### Shipping

```bash
fuck add the coin       # git add -A && git commit -m "add the coin", no quotes needed
git push                # or: fuck -p add the coin
tf done
```

The pre-commit hook validates the art and refreshes this README for you. To publish a build the game can fetch:

```bash
git tag assets-v1 && git push --tags
```

---

## The sketches are the developer talking

Every un-started slot carries an ASCII sketch. It is a picture of the brief, drawn by the person writing the code, so you know the shape, the proportions and where the anchor is before you spend an hour. It is not art and it is never committed: `tf sketch` renders it into `sketches/<slot>.sketch.png`, which is gitignored, and you redraw it your way in `art/`.

```
# outline   - shadow   o mid   + light   = accent   . transparent
```

## What to draw it in

<!-- TOOLS:START -->
### Buy Aseprite. $19.99.

It is the standard for pixel art, it runs natively on Apple Silicon, and it is the only editor whose PNG writer we verified line by line against its source. [aseprite.org](https://www.aseprite.org/)

The trial cannot save, so it only shows you the interface. It is also source-available, and compiling it yourself is permitted for your own use.

Read **[ASEPRITE.md](ASEPRITE.md)** before your first sprite. Three settings, once, and you will never see a format error.

### Free alternative: Pixelorama

[Pixelorama](https://orama-interactive.itch.io/pixelorama) is free, MIT licensed, actively developed, and has tilemap layers and autotiling. **It passes our validator.** Its exports always carry an `sRGB` marker chunk and never an `iCCP` profile, and we only reject `iCCP`, so this is a non-issue. Worth installing alongside Aseprite regardless.

### Do not bother

| | why |
|---|---|
| **Pyxel Edit** | Great tiling reputation, but the last release was 0.4.95 in **January 2022** and it runs on Adobe AIR. |
| **Procreate** | Requires a colour profile on every canvas, chosen at creation, with no "none" option and no way to change it later. |
| **Photoshop, Krita** | Painting applications. Anti-aliasing is the default on nearly every tool, which is the one thing our standard forbids. |
| **Pixelmash** | Its entire premise is downsampling high-resolution art, which generates blended edge pixels by design. |
| **LibreSprite** | The Aseprite fork. Latest stable is v1.1 from **2023**; v1.2 is a prerelease development build. |

### The pro move on colour mode

Stay in **Indexed** mode for app drawings. The transparent swatch comes first, followed by Resurrect 64. The desk also accepts RGBA and keeps existing colours outside the palette. There is no conversion step before saving.

### The palette

**[Resurrect 64](https://lospec.com/palette-list/resurrect-64)** by **Kerrie Lake**. 64 colours, and the whole game is drawn from it.

The files are in [`palette/`](palette/) so you do not have to go and find them:

| file | for |
|---|---|
| `resurrect-64.gpl` | **Aseprite**, GIMP. This is the one you want. |
| `resurrect-64.ase` | Photoshop |
| `resurrect-64.pal` | JASC, most other editors |
| `resurrect-64.hex` | plain text, and what the validator reads |
| `resurrect-64.png` | the swatches as an image |

**Load it in Aseprite:** the palette panel menu (the small icon above the swatches) &rarr; **Load Palette** &rarr; pick `palette/resurrect-64.gpl`. Then only pick colours from that row and you cannot go wrong.

**How this fits the colour caps.** 64 is the *master* set for the whole game. The per-slot cap of 8 to 24 is how many of those 64 a *single sprite* may use. So a coin might use 6, a character 20, and they still look like the same game because every one of those colours came from the same 64.

This is the single biggest lever you have as a beginner. A limited palette chosen by someone with a good eye does more for how professional your art looks than years of drawing practice, and Kerrie Lake has already done that part for you.

**The validator warns, it does not block.** Straying off palette is a judgement call, so an off-palette colour is reported rather than rejected:

```
PASS  icon.coin   2/12 colours   1 advisory
      ! On the master palette   2 off-palette: #0cc8b4 #ff7803
```

**Licence:** Lospec publishes no formal licence for it. Asked directly on the palette page whether it could be used in a commercial game, Kerrie Lake replied "Absolutely!". That is the author's own word rather than a licence document, so credit her in the game credits.

### Learning to actually draw this

You are not missing talent, you are missing about four specific techniques.

| | |
|---|---|
| **[Pixel Logic](https://knowledgebook.itch.io/pixel-logic-a-guide-to-pixel-art)** | 242 pages, "$2.99 or more" on itch. The same book is $10 on the author's Gumroad. Start here. |
| **[Slynyrd's Pixelblog](https://www.slynyrd.com/pixelblog-archive)** | Free, and the best writing on pixel art anywhere. Start with the palette posts. |
| **[Miniboss tutorials](https://blog.studiominiboss.com/pixelart)** | Free, plus a $5 bundle. Short and practical. |

**The single highest-leverage thing: palette discipline.** Most of what reads as "professional" is colour choice, not draughtsmanship, which is exactly why every slot here has a colour cap of 8 to 24. Treat the cap as the design tool, not the restriction.

The four techniques worth learning first, in order:

1. **Hue shifting.** Shadows shift toward blue or purple and get darker; highlights shift toward yellow and get lighter. Never just add black. This one change does more than everything else combined.
2. **Readable silhouette.** Fill the sprite solid black. If you cannot tell what it is, no amount of interior detail will save it.
3. **No jaggies.** Keep pixel runs in a consistent progression along a curve, 4-3-2-1 rather than 3-1-4-2. Broken runs read as noise.
4. **One light direction.** Upper left, every asset, no exceptions.

### One licence warning, and it is serious

**Mana Seed** asset packs are excellent and widely recommended for exactly this genre. Their [licence](https://selieltheshaper.weebly.com/user-license.html) states the artist does not consent to their work being used *"in any machine learning datasets, nor used in a project alongside 'AI' generated imagery, **writing, code, or anything else**."*

This project is built with an AI coding assistant. As written, that clause plausibly bars the purchase outright, and it is not limited to AI art. **Do not buy Mana Seed for this project without reading that licence yourself.**

Kenney (CC0), Sprout Lands premium, and LimeZu carry no such clause.
<!-- TOOLS:END -->

---

## For developers

The game **never browses this repo**. It reads `manifest.json` from a Release, and a missing key means the art is not done yet.

```js
const man = await fetch(MANIFEST).then(r => r.json())
const chest = man.assets['prop1x1.chest.wooden.closed']
if (!chest || chest.placeholder) usePlaceholder()
else load(chest.url, chest.w, chest.h)
```

Fetch **one manifest and one archive** per build, from a GitHub Release. Do not fetch individual sprites from `raw.githubusercontent.com`: unauthenticated reads are capped at 60 per hour per IP, CI runners share egress addresses, and no rate-limit headers are returned, so there is no warning before it fails.

## For other artists, later

The [workshop](https://github.com/juntaoli-dev/mayorly-workshop) is a web app that lets someone **without** repo access claim a slot, drop a PNG, and have a pull request opened for them. It is built and working, and deliberately **switched off**, because for a solo artist who already has write access it is pure overhead.

Turn it on when someone else wants to draw.

## Why the validator parses PNG bytes instead of using a canvas

A canvas cannot do this job. Its 2D pipeline premultiplies alpha, so reading pixels back returns `0,0,0` for every transparent pixel regardless of what the file holds. A canvas-based check for stale colour under transparency **can never fail**, which is worse than having no check. Colour type and embedded colour profiles are likewise invisible to it.

So [`lib/validate.mjs`](lib/validate.mjs) walks the PNG chunks, inflates the image data, and un-filters the scanlines itself. No dependencies, and the same file runs in your browser, in Node, and in CI.

## Layout

```
classes.json        the nine art classes and their exact specs
slots/              one JSON per slot: what is needed, and why
art/                YOUR ART GOES HERE, as <slot-id>@1x.png
placeholders/       generated magenta stand-ins, gitignored
manifest.json       generated. what the game reads.
lib/validate.mjs    the validator. browser, node and CI all use this one file.
lib/png.mjs         a tiny PNG encoder, for scaffolds and placeholders
scripts/            next, scaffold, watch, sheet, check, manifest
```

Node 18 or newer. No dependencies anywhere.
