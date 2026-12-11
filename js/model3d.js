// 3D brick sculpture builder.
// The selected object becomes the front silhouette; depth is estimated by
// "inflating" the silhouette (union of inscribed spheres), or by a flat
// extrusion. The voxel volume is then split into horizontal brick layers.
import { resampleRegion, adjust, quantize } from './imaging.js';
import { packGrid, billOfMaterials, PARTS } from './parts.js';
import { GRAY_ID } from './colors.js';

export const BRICK_H = 1.2; // brick height in stud units
export const PLATE_H = 0.4;

// opts: { width, style ('round'|'flat'), depth (0.2..1.5 for round),
//         side / top: optional extra views { canvas, mask, bounds, flip },
//         thickness (flat), interior ('match'|'gray'), base (bool),
//         baseColor, allowed, maxColors, brightness, contrast, saturation }
export function build3D(canvas, mask, bounds, opts) {
  const W = opts.width;
  const smooth = opts.smooth ?? 1;
  // layer height: standard bricks, or plates for 3x finer vertical detail
  // (Minecraft blocks are cubes: one layer = one block)
  const LH = opts.blocks ? 1 : opts.fine ? PLATE_H : BRICK_H;
  const H = Math.max(1, Math.round((bounds.h / bounds.w) * W / LH));
  const { present, colors } = viewToGrid({ canvas, mask, bounds }, W, H, LH, opts, smooth);

  const L = H;
  let D, vox;
  if (opts.side || opts.top) {
    ({ D, vox } = carveFromViews(W, H, present, colors, opts, LH, smooth));
  } else {
    // half-thickness of the object at each front cell
    const half = new Float32Array(W * H);
    if (opts.style === 'flat') {
      D = Math.max(1, opts.thickness);
      for (let i = 0; i < half.length; i++) half[i] = present[i] ? D : 0;
    } else {
      const dist = distanceToEdge(present, W, H, LH);
      // union of inscribed spheres
      const cells = [];
      for (let i = 0; i < W * H; i++) if (present[i]) cells.push(i);
      for (const p of cells) {
        const px = p % W, py = Math.floor(p / W) * LH;
        let best = 0;
        for (const q of cells) {
          const r = dist[q] - 0.3;
          const dx = q % W - px, dy = Math.floor(q / W) * LH - py;
          const d2 = r * r - dx * dx - dy * dy;
          if (d2 > best * best) best = Math.sqrt(d2);
        }
        half[p] = Math.max(0.5, best * opts.depth);
      }
      let maxHalf = 0;
      for (const h of half) maxHalf = Math.max(maxHalf, h);
      D = Math.max(1, Math.round(maxHalf * 2));
    }

    // voxels: vox[(layer * D + z) * W + x]  (layer 0 = bottom, z = D-1 is the front)
    vox = new Int16Array(L * D * W).fill(-1);
    for (let gy = 0; gy < H; gy++) {
      const layer = H - 1 - gy;
      for (let x = 0; x < W; x++) {
        const i = gy * W + x;
        if (!present[i]) continue;
        for (let z = 0; z < D; z++) {
          const zc = z + 0.5 - D / 2;
          const inside = opts.style === 'flat' || Math.abs(zc) <= half[i] || (D <= 2);
          if (inside) vox[(layer * D + z) * W + x] = colors[i];
        }
        // guarantee at least the centre cell so the column is never empty
        const zc = Math.floor(D / 2);
        if (vox[(layer * D + zc) * W + x] < 0) vox[(layer * D + zc) * W + x] = colors[i];
      }
    }
  }

  if (smooth > 0) smoothVolume(vox, W, H, D, LH, present, smooth);
  if (opts.back) paintBack(vox, W, H, D, LH, opts, smooth);

  // hidden interior voxels can use any colour
  const at = (l, z, x) => (l < 0 || l >= L || z < 0 || z >= D || x < 0 || x >= W ? -1 : vox[(l * D + z) * W + x]);
  const hiddenMask = new Uint8Array(vox.length);
  if (opts.interior === 'gray' || opts.interior === 'hollow') {
    const hidden = [];
    for (let l = 0; l < L; l++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      if (at(l, z, x) < 0) continue;
      if (at(l - 1, z, x) >= 0 && at(l + 1, z, x) >= 0 && at(l, z - 1, x) >= 0 && at(l, z + 1, x) >= 0 &&
          at(l, z, x - 1) >= 0 && at(l, z, x + 1) >= 0) hidden.push((l * D + z) * W + x);
    }
    if (opts.interior === 'hollow') for (const i of hidden) vox[i] = -1;
    else for (const i of hidden) { vox[i] = GRAY_ID; hiddenMask[i] = 1; }
  }

  // block builds (Minecraft) only need the voxels
  if (opts.blocks) return { W, D, L, vox };

  const bricks = [];
  const steps = [];

  if (opts.base) {
    let x0 = W, x1 = -1, z0 = D, z1 = -1;
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (at(0, z, x) >= 0) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    // footprint of the bottom layer plus a one-stud margin
    const fw = x1 - x0 + 3, fd = z1 - z0 + 3;
    const plate = smallestPlate(fw, fd);
    let ps;
    if (plate) {
      const bx = x0 - 1 - Math.floor((plate.dx - fw) / 2), bz = z0 - 1 - Math.floor((plate.dz - fd) / 2);
      ps = [{ x: bx, z: bz, dx: plate.dx, dz: plate.dz, w: plate.w, l: plate.l, color: opts.baseColor, kind: 'plate', layer: -1 }];
    } else {
      // too big for one plate: tile it (layer 1 bricks tie the plates together)
      const bw = W + 2, bd = D + 2;
      const grid = new Int16Array(bw * bd).fill(-1);
      for (let z = z0; z < z0 + fd; z++) for (let x = x0; x < x0 + fw; x++) grid[z * bw + x] = opts.baseColor;
      ps = packGrid(grid, bw, bd, 'plate', { prefer: 'x' }).map(p => ({ ...toBrick(p, -1), x: p.x - 1, z: p.y - 1 }));
    }
    bricks.push(...ps);
    steps.push({ layer: -1, pieces: ps, title: 'Base plate' });
  }

  // pack every layer, then add "bridge" bricks until the model holds together
  const forced = Array.from({ length: L }, () => []);
  const layerBricks = [];
  const packLayer = l => {
    const grid = vox.subarray(l * D * W, (l + 1) * D * W);
    layerBricks[l] = packGrid(grid, W, D, opts.fine ? 'plate' : 'brick', { prefer: l % 2 ? 'y' : 'x', preplaced: forced[l], maxWidth: opts.fine ? 2 : 99 }).map(p => toBrick(p, l));
  };
  for (let l = 0; l < L; l++) packLayer(l);
  const baseBricks = bricks.slice();
  const tried = new Set();
  let groups = 1;
  for (let iter = 0; iter < 300; iter++) {
    const all = baseBricks.concat(...layerBricks);
    const g = groupBricks(all);
    groups = g.count;
    if (groups <= 1) break;
    const fix = findBridge(all, g, vox, hiddenMask, W, D, L, tried);
    if (!fix) break;
    tried.add(fix.key);
    // recolour the smaller side so one 1x2 brick can span both cells
    const [a, b] = fix.cells;
    const ia = (fix.layer * D + a[1]) * W + a[0], ib = (fix.layer * D + b[1]) * W + b[0];
    vox[ib] = vox[ia];
    hiddenMask[ib] = hiddenMask[ia];
    const x = Math.min(a[0], b[0]), z = Math.min(a[1], b[1]);
    const dx = Math.abs(a[0] - b[0]) + 1, dz = Math.abs(a[1] - b[1]) + 1;
    forced[fix.layer] = forced[fix.layer].filter(f => !(f.x < x + dx && x < f.x + f.dx && f.y < z + dz && z < f.y + f.dy));
    forced[fix.layer].push({ x, y: z, dx, dy: dz, w: 1, l: 2 });
    packLayer(fix.layer);
  }
  if (groups > 1) {
    // drop tiny floating specks (1-2 bricks) that cannot be joined
    const all = baseBricks.concat(...layerBricks);
    const g = groupBricks(all);
    const drop = new Set(all.filter((b, i) => g.size.get(g.root[i]) <= 2 && g.count > 1));
    if (drop.size && drop.size < all.length / 2) {
      for (let l = 0; l < L; l++) layerBricks[l] = layerBricks[l].filter(b => !drop.has(b));
      groups = groupBricks(baseBricks.concat(...layerBricks)).count;
    }
  }
  for (let l = 0; l < L; l++) {
    const ps = layerBricks[l];
    if (!ps.length) continue;
    bricks.push(...ps);
    steps.push({ layer: l, pieces: ps, title: `Layer ${l + 1}` });
  }
  steps.forEach((s, i) => s.pieces.forEach(p => (p.step = i)));

  // the base may stick out of the voxel grid: shift everything to start at 0
  let minX = 0, minZ = 0, maxX = W, maxZ = D;
  for (const b of bricks) {
    minX = Math.min(minX, b.x); minZ = Math.min(minZ, b.z);
    maxX = Math.max(maxX, b.x + b.dx); maxZ = Math.max(maxZ, b.z + b.dz);
  }
  for (const b of bricks) { b.x -= minX; b.z -= minZ; }
  const gridW = maxX - minX, gridD = maxZ - minZ;

  return {
    type: '3d', W: gridW, D: gridD, L, layerH: LH, bricks, steps,
    bom: billOfMaterials(bricks),
    looseGroups: groups,
  };
}

