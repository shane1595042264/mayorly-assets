# Aseprite setup and export

Everything here is verified against Aseprite's own source, not blog posts. If you follow the three settings below you will never see a format error.

## VTuber avatar

Start working opens `work/<id>/<id>.aseprite` in RGB with the 64 swatches, grid and frame times ready. Leave it in RGB. The indexed setup below is for the app.

Draw on **draw here**. It opens selected. The grey corners mark the box. The tomato shows underneath and anything in front shows faintly. Keep the locked guides and their names. You can add drawing layers. Hide a layer or group to leave it out of the PNG.

Save with **Cmd+S** or **Ctrl+S**. The desk or `tf watch` updates the strip in `art/`. No separate export is needed. To refresh the guides after drawing another piece, close the file and open it from the desk at least two minutes after saving.

## Three settings for the app

### 1. Never use a Background layer

**This is the one that will get you.** Aseprite's New Sprite dialog offers a Background layer, and most tutorials tell you to use one.

Aseprite writes a PNG with **no alpha channel** whenever a visible Background layer exists. Not "when the art is opaque" — the check in its source is literally `bg && bg->isVisible()`. Our validator rejects that file, correctly, because the game needs transparency around every sprite.

If you already have one: **Layer menu &rarr; Background &rarr; Convert to Layer.**

When making a new sprite, set Background to **Transparent**.

### 2. Stay in Indexed colour mode. The scaffold puts you there.

`tf scaffold` writes an **indexed PNG with Resurrect 64 built in**. Aseprite opens it in Indexed mode with all 64 swatches loaded and index 0 as the transparent colour. You never load a palette and you never convert anything. Draw, Cmd+S, done.

Indexed is also the better way to draw: a pixel can only be one of the 64 swatches, so an off-palette colour or a half-transparent edge is impossible rather than merely discouraged.

**Do not convert to RGB.** It is not needed for export any more, and it re-opens the door to off-palette colours. If you opened a file and the palette panel shows the default rainbow instead of Resurrect, it was not made by `tf scaffold`; run `tf scaffold <slot>` to get a proper one.

### 3. Colour profile: the default is already fine

Aseprite writes a one-byte `sRGB` marker, not an embedded ICC profile. **We only reject `iCCP`**, a real multi-kilobyte profile block, so you have nothing to change.

It only bites if you import art carrying a profile. If that ever happens, **Edit &rarr; Preferences &rarr; Color** and untick **Color Management**, which stops Aseprite writing any colour chunk at all. Verified in its source: the profile writer sits behind `if (fop->preserveColorProfile() && spec.colorSpace())`, and that preference is the only thing feeding it.

## Turn the grid on for multi-cell sheets

A `char` slot is **64x128**, but that is not one big character. It is a grid of **sixteen 16x32 cells**, each one tile wide and two tall like a Stardew villager: 4 directions down the rows, 4 animation frames across. A `crop` or `tile.anim` slot is a 16x64 strip of four 16x16 frames stacked top to bottom.

You will be guessing at cell boundaries without the grid:

**View &rarr; Grid &rarr; Grid Settings**, set **16 x 16** for strips or **16 x 32** for a `char` sheet, then **View &rarr; Show Grid** (`Cmd+'`).

A `pet.anim` slot (the pet's states, `pet.tomato.*`) is a **24x48** strip of two **24x24** frames stacked, the tomato at 4 to 20 in each. Set **12 x 12** there: every line is then a middle or a frame's edge. x 12 is the tomato's middle; y 12 and y 36 are the middles of the two frames; y 24 is where the first frame ends. A 16 x 16 grid crosses this canvas off centre. You do not draw on that strip, though: the art desk's Start working (or `tf scaffold`, or `npm run frames -- <id>`) opens every strip as one PNG per frame, `work/<id>/frame-1.png` and on, each frame's middle its canvas's middle, and stacks them back into `art/` on every save. Aseprite asks whether to load the numbered files as an animation: **Agree**, and the frames sit on one timeline. Set Duration to the app's speed if you like (500 ms for a pet state, 100 ms for the coin; it only changes Aseprite's preview), turn on onion skin (**F3**) to see the other frames faintly while you draw, and press **Enter** to play the loop. Saving asks to write the animation as one file per frame: Agree. Close any tab of the strip itself, so it is not saved over.

The pet's newer strips (`pet.loop`, four frames; `pet.look`, eight) open the same way: 24x24 a frame, 12 x 12 grid, the tomato already in each.

A sheet of letters (`font.upper`, `font.lower`, `font.marks`) is one picture, 118x39, ruled already: no grid needed. Zoom to 800%, take the pencil at 1 pixel and any dark colour from the palette, and draw in the cells. To start a letter over, pick the band's own colour with the eyedropper (hold **Alt**) and paint it back, or fill the cell white: both are paper.

`npm run next` prints the cell size for any slot that has one.

## Drawing settings

- Use the **Pencil**, not the Brush. Pencil has hard edges.
- Turn **anti-aliasing off** on every tool that offers it.
- To erase, use **Edit &rarr; Clear**, not painting with a transparent colour. Painting leaves colour data hiding under transparent pixels, which is invisible in Aseprite and shows as coloured fringing in the game.

## Exporting

`npm run scaffold <slot-id>` makes the PNG at the right size and opens it. Draw, save with **Cmd+S**, and `npm run watch` checks it. For most slots that is the whole workflow.

If you work in `.aseprite` files and export separately, these are the commands. Argument order matters: `--color-mode` goes **after** the filename.

**Single frame** — every `tile`, `prop`, `icon` and `ui9` slot:

```bash
aseprite -b sprite.aseprite --color-mode rgb \
  --save-as "art/prop1x1.chest.wooden.closed@1x.png"
```

**Vertical strip** — `tile.anim` and `crop` slots, 4 frames stacked top to bottom:

```bash
aseprite -b sprite.aseprite --color-mode rgb \
  --sheet-type vertical --sheet "art/crop.wheat.stages@1x.png"
```

**4&times;4 character grid** — `char` slots, 4 directions &times; 4 frames:

```bash
aseprite -b sprite.aseprite --color-mode rgb \
  --sheet-type rows --sheet-columns 4 --sheet "art/char.player.walk@1x.png"
```

### Flags to never pass

Each of these breaks a fixed canvas or a fixed grid:

```
--trim  --trim-sprite  --trim-by-grid  --crop  --slice  --shrink-to
--sheet-pack  --power-of-two-size  --extrude  --merge-duplicates
--ignore-empty
```

`--ignore-empty` deserves a special warning. It does not error on a blank frame, it **removes** it and shifts every frame after it. Your animation desyncs and nothing tells you. Our `frames.allDrawn` check would never even see the blank frame, because it was gone before the file was written.

## Buying it

**$19.99** on Steam or from [aseprite.org](https://www.aseprite.org/), verified 2026-09-04. Current version 1.3.18.3.

It is source-available, and compiling it yourself is permitted for your own use. Same binary either way.

The trial cannot save files at all, so it only shows you the interface.

Note that itch.io and Steam are currently shipping **different versions**, so prefer Steam or the official site.

## Alternatives

See the tools section of the [README](README.md).
