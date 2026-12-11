// 2D drawing of mosaics and brick layer plans.
import { PALETTE, contrastInk } from './colors.js';

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function drawStud(ctx, cx, cy, r, hex) {
  ctx.fillStyle = shade(hex, 0.78);
  ctx.beginPath(); ctx.arc(cx + r * 0.12, cy + r * 0.12, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(hex, 1.08);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
}

// Draw a piece occupying (x, y, dx, dy) cells.
function drawPiece(ctx, p, cell, ox, oy, { kind, alpha = 1, outline = true, label = null }) {
  const hex = PALETTE[p.color].hex;
  const x = ox + p.x * cell, y = oy + p.y * cell, w = p.dx * cell, h = p.dy * cell;
  ctx.globalAlpha = alpha;
  const inset = Math.max(0.5, cell * 0.04);
  if (kind === 'round') {
    ctx.fillStyle = shade(hex, 0.85);
    ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, cell * 0.48, 0, Math.PI * 2); ctx.fill();
    drawStud(ctx, x + w / 2, y + h / 2, cell * 0.3, hex);
  } else {
    ctx.fillStyle = hex;
    ctx.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
    if (kind === 'tile') {
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x + inset, y + inset, w - inset * 2, Math.max(1, cell * 0.15));
    } else if (cell >= 5) {
      for (let j = 0; j < p.dy; j++) for (let i = 0; i < p.dx; i++)
        drawStud(ctx, x + (i + 0.5) * cell, y + (j + 0.5) * cell, cell * 0.3, hex);
    }
  }
  if (outline && kind !== 'round' && cell >= 4) {
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = Math.max(1, cell * 0.06);
    ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
  }
  if (label && cell >= 14) {
    ctx.fillStyle = contrastInk(p.color);
    ctx.font = `600 ${Math.round(Math.min(cell * 0.42, 15))}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2);
  }
  ctx.globalAlpha = 1;
}

function sizeCanvas(canvas, w, h, maxPx) {
  const cell = Math.max(2, Math.floor(Math.min(maxPx / w, maxPx / h)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = w * cell * dpr; canvas.height = h * cell * dpr;
  canvas.style.width = `${w * cell}px`;
  canvas.style.aspectRatio = `${w} / ${h}`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, cell };
}

function emptyBoard(ctx, w, h, cell) {
  ctx.fillStyle = '#d9dde1';
  ctx.fillRect(0, 0, w * cell, h * cell);
  if (cell >= 6) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      ctx.fillStyle = '#c9ced3';
      ctx.beginPath(); ctx.arc((x + 0.5) * cell, (y + 0.5) * cell, cell * 0.28, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// Whole mosaic, optionally only up to a step, highlighting that step.
export function drawMosaic(canvas, model, { maxPx = 640, step = null } = {}) {
  const { ctx, cell } = sizeCanvas(canvas, model.w, model.h, maxPx);
  emptyBoard(ctx, model.w, model.h, cell);
  for (const p of model.pieces) {
    if (step !== null && p.step > step) continue;
    const dim = step !== null && p.step < step;
    drawPiece(ctx, p, cell, 0, 0, { kind: model.kind, alpha: dim ? 0.45 : 1, outline: cell >= 8 });
  }
  if (step !== null) {
    const [x0, y0, x1, y1] = model.steps[step].region;
    ctx.strokeStyle = '#e3000b'; ctx.lineWidth = 3;
    ctx.strokeRect(x0 * cell + 1.5, y0 * cell + 1.5, (x1 - x0) * cell - 3, (y1 - y0) * cell - 3);
  }
  // section grid
  if (model.steps.length > 1 && cell >= 3) {
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    const S = model.steps[0].region[2] - model.steps[0].region[0];
    for (let x = S; x < model.w; x += S) { ctx.beginPath(); ctx.moveTo(x * cell, 0); ctx.lineTo(x * cell, model.h * cell); ctx.stroke(); }
    for (let y = S; y < model.h; y += S) { ctx.beginPath(); ctx.moveTo(0, y * cell); ctx.lineTo(model.w * cell, y * cell); ctx.stroke(); }
    ctx.setLineDash([]);
  }
}

// Zoomed view of one mosaic section, pieces labelled with legend numbers.
export function drawMosaicStep(canvas, model, step, legend, maxPx = 520) {
  const [x0, y0, x1, y1] = model.steps[step].region;
  const w = x1 - x0, h = y1 - y0;
  const { ctx, cell } = sizeCanvas(canvas, w, h, maxPx);
  emptyBoard(ctx, w, h, cell);
  for (const p of model.steps[step].pieces) {
    drawPiece(ctx, { ...p, x: p.x - x0, y: p.y - y0 }, cell, 0, 0, { kind: model.kind, label: String(legend.get(p.color)) });
  }
}

// Top-down plan of one 3D layer, with the layer below ghosted.
// Front of the model (z = D-1) is at the bottom of the drawing.
export function drawLayerPlan(canvas, model, step, legend, maxPx = 520) {
  const { W, D } = model;
  const { ctx, cell } = sizeCanvas(canvas, W, D, maxPx);
  ctx.fillStyle = '#f3f4f6'; ctx.fillRect(0, 0, W * cell, D * cell);
  ctx.strokeStyle = '#e1e4e8'; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x++) { ctx.beginPath(); ctx.moveTo(x * cell, 0); ctx.lineTo(x * cell, D * cell); ctx.stroke(); }
  for (let z = 0; z <= D; z++) { ctx.beginPath(); ctx.moveTo(0, z * cell); ctx.lineTo(W * cell, z * cell); ctx.stroke(); }
  const s = model.steps[step];
  if (step > 0) {
    for (const p of model.steps[step - 1].pieces)
      drawPiece(ctx, { ...p, y: p.z, dy: p.dz }, cell, 0, 0, { kind: 'plate', alpha: 0.22, outline: false });
  }
  for (const p of s.pieces) {
    drawPiece(ctx, { ...p, y: p.z, dy: p.dz }, cell, 0, 0, { kind: 'plate', label: String(legend.get(p.color)) });
  }
}

export function swatch(id, size = 18) {
  const c = document.createElement('span');
  c.className = 'swatch';
  c.style.background = PALETTE[id].hex;
  c.style.width = c.style.height = `${size}px`;
  return c;
}

/* ---------------- Minecraft blocks ---------------- */

// Draw a grid of blocks. cells(i, j) -> colour id or -1, for i < gw, j < gh.
// opts.state(i, j) -> 'done' | 'current' | 'hidden' | 'ghost' (default 'current')
// opts.labels: Map colour -> number, drawn on 'current' cells when big enough.
export function drawBlockGrid(canvas, gw, gh, cells, { maxPx = 640, state = null, labels = null, highlight = null } = {}) {
  const { ctx, cell } = sizeCanvas(canvas, gw, gh, maxPx);
  ctx.fillStyle = '#e6e9ed';
  ctx.fillRect(0, 0, gw * cell, gh * cell);
  if (cell >= 6) {
    ctx.strokeStyle = 'rgba(0,0,0,0.06)'; ctx.lineWidth = 1;
    for (let i = 0; i <= gw; i++) { ctx.beginPath(); ctx.moveTo(i * cell + 0.5, 0); ctx.lineTo(i * cell + 0.5, gh * cell); ctx.stroke(); }
    for (let j = 0; j <= gh; j++) { ctx.beginPath(); ctx.moveTo(0, j * cell + 0.5); ctx.lineTo(gw * cell, j * cell + 0.5); ctx.stroke(); }
  }
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const c = cells(i, j);
    if (c < 0) continue;
    const st = state ? state(i, j) : 'current';
    if (st === 'hidden') continue;
    const x = i * cell, y = j * cell, hex = PALETTE[c].hex;
    ctx.globalAlpha = st === 'ghost' ? 0.22 : st === 'done' ? 0.5 : 1;
    ctx.fillStyle = hex;
    ctx.fillRect(x, y, cell, cell);
    if (cell >= 5) {
      // pixel-block look: lighter top-left edge, darker bottom-right edge
      const e = Math.max(1, Math.round(cell * 0.12));
      ctx.fillStyle = shade(hex, 1.18); ctx.fillRect(x, y, cell, e); ctx.fillRect(x, y, e, cell);
      ctx.fillStyle = shade(hex, 0.72); ctx.fillRect(x, y + cell - e, cell, e); ctx.fillRect(x + cell - e, y, e, cell);
    }
    if (labels && st === 'current' && cell >= 14) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = contrastInk(c);
      ctx.font = `600 ${Math.round(Math.min(cell * 0.42, 14))}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(labels.get(c)), x + cell / 2, y + cell / 2 + 0.5);
    }
  }
  ctx.globalAlpha = 1;
  if (highlight) {
    const [i0, j0, i1, j1] = highlight;
    ctx.strokeStyle = '#e3000b'; ctx.lineWidth = 3;
    ctx.strokeRect(i0 * cell + 1.5, j0 * cell + 1.5, (i1 - i0) * cell - 3, (j1 - j0) * cell - 3);
  }
}