function toBrick(p, layer) {
  return { x: p.x, z: p.y, dx: p.dx, dz: p.dy, w: p.w, l: p.l, color: p.color, kind: p.kind, layer };
}

// Visual hull: a voxel is solid only if it lies inside the object's outline
// in every photo (front, and side and/or top). Visible faces take their
// colour from the photo that looks at them.
// Side photo: taken from the object's right; its left edge is the front.
// Top photo: taken from above while standing in front; its bottom is the front.
function carveFromViews(W, H, present, frontColors, opts, LH, smooth) {
  const viewGrid = (view, gw, gh, cellAspect) => {
    const g = viewToGrid(view, gw, gh, cellAspect, opts, smooth);
    return { pres: g.present, cols: g.colors };
  };
  let D;
  if (opts.side) D = Math.max(1, Math.round((opts.side.bounds.w / opts.side.bounds.h) * H * LH));
  else D = Math.max(1, Math.round((opts.top.bounds.h / opts.top.bounds.w) * W));
  D = Math.min(D, 64);
  const side = opts.side && viewGrid(opts.side, D, H, LH);
  const top = opts.top && viewGrid(opts.top, W, D, 1);
  // index helpers: side column for depth z, top row for depth z
  const sideCol = z => (opts.side.flip ? z : D - 1 - z);
  const topRow = z => (opts.top.flip ? D - 1 - z : z);

  const L = H;
  const vox = new Int16Array(L * D * W).fill(-1);
  const solid = new Uint8Array(L * D * W);
  // With only front + side photos the intersection is box-like; real objects
  // are usually rounder, so (optionally) keep an ellipse inscribed in each
  // front-run x side-run rectangle. A top photo defines the cross-section itself.
  const roundCross = opts.roundHull !== false && side && !top;
  const runOf = (row, n, i, ok) => {
    let a = i, b = i;
    while (a > 0 && ok(row, a - 1)) a--;
    while (b < n - 1 && ok(row, b + 1)) b++;
    return [a, b];
  };
  const frontOk = (gy, x) => present[gy * W + x];
  const sideOk = (gy, z) => side.pres[gy * D + sideCol(z)];
  for (let gy = 0; gy < H; gy++) {
    const l = H - 1 - gy;
    for (let z = 0; z < D; z++) {
      if (side && !sideOk(gy, z)) continue;
      const zr = roundCross && runOf(gy, D, z, sideOk);
      for (let x = 0; x < W; x++) {
        if (!present[gy * W + x]) continue;
        if (top && !top.pres[topRow(z) * W + x]) continue;
        if (roundCross) {
          const xr = runOf(gy, W, x, frontOk);
          const nx = (x + 0.5 - (xr[0] + xr[1] + 1) / 2) / ((xr[1] - xr[0] + 1) / 2);
          const nz = (z + 0.5 - (zr[0] + zr[1] + 1) / 2) / ((zr[1] - zr[0] + 1) / 2);
          const centre = Math.abs(nx) < 0.5 / ((xr[1] - xr[0] + 1) / 2) + 1e-6 || Math.abs(nz) < 0.5 / ((zr[1] - zr[0] + 1) / 2) + 1e-6;
          if (nx * nx + nz * nz > 1.08 && !centre) continue;
        }
        solid[(l * D + z) * W + x] = 1;
      }
    }
  }
  const at = (l, z, x) => l >= 0 && l < L && z >= 0 && z < D && x >= 0 && x < W && solid[(l * D + z) * W + x];
  for (let l = 0; l < L; l++) {
    const gy = H - 1 - l;
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      const i = (l * D + z) * W + x;
      if (!solid[i]) continue;
      const front = frontColors[gy * W + x];
      let c = front;
      const showsFront = !at(l, z + 1, x) || !at(l, z - 1, x);
      const showsSide = !at(l, z, x + 1) || !at(l, z, x - 1);
      const showsTop = !at(l + 1, z, x);
      if (!showsFront) {
        if (showsSide && side) c = side.cols[gy * D + sideCol(z)];
        else if (showsTop && top) c = top.cols[topRow(z) * W + x];
      }
      vox[i] = c >= 0 ? c : front;
    }
  }
  return { D, vox };
}

