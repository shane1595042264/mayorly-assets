# Aseprite setup and export

Everything here is verified against Aseprite's own source, not blog posts. If you follow the three settings below you will never see a format error.

## VTuber avatar

Start working opens `work/<id>/<id>.aseprite` in RGB with the 64 swatches, grid and frame times ready. Leave it in RGB. The indexed setup below is for the app.

Draw on **draw here**. It opens selected. The grey corners mark the box. The tomato shows underneath and anything in front shows faintly. Keep the locked guides and their names. You can add drawing layers. Hide a layer or group to leave it out of the PNG.

Save with **Cmd+S** or **Ctrl+S**. The desk or `tf watch` updates the strip in `art/`. No separate export is needed. To refresh the guides after drawing another piece, close the file and open it from the desk at least two minutes after saving.

## Three settings for the app

### 1. Never use a Background layer

**This is the one that will get you.** Aseprite's New Sprite dialog offers a Background layer, and most tutorials tell you to use one.

Aseprite writes a PNG with **no alpha channel** whenever a visible Background layer exists. The check in its source is `bg && bg->isVisible()`. Our validator rejects that file, correctly, because the game needs transparency around every sprite.

If you already have one: **Layer menu &rarr; Background &rarr; Convert to Layer.**

When making a new sprite, set Background to **Transparent**.

### 2. Stay in Indexed colour mode. The scaffold puts you there.

`tf scaffold` starts a still PNG or an animation with **Resurrect 64 built in**. Aseprite opens it in Indexed mode with all 64 swatches loaded and index 0 as the transparent colour. You never load a palette and you never convert anything. Draw, Cmd+S, done.

Stay in Indexed mode and pick from those swatches. If you bring in a drawing with other colours, they follow the master swatches. A drawing with partial transparency or too many colours opens in RGB to preserve the pixels. The desk can also read a document saved in greyscale.

### 3. Colour profile: the default is already fine

Aseprite writes a one-byte `sRGB` marker, not an embedded ICC profile. **We only reject `iCCP`**, a real multi-kilobyte profile block, so you have nothing to change.

It only bites if you import art carrying a profile. If that ever happens, **Edit &rarr; Preferences &rarr; Color** and untick **Color Management**, which stops Aseprite writing any colour chunk at all. Verified in its source: the profile writer sits behind `if (fop->preserveColorProfile() && spec.colorSpace())`, and that preference is the only thing feeding it.

## Draw an animation

Use **Start working**, `tf scaffold <id>` or `npm run frames -- <id>`. Aseprite opens one `work/<id>/<id>.aseprite` on **draw here** with a 1x1 grid. A pet frame is 24x24, a coin frame 16x16. The timeline already has the app's durations. Its single tag names the poses in order, or the slot if there are no pose notes. Press **F3** for onion skin and **Enter** to play.

Save with **Cmd+S** or **Ctrl+S**. The desk, `tf watch` or the running frames command writes the visible layers to `art/<id>@1x.png`. Keep the canvas size and frame count. Missing frames leave blanks and extra frames stay in the document only. You can add layers, hide sketches and keep notes.

Old numbered PNGs stay in place. Save and close every old frame tab before you switch: if one is saved with something the document does not have, the desk shows each version and waits until you pick one. Close any strip tab too, since saving one still updates the drawing. To pick up a newer strip, reopen from the desk at least two minutes after the last document save. Whatever gave way is under **Kept copies** on the desk and beside the document as `replaced-<day>-<time>`.

## Other canvases

For a 64x128 character sheet, use **View &rarr; Grid &rarr; Grid Settings** and set **16 x 32**. Turn on **View &rarr; Show Grid** to see the sixteen cells.

A sheet of letters (`font.upper`, `font.lower`, `font.marks`) is one picture, 118x39, ruled already: no grid needed. Zoom to 800%, take the pencil at 1 pixel and any dark colour from the palette, and draw in the cells. To start a letter over, pick the band's own colour with the eyedropper (hold **Alt**) and paint it back, or fill the cell white: both are paper.

`npm run next` prints the cell size for any slot that has one.

## Drawing settings

- Use the **Pencil**, not the Brush. Pencil has hard edges.
- Turn **anti-aliasing off** on every tool that offers it.
- To erase, use **Edit &rarr; Clear**, not painting with a transparent colour. Painting leaves colour data hiding under transparent pixels, which is invisible in Aseprite and shows as coloured fringing in the game.

## Exporting

`npm run scaffold -- <slot-id>` opens the canvas at the right size. Draw, save with **Cmd+S**, and `npm run watch` checks it. For most slots that is the whole workflow.

If you work in `.aseprite` files and export separately, these are the commands. Argument order matters: `--color-mode` goes **after** the filename.

**Single frame** for still pictures

```bash
aseprite -b sprite.aseprite --color-mode rgb \
  --save-as "art/prop1x1.chest.wooden.closed@1x.png"
```

**Vertical strip** for four frames stacked top to bottom

```bash
aseprite -b sprite.aseprite --color-mode rgb \
  --sheet-type vertical --sheet "art/crop.wheat.stages@1x.png"
```

**4&times;4 character grid** for four directions with four frames each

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
