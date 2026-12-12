// Minecraft builds: block grids, block counts, step-by-step layers and
// commands (/fill) that build the whole thing in one go.
import { PALETTE } from './colors.js';
import { resampleRegion, adjust, quantize } from './imaging.js';
import { build3D } from './model3d.js';

// Voxel grid convention (same as the brick builder):
//   vox[(y * D + z) * W + x], y = 0 at the bottom, z = D - 1 is the FRONT.
// World mapping: x -> +X (east), y -> +Y (up), z -> +Z (south), so the front
// faces south and the picture reads left-to-right when you stand south of it
// looking north.

/* ---------------- building ---------------- */

// Pixel art. orient: 'wall' (upright, facing south) or 'floor' (flat, north at top).
export function buildMcMosaic(canvas, mask, bounds, opts) {
  const gw = opts.width, gh = opts.height;
  const { rgb, alpha } = resampleRegion(canvas, mask, bounds, gw, gh, { fit: opts.fit, cellAspect: 1 });
  adjust(rgb, opts);
  const present = new Uint8Array(gw * gh);
  for (let i = 0; i < present.length; i++) present[i] = alpha[i] >= 0.5 ? 1 : 0;
  const grid = quantize(rgb, present, gw, gh, opts.allowed, { dither: opts.dither, maxColors: opts.maxColors });
  if (opts.background >= 0) for (let i = 0; i < grid.length; i++) if (grid[i] < 0) grid[i] = opts.background;

  let W = gw, L, D, vox;
  if (opts.orient === 'floor') {
    L = 1; D = gh;
    vox = Int16Array.from(grid); // row r -> z = r (north at the top of the picture)
  } else {
    L = gh; D = 1;
    vox = new Int16Array(W * L);
    for (let r = 0; r < gh; r++) for (let x = 0; x < gw; x++) vox[(gh - 1 - r) * W + x] = grid[r * gw + x];
  }
  const model = { type: 'mc', orient: opts.orient === 'floor' ? 'floor' : 'wall', W, L, D, vox, grid, gw, gh };
  model.steps = mosaicSteps(model, opts.section);
  return finish(model);
}

// 3D sculpture from the same shape pipeline as the brick version.
export function buildMc3D(canvas, mask, bounds, opts) {
  const { W, D, L, vox } = build3D(canvas, mask, bounds, { ...opts, blocks: true, base: false });
  const model = { type: 'mc', orient: '3d', W, L, D, vox };
  model.steps = [];
  for (let y = 0; y < L; y++) {
    let any = false;
    for (let i = y * D * W; i < (y + 1) * D * W; i++) if (vox[i] >= 0) { any = true; break; }
    if (any) model.steps.push({ title: `Layer ${y + 1}`, y0: y, y1: y + 1, z0: 0, z1: D });
  }
  return finish(model);
}

// Mosaic steps: bands of `S` rows, built from the bottom (wall) or the top (floor).
function mosaicSteps(m, S) {
  const steps = [];
  if (m.orient === 'wall') {
    for (let y = 0; y < m.L; y += S) steps.push({ title: `Rows ${y + 1}–${Math.min(m.L, y + S)} (from the bottom)`, y0: y, y1: Math.min(m.L, y + S), z0: 0, z1: 1 });
  } else {
    for (let z = 0; z < m.D; z += S) steps.push({ title: `Rows ${z + 1}–${Math.min(m.D, z + S)} (from the north edge)`, y0: 0, y1: 1, z0: z, z1: Math.min(m.D, z + S) });
  }
  return steps.filter(s => countIn(m, s) > 0);
}

function countIn(m, s) {
  let n = 0;
  for (let y = s.y0; y < s.y1; y++) for (let z = s.z0; z < s.z1; z++) for (let x = 0; x < m.W; x++) if (m.vox[(y * m.D + z) * m.W + x] >= 0) n++;
  return n;
}

function finish(m) {
  const counts = new Map();
  for (const c of m.vox) if (c >= 0) counts.set(c, (counts.get(c) || 0) + 1);
  m.bom = [...counts.entries()].map(([color, qty]) => ({ color, qty })).sort((a, b) => b.qty - a.qty);
  m.total = m.bom.reduce((s, e) => s + e.qty, 0);
  m.steps.forEach(s => {
    s.bom = blockCounts(m, s);
  });
  return m;
}

function blockCounts(m, s) {
  const counts = new Map();
  for (let y = s.y0; y < s.y1; y++) for (let z = s.z0; z < s.z1; z++) for (let x = 0; x < m.W; x++) {
    const c = m.vox[(y * m.D + z) * m.W + x];
    if (c >= 0) counts.set(c, (counts.get(c) || 0) + 1);
  }
  return [...counts.entries()].map(([color, qty]) => ({ color, qty })).sort((a, b) => b.qty - a.qty);
}