// Resample one photo's selection to a grid: smoothed outline + colours.
function viewToGrid(view, gw, gh, cellAspect, opts, smooth) {
  const { rgb, alpha } = resampleRegion(view.canvas, view.mask, view.bounds, gw, gh, { fit: 'stretch', cellAspect });
  adjust(rgb, opts);
  // soften the outline: blur the coverage a little, then threshold
  let a = alpha;
  for (let k = 0; k < smooth; k++) a = blur2D(a, gw, gh);
  const present = new Uint8Array(gw * gh);
  for (let i = 0; i < present.length; i++) present[i] = a[i] >= 0.5 ? 1 : 0;
  // the blur may only trim one-stud spikes: anything that was in the
  // selection and is connected on 2+ sides (thin stems, legs) stays
  for (let i = 0; i < present.length; i++) {
    if (present[i] || alpha[i] < 0.5) continue;
    const x = i % gw, y = (i / gw) | 0;
    let nb = 0;
    if (x > 0 && alpha[i - 1] >= 0.5) nb++;
    if (x < gw - 1 && alpha[i + 1] >= 0.5) nb++;
    if (y > 0 && alpha[i - gw] >= 0.5) nb++;
    if (y < gh - 1 && alpha[i + gw] >= 0.5) nb++;
    if (nb >= 2) present[i] = 1;
  }
  // colour for newly-included cells: average of covered neighbours
  for (let i = 0; i < present.length; i++) {
    if (!present[i] || alpha[i] > 0) continue;
    const x = i % gw, y = (i / gw) | 0;
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
      const j = yy * gw + xx;
      if (alpha[j] > 0) { r += rgb[j * 3]; g += rgb[j * 3 + 1]; b += rgb[j * 3 + 2]; n++; }
    }
    if (n) { rgb[i * 3] = r / n; rgb[i * 3 + 1] = g / n; rgb[i * 3 + 2] = b / n; }
  }
  let colors = quantize(rgb, present, gw, gh, opts.allowed, { maxColors: opts.maxColors });
  for (let k = 0; k < 1 + smooth; k++) colors = despeckle(colors, gw, gh);
  return { present, colors };
}

