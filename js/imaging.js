// Image helpers: working copy, masks, background removal, resampling.
import { PALETTE, nearestColor, rgbToLab } from './colors.js';

export const WORK_MAX = 900;

// Draw any image source into a canvas no larger than WORK_MAX on its long side.
export function toWorkingCanvas(src) {
  const sw = src.videoWidth || src.naturalWidth || src.width;
  const sh = src.videoHeight || src.naturalHeight || src.height;
  const s = Math.min(1, WORK_MAX / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * s);
  c.height = Math.round(sh * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Mask (Uint8Array 0/1) from a polygon in image coordinates.
export function polygonMask(w, h, pts) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
  ctx.fill();
  const d = ctx.getImageData(0, 0, w, h).data;
  const m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  return m;
}

export function rectMask(w, h, x0, y0, x1, y1) {
  const m = new Uint8Array(w * h);
  const ax = Math.max(0, Math.round(Math.min(x0, x1))), bx = Math.min(w, Math.round(Math.max(x0, x1)));
  const ay = Math.max(0, Math.round(Math.min(y0, y1))), by = Math.min(h, Math.round(Math.max(y0, y1)));
  for (let y = ay; y < by; y++) m.fill(1, y * w + ax, y * w + bx);
  return m;
}

// Remove a plain background inside the mask: flood-fill from the mask's
// border with pixels whose colour is close to the border colours.
export function removeBackground(canvas, mask, tolerance) {
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const lab = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const [L, A, B] = rgbToLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    lab[i * 3] = L; lab[i * 3 + 1] = A; lab[i * 3 + 2] = B;
  }
  const dist = (i, j) => Math.sqrt((lab[i * 3] - lab[j * 3]) ** 2 + (lab[i * 3 + 1] - lab[j * 3 + 1]) ** 2 + (lab[i * 3 + 2] - lab[j * 3 + 2]) ** 2);
  const out = mask.slice();
  const bg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qh = 0, qt = 0;
  const seeds = [];
  // seeds: mask pixels on the mask boundary
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w];
      if (edge) seeds.push(i);
    }
  }
  // Only seed from boundary pixels whose colour is common along the boundary
  // (the background), so an object touching the selection edge is kept.
  const bin = i => `${Math.round(lab[i * 3] / tolerance)},${Math.round(lab[i * 3 + 1] / tolerance)},${Math.round(lab[i * 3 + 2] / tolerance)}`;
  const hist = new Map();
  for (const i of seeds) { const k = bin(i); hist.set(k, (hist.get(k) || 0) + 1); }
  const minCount = seeds.length * 0.04;
  for (const i of seeds) {
    if (hist.get(bin(i)) >= minCount) { bg[i] = 1; queue[qt++] = i; }
  }
  // seed colour reference: per-seed, flood compares against neighbour (gradient)
  // and against the seed it originated from.
  const origin = new Int32Array(w * h);
  for (let k = 0; k < qt; k++) origin[queue[k]] = queue[k];
  const step = tolerance * 0.5, global = tolerance * 1.6;
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % w;
    const nbrs = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
    for (const j of nbrs) {
      if (j < 0 || j >= w * h || bg[j] || !mask[j]) continue;
      if (dist(i, j) <= step && dist(origin[i], j) <= global) {
        bg[j] = 1; origin[j] = origin[i]; queue[qt++] = j;
      }
    }
  }
  for (let i = 0; i < out.length; i++) if (bg[i]) out[i] = 0;
  // keep the largest connected component(s) of what remains, drop specks
  return cleanMask(out, w, h);
}

// Remove tiny islands (< 0.5% of the largest component) from a mask.
export function cleanMask(m, w, h) {
  const label = new Int32Array(w * h).fill(-1);
  const sizes = [];
  const q = new Int32Array(w * h);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || label[s] >= 0) continue;
    const id = sizes.length;
    let qh = 0, qt = 0; q[qt++] = s; label[s] = id;
    while (qh < qt) {
      const i = q[qh++], x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of nb) {
        if (j >= 0 && j < m.length && m[j] && label[j] < 0) { label[j] = id; q[qt++] = j; }
      }
    }
    sizes.push(qt);
  }
  if (!sizes.length) return m;
  const max = Math.max(...sizes);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) if (label[i] >= 0 && sizes[label[i]] >= max * 0.005) out[i] = 1;
  return out;
}

