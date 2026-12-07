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

/* ---------- outline shaping: straight edges, rectangles, tilt ---------- */

// Fill holes: background not reachable from the image border becomes object.
export function fillHoles(m, w, h) {
  const out = m.slice(), seen = new Uint8Array(w * h), q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  const push = i => { if (!m[i] && !seen[i]) { seen[i] = 1; q[qt++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (qh < qt) {
    const i = q[qh++], x = i % w;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w); if (i < w * (h - 1)) push(i + w);
  }
  for (let i = 0; i < out.length; i++) if (!m[i] && !seen[i]) out[i] = 1;
  return out;
}

// Ordered outer boundary of the (single, hole-free) mask: Moore tracing.
export function traceContour(m, w, h) {
  let start = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) { start = i; break; }
  if (start < 0) return [];
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const fg = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x];
  const pts = [];
  let px = start % w, py = (start / w) | 0;
  let back = 4; // we came from the left
  const sx = px, sy = py;
  const maxSteps = 8 * (w + h) * 4;
  for (let step = 0; step < maxSteps; step++) {
    pts.push([px, py]);
    let found = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      const nx = px + dirs[d][0], ny = py + dirs[d][1];
      if (fg(nx, ny)) {
        // the neighbour checked just before is background: it's the new backtrack
        const pd = (d + 7) % 8;
        const bx = px + dirs[pd][0] - nx, by = py + dirs[pd][1] - ny;
        back = dirs.findIndex(v => v[0] === bx && v[1] === by);
        px = nx; py = ny; found = true;
        break;
      }
    }
    if (!found) break; // single pixel
    if (px === sx && py === sy && pts.length > 2) break;
  }
  return pts;
}

// Douglas-Peucker simplification of a closed contour.
export function simplifyClosed(pts, eps) {
  if (pts.length < 4) return pts;
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > fd) { fd = d; far = i; }
  }
  const dp = (a, b) => {
    // indices a..b inclusive on an open chain
    const out = [];
    const rec = (i, j) => {
      const [x1, y1] = pts[i], [x2, y2] = pts[j % pts.length];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      let best = -1, bd = 0;
      for (let k = i + 1; k < j; k++) {
        const [x, y] = pts[k % pts.length];
        const d = Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / len;
        if (d > bd) { bd = d; best = k; }
      }
      if (bd > eps) { rec(i, best); rec(best, j); } else out.push(pts[i]);
    };
    rec(a, b);
    return out;
  };
  return dp(0, far).concat(dp(far, pts.length));
}

export function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// Minimum-area enclosing rectangle (rotating calipers over hull edges).
// angle is the rotation (radians, -45°..45°) of the rectangle's sides.
export function minAreaRect(hull) {
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(-ang), s = Math.sin(-ang);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of hull) {
      const rx = x * c - y * s, ry = x * s + y * c;
      if (rx < x0) x0 = rx; if (rx > x1) x1 = rx; if (ry < y0) y0 = ry; if (ry > y1) y1 = ry;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area) best = { area, ang, x0, x1, y0, y1 };
  }
  if (!best) return null;
  const { ang, x0, x1, y0, y1 } = best;
  const c = Math.cos(ang), s = Math.sin(ang);
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x * c - y * s, x * s + y * c]);
  let a = ang;
  while (a > Math.PI / 4) a -= Math.PI / 2;
  while (a < -Math.PI / 4) a += Math.PI / 2;
  return { corners, angle: a, area: best.area };
}

// Analyse a mask: contour, hull, min rectangle and how rectangular it is.
export function analyseShape(m, w, h) {
  const solid = fillHoles(cleanMask(m, w, h), w, h);
  const contour = traceContour(solid, w, h);
  if (contour.length < 8) return null;
  const hull = convexHull(contour);
  const rect = minAreaRect(hull);
  let area = 0;
  for (let i = 0; i < solid.length; i++) area += solid[i];
  return { solid, contour, hull, rect, rectFill: rect ? area / Math.max(1, rect.area) : 0 };
}

// Reshape a mask: 'straight' = simplified polygon, 'rect' = min-area rectangle.
export function shapeMask(m, w, h, mode, info = analyseShape(m, w, h)) {
  if (!info || mode === 'natural') return m;
  if (mode === 'rect') return polygonMask(w, h, info.rect.corners.map(([x, y]) => [x + 0.5, y + 0.5]));
  const diag = Math.hypot(...info.rect.corners[0].map((v, i) => v - info.rect.corners[2][i]));
  const poly = simplifyClosed(info.contour, Math.max(1.5, diag * 0.012));
  return poly.length >= 3 ? polygonMask(w, h, poly.map(([x, y]) => [x + 0.5, y + 0.5])) : m;
}

// Rotate a photo and its mask by -angle so the object sits square to the grid.
export function rotateSelection(canvas, mask, angle) {
  const w = canvas.width, h = canvas.height;
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const nw = Math.ceil(w * c + h * s), nh = Math.ceil(w * s + h * c);
  const draw = src => {
    const o = document.createElement('canvas');
    o.width = nw; o.height = nh;
    const g = o.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.translate(nw / 2, nh / 2); g.rotate(-angle); g.drawImage(src, -w / 2, -h / 2);
    return o;
  };
  const photo = draw(canvas);
  const mc = document.createElement('canvas');
  mc.width = w; mc.height = h;
  const mg = mc.getContext('2d'), id = mg.createImageData(w, h);
  for (let i = 0; i < mask.length; i++) if (mask[i]) { id.data[i * 4 + 3] = 255; }
  mg.putImageData(id, 0, 0);
  const md = draw(mc).getContext('2d').getImageData(0, 0, nw, nh).data;
  const out = new Uint8Array(nw * nh);
  for (let i = 0; i < out.length; i++) out[i] = md[i * 4 + 3] > 127 ? 1 : 0;
  return { canvas: photo, mask: out, bounds: maskBounds(out, nw, nh) };
}