function blur2D(a, w, h) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    t[i] = (a[i] * 2 + (x > 0 ? a[i - 1] : 0) + (x < w - 1 ? a[i + 1] : 0)) / 4;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    o[i] = (t[i] * 2 + (y > 0 ? t[i - w] : 0) + (y < h - 1 ? t[i + w] : 0)) / 4;
  }
  return o;
}

// Smooth the solid shape in 3D: blur the occupancy and re-threshold. This
// rounds off stair-steps and removes one-brick bumps and dents. Columns the
// front photo says are part of the object always keep at least their
// original bricks, so thin parts (stems, legs) survive.
function smoothVolume(vox, W, H, D, LH, present, passes) {
  const n = vox.length;
  let f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = vox[i] >= 0 ? 1 : 0;
  const idx = (l, z, x) => (l * D + z) * W + x;
  // vertical neighbours are LH apart; weight them so the blur is ~isotropic
  const wy = Math.min(1, 1 / (LH * LH));
  const plane = D * W;
  for (let p = 0; p < passes; p++) {
    const g = new Float32Array(n);
    for (let l = 0; l < H; l++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      const i = idx(l, z, x);
      // outside the grid counts as empty
      let s = f[i] * 2;
      if (x > 0) s += f[i - 1];
      if (x < W - 1) s += f[i + 1];
      if (z > 0) s += f[i - W];
      if (z < D - 1) s += f[i + W];
      if (l > 0) s += f[i - plane] * wy;
      if (l < H - 1) s += f[i + plane] * wy;
      g[i] = s / (6 + 2 * wy);
    }
    f = g;
  }
  const orig = vox.slice();
  for (let l = 0; l < H; l++) {
    const gy = H - 1 - l;
    for (let x = 0; x < W; x++) {
      let any = false;
      for (let z = 0; z < D; z++) {
        const i = idx(l, z, x);
        const keep = f[i] >= 0.5 && present[gy * W + x];
        if (keep && orig[i] < 0) {
          // newly filled: borrow the colour of a filled neighbour
          let c = -1;
          for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < n && orig[j] >= 0) { c = orig[j]; break; }
          if (c < 0) c = nearestInColumn(orig, l, x, z, W, D);
          vox[i] = c;
        } else if (!keep) vox[i] = -1;
        if (vox[i] >= 0) any = true;
      }
      // never lose a whole column the photo says is there
      if (!any) for (let z = 0; z < D; z++) vox[idx(l, z, x)] = orig[idx(l, z, x)];
    }
  }
}

