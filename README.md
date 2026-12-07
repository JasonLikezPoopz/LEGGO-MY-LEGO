# Leggo My Lego

A web app that turns a photo into a brick model, with a parts list and building instructions.

1. **Photo**: take a picture with the camera, upload one, drop or paste an image, or try the built-in sample.
2. **Select**: draw around the object (lasso), drag a box, or use the whole photo. *Remove plain background* takes out a fairly even background inside your selection.
3. **Design**: pick a type of build.
   - **Pixel portrait**: a flat mosaic. You set the width × height in studs and choose plates, smooth tiles or round 1×1 plates. You can also set the background colour (or leave it empty), the number of colours, dithering, and brightness, contrast and saturation.
   - **3D sculpture**: the object's outline becomes the front of a model built in layers. Depth is guessed by "inflating" the outline into a rounded shape, or by extruding it to a set thickness. Bricks you can't see inside the model can be any colour, and there is an optional base plate. The builder adds bridging bricks so the model holds together, and it warns you about any part that would still be loose.
4. **Build**: get a parts list (with BrickLink part and colour numbers) that you can download as CSV or as a BrickLink wanted-list XML. You also get step-by-step instructions: 16×16 sections for mosaics and one layer per step for sculptures. *Print / save PDF* puts the full instruction booklet on paper or in a PDF.

Everything runs in the browser and photos are never uploaded. There is no build step. Three.js is in `vendor/`.

## Run it

Browsers block ES modules on `file://`, so the folder has to be served over HTTP:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Live camera access only works on `https://` or `localhost`. To use it on your phone, host the folder on GitHub Pages (Settings → Pages → deploy from branch, root folder) or any other static host. On plain http, *Use camera* falls back to your phone's photo picker.

## Code layout

| File | Purpose |
| --- | --- |
| `js/app.js` | UI flow for the four steps, exports, printing |
| `js/imaging.js` | Selection masks, background removal, resampling, colour quantization |
| `js/colors.js` | Brick colour palette (Lab colour matching) |
| `js/parts.js` | Part catalogue and greedy rectangle packing into plates and bricks |
| `js/mosaic.js` | Pixel-portrait builder |
| `js/model3d.js` | 3D builder: inflation, voxels, brick layers, connectivity repair |
| `js/render2d.js` | Mosaic and layer-plan drawings |
| `js/viewer3d.js` | Three.js brick viewer |

Not affiliated with or endorsed by the LEGO Group. Colours and part numbers follow BrickLink naming. Not every part comes in every colour.