// Copy of the photo where pixels near the edge of the selection (which mix in
// background or shadow) and pixels added by outline shaping (e.g. rectangle
// corners) take the colour of the nearest solid object pixel.
export function cleanEdgeColours(canvas, objMask, shapeMask, erodeBy = 2) {
  const w = canvas.width, h = canvas.height, n = w * h;
  // erode the object mask
  let core = objMask;
  for (let k = 0; k < erodeBy; k++) {
    const next = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!core[i]) continue;
      const x = i % w;
      if (x > 0 && x < w - 1 && i >= w && i < n - w && core[i - 1] && core[i + 1] && core[i - w] && core[i + w]) next[i] = 1;
    }
    core = next;
  }
  // fill a little beyond the outline too, so later resampling or rotation
  // never blends in background colour at the edge
  let region = shapeMask;
  for (let k = 0; k < 3; k++) {
    const next = region.slice();
    for (let i = 0; i < n; i++) {
      if (region[i]) continue;
      const x = i % w;
      if ((x > 0 && region[i - 1]) || (x < w - 1 && region[i + 1]) || (i >= w && region[i - w]) || (i < n - w && region[i + w])) next[i] = 1;
    }
    region = next;
  }
  shapeMask = region;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const src = new Int32Array(n).fill(-1), q = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let i = 0; i < n; i++) if (core[i] && shapeMask[i]) { src[i] = i; q[qt++] = i; }
  if (!qt) return canvas;
  while (qh < qt) {
    const i = q[qh++], x = i % w;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
    for (const j of nb) {
      if (j < 0 || j >= n || src[j] >= 0 || !shapeMask[j]) continue;
      src[j] = src[i]; q[qt++] = j;
    }
  }
  for (let i = 0; i < n; i++) {
    const s = src[i];
    if (s < 0 || s === i) continue;
    d[i * 4] = d[s * 4]; d[i * 4 + 1] = d[s * 4 + 1]; d[i * 4 + 2] = d[s * 4 + 2];
  }
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').putImageData(img, 0, 0);
  return out;
}

// Remove shadow and background slivers stuck to the edge of a selection:
// pixels in a band along the edge whose colour (hue) matches the background
// just outside the selection, but no brighter, and unlike the object's own
// colours. Shadows are background colour, darkened, so this catches them.
export function trimShadows(canvas, mask) {
  const w = canvas.width, h = canvas.height, n = w * h;
  const b = maskBounds(mask, w, h);
  if (!b) return mask;
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  // distance (in px, 4-connected) from the outside, inside and outside
  const distIn = new Int32Array(n).fill(-1), distOut = new Int32Array(n).fill(-1);
  const bfs = (dist, inside, limit) => {
    const q = new Int32Array(n); let qh = 0, qt = 0;
    for (let i = 0; i < n; i++) {
      if (!!mask[i] !== inside) continue;
      const x = i % w;
      const edge = (x > 0 && !!mask[i - 1] !== inside) || (x < w - 1 && !!mask[i + 1] !== inside) ||
        (i >= w && !!mask[i - w] !== inside) || (i < n - w && !!mask[i + w] !== inside);
      if (edge) { dist[i] = 1; q[qt++] = i; }
    }
    while (qh < qt) {
      const i = q[qh++];
      if (dist[i] >= limit) continue;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || dist[j] >= 0 || !!mask[j] !== inside) continue;
        dist[j] = dist[i] + 1; q[qt++] = j;
      }
    }
  };
  const band = Math.max(4, Math.round(Math.min(b.w, b.h) * 0.08));
  bfs(distIn, true, band * 4);
  bfs(distOut, false, 8);
  const chroma = i => { const s = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] + 1; return [d[i * 4] / s, d[i * 4 + 1] / s, s / 3]; };
  // background reference: ring just outside; object reference: deep inside
  let bg = [0, 0, 0], bn = 0, ob = [0, 0], on = 0;
  for (let i = 0; i < n; i++) {
    if (distOut[i] >= 3 && distOut[i] <= 8) { const c = chroma(i); bg[0] += c[0]; bg[1] += c[1]; bg[2] += c[2]; bn++; }
    else if (distIn[i] < 0 || distIn[i] > band) { if (mask[i]) { const c = chroma(i); ob[0] += c[0]; ob[1] += c[1]; on++; } }
  }
  if (!bn || !on) return mask;
  bg = bg.map(v => v / bn); ob = ob.map(v => v / on);
  const dist2 = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1]);
  if (dist2(bg, ob) < 0.03) return mask; // object and background look alike: don't guess
  const out = mask.slice();
  let removed = 0, area = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    area++;
    if (distIn[i] < 1 || distIn[i] > band) continue;
    const c = chroma(i);
    if (dist2(c, bg) < 0.025 && c[2] <= bg[2] * 1.08 && dist2(c, ob) > dist2(c, bg) * 1.5) { out[i] = 0; removed++; }
  }
  if (removed > area * 0.3) return mask;
  return cleanMask(out, w, h);
}