function nearestInColumn(v, l, x, z, W, D) {
  for (let d = 1; d < D; d++) {
    for (const zz of [z - d, z + d]) if (zz >= 0 && zz < D && v[(l * D + zz) * W + x] >= 0) return v[(l * D + zz) * W + x];
  }
  return -1;
}

// Colour the back of the model from a photo of the object's rear. Seen from
// behind, left and right are swapped, so the photo is mirrored to line up.
function paintBack(vox, W, H, D, LH, opts, smooth) {
  const { present, colors } = viewToGrid(opts.back, W, H, LH, opts, smooth);
  const col = x => (opts.back.flip ? x : W - 1 - x);
  for (let l = 0; l < H; l++) {
    const gy = H - 1 - l;
    for (let x = 0; x < W; x++) {
      const k = gy * W + col(x);
      if (!present[k] || colors[k] < 0) continue;
      // the rear half of the column's visible surface takes the back colour
      // (side faces too, unless a side photo already coloured them)
      let zmin = -1, zmax = -1;
      for (let z = 0; z < D; z++) if (vox[(l * D + z) * W + x] >= 0) { if (zmin < 0) zmin = z; zmax = z; }
      if (zmin < 0 || zmin === zmax) continue;
      const mid = (zmin + zmax) / 2;
      for (let z = zmin; z < mid; z++) {
        const i = (l * D + z) * W + x;
        if (vox[i] < 0) continue;
        const behindEmpty = z === 0 || vox[i - W] < 0;
        const sideOpen = x === 0 || x === W - 1 || vox[i - 1] < 0 || vox[i + 1] < 0 ||
          l === H - 1 || l === 0 || vox[i + D * W] < 0 || vox[i - D * W] < 0;
        if (behindEmpty || (sideOpen && !opts.side)) vox[i] = colors[k];
      }
    }
  }
}

// Smallest single plate (any orientation) covering w x d studs.
function smallestPlate(w, d) {
  let best = null;
  for (const [pw, pl] of PARTS.plate.sizes) {
    for (const [dx, dz] of [[pw, pl], [pl, pw]]) {
      if (dx >= w && dz >= d && (!best || dx * dz < best.dx * best.dz)) best = { dx, dz, w: pw, l: pl };
    }
  }
  return best;
}

// Euclidean distance (in stud units, rows are BRICK_H tall) from each present
// cell to the nearest empty cell or the outside of the grid.
function distanceToEdge(present, W, H, LH) {
  const empties = [];
  for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) {
    const inGrid = x >= 0 && y >= 0 && x < W && y < H;
    if (inGrid && present[y * W + x]) continue;
    // only keep empties next to a present cell
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && present[yy * W + xx]) { near = true; break; }
    }
    if (near) empties.push([x, y * LH]);
  }
  const dist = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!present[y * W + x]) continue;
    let best = Infinity;
    const py = y * LH;
    for (const [ex, ey] of empties) {
      const d = (ex - x) ** 2 + (ey - py) ** 2;
      if (d < best) best = d;
    }
    dist[y * W + x] = Math.sqrt(best);
  }
  return dist;
}

