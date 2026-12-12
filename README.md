# Leggo My Lego

A web app that turns a photo into a brick model, with a parts list and building instructions.

1. **Photo**: take a picture with the camera, upload one, drop or paste an image, or try the built-in sample.
2. **Select**: **tap the object** and an on-device AI model (MediaPipe's interactive segmenter) finds its outline. You can tap more parts to add them, switch to *Remove* to take parts away, and *Undo* a step. Lasso, Box and Whole photo are still there as manual options. **Outline** can be Natural, Straight edges (the outline simplified to straight lines) or Rectangle. **Straighten tilt** rotates the object so its edges line up with the stud grid. Boxy objects such as a TV remote are detected automatically, get a rectangular outline and the tilt fix, and default to a flat-box shape in 3D. Shadows stuck to the object's edge are trimmed, and edge pixels take the object's own colour, so no table colour creeps in. *Remove plain background* takes out a fairly even background inside your selection.
3. **Design**: pick a type of build.
   - **Pixel portrait**: a flat mosaic. You set the width × height in studs and choose plates, smooth tiles or round 1×1 plates. You can also set the background colour (or leave it empty), the number of colours, dithering, and brightness, contrast and saturation.
   - **3D sculpture**: a **Smoothing** control (0–3) rounds off stair-steps, bumps and colour speckles without erasing thin parts. **Fine detail** builds with thin plates instead of bricks, which makes curves 3× smoother from top to bottom (it uses more pieces). A **back** photo colours the rear of the model; it is mirrored automatically to line up with the front, and the rear half of the sides takes its colours too. Optionally add a **side** and/or **top** photo of the same object. The app then carves the real shape out of the outlines in every photo (a "visual hull"), and colours each face from the photo that looks at it. With only a side photo you can choose rounded cross-sections, which suit round objects. Without extra photos, the object's outline becomes the front of a model built in layers. Depth is guessed by "inflating" the outline into a rounded shape, or by extruding it to a set thickness. Bricks you can't see inside the model can be any colour, and there is an optional base plate. The builder adds bridging bricks so the model holds together, and it warns you about any part that would still be loose.
4. **Build**: get a parts list (with BrickLink part and colour numbers) that you can download as CSV or as a BrickLink wanted-list XML. You also get step-by-step instructions: 16×16 sections for mosaics and one layer per step for sculptures. *Print / save PDF* puts the full instruction booklet on paper or in a PDF.

### Minecraft mode

At the top of the Design step, switch from **LEGO bricks** to **Minecraft blocks**. Builds then use a palette of 69 blocks: concrete, wool, terracotta, planks, stone and more. You can turn each family of blocks on or off.

- **Pixel portrait**: an upright wall facing south, or flat on the ground like map art.
- **3D sculpture**: the same shape builder as for bricks, one block per layer, and hollow by default.

**WorldEdit schematic**: download a `.schem` file (Sponge schematic v2, readable by WorldEdit 7 on Java Edition 1.13+). Put it in `.minecraft/config/worldedit/schematics/` (or `plugins/WorldEdit/schematics/` on a server), then run `//schem load <name>` and `//paste -a`.

The block list shows counts and stacks of 64. The instructions show the build in bands of rows, or one layer at a time from above. A **Commands** tab builds the model for you in a creative world with cheats on:

- **One command block** (Java Edition 1.13+): paste the command and power the block. A stack of command-block minecarts runs every `/fill` and `/setblock`, then removes itself. Big builds are split into parts that each fit in one command block.
- **Command list / `.mcfunction`**: the plain commands, for a datapack function or for chat. You can also copy just the commands for the current instruction step.
- You choose where the build goes: an offset from the command block or player, or exact coordinates. You can also clear the space first.

Everything runs in the browser and photos are never uploaded, including the AI selection. There is no build step. Three.js and MediaPipe are in `vendor/`. The smart-select model and runtime (about 20 MB) download only the first time you use tap-to-select, and are then kept for offline use.

## Run it

Browsers block ES modules on `file://`, so the folder has to be served over HTTP:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Live camera access only works on `https://` or `localhost`. To use it on your phone, host the folder on GitHub Pages (Settings → Pages → deploy from branch, root folder) or any other static host. On plain http, *Use camera* falls back to your phone's photo picker.

## Install it on your iPhone

The app is a Progressive Web App: it can be added to your Home Screen, opens full-screen without Safari's toolbars, and works offline after the first visit.

1. Host it on **https**. The easiest way is GitHub Pages: in the repository go to **Settings → Pages**, set *Source* to **Deploy from a branch**, then pick branch `claude/blissful-darwin-649m8s` and folder `/ (root)`, and save. After a minute or two the site is live at `https://<your-username>.github.io/leggo-my-lego/`.
2. Open that address in **Safari** on your iPhone.
3. Tap the **Share** button, then **Add to Home Screen**, then **Add**. The app shows a reminder of these steps the first time you visit.

On phones the preview stays pinned at the top while you change settings, the main buttons sit in a bar at the bottom, and the instructions have large back/next buttons. You can also swipe across a step's plan to change steps. Downloads (CSV, BrickLink XML) open the iPhone share sheet, so you can save them to Files or send them.

After changing any app files, bump `VERSION` in `sw.js` so installed copies pick up the update.

## Code layout

| File | Purpose |
| --- | --- |
| `js/app.js` | UI flow for the four steps, exports, printing |
| `js/imaging.js` | Selection masks, background removal, resampling, colour quantization |
| `js/colors.js` | Brick colour palette (Lab colour matching) |
| `js/parts.js` | Part catalogue and greedy rectangle packing into plates and bricks |
| `js/mosaic.js` | Pixel-portrait builder |
| `js/minecraft.js` | Minecraft builds: block grids, block counts, `.schem` export, `/fill` merging and one-command-block output |
| `js/model3d.js` | 3D builder: inflation, voxels, brick layers, connectivity repair |
| `js/render2d.js` | Mosaic and layer-plan drawings |
| `js/viewer3d.js` | Three.js brick viewer |
| `js/smartselect.js` | Tap-to-select with the MediaPipe interactive segmenter |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen install and offline support |

Not affiliated with or endorsed by the LEGO Group. Colours and part numbers follow BrickLink naming. Not every part comes in every colour.
