// Pixel-art mosaic builder.
import { resampleRegion, adjust, quantize } from './imaging.js';
import { packGrid, billOfMaterials, BASEPLATES } from './parts.js';

// opts: { width, height, fit, kind ('plate'|'tile'|'round'), optimize,
//         background (-1 = leave empty, else colour id), allowed, maxColors,
//         dither, brightness, contrast, saturation, section }
export function buildMosaic(canvas, mask, bounds, opts) {
  const gw = opts.width, gh = opts.height;
  const { rgb, alpha } = resampleRegion(canvas, mask, bounds, gw, gh, { fit: opts.fit, cellAspect: 1 });
  adjust(rgb, opts);
  const present = new Uint8Array(gw * gh);
  for (let i = 0; i < present.length; i++) present[i] = alpha[i] >= 0.5 ? 1 : 0;
  const grid = quantize(rgb, present, gw, gh, opts.allowed, { dither: opts.dither, maxColors: opts.maxColors });
  if (opts.background >= 0) for (let i = 0; i < grid.length; i++) if (grid[i] < 0) grid[i] = opts.background;

  // Steps are square sections; pieces never cross section borders so each
  // step is self-contained.
  const S = opts.section;
  const steps = [];
  const pieces = [];
  for (let sy = 0; sy < gh; sy += S) {
    for (let sx = 0; sx < gw; sx += S) {
      const region = [sx, sy, Math.min(gw, sx + S), Math.min(gh, sy + S)];
      const ps = packGrid(grid, gw, gh, opts.kind, { region, onlySingles: !opts.optimize || opts.kind === 'round', maxWidth: 2 });
      if (!ps.length) continue;
      ps.forEach(p => (p.step = steps.length));
      pieces.push(...ps);
      steps.push({ region, pieces: ps, title: `Section ${steps.length + 1}` });
    }
  }

  const base = chooseBaseplates(gw, gh);
  const bom = billOfMaterials(pieces);
  return { type: 'mosaic', w: gw, h: gh, grid, pieces, steps, base, bom, kind: opts.kind };
}

// Pick the baseplate size that covers the mosaic with the least waste.
export function chooseBaseplates(w, h) {
  let best = null;
  for (const b of BASEPLATES) {
    const n = Math.ceil(w / b.size) * Math.ceil(h / b.size);
    const area = n * b.size * b.size;
    if (!best || area < best.area || (area === best.area && n < best.count)) best = { ...b, count: n, area };
  }
  return best;
}