// "3 stacks + 12" (64 blocks per stack)
export function stacks(n) {
  const s = Math.floor(n / 64), r = n % 64;
  if (!s) return `${r}`;
  return r ? `${s} stack${s > 1 ? 's' : ''} + ${r}` : `${s} stack${s > 1 ? 's' : ''}`;
}

/* ---------------- commands ---------------- */

const MAX_DIM = 32; // 32^3 = 32768, the /fill volume limit

// Greedy merge of same-block voxels into boxes, so each box is one /fill.
// region: { y0, y1, z0, z1 } (defaults to everything)
export function mergeBoxes(m, region = null) {
  const { W, D, vox } = m;
  const y0 = region ? region.y0 : 0, y1 = region ? region.y1 : m.L;
  const z0 = region ? region.z0 : 0, z1 = region ? region.z1 : D;
  const used = new Uint8Array(vox.length);
  const at = (x, y, z) => vox[(y * D + z) * W + x];
  const free = (x, y, z, c) => !used[(y * D + z) * W + x] && at(x, y, z) === c;
  const boxes = [];
  for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = 0; x < W; x++) {
    const c = at(x, y, z);
    if (c < 0 || used[(y * D + z) * W + x]) continue;
    // grow along x
    let xe = x;
    while (xe + 1 < W && xe + 1 - x < MAX_DIM && free(xe + 1, y, z, c)) xe++;
    // grow along z while the whole x-run matches
    let ze = z;
    grow: while (ze + 1 < z1 && ze + 1 - z < MAX_DIM) {
      for (let xx = x; xx <= xe; xx++) if (!free(xx, y, ze + 1, c)) break grow;
      ze++;
    }
    // grow up while the whole x-z rectangle matches
    let ye = y;
    up: while (ye + 1 < y1 && ye + 1 - y < MAX_DIM) {
      for (let zz = z; zz <= ze; zz++) for (let xx = x; xx <= xe; xx++) if (!free(xx, ye + 1, zz, c)) break up;
      ye++;
    }
    for (let yy = y; yy <= ye; yy++) for (let zz = z; zz <= ze; zz++) for (let xx = x; xx <= xe; xx++) used[(yy * D + zz) * W + xx] = 1;
    boxes.push({ x0: x, y0: y, z0: z, x1: xe, y1: ye, z1: ze, c });
  }
  return boxes;
}

// origin: { mode: 'relative'|'absolute', x, y, z } — where the build's
// north-west-bottom corner goes. Relative coordinates are from the player
// (chat) or the command block.
function coord(origin, x, y, z, dy = 0) {
  if (origin.mode === 'absolute') return `${origin.x + x} ${origin.y + y} ${origin.z + z}`;
  const r = v => (v === 0 ? '~' : `~${v}`);
  return `${r(origin.x + x)} ${r(origin.y + y + dy)} ${r(origin.z + z)}`;
}

function boxCommand(b, origin, dy = 0, block = null) {
  const id = block || PALETTE[b.c].mc;
  const a = coord(origin, b.x0, b.y0, b.z0, dy), c = coord(origin, b.x1, b.y1, b.z1, dy);
  return b.x0 === b.x1 && b.y0 === b.y1 && b.z0 === b.z1 ? `setblock ${a} ${id}` : `fill ${a} ${c} ${id}`;
}

// Commands that clear the build area to air first (split to respect limits).
function clearCommands(m, origin, dy = 0) {
  const out = [];
  for (let y = 0; y < m.L; y += MAX_DIM) for (let z = 0; z < m.D; z += MAX_DIM) for (let x = 0; x < m.W; x += MAX_DIM) {
    const b = { x0: x, y0: y, z0: z, x1: Math.min(m.W, x + MAX_DIM) - 1, y1: Math.min(m.L, y + MAX_DIM) - 1, z1: Math.min(m.D, z + MAX_DIM) - 1 };
    out.push(boxCommand(b, origin, dy, 'air'));
  }
  return out;
}

// Plain commands (no leading slash), for chat, command blocks or .mcfunction.
export function buildCommands(m, origin, { clear = false, region = null, dy = 0 } = {}) {
  const cmds = clear && !region ? clearCommands(m, origin, dy) : [];
  for (const b of mergeBoxes(m, region)) cmds.push(boxCommand(b, origin, dy));
  return cmds;
}