export function maskBounds(m, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (m[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Resample the selected region to a gw x gh grid.
// cellAspect = cell height / cell width (1 for mosaics, 1.2 for brick rows).
// fit: 'contain' keeps the whole object, 'cover' fills the grid.
// Returns { rgb: Float32Array(gw*gh*3), alpha: Float32Array(gw*gh) }
export function resampleRegion(canvas, mask, bounds, gw, gh, { fit = 'contain', cellAspect = 1 } = {}) {
  const w = canvas.width;
  const src = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  // physical size of the grid in "width units"
  const gridW = gw, gridH = gh * cellAspect;
  const sx = gridW / bounds.w, sy = gridH / bounds.h;
  const s = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  // region of source covered by the grid, centred on the bounds
  // ('stretch' maps the bounds exactly onto the grid)
  const regW = fit === 'stretch' ? bounds.w : gridW / s, regH = fit === 'stretch' ? bounds.h : gridH / s;
  const rx = bounds.x + bounds.w / 2 - regW / 2, ry = bounds.y + bounds.h / 2 - regH / 2;
  const cw = regW / gw, ch = regH / gh;
  const rgb = new Float32Array(gw * gh * 3), alpha = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const ax = rx + gx * cw, ay = ry + gy * ch;
      // supersample up to 6x6 points per cell
      const n = Math.max(2, Math.min(6, Math.ceil(Math.max(cw, ch))));
      let r = 0, g = 0, b = 0, inside = 0, total = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const px = Math.floor(ax + (i + 0.5) * cw / n), py = Math.floor(ay + (j + 0.5) * ch / n);
        total++;
        if (px < 0 || py < 0 || px >= w || py >= canvas.height) continue;
        const k = py * w + px;
        if (!mask[k]) continue;
        inside++;
        r += src[k * 4]; g += src[k * 4 + 1]; b += src[k * 4 + 2];
      }
      const o = gy * gw + gx;
      alpha[o] = inside / total;
      if (inside) { rgb[o * 3] = r / inside; rgb[o * 3 + 1] = g / inside; rgb[o * 3 + 2] = b / inside; }
    }
  }
  return { rgb, alpha };
}

// Brightness / contrast / saturation (each -100..100) applied in place.
export function adjust(rgb, { brightness = 0, contrast = 0, saturation = 0 }) {
  const cf = (100 + contrast) / 100, sf = (100 + saturation) / 100, bo = brightness * 1.28;
  for (let i = 0; i < rgb.length; i += 3) {
    let r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    r = l + (r - l) * sf; g = l + (g - l) * sf; b = l + (b - l) * sf;
    r = (r - 128) * cf + 128 + bo; g = (g - 128) * cf + 128 + bo; b = (b - 128) * cf + 128 + bo;
    rgb[i] = clamp(r); rgb[i + 1] = clamp(g); rgb[i + 2] = clamp(b);
  }
}
const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v);

// Map rgb grid to palette ids. present[i] false => -1.
// maxColors limits the palette to the most used colours.
export function quantize(rgb, present, gw, gh, allowed, { dither = false, maxColors = 0 } = {}) {
  let pal = allowed;
  if (maxColors && maxColors < allowed.length) {
    const counts = new Map();
    for (let i = 0; i < gw * gh; i++) {
      if (!present[i]) continue;
      const id = nearestColor(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], allowed);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    pal = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxColors).map(e => e[0]);
    if (!pal.length) pal = allowed;
  }
  const out = new Int16Array(gw * gh).fill(-1);
  const buf = Float32Array.from(rgb);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (!present[i]) continue;
      const r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
      const id = nearestColor(clamp(r), clamp(g), clamp(b), pal);
      out[i] = id;
      if (dither) {
        const c = PALETTE[id].rgb;
        const er = r - c[0], eg = g - c[1], eb = b - c[2];
        const spread = (dx, dy, f) => {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= gw || yy >= gh) return;
          const j = yy * gw + xx;
          if (!present[j]) return;
          buf[j * 3] += er * f; buf[j * 3 + 1] += eg * f; buf[j * 3 + 2] += eb * f;
        };
        spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
      }
    }
  }
  return out;
}