// Connected groups of bricks (studs join overlapping bricks in adjacent layers).
export function groupBricks(bricks) {
  const parent = bricks.map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const byLayer = new Map();
  bricks.forEach((b, i) => {
    if (!byLayer.has(b.layer)) byLayer.set(b.layer, []);
    byLayer.get(b.layer).push(i);
  });
  for (const [l, list] of byLayer) {
    const below = byLayer.get(l - 1);
    if (!below) continue;
    for (const i of list) for (const j of below) {
      const a = bricks[i], b = bricks[j];
      if (a.x < b.x + b.dx && b.x < a.x + a.dx && a.z < b.z + b.dz && b.z < a.z + a.dz) parent[find(i)] = find(j);
    }
  }
  const root = bricks.map((_, i) => find(i));
  const size = new Map();
  root.forEach(r => size.set(r, (size.get(r) || 0) + 1));
  return { root, size, count: size.size };
}

// Find two side-by-side cells in one layer whose bricks belong to different
// groups; a 1x2 brick across them will join the groups.
function findBridge(bricks, g, vox, hidden, W, D, L, tried) {
  const cellBrick = new Map();
  bricks.forEach((b, i) => {
    if (b.layer < 0) return;
    for (let z = b.z; z < b.z + b.dz; z++) for (let x = b.x; x < b.x + b.dx; x++) cellBrick.set((b.layer * D + z) * W + x, i);
  });
  let main = null, mainSize = -1;
  for (const [r, n] of g.size) if (n > mainSize) { main = r; mainSize = n; }
  const filled = (l, z, x) => l >= 0 && l < L && vox[(l * D + z) * W + x] >= 0;
  let best = null, bestScore = -Infinity;
  for (let l = 0; l < L; l++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const ia = cellBrick.get((l * D + z) * W + x);
    if (ia === undefined) continue;
    for (const [nx, nz] of [[x + 1, z], [x, z + 1]]) {
      if (nx >= W || nz >= D) continue;
      const ib = cellBrick.get((l * D + nz) * W + nx);
      if (ib === undefined) continue;
      const ra = g.root[ia], rb = g.root[ib];
      if (ra === rb) continue;
      const key = `${l},${x},${z},${nx},${nz}`;
      if (tried.has(key)) continue;
      // keep the colour of the bigger group; prefer joins to the main group,
      // cells with bricks above/below, and recolouring hidden or small groups
      const ca = (l * D + z) * W + x, cb = (l * D + nz) * W + nx;
      let aBig = g.size.get(ra) >= g.size.get(rb);
      // never paint a visible cell with the hidden filler colour
      if (hidden[ca] !== hidden[cb]) aBig = !hidden[ca];
      const keep = aBig ? [x, z] : [nx, nz], change = aBig ? [nx, nz] : [x, z];
      const vert = (filled(l - 1, z, x) || filled(l + 1, z, x) ? 1 : 0) + (filled(l - 1, nz, nx) || filled(l + 1, nz, nx) ? 1 : 0);
      const same = vox[(l * D + z) * W + x] === vox[(l * D + nz) * W + nx] ? 2 : 0;
      const score = (ra === main || rb === main ? 4 : 0) + vert * 2 + same - Math.min(g.size.get(ra), g.size.get(rb)) * 0.01;
      if (score > bestScore) { bestScore = score; best = { layer: l, cells: [keep, change], key }; }
    }
  }
  return best;
}

// Replace isolated single cells with the most common neighbouring colour.
function despeckle(colors, W, H) {
  const out = colors.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = colors[y * W + x];
    if (c < 0) continue;
    const counts = new Map();
    let same = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const n = colors[yy * W + xx];
      if (n < 0) continue;
      if (n === c) same = true;
      counts.set(n, (counts.get(n) || 0) + 1);
    }
    if (!same && counts.size) out[y * W + x] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  return out;
}