// One command for a single (impulse) command block, Java Edition 1.13+.
// Uses the well-known stack: a falling redstone block powers an activator
// rail carrying command-block minecarts, each running one command, then
// everything (including the command block) cleans itself up.
// Commands inside are relative to the minecarts, which sit 2 blocks above
// the command block, hence dy = -2. Long builds are split into parts that
// each fit in one command block (32,500 characters).
export function oneCommandParts(m, origin, { clear = false } = {}) {
  const dy = origin.mode === 'absolute' ? 0 : -2;
  const cmds = buildCommands(m, origin, { clear, dy });
  const cart = c => `{id:"minecraft:command_block_minecart",Command:"${c}"}`;
  const tail = [
    cart(`setblock ~ ~1 ~ minecraft:command_block{auto:1b,Command:'fill ~ ~ ~ ~ ~-3 ~ air'}`),
    cart('kill @e[type=minecraft:command_block_minecart,distance=..1]'),
  ];
  const wrap = carts => `summon minecraft:falling_block ~ ~1 ~ {BlockState:{Name:"minecraft:redstone_block"},Time:1,Passengers:[{id:"minecraft:falling_block",BlockState:{Name:"minecraft:activator_rail"},Time:1,Passengers:[${carts.join(',')}]}]}`;
  const LIMIT = 32000;
  const parts = [];
  let cur = [];
  const len = carts => wrap(carts.concat(tail)).length;
  for (const c of cmds) {
    const next = cur.concat(cart(c));
    if (cur.length && len(next) > LIMIT) { parts.push(wrap(cur.concat(tail))); cur = [cart(c)]; }
    else cur = next;
  }
  if (cur.length) parts.push(wrap(cur.concat(tail)));
  return parts;
}

/* ---------------- WorldEdit schematic (.schem) ---------------- */

// Sponge Schematic v2, the format WorldEdit 7 (Java Edition 1.13+) reads with
// //schem load. Uncompressed NBT bytes; see schematicFile() for the gzip.
// Empty cells are air: paste with //paste -a to keep what is already there.
// offset: where the build's north-west-bottom corner lands relative to the
// player when pasting (WorldEdit's WEOffset).
const DATA_VERSION = 2730; // Minecraft 1.17.1; WorldEdit upgrades it to newer versions

export function buildSchematic(m, { offset = [1, 0, 1] } = {}) {
  const { W, L, D, vox } = m;
  const palette = new Map();
  const idx = c => {
    const name = c < 0 ? 'minecraft:air' : 'minecraft:' + PALETTE[c].mc;
    if (!palette.has(name)) palette.set(name, palette.size);
    return palette.get(name);
  };
  // block order: x fastest, then z, then y (same as our voxel grid)
  const data = [];
  for (let y = 0; y < L; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let v = idx(vox[(y * D + z) * W + x]);
    while (v > 0x7f) { data.push((v & 0x7f) | 0x80); v >>>= 7; } // varint
    data.push(v);
  }
  const w = new NbtWriter();
  w.compound('Schematic', () => {
    w.int('Version', 2);
    w.int('DataVersion', DATA_VERSION);
    w.short('Width', W); w.short('Height', L); w.short('Length', D);
    w.intArray('Offset', [0, 0, 0]);
    w.compound('Metadata', () => {
      w.int('WEOffsetX', offset[0]); w.int('WEOffsetY', offset[1]); w.int('WEOffsetZ', offset[2]);
      w.string('Name', 'Leggo My Lego build');
    });
    w.int('PaletteMax', palette.size);
    w.compound('Palette', () => { for (const [name, i] of palette) w.int(name, i); });
    w.byteArray('BlockData', data);
  });
  return w.bytes();
}

// gzip-compressed .schem file contents (a Blob)
export async function schematicFile(m, opts) {
  const raw = new Blob([buildSchematic(m, opts)]);
  const gz = raw.stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(gz).blob();
}

class NbtWriter {
  constructor() { this.buf = new Uint8Array(1 << 16); this.n = 0; }
  ensure(k) {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const b = new Uint8Array(size); b.set(this.buf.subarray(0, this.n)); this.buf = b;
  }
  u8(v) { this.ensure(1); this.buf[this.n++] = v & 0xff; }
  u16(v) { this.u8(v >> 8); this.u8(v); }
  i32(v) { this.u8(v >>> 24); this.u8(v >>> 16); this.u8(v >>> 8); this.u8(v); }
  str(s) { const b = new TextEncoder().encode(s); this.u16(b.length); this.raw(b); }
  raw(b) { this.ensure(b.length); this.buf.set(b, this.n); this.n += b.length; }
  head(type, name) { this.u8(type); this.str(name); }
  int(name, v) { this.head(3, name); this.i32(v); }
  short(name, v) { this.head(2, name); this.u16(v); }
  string(name, s) { this.head(8, name); this.str(s); }
  intArray(name, a) { this.head(11, name); this.i32(a.length); a.forEach(v => this.i32(v)); }
  byteArray(name, a) { this.head(7, name); this.i32(a.length); this.raw(Uint8Array.from(a)); }
  compound(name, body) { this.head(10, name); body(); this.u8(0); }
  bytes() { return this.buf.slice(0, this.n); }
}
