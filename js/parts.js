// Part catalog. Sizes are [width, length] in studs (w <= l).
// `bl` is the BrickLink item number used in the wanted-list export.
export const PARTS = {
  plate: {
    label: 'Plate',
    sizes: [
      [16, 16, '91405'], [8, 16, '92438'], [8, 8, '41539'], [6, 12, '3028'], [6, 10, '3033'], [6, 8, '3036'],
      [6, 6, '3958'], [4, 8, '3035'], [4, 6, '3032'], [4, 4, '3031'],
      [2, 8, '3034'], [2, 6, '3795'], [2, 4, '3020'], [1, 8, '3460'], [2, 3, '3021'],
      [1, 6, '3666'], [2, 2, '3022'], [1, 4, '3710'], [1, 3, '3623'], [1, 2, '3023'], [1, 1, '3024'],
    ],
  },
  tile: {
    label: 'Tile',
    sizes: [
      [2, 4, '87079'], [1, 8, '4162'], [1, 6, '6636'], [2, 2, '3068b'],
      [1, 4, '2431'], [1, 3, '63864'], [1, 2, '3069b'], [1, 1, '3070b'],
    ],
  },
  round: {
    label: 'Round Plate',
    sizes: [[1, 1, '4073']],
  },
  brick: {
    label: 'Brick',
    sizes: [
      [2, 8, '3007'], [2, 6, '2456'], [2, 4, '3001'], [1, 8, '3008'], [2, 3, '3002'],
      [1, 6, '3009'], [2, 2, '3003'], [1, 4, '3010'], [1, 3, '3622'], [1, 2, '3004'], [1, 1, '3005'],
    ],
  },
};

export const BASEPLATES = [
  { size: 48, bl: '4186', label: 'Baseplate 48×48' },
  { size: 32, bl: '3811', label: 'Baseplate 32×32' },
  { size: 16, bl: '91405', label: 'Plate 16×16' },
];

export function partName(kind, w, l) {
  return `${PARTS[kind].label} ${w}×${l}`;
}

export function partId(kind, w, l) {
  const s = PARTS[kind].sizes.find(p => p[0] === w && p[1] === l);
  return s ? s[2] : '';
}

// Candidate placements (dx, dy footprints) ordered by area desc.
// `prefer` = 'x' puts long-side-along-x orientations first, 'y' the opposite.
export function candidates(kind, prefer = 'x', onlySingles = false, maxWidth = 99) {
  const out = [];
  const sizes = onlySingles ? [[1, 1]] : PARTS[kind].sizes.filter(s => s[0] <= maxWidth);
  for (const [w, l] of sizes) {
    const along = [[l, w], [w, l]]; // [dx, dy]
    if (prefer === 'y') along.reverse();
    for (const [dx, dy] of along) {
      if (!out.some(o => o.dx === dx && o.dy === dy && o.w === w && o.l === l)) out.push({ dx, dy, w, l });
    }
  }
  out.sort((a, b) => b.dx * b.dy - a.dx * a.dy);
  return out;
}

// Greedy rectangle packing of a colour grid.
// grid: Int16Array of colour ids (-1 = empty), size w*h.
// region: optional [x0, y0, x1, y1) to restrict packing.
// returns [{x, y, dx, dy, w, l, color}]
export function packGrid(grid, w, h, kind, { prefer = 'x', region = null, onlySingles = false, preplaced = [], maxWidth = 99 } = {}) {
  const [x0, y0, x1, y1] = region || [0, 0, w, h];
  const used = new Uint8Array(w * h);
  const cands = candidates(kind, prefer, onlySingles, maxWidth);
  const pieces = [];
  for (const f of preplaced) {
    for (let yy = f.y; yy < f.y + f.dy; yy++)
      for (let xx = f.x; xx < f.x + f.dx; xx++) used[yy * w + xx] = 1;
    pieces.push({ ...f, color: grid[f.y * w + f.x], kind });
  }
  const scanY = prefer === 'x';
  const outer = scanY ? [y0, y1] : [x0, x1];
  const inner = scanY ? [x0, x1] : [y0, y1];
  for (let a = outer[0]; a < outer[1]; a++) {
    for (let b = inner[0]; b < inner[1]; b++) {
      const x = scanY ? b : a, y = scanY ? a : b;
      const i = y * w + x;
      if (used[i] || grid[i] < 0) continue;
      const color = grid[i];
      let chosen = null;
      for (const c of cands) {
        if (x + c.dx > x1 || y + c.dy > y1) continue;
        let ok = true;
        for (let yy = y; yy < y + c.dy && ok; yy++) {
          for (let xx = x; xx < x + c.dx; xx++) {
            const j = yy * w + xx;
            if (used[j] || grid[j] !== color) { ok = false; break; }
          }
        }
        if (ok) { chosen = c; break; }
      }
      for (let yy = y; yy < y + chosen.dy; yy++)
        for (let xx = x; xx < x + chosen.dx; xx++) used[yy * w + xx] = 1;
      pieces.push({ x, y, dx: chosen.dx, dy: chosen.dy, w: chosen.w, l: chosen.l, color, kind });
    }
  }
  return pieces;
}

// Aggregate pieces into a bill of materials.
export function billOfMaterials(pieces) {
  const map = new Map();
  for (const p of pieces) {
    const key = `${p.kind}|${p.w}x${p.l}|${p.color}`;
    const e = map.get(key) || { kind: p.kind, w: p.w, l: p.l, color: p.color, qty: 0 };
    e.qty++;
    map.set(key, e);
  }
  return [...map.values()].sort((a, b) => a.color - b.color || b.w * b.l - a.w * a.l);
}
