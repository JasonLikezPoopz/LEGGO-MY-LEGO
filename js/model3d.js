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
  const H = Math.max(1, Math.round((bounds.h / bounds.w) * W / BRICK_H));
  const { rgb, alpha } = resampleRegion(canvas, mask, bounds, W, H, { fit: 'stretch', cellAspect: BRICK_H });
  adjust(rgb, opts);
  const present = new Uint8Array(W * H);
  for (let i = 0; i < present.length; i++) present[i] = alpha[i] >= 0.5 ? 1 : 0;
  const colors = despeckle(quantize(rgb, present, W, H, opts.allowed, { maxColors: opts.maxColors }), W, H);

  const L = H;
  let D, vox;
  if (opts.side || opts.top) {
    ({ D, vox } = carveFromViews(W, H, present, colors, opts));
  } else {
    // half-thickness of the object at each front cell
    const half = new Float32Array(W * H);
    if (opts.style === 'flat') {
      D = Math.max(1, opts.thickness);
      for (let i = 0; i < half.length; i++) half[i] = present[i] ? D : 0;
    } else {
      const dist = distanceToEdge(present, W, H);
      // union of inscribed spheres
      const cells = [];
      for (let i = 0; i < W * H; i++) if (present[i]) cells.push(i);
      for (const p of cells) {
        const px = p % W, py = Math.floor(p / W) * BRICK_H;
        let best = 0;
        for (const q of cells) {
          const r = dist[q] - 0.3;
          const dx = q % W - px, dy = Math.floor(q / W) * BRICK_H - py;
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

  // hidden interior voxels can use any colour
  const at = (l, z, x) => (l < 0 || l >= L || z < 0 || z >= D || x < 0 || x >= W ? -1 : vox[(l * D + z) * W + x]);
  const hiddenMask = new Uint8Array(vox.length);
  if (opts.interior === 'gray') {
    const hidden = [];
    for (let l = 0; l < L; l++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      if (at(l, z, x) < 0) continue;
      if (at(l - 1, z, x) >= 0 && at(l + 1, z, x) >= 0 && at(l, z - 1, x) >= 0 && at(l, z + 1, x) >= 0 &&
          at(l, z, x - 1) >= 0 && at(l, z, x + 1) >= 0) hidden.push((l * D + z) * W + x);
    }
    for (const i of hidden) { vox[i] = GRAY_ID; hiddenMask[i] = 1; }
  }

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
    layerBricks[l] = packGrid(grid, W, D, 'brick', { prefer: l % 2 ? 'y' : 'x', preplaced: forced[l] }).map(p => toBrick(p, l));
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
    type: '3d', W: gridW, D: gridD, L, bricks, steps,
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
function carveFromViews(W, H, present, frontColors, opts) {
  const viewGrid = (view, gw, gh, cellAspect) => {
    const { rgb, alpha } = resampleRegion(view.canvas, view.mask, view.bounds, gw, gh, { fit: 'stretch', cellAspect });
    adjust(rgb, opts);
    const pres = new Uint8Array(gw * gh);
    for (let i = 0; i < pres.length; i++) pres[i] = alpha[i] >= 0.5 ? 1 : 0;
    const cols = despeckle(quantize(rgb, pres, gw, gh, opts.allowed, { maxColors: opts.maxColors }), gw, gh);
    return { pres, cols };
  };
  let D;
  if (opts.side) D = Math.max(1, Math.round((opts.side.bounds.w / opts.side.bounds.h) * H * BRICK_H));
  else D = Math.max(1, Math.round((opts.top.bounds.h / opts.top.bounds.w) * W));
  D = Math.min(D, 64);
  const side = opts.side && viewGrid(opts.side, D, H, BRICK_H);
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
function distanceToEdge(present, W, H) {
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
    if (near) empties.push([x, y * BRICK_H]);
  }
  const dist = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!present[y * W + x]) continue;
    let best = Infinity;
    const py = y * BRICK_H;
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
