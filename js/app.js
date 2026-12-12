import { PALETTE, WHITE_ID, LEGO_IDS, MC_IDS, MC_WHITE_ID, MC_GROUPS } from './colors.js';
import { buildMcMosaic, buildMc3D, buildCommands, oneCommandParts, stacks, schematicFile } from './minecraft.js';
import { toWorkingCanvas, polygonMask, rectMask, removeBackground, maskBounds, cleanMask, analyseShape, shapeMask, rotateSelection, cleanEdgeColours, trimShadows } from './imaging.js';
import { segmentAt, loadSmartSelect } from './smartselect.js';
import { buildMosaic } from './mosaic.js';
import { build3D } from './model3d.js';
import { partName, partId } from './parts.js';
import { drawMosaic, drawMosaicStep, drawLayerPlan, drawBlockGrid, swatch } from './render2d.js';
import { makeSample } from './sample.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const state = {
  photo: null,        // working canvas
  baseMask: null,     // mask from the lasso / box
  mask: null,         // final mask (after optional background removal)
  bounds: null,
  tool: 'tap',
  tapMode: 'add',
  taps: [],           // tap markers [{x, y, add}]
  history: [],        // previous base masks, for undo
  editing: 'front',   // which photo the select step is working on
  front: null,        // stashed front selection while editing another view
  views: { side: null, top: null, back: null },
  shape: 'natural',   // outline shape: natural | straight | rect
  shapeAuto: true,    // shape not chosen by hand yet: may auto-switch for boxy objects
  build: null,        // { canvas, mask, bounds } handed to the builders (after tilt fix)
  mode: 'mosaic',
  material: 'lego',   // lego | mc (Minecraft blocks)
  // redstone blocks are off by default: they power any redstone next to them
  allowedBy: { lego: new Set(LEGO_IDS), mc: new Set(MC_IDS.filter(id => PALETTE[id].mc !== 'redstone_block')) },
  model: null,
  step: 0,
  legend: new Map(),
};
// colours allowed for the current material
Object.defineProperty(state, 'allowed', {
  get() { return this.allowedBy[this.material]; },
  set(v) { this.allowedBy[this.material] = v; },
});
const isMc = () => state.material === 'mc';
const setIds = () => (isMc() ? MC_IDS : LEGO_IDS);

/* ---------------- navigation ---------------- */
const order = ['photo', 'select', 'design', 'build'];
function go(name) {
  if (state.editing !== 'front' && name !== 'select') restoreFront();
  $$('.step').forEach(s => s.classList.toggle('active', s.id === `step-${name}`));
  $$('.stepper button').forEach(b => b.classList.toggle('active', b.dataset.goto === name));
  const idx = order.indexOf(name);
  $$('.stepper button').forEach(b => {
    const i = order.indexOf(b.dataset.goto);
    if (i <= idx) b.disabled = false;
  });
  window.scrollTo({ top: 0 });
  if (name === 'photo') stopCamera();
  if (name === 'select') requestAnimationFrame(drawSelection);
  if (name === 'design') { scheduleBuild(0); }
  if (name === 'build') enterBuild();
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-goto]');
  if (t && !t.disabled) go(t.dataset.goto);
});

/* ---------------- step 1: photo ---------------- */
const video = $('#video');
let stream = null, facing = 'environment';

async function startCamera() {
  $('#photoErr').textContent = '';
  if (!navigator.mediaDevices?.getUserMedia) {
    $('#fileInput').setAttribute('capture', 'environment');
    $('#fileInput').click();
    return;
  }
  try {
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    $('#cameraBox').classList.add('live');
    $('#photoActions').classList.add('hidden');
    $('#cameraActions').classList.remove('hidden');
  } catch (err) {
    $('#photoErr').textContent = 'Could not open the camera (' + (err.message || err.name) + '). You can upload a photo instead.';
    $('#fileInput').setAttribute('capture', 'environment');
  }
}
function stopCamera() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
  $('#cameraBox').classList.remove('live');
  $('#photoActions').classList.remove('hidden');
  $('#cameraActions').classList.add('hidden');
}
$('#btnCamera').onclick = startCamera;
$('#btnStopCam').onclick = stopCamera;
$('#btnFlip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCamera(); };
$('#btnCapture').onclick = () => {
  const c = toWorkingCanvas(video);
  stopCamera();
  setPhoto(c);
};
$('#fileInput').onchange = e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; };
$('#btnSample').onclick = () => setPhoto(makeSample());

const box = $('#cameraBox');
box.addEventListener('dragover', e => { e.preventDefault(); box.classList.add('drag'); });
box.addEventListener('dragleave', () => box.classList.remove('drag'));
box.addEventListener('drop', e => {
  e.preventDefault(); box.classList.remove('drag');
  const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/'));
  if (f) loadFile(f);
});
window.addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (f && $('#step-photo').classList.contains('active')) loadFile(f);
});

function loadFile(file, onLoad = setPhoto) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { onLoad(toWorkingCanvas(img)); URL.revokeObjectURL(url); };
  img.onerror = () => { $('#photoErr').textContent = 'That file could not be read as an image.'; };
  img.src = url;
}

function setPhoto(canvas) {
  state.views = { side: null, top: null, back: null };
  renderViewSlots();
  startSelection(canvas);
  $$('.stepper button').forEach(b => { if (b.dataset.goto !== 'photo') b.disabled = true; });
  go('select');
}

function startSelection(canvas) {
  state.photo = canvas;
  state.baseMask = null; state.mask = null; state.bounds = null; state.build = null;
  state.taps = []; state.history = [];
  setShape('natural', true); $('#levelTilt').checked = false;
  lasso = []; boxSel = null;
  $('#bgRemove').checked = false; $('#bgTolWrap').classList.add('hidden');
  setStatus('');
  setTool('tap');
  updateSelButtons();
  // start loading the model in the background so the first tap is quick
  loadSmartSelect().catch(() => {});
}

/* ---------------- extra angles for 3D ---------------- */
const VIEW_LABEL = { side: 'side view', top: 'top view', back: 'back view' };
function beginViewEdit(view, canvas) {
  state.front = { photo: state.photo, baseMask: state.baseMask, mask: state.mask, bounds: state.bounds, build: state.build,
    bg: $('#bgRemove').checked, shape: state.shape, shapeAuto: state.shapeAuto, level: $('#levelTilt').checked };
  state.editing = view;
  startSelection(canvas);
  $('#selTitle').textContent = `Select the object — ${VIEW_LABEL[view]}`;
  $('#btnSelBack').textContent = 'Cancel';
  $('#btnToDesign').textContent = `Use this ${VIEW_LABEL[view]} →`;
  go('select');
}
function restoreFront() {
  const f = state.front;
  state.editing = 'front';
  state.front = null;
  if (f) {
    state.photo = f.photo; state.baseMask = f.baseMask; state.mask = f.mask; state.bounds = f.bounds; state.build = f.build;
    setShape(f.shape, f.shapeAuto); $('#levelTilt').checked = f.level;
    $('#bgRemove').checked = f.bg; $('#bgTolWrap').classList.toggle('hidden', !f.bg);
  }
  state.taps = []; state.history = []; lasso = []; boxSel = null;
  $('#selTitle').textContent = 'What should be built?';
  $('#btnSelBack').textContent = '← New photo';
  $('#btnToDesign').textContent = 'Continue →';
  updateSelButtons();
}
function finishViewEdit() {
  const view = state.editing;
  const prev = state.views[view];
  state.views[view] = { ...state.build, flip: prev ? prev.flip : false };
  restoreFront();
  renderViewSlots();
  go('design');
}
function renderViewSlots() {
  for (const view of ['back', 'side', 'top']) {
    const slot = document.querySelector(`.view-slot[data-view="${view}"]`);
    const v = state.views[view];
    slot.classList.toggle('has', !!v);
    slot.querySelector(`[data-view-flip="${view}"]`).classList.toggle('hidden', !v);
    slot.querySelector(`[data-view-remove="${view}"]`).classList.toggle('hidden', !v);
    slot.querySelector('label.btn').firstChild.textContent = v ? 'Change' : 'Add';
    const thumb = slot.querySelector('.thumb');
    thumb.style.backgroundImage = v ? `url(${cutoutThumb(v)})` : '';
  }
  const any = !!(state.views.side || state.views.top);
  $('#viewsNote').classList.toggle('hidden', !any);
  $('#depthControls').classList.toggle('hidden', any);
  $('#roundHullWrap').classList.toggle('hidden', !state.views.side || !!state.views.top);
}
function cutoutThumb(v) {
  const b = v.bounds, c = document.createElement('canvas');
  const s = 96 / Math.max(b.w, b.h);
  c.width = Math.max(1, Math.round(b.w * s)); c.height = Math.max(1, Math.round(b.h * s));
  const t = document.createElement('canvas');
  t.width = b.w; t.height = b.h;
  const tctx = t.getContext('2d');
  const id = v.canvas.getContext('2d').getImageData(b.x, b.y, b.w, b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (!v.mask[(y + b.y) * v.canvas.width + x + b.x]) id.data[(y * b.w + x) * 4 + 3] = 0;
  tctx.putImageData(id, 0, 0);
  c.getContext('2d').drawImage(t, 0, 0, c.width, c.height);
  return c.toDataURL();
}
$$('[data-view-input]').forEach(inp => (inp.onchange = e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) loadFile(f, canvas => beginViewEdit(inp.dataset.viewInput, canvas));
}));
$$('[data-view-flip]').forEach(b => (b.onclick = () => {
  const v = state.views[b.dataset.viewFlip];
  if (v) { v.flip = !v.flip; b.classList.toggle('on', v.flip); scheduleBuild(0); }
}));
$$('[data-view-remove]').forEach(b => (b.onclick = () => {
  state.views[b.dataset.viewRemove] = null;
  renderViewSlots(); scheduleBuild(0);
}));

/* ---------------- step 2: select ---------------- */
const selCanvas = $('#selCanvas');
const sctx = selCanvas.getContext('2d');
let lasso = [], boxSel = null, drawing = false;

function setTool(t) {
  state.tool = t;
  $$('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  $('#tapMode').classList.toggle('hidden', t !== 'tap');
  if (t === 'all' && state.photo) {
    lasso = []; boxSel = null; state.taps = [];
    commitMask(rectMask(state.photo.width, state.photo.height, 0, 0, state.photo.width, state.photo.height));
  }
  drawSelection();
}
$$('[data-tapmode]').forEach(b => (b.onclick = () => {
  state.tapMode = b.dataset.tapmode;
  $$('[data-tapmode]').forEach(x => x.classList.toggle('on', x === b));
}));

function setStatus(text, kind = '') {
  const el = $('#selStatus');
  el.textContent = text;
  el.className = 'status' + (kind ? ' ' + kind : '');
}

let tapBusy = false;
async function handleTap(x, y) {
  if (tapBusy) return;
  tapBusy = true;
  const add = state.tapMode === 'add' || !state.baseMask;
  $('#stage').classList.add('working');
  setStatus('Finding the object…', 'busy-dot');
  try {
    const t0 = performance.now();
    const firstLoad = setTimeout(() => setStatus('Loading smart select (first time only)…', 'busy-dot'), 600);
    let m = await segmentAt(state.photo, x, y);
    clearTimeout(firstLoad);
    const { width: w, height: h } = state.photo;
    m = keepComponentAt(m, w, h, x, y);
    let next;
    if (!state.baseMask) next = m;
    else {
      next = state.baseMask.slice();
      for (let i = 0; i < next.length; i++) next[i] = add ? (next[i] | m[i]) : (next[i] & (m[i] ^ 1));
    }
    if (!maskBounds(next, w, h)) throw new Error('nothing found there');
    state.taps.push({ x, y, add });
    setStatus(add ? 'Tap more parts to add them, or switch to Remove.' : 'Removed.');
    commitMask(next);
    console.debug('segment ms', Math.round(performance.now() - t0));
  } catch (err) {
    console.error(err);
    setStatus(/nothing found/.test(err.message) ? 'Nothing found there — try tapping the middle of the object.' :
      'Smart select is not available on this device. Use Lasso or Box instead.', 'error');
  }
  $('#stage').classList.remove('working');
  tapBusy = false;
}

// keep the part of the mask connected to the tapped pixel (or the largest part)
function keepComponentAt(m, w, h, x, y) {
  const s = Math.round(y) * w + Math.round(x);
  if (!m[s]) return cleanMask(m, w, h);
  const out = new Uint8Array(w * h), q = new Int32Array(w * h);
  let qh = 0, qt = 0; q[qt++] = s; out[s] = 1;
  while (qh < qt) {
    const i = q[qh++], px = i % w;
    const nb = [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, i - w, i + w];
    for (const j of nb) if (j >= 0 && j < m.length && m[j] && !out[j]) { out[j] = 1; q[qt++] = j; }
  }
  return out;
}
$$('[data-tool]').forEach(b => (b.onclick = () => setTool(b.dataset.tool)));

function canvasPoint(e) {
  const r = selCanvas.getBoundingClientRect();
  return [(e.clientX - r.left) * (selCanvas.width / r.width), (e.clientY - r.top) * (selCanvas.height / r.height)];
}
let tapStart = null;
selCanvas.addEventListener('pointerdown', e => {
  if (!state.photo || state.tool === 'all') return;
  if (state.tool === 'tap') { tapStart = [e.clientX, e.clientY, canvasPoint(e)]; return; }
  selCanvas.setPointerCapture(e.pointerId);
  drawing = true;
  const p = canvasPoint(e);
  if (state.tool === 'lasso') lasso = [p]; else boxSel = [p, p];
  drawSelection();
});
selCanvas.addEventListener('pointermove', e => {
  if (!drawing) return;
  const p = canvasPoint(e);
  if (state.tool === 'lasso') {
    const last = lasso[lasso.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 2) lasso.push(p);
  } else boxSel[1] = p;
  drawSelection();
});
const endDraw = e => {
  if (state.tool === 'tap') {
    if (tapStart && e.type === 'pointerup' && Math.hypot(e.clientX - tapStart[0], e.clientY - tapStart[1]) < 12) handleTap(...tapStart[2]);
    tapStart = null;
    return;
  }
  if (!drawing) return;
  drawing = false;
  const { width: w, height: h } = state.photo;
  state.taps = [];
  if (state.tool === 'lasso' && lasso.length > 4) commitMask(polygonMask(w, h, lasso));
  else if (state.tool === 'box' && boxSel && Math.abs(boxSel[1][0] - boxSel[0][0]) > 4 && Math.abs(boxSel[1][1] - boxSel[0][1]) > 4)
    commitMask(rectMask(w, h, boxSel[0][0], boxSel[0][1], boxSel[1][0], boxSel[1][1]));
  else { lasso = []; boxSel = null; drawSelection(); }
};
selCanvas.addEventListener('pointerup', endDraw);
selCanvas.addEventListener('pointercancel', endDraw);

function commitMask(m) {
  if (state.baseMask) state.history.push({ mask: state.baseMask, taps: state.taps.length });
  if (state.history.length > 20) state.history.shift();
  state.baseMask = m;
  applyBackgroundRemoval();
}
function applyBackgroundRemoval() {
  if (!state.baseMask) return;
  const { width: w, height: h } = state.photo;
  let m = $('#bgRemove').checked ? removeBackground(state.photo, state.baseMask, +$('#bgTol').value) : state.baseMask;
  if (!maskBounds(m, w, h)) m = state.baseMask;
  if (state.tool !== 'all') m = trimShadows(state.photo, m);
  // outline shaping: boxy objects get straight edges automatically
  const info = analyseShape(m, w, h);
  if (info && state.shapeAuto && state.tool !== 'all') {
    const boxy = info.rectFill >= 0.9;
    setShape(boxy ? 'rect' : 'natural', true);
    $('#levelTilt').checked = boxy;
    if (boxy) setStatus(`Looks rectangular, so the edges were straightened${Math.abs(info.rect.angle) > 0.02 ? ' and the tilt fixed' : ''}. Pick "Natural" to undo.`);
  }
  const objMask = m;
  if (info) m = shapeMask(m, w, h, state.shape, info);
  state.mask = m;
  state.bounds = maskBounds(m, w, h);
  // edge pixels (background bleed, shadow, rectangle corners) take the
  // object's own colour
  const photo = cleanEdgeColours(state.photo, objMask, m);
  state.build = { canvas: photo, mask: state.mask, bounds: state.bounds };
  // straighten a tilted object so its edges run along the stud grid
  const ang = info && info.rect ? info.rect.angle : 0;
  if ($('#levelTilt').checked && Math.abs(ang) > 0.01) {
    const shaped = state.shape === 'natural' ? info.solid : m;
    const r = rotateSelection(photo, shaped, ang);
    if (r.bounds) state.build = r;
  }
  state.model = null;
  buildRan = false;
  updateSelButtons();
  drawSelection();
}
function setShape(mode, auto = false) {
  state.shape = mode;
  state.shapeAuto = auto;
  $$('[data-shape]').forEach(b => b.classList.toggle('on', b.dataset.shape === mode));
}
$$('[data-shape]').forEach(b => (b.onclick = () => { setShape(b.dataset.shape); setStatus(''); applyBackgroundRemoval(); }));
$('#levelTilt').onchange = () => { state.shapeAuto = false; applyBackgroundRemoval(); };
$('#bgRemove').onchange = () => { $('#bgTolWrap').classList.toggle('hidden', !$('#bgRemove').checked); applyBackgroundRemoval(); };
let tolTimer;
$('#bgTol').oninput = () => { clearTimeout(tolTimer); tolTimer = setTimeout(applyBackgroundRemoval, 120); };
$('#btnResetSel').onclick = () => {
  lasso = []; boxSel = null; state.taps = []; state.history = [];
  state.baseMask = state.mask = state.bounds = state.build = null;
  setShape('natural', true); $('#levelTilt').checked = false;
  setStatus('');
  setTool(state.tool === 'all' ? 'tap' : state.tool); updateSelButtons(); drawSelection();
};
$('#btnUndoSel').onclick = () => {
  const prev = state.history.pop();
  if (!prev) return;
  state.baseMask = prev.mask;
  state.taps.length = Math.min(state.taps.length, prev.taps);
  lasso = []; boxSel = null;
  applyBackgroundRemoval();
};
$('#btnToDesign').onclick = () => (state.editing === 'front' ? go('design') : finishViewEdit());
$('#btnSelBack').onclick = () => { if (state.editing === 'front') go('photo'); else { restoreFront(); go('design'); } };

function updateSelButtons() {
  const ok = !!state.bounds;
  $('#btnUndoSel').disabled = !state.history.length;
  if (state.editing !== 'front') { $('#btnToDesign').disabled = !ok; return; }
  $('#btnToDesign').disabled = !ok;
  $$('.stepper button').forEach(b => { if (b.dataset.goto === 'design' || b.dataset.goto === 'build') b.disabled = !ok || b.disabled; });
}

let overlayCache = null;
function drawSelection() {
  const img = state.photo;
  if (!img) return;
  if (selCanvas.width !== img.width || selCanvas.height !== img.height) { selCanvas.width = img.width; selCanvas.height = img.height; }
  sctx.drawImage(img, 0, 0);
  const lw = Math.max(2, img.width / 300);
  if (state.mask && !drawing) {
    if (!overlayCache || overlayCache.mask !== state.mask) {
      const o = document.createElement('canvas');
      o.width = img.width; o.height = img.height;
      const octx = o.getContext('2d');
      const id = octx.createImageData(img.width, img.height);
      for (let i = 0; i < state.mask.length; i++) if (!state.mask[i]) { id.data[i * 4 + 3] = 170; id.data[i * 4] = 15; id.data[i * 4 + 1] = 18; id.data[i * 4 + 2] = 24; }
      octx.putImageData(id, 0, 0);
      overlayCache = { mask: state.mask, canvas: o };
    }
    sctx.drawImage(overlayCache.canvas, 0, 0);
    const b = state.bounds;
    sctx.setLineDash([lw * 3, lw * 3]);
    sctx.strokeStyle = '#ffcf00'; sctx.lineWidth = lw;
    sctx.strokeRect(b.x, b.y, b.w, b.h);
    sctx.setLineDash([]);
  }
  sctx.lineWidth = lw; sctx.strokeStyle = '#ffcf00'; sctx.lineJoin = 'round';
  if (lasso.length > 1) {
    sctx.beginPath();
    lasso.forEach((p, i) => (i ? sctx.lineTo(p[0], p[1]) : sctx.moveTo(p[0], p[1])));
    if (!drawing) sctx.closePath();
    sctx.stroke();
  }
  if (boxSel && drawing) {
    sctx.strokeRect(boxSel[0][0], boxSel[0][1], boxSel[1][0] - boxSel[0][0], boxSel[1][1] - boxSel[0][1]);
  }
  const r = Math.max(9, img.width / 55);
  for (const t of state.taps) {
    sctx.fillStyle = t.add ? '#1f9d55' : '#d01012';
    sctx.strokeStyle = '#fff'; sctx.lineWidth = r * 0.25;
    sctx.beginPath(); sctx.arc(t.x, t.y, r, 0, Math.PI * 2); sctx.fill(); sctx.stroke();
    sctx.beginPath();
    sctx.moveTo(t.x - r * 0.5, t.y); sctx.lineTo(t.x + r * 0.5, t.y);
    if (t.add) { sctx.moveTo(t.x, t.y - r * 0.5); sctx.lineTo(t.x, t.y + r * 0.5); }
    sctx.stroke();
  }
  if (!state.mask && !drawing && !lasso.length) {
    sctx.fillStyle = 'rgba(0,0,0,.45)';
    const fs = Math.max(16, img.width / 26);
    sctx.font = `600 ${fs}px system-ui, sans-serif`;
    sctx.textAlign = 'center';
    const msg = state.tool === 'box' ? 'Drag a box around the object' : state.tool === 'tap' ? 'Tap the object you want to build' : 'Draw around the object';
    const tw = sctx.measureText(msg).width;
    sctx.fillRect(img.width / 2 - tw / 2 - fs, img.height - fs * 2.6, tw + fs * 2, fs * 1.8);
    sctx.fillStyle = '#fff';
    sctx.fillText(msg, img.width / 2, img.height - fs * 1.35);
  }
}

/* ---------------- step 3: design ---------------- */
// palette chips & background select
const chipBox = $('#paletteChips');
PALETTE.forEach(c => {
  const b = document.createElement('button');
  b.style.background = c.hex; b.title = c.name; b.setAttribute('aria-label', c.name);
  b.onclick = () => {
    if (state.allowed.has(c.id)) { if (state.allowed.size > 2) state.allowed.delete(c.id); }
    else state.allowed.add(c.id);
    syncChips(); scheduleBuild();
  };
  chipBox.appendChild(b);
});
function syncChips() {
  [...chipBox.children].forEach((b, i) => {
    b.classList.toggle('hidden', PALETTE[i].set !== state.material);
    b.classList.toggle('off', !state.allowed.has(i));
  });
  $$('#mcGroups button').forEach(b => {
    const ids = MC_IDS.filter(id => PALETTE[id].group === b.dataset.group);
    b.classList.toggle('off', !ids.some(id => state.allowed.has(id)));
  });
}
$('#palAll').onclick = () => { setIds().forEach(id => state.allowed.add(id)); syncChips(); scheduleBuild(); };
$('#palNone').onclick = () => {
  state.allowed = isMc()
    ? new Set([MC_WHITE_ID, PALETTE.findIndex(c => c.mc === 'black_concrete')])
    : new Set([WHITE_ID, PALETTE.findIndex(c => c.name === 'Black')]);
  syncChips(); scheduleBuild();
};
// Minecraft block families (concrete, wool, ...) on/off
$('#mcGroups').innerHTML = MC_GROUPS.map(g => `<button data-group="${g}">${g}</button>`).join('');
$$('#mcGroups button').forEach(b => (b.onclick = () => {
  const ids = MC_IDS.filter(id => PALETTE[id].group === b.dataset.group);
  if (ids.some(id => state.allowed.has(id))) {
    const left = [...state.allowed].filter(id => !ids.includes(id));
    if (left.length >= 2) ids.forEach(id => state.allowed.delete(id));
  } else ids.forEach(id => state.allowed.add(id));
  syncChips(); scheduleBuild();
}));

const bgSel = $('#mBg');
const bgPref = { lego: String(WHITE_ID), mc: String(MC_WHITE_ID) };
function fillBackground() {
  bgSel.innerHTML = `<option value="-1">Leave empty (no ${isMc() ? 'blocks' : 'pieces'})</option>` + setIds().map(id => `<option value="${id}">${PALETTE[id].name}</option>`).join('');
  bgSel.value = bgPref[state.material];
}
bgSel.addEventListener('change', () => { bgPref[state.material] = bgSel.value; });
function fillMaxColours() {
  $('#cMax').max = setIds().length;
  $('#cMax').value = setIds().length;
}
fillBackground();
fillMaxColours();
syncChips();

// LEGO bricks or Minecraft blocks
$$('[data-material]').forEach(b => (b.onclick = () => setMaterial(b.dataset.material)));
function setMaterial(mat) {
  if (mat === state.material) return;
  state.material = mat;
  document.body.classList.toggle('mc', mat === 'mc');
  $$('[data-material]').forEach(b => b.classList.toggle('on', b.dataset.material === mat));
  $$('.unit').forEach(u => (u.textContent = mat === 'mc' ? 'blocks' : 'studs'));
  $('#cmpModel').textContent = mat === 'mc' ? 'Blocks' : 'Bricks';
  fillBackground(); fillMaxColours(); syncChips(); syncOutputs();
  state.model = null;
  scheduleBuild(0);
}

$$('[data-mode]').forEach(b => (b.onclick = () => setMode(b.dataset.mode)));
function setMode(m) {
  state.mode = m;
  $$('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $$('[data-for]').forEach(el => el.classList.toggle('hidden', el.dataset.for !== m));
  $('#mosaicCanvas').classList.toggle('hidden', m !== 'mosaic');
  $('#viewer3d').classList.toggle('hidden', m !== '3d');
  setCompare('model');
  scheduleBuild(0);
}

// keep width/height proportional to the selection
function autoHeight(from = 'w') {
  if (!$('#mLock').checked || !state.build) return;
  const r = state.build.bounds.h / state.build.bounds.w;
  if (from === 'w') $('#mHeight').value = clampInt(Math.round(+$('#mWidth').value * r), 4, 128);
  else $('#mWidth').value = clampInt(Math.round(+$('#mHeight').value / r), 4, 128);
}
const clampInt = (v, a, b) => Math.max(a, Math.min(b, v | 0));
$('#mWidth').oninput = () => { autoHeight('w'); scheduleBuild(); };
$('#mHeight').oninput = () => { autoHeight('h'); scheduleBuild(); };
$('#mLock').onchange = () => { autoHeight('w'); scheduleBuild(); };
$$('#sizePresets button').forEach(b => (b.onclick = () => {
  const s = +b.dataset.size;
  const bb = state.build && state.build.bounds;
  if (!bb || bb.w >= bb.h || !$('#mLock').checked) { $('#mWidth').value = s; autoHeight('w'); }
  else { $('#mHeight').value = s; autoHeight('h'); }
  scheduleBuild();
}));

const outputs = [['#tSmooth', '#tSmoothOut'], ['#tWidth', '#tWidthOut'], ['#tDepth', '#tDepthOut'], ['#tThick', '#tThickOut'], ['#aB', '#aBOut'], ['#aC', '#aCOut'], ['#aS', '#aSOut'], ['#cMax', '#cMaxOut']];
function syncOutputs() {
  for (const [i, o] of outputs) $(o).textContent = $(i).value;
  if (+$('#cMax').value >= setIds().length) $('#cMaxOut').textContent = 'All';
  const flat = $('#tStyle').value === 'flat';
  $('#tDepthWrap').classList.toggle('hidden', flat);
  $('#tThickWrap').classList.toggle('hidden', !flat);
}
$$('#step-design input, #step-design select').forEach(el => {
  if (['mWidth', 'mHeight', 'mLock'].includes(el.id) || el.type === 'file') return;
  el.addEventListener('input', () => { syncOutputs(); scheduleBuild(); });
});
syncOutputs();

// largest drawing size that fits the preview (short on phones: preview is sticky)
function previewMax() {
  const w = $('#previewBody').clientWidth - 16;
  const phone = window.matchMedia('(max-width: 860px)').matches;
  return Math.max(120, Math.min(720, w, phone ? window.innerHeight * 0.32 - 8 : 720));
}

let buildTimer = null;
let styleTouched = false;
['#tStyle', '#tThick', '#tDepth'].forEach(sel => $(sel).addEventListener('input', () => { styleTouched = true; }));
function scheduleBuild(delay = 250) {
  if (!state.bounds || state.editing !== 'front') return;
  clearTimeout(buildTimer);
  $('#busy').classList.remove('hidden');
  buildTimer = setTimeout(() => requestAnimationFrame(runBuild), delay);
}

let viewer = null, ovViewer = null;
async function getViewer(slot) {
  const { BrickViewer } = await import('./viewer3d.js');
  if (slot === 'main') return (viewer ||= new BrickViewer($('#viewer3d')));
  return (ovViewer ||= new BrickViewer($('#ov3d')));
}

function readOpts() {
  const max = +$('#cMax').value;
  return {
    allowed: [...state.allowed].sort((a, b) => a - b),
    maxColors: max >= setIds().length ? 0 : max,
    brightness: +$('#aB').value, contrast: +$('#aC').value, saturation: +$('#aS').value,
  };
}

async function runBuild() {
  if (!state.bounds || state.editing !== 'front') { $('#busy').classList.add('hidden'); return; }
  const common = readOpts();
  const t0 = performance.now();
  try {
    if (isMc()) await runMcBuild(common);
    else if (state.mode === 'mosaic') {
      if (!buildRan) autoHeight('w');
      const opts = {
        ...common,
        width: clampInt(+$('#mWidth').value, 4, 128), height: clampInt(+$('#mHeight').value, 4, 128),
        fit: $('#mFit').value, kind: $('#mKind').value, optimize: $('#mOptimize').checked,
        background: +$('#mBg').value, dither: $('#cDither').checked, section: +$('#mSection').value,
      };
      state.model = buildMosaic(state.build.canvas, state.build.mask, state.build.bounds, opts);
      drawMosaic($('#mosaicCanvas'), state.model, { maxPx: previewMax() });
      $('#warn3d').classList.add('hidden');
    } else {
      autoFlat();
      const opts = {
        ...common,
        width: +$('#tWidth').value, style: $('#tStyle').value, depth: +$('#tDepth').value,
        thickness: +$('#tThick').value, interior: $('#tInterior').value, base: $('#tBase').checked,
        baseColor: PALETTE.findIndex(c => c.name === 'Dark Bluish Gray'),
        side: state.views.side, top: state.views.top, back: state.views.back, roundHull: $('#tRoundHull').checked,
        smooth: +$('#tSmooth').value, fine: $('#tFine').checked,
      };
      state.model = build3D(state.build.canvas, state.build.mask, state.build.bounds, opts);
      const v = await getViewer('main');
      v.setModel(state.model);
      const warn = $('#warn3d');
      if (state.model.looseGroups > 1) {
        warn.textContent = `Heads up: this model has ${state.model.looseGroups} separate groups of bricks that are not connected by studs. Try a bigger width, more roundness, or the flat style — or glue / brace those parts.`;
        warn.classList.remove('hidden');
      } else warn.classList.add('hidden');
    }
    buildRan = true;
    state.step = 0;
    renderStats();
    if ($('#cmpToggle').querySelector('.on').dataset.cmp === 'photo') drawCutout();
  } catch (err) {
    console.error(err);
    $('#stats').textContent = 'Something went wrong: ' + err.message;
  }
  $('#busy').classList.add('hidden');
  console.debug('build ms', Math.round(performance.now() - t0));
}
let buildRan = false;

// boxy objects default to a flat box shape instead of a rounded one
function autoFlat() {
  if (state.shape === 'rect' && !styleTouched && $('#tStyle').value !== 'flat') {
    $('#tStyle').value = 'flat';
    $('#tThick').value = Math.max(1, Math.min(8, Math.round(+$('#tWidth').value / 4)));
    syncOutputs();
  }
}

async function runMcBuild(common) {
  const { canvas, mask, bounds } = state.build;
  $('#warn3d').classList.add('hidden');
  if (state.mode === 'mosaic') {
    if (!buildRan) autoHeight('w');
    state.model = buildMcMosaic(canvas, mask, bounds, {
      ...common,
      width: clampInt(+$('#mWidth').value, 4, 128), height: clampInt(+$('#mHeight').value, 4, 128),
      fit: $('#mFit').value, background: +$('#mBg').value, dither: $('#cDither').checked,
      section: +$('#mSection').value, orient: $('#mOrient').value,
    });
    const m = state.model;
    drawBlockGrid($('#mosaicCanvas'), m.gw, m.gh, (i, j) => m.grid[j * m.gw + i], { maxPx: previewMax() });
  } else {
    autoFlat();
    state.model = buildMc3D(canvas, mask, bounds, {
      ...common,
      width: +$('#tWidth').value, style: $('#tStyle').value, depth: +$('#tDepth').value,
      thickness: +$('#tThick').value, interior: $('#tMcInterior').value,
      side: state.views.side, top: state.views.top, back: state.views.back, roundHull: $('#tRoundHull').checked,
      smooth: +$('#tSmooth').value, fine: false,
    });
    const v = await getViewer('main');
    v.setVoxels(state.model);
  }
}

function mcSize(m) {
  if (m.orient === 'wall') return `${m.W}×${m.L} blocks (wall)`;
  if (m.orient === 'floor') return `${m.W}×${m.D} blocks (floor)`;
  return `${m.W}×${m.D} blocks, ${m.L} tall`;
}

function renderStats() {
  const m = state.model;
  if (m.type === 'mc') {
    $('#stats').textContent = `${mcSize(m)} · ${m.total.toLocaleString()} blocks · ${m.bom.length} block types · ${m.steps.length} steps`;
    $('#cmpToggle').classList.remove('hidden');
    return;
  }
  const pieces = m.bom.reduce((s, e) => s + e.qty, 0);
  const colors = new Set(m.bom.map(e => e.color)).size;
  const size = m.type === 'mosaic' ? `${m.w}×${m.h} studs` : `${m.W}×${m.D} studs, ${m.L} ${m.layerH < 1 ? 'plates' : 'bricks'} tall`;
  $('#stats').textContent = `${size} · ${pieces.toLocaleString()} pieces · ${colors} colours · ${m.steps.length} steps`;
  $('#cmpToggle').classList.remove('hidden');
}

// compare with the original cut-out
$$('[data-cmp]').forEach(b => (b.onclick = () => setCompare(b.dataset.cmp)));
function setCompare(which) {
  $$('[data-cmp]').forEach(b => b.classList.toggle('on', b.dataset.cmp === which));
  const photo = which === 'photo';
  $('#cutoutCanvas').classList.toggle('hidden', !photo);
  $('#mosaicCanvas').classList.toggle('hidden', photo || state.mode !== 'mosaic');
  $('#viewer3d').classList.toggle('hidden', photo || state.mode !== '3d');
  if (photo) drawCutout();
}
function drawCutout() {
  const { canvas: photo, mask, bounds: b } = state.build;
  const c = $('#cutoutCanvas');
  c.width = b.w; c.height = b.h;
  const ctx = c.getContext('2d');
  const src = photo.getContext('2d').getImageData(b.x, b.y, b.w, b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    if (!mask[(y + b.y) * photo.width + x + b.x]) src.data[(y * b.w + x) * 4 + 3] = 0;
  }
  ctx.putImageData(src, 0, 0);
  c.style.maxHeight = '560px';
}

$('#btnToBuild').onclick = () => { if (state.model) go('build'); };

/* ---------------- step 4: build ---------------- */
$$('[data-tab]').forEach(b => (b.onclick = () => setTab(b.dataset.tab)));
function setTab(t) {
  $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('#tab-parts').classList.toggle('hidden', t !== 'parts');
  $('#tab-steps').classList.toggle('hidden', t !== 'steps');
  $('#tab-cmds').classList.toggle('hidden', t !== 'cmds');
  if (t === 'steps') renderStep();
  if (t === 'cmds') renderCommands();
}

function partLabel(e) { return partName(e.kind, e.w, e.l); }

function enterBuild() {
  const m = state.model;
  if (!m) { go('design'); return; }
  // legend numbers by colour, in bill-of-materials order
  state.legend = new Map();
  for (const e of m.bom) if (!state.legend.has(e.color)) state.legend.set(e.color, state.legend.size + 1);
  renderParts();
  $('#stepSlider').max = m.steps.length - 1;
  state.step = Math.min(state.step, m.steps.length - 1);
  const mc3d = m.type === 'mc' && m.orient === '3d';
  $('#ovCanvas').classList.toggle('hidden', m.type === '3d' || mc3d);
  $('#ov3d').classList.toggle('hidden', !(m.type === '3d' || mc3d));
  if (m.type === '3d') getViewer('ov').then(v => { v.setModel(m); renderStep(); });
  if (mc3d) getViewer('ov').then(v => { v.setVoxels(m); renderStep(); });
  if (m.type !== 'mc' && !$('#tab-cmds').classList.contains('hidden')) setTab('parts');
  if (!$('#tab-cmds').classList.contains('hidden')) renderCommands();
  if (!$('#tab-steps').classList.contains('hidden')) renderStep();
}

function renderParts() {
  const m = state.model;
  if (m.type === 'mc') return renderMcParts(m);
  const total = m.bom.reduce((s, e) => s + e.qty, 0);
  const colors = new Set(m.bom.map(e => e.color)).size;
  const cards = [
    [total.toLocaleString(), 'pieces'],
    [m.bom.length, 'unique parts'],
    [colors, 'colours'],
    [m.steps.length, 'steps'],
  ];
  if (m.type === 'mosaic') cards.unshift([`${m.w}×${m.h}`, 'studs']);
  else cards.unshift([`${m.W}×${m.D}×${m.L}`, `W × D × H (${m.layerH < 1 ? 'plates' : 'bricks'})`]);
  $('#partsSummary').innerHTML = cards.map(([b, s]) => `<div class="card"><b>${b}</b><span>${s}</span></div>`).join('');

  const t = $('#partsTable');
  t.innerHTML = '<thead><tr><th>#</th><th>Colour</th><th>Part</th><th>BrickLink no.</th><th class="qty">Qty</th></tr></thead>';
  const tb = document.createElement('tbody');
  if (m.type === 'mosaic') {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td></td><td>any</td><td>${m.base.label} (base)</td><td>${m.base.bl}</td><td class="qty">${m.base.count}</td>`;
    tb.appendChild(tr);
  }
  for (const e of m.bom) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><span class="legend-num">${state.legend.get(e.color)}</span></td><td><span class="cname"></span></td><td>${partLabel(e)}</td><td>${partId(e.kind, e.w, e.l)}</td><td class="qty">${e.qty}</td>`;
    const cn = tr.querySelector('.cname');
    cn.append(swatch(e.color), document.createTextNode(PALETTE[e.color].name));
    tb.appendChild(tr);
  }
  t.appendChild(tb);
}

function renderMcParts(m) {
  const cards = [
    [mcSize(m).replace(/ blocks.*/, ''), m.orient === '3d' ? `W × D blocks, ${m.L} tall` : `blocks (${m.orient})`],
    [m.total.toLocaleString(), 'blocks'],
    [stacks(m.total), 'stacks of 64'],
    [m.bom.length, 'block types'],
    [m.steps.length, 'steps'],
  ];
  $('#partsSummary').innerHTML = cards.map(([b, s]) => `<div class="card"><b>${b}</b><span>${s}</span></div>`).join('');
  const t = $('#partsTable');
  t.innerHTML = '<thead><tr><th>#</th><th>Block</th><th>Block id</th><th class="qty">Count</th><th class="qty">Stacks</th></tr></thead>';
  const tb = document.createElement('tbody');
  for (const e of m.bom) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><span class="legend-num">${state.legend.get(e.color)}</span></td><td><span class="cname"></span></td><td><code>minecraft:${PALETTE[e.color].mc}</code></td><td class="qty">${e.qty}</td><td class="qty">${stacks(e.qty)}</td>`;
    tr.querySelector('.cname').append(swatch(e.color), document.createTextNode(PALETTE[e.color].name));
    tb.appendChild(tr);
  }
  t.appendChild(tb);
}

function stepPieces(step) {
  const map = new Map();
  for (const p of state.model.steps[step].pieces) {
    const k = `${p.color}|${p.kind}|${p.w}x${p.l}`;
    const e = map.get(k) || { color: p.color, kind: p.kind, w: p.w, l: p.l, qty: 0 };
    e.qty++; map.set(k, e);
  }
  return [...map.values()].sort((a, b) => state.legend.get(a.color) - state.legend.get(b.color) || b.w * b.l - a.w * a.l);
}

function renderStep() {
  const m = state.model;
  if (!m) return;
  const s = state.step;
  const st = m.steps[s];
  $('#stepSlider').value = s;
  $('#stepNum').textContent = `Step ${s + 1} / ${m.steps.length}`;
  $('#stepTitle').textContent = st.title;
  const detailMax = Math.min(520, $('.detail').clientWidth - 28 || 520);
  if (m.type === 'mc') return renderMcStep(m, s, st, detailMax);
  if (m.type === 'mosaic') {
    $('#overviewTitle').textContent = 'Where this section goes';
    drawMosaic($('#ovCanvas'), m, { step: s, maxPx: Math.min(520, $('.overview').clientWidth - 28 || 520) });
    drawMosaicStep($('#stepCanvas'), m, s, state.legend, detailMax);
    const [x0, y0, x1, y1] = st.region;
    $('#stepHint').textContent = `Studs ${x0 + 1}–${x1} across, rows ${y0 + 1}–${y1} down (counting from the top-left of the base). Numbers match the colour numbers in the parts list.`;
  } else {
    $('#overviewTitle').textContent = 'Model so far (drag to rotate)';
    if (ovViewer) ovViewer.showStep(s);
    drawLayerPlan($('#stepCanvas'), m, s, state.legend, detailMax);
    $('#stepHint').textContent = st.layer < 0
      ? (st.pieces.length > 1 ? 'Lay these plates side by side; the bricks of layer 1 will join them together. ' : 'Start with the base plate. ') + 'Viewed from above, front of the model at the bottom.'
      : 'Viewed from above, front of the model at the bottom. Faded bricks are the layer underneath. Numbers match the parts list.';
  }
  const ul = $('#stepParts');
  ul.innerHTML = '';
  for (const e of stepPieces(s)) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="q">${e.qty}×</span><span class="legend-num">${state.legend.get(e.color)}</span>`;
    li.append(swatch(e.color), document.createTextNode(` ${PALETTE[e.color].name} — ${partLabel(e)}`));
    ul.appendChild(li);
  }
}
// draw a Minecraft step: 3D layer plan, or a band of the pixel art
function drawMcStep(canvas, m, s, maxPx) {
  const st = m.steps[s];
  if (m.orient === '3d') {
    const y = st.y0;
    const at = (yy, i, j) => (yy < 0 ? -1 : m.vox[(yy * m.D + j) * m.W + i]);
    drawBlockGrid(canvas, m.W, m.D, (i, j) => (at(y, i, j) >= 0 ? at(y, i, j) : at(y - 1, i, j)), {
      maxPx, labels: state.legend, state: (i, j) => (at(y, i, j) >= 0 ? 'current' : 'ghost'),
    });
  } else {
    const r0 = m.orient === 'wall' ? m.gh - st.y1 : st.z0;
    const rows = m.orient === 'wall' ? st.y1 - st.y0 : st.z1 - st.z0;
    drawBlockGrid(canvas, m.gw, rows, (i, j) => m.grid[(r0 + j) * m.gw + i], { maxPx, labels: state.legend });
  }
}
// overview of a pixel-art build with the current band highlighted
function drawMcOverview(canvas, m, s, maxPx) {
  const st = s === null ? null : m.steps[s];
  let r0 = 0, r1 = m.gh;
  if (st) { r0 = m.orient === 'wall' ? m.gh - st.y1 : st.z0; r1 = m.orient === 'wall' ? m.gh - st.y0 : st.z1; }
  const wall = m.orient === 'wall';
  drawBlockGrid(canvas, m.gw, m.gh, (i, j) => m.grid[j * m.gw + i], {
    maxPx,
    state: st ? (i, j) => (j >= r0 && j < r1 ? 'current' : (wall ? j >= r1 : j < r0) ? 'done' : 'hidden') : null,
    highlight: st ? [0, r0, m.gw, r1] : null,
  });
}

function stepCommands(s) {
  return buildCommands(state.model, readOrigin(), { region: state.model.steps[s] });
}

function renderMcStep(m, s, st, detailMax) {
  if (m.orient === '3d') {
    $('#overviewTitle').textContent = 'Model so far (drag to rotate)';
    if (ovViewer) ovViewer.showStep(s);
    $('#stepHint').textContent = `Layer ${st.y0 + 1} of ${m.L}, seen from above with the front (south) at the bottom. Faded blocks are the layer underneath. Numbers match the block list.`;
  } else {
    $('#overviewTitle').textContent = 'Where these rows go';
    drawMcOverview($('#ovCanvas'), m, s, Math.min(520, $('.overview').clientWidth - 28 || 520));
    $('#stepHint').textContent = m.orient === 'wall'
      ? 'Build these rows on top of the previous ones, left to right as you face the picture. Numbers match the block list.'
      : 'Lay these rows on the ground; the top of the picture is north. Numbers match the block list.';
  }
  drawMcStep($('#stepCanvas'), m, s, detailMax);
  const ul = $('#stepParts');
  ul.innerHTML = '';
  for (const e of st.bom) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="q">${e.qty}×</span><span class="legend-num">${state.legend.get(e.color)}</span>`;
    li.append(swatch(e.color), document.createTextNode(` ${PALETTE[e.color].name}${e.qty >= 64 ? ` (${stacks(e.qty)})` : ''}`));
    ul.appendChild(li);
  }
}
$('#btnStepCmds').onclick = async () => {
  const n = stepCommands(state.step);
  await copyText(n.join('\n'), $('#btnStepCmds'));
};

$('#stepSlider').oninput = e => { state.step = +e.target.value; renderStep(); };
$('#stepPrev').onclick = () => { state.step = Math.max(0, state.step - 1); renderStep(); };
$('#stepNext').onclick = () => { state.step = Math.min(state.model.steps.length - 1, state.step + 1); renderStep(); };
document.addEventListener('keydown', e => {
  if (!$('#step-build').classList.contains('active') || $('#tab-steps').classList.contains('hidden')) return;
  if (e.key === 'ArrowRight') $('#stepNext').click();
  if (e.key === 'ArrowLeft') $('#stepPrev').click();
});

/* ---------------- exports ---------------- */
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function download(name, text, type) {
  // On iPhone (especially as a Home Screen app) the share sheet is the
  // reliable way to save or send a file.
  if (isIOS() && navigator.canShare) {
    const file = new File([text], name, { type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#btnCsv').onclick = () => {
  const m = state.model;
  if (m.type === 'mc') {
    const rows = [['Number', 'Block', 'Block id', 'Count', 'Stacks']];
    for (const e of m.bom) rows.push([state.legend.get(e.color), PALETTE[e.color].name, 'minecraft:' + PALETTE[e.color].mc, e.qty, stacks(e.qty)]);
    download('block-list.csv', rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
    return;
  }
  const rows = [['Number', 'Colour', 'Part', 'BrickLink part', 'BrickLink colour', 'Quantity']];
  if (m.type === 'mosaic') rows.push(['', 'any', m.base.label, m.base.bl, '', m.base.count]);
  for (const e of m.bom) rows.push([state.legend.get(e.color), PALETTE[e.color].name, partLabel(e), partId(e.kind, e.w, e.l), PALETTE[e.color].bl, e.qty]);
  download('parts-list.csv', rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
};
$('#btnXml').onclick = () => {
  const m = state.model;
  const items = m.bom.map(e => `  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>${partId(e.kind, e.w, e.l)}</ITEMID><COLOR>${PALETTE[e.color].bl}</COLOR><MINQTY>${e.qty}</MINQTY></ITEM>`);
  if (m.type === 'mosaic') items.unshift(`  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>${m.base.bl}</ITEMID><COLOR>86</COLOR><MINQTY>${m.base.count}</MINQTY></ITEM>`);
  download('bricklink-wanted-list.xml', `<INVENTORY>\n${items.join('\n')}\n</INVENTORY>\n`, 'application/xml');
};

$('#btnPrint').onclick = async () => {
  const m = state.model;
  const area = $('#printArea');
  area.innerHTML = '<p>Preparing…</p>';
  const tmp = document.createElement('canvas');
  const parts = [];
  if (m.type === 'mc') return printMc(m, area);
  parts.push(`<h1>${m.type === 'mosaic' ? 'Brick mosaic' : 'Brick sculpture'} — building instructions</h1>`);
  parts.push(`<p>${$('#stats').textContent}</p>`);
  // overview image
  if (m.type === 'mosaic') { drawMosaic(tmp, m, { maxPx: 700 }); parts.push(`<img src="${tmp.toDataURL()}" style="max-width:100%;max-height:420px">`); }
  else if (ovViewer) { ovViewer.showStep(null); parts.push(`<img src="${ovViewer.snapshot()}" style="max-width:100%;max-height:420px">`); }
  parts.push('<h2>Parts list</h2>' + $('#partsTable').outerHTML);
  for (let s = 0; s < m.steps.length; s++) {
    let left;
    if (m.type === 'mosaic') { drawMosaic(tmp, m, { step: s, maxPx: 360 }); left = tmp.toDataURL(); }
    else { ovViewer.showStep(s); left = ovViewer.snapshot(); }
    const det = document.createElement('canvas');
    if (m.type === 'mosaic') drawMosaicStep(det, m, s, state.legend, 360); else drawLayerPlan(det, m, s, state.legend, 360);
    const list = stepPieces(s).map(e => `<li><b>${e.qty}×</b> #${state.legend.get(e.color)} <span class="swatch" style="width:12px;height:12px;background:${PALETTE[e.color].hex}"></span> ${PALETTE[e.color].name} — ${partLabel(e)}</li>`).join('');
    parts.push(`<div class="pstep"><div><h3>Step ${s + 1}: ${m.steps[s].title}</h3><img src="${left}"></div><div><img src="${det.toDataURL()}"><ul>${list}</ul></div></div>`);
  }
  if (ovViewer && m.type === '3d') ovViewer.showStep(state.step);
  area.innerHTML = parts.join('\n');
  await Promise.all([...area.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  window.print();
};

async function printMc(m, area) {
  const parts = [`<h1>Minecraft ${m.orient === '3d' ? 'build' : 'pixel art'} — building instructions</h1>`, `<p>${$('#stats').textContent}</p>`];
  const tmp = document.createElement('canvas');
  if (m.orient === '3d') { if (ovViewer) { ovViewer.showStep(null); parts.push(`<img src="${ovViewer.snapshot()}" style="max-width:100%;max-height:420px">`); } }
  else { drawMcOverview(tmp, m, null, 700); parts.push(`<img src="${tmp.toDataURL()}" style="max-width:100%;max-height:420px">`); }
  parts.push('<h2>Blocks</h2>' + $('#partsTable').outerHTML);
  parts.push('<p>Tip: in creative mode with cheats on, the app\'s Commands tab can build all of this with one command block.</p>');
  for (let s = 0; s < m.steps.length; s++) {
    let left;
    if (m.orient === '3d') { ovViewer.showStep(s); left = ovViewer.snapshot(); }
    else { drawMcOverview(tmp, m, s, 360); left = tmp.toDataURL(); }
    const det = document.createElement('canvas');
    drawMcStep(det, m, s, 360);
    const list = m.steps[s].bom.map(e => `<li><b>${e.qty}×</b> #${state.legend.get(e.color)} <span class="swatch" style="width:12px;height:12px;background:${PALETTE[e.color].hex}"></span> ${PALETTE[e.color].name}</li>`).join('');
    parts.push(`<div class="pstep"><div><h3>Step ${s + 1}: ${m.steps[s].title}</h3><img src="${left}"></div><div><img src="${det.toDataURL()}"><ul>${list}</ul></div></div>`);
  }
  if (ovViewer && m.orient === '3d') ovViewer.showStep(state.step);
  area.innerHTML = parts.join('\n');
  await Promise.all([...area.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  window.print();
}

/* ---------------- Minecraft commands ---------------- */
function readOrigin() {
  const mode = $('#cmdOrigin').value;
  const n = id => Math.round(+$(id).value || 0);
  return { mode, x: n('#cmdX'), y: n('#cmdY'), z: n('#cmdZ') };
}
async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
  }
  if (btn) { const t = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = t), 1400); }
}
function renderCommands() {
  const m = state.model;
  if (!m || m.type !== 'mc') return;
  $('#schemLoad').textContent = `//schem load ${m.orient === '3d' ? 'leggo-sculpture' : 'leggo-pixel-art'}`;
  const origin = readOrigin();
  const rel = origin.mode === 'relative';
  $('#cmdXl').textContent = rel ? 'X offset' : 'X';
  $('#cmdYl').textContent = rel ? 'Y offset' : 'Y';
  $('#cmdZl').textContent = rel ? 'Z offset' : 'Z';
  const clear = $('#cmdClear').checked;
  const parts = oneCommandParts(m, origin, { clear });
  $('#cmdPartsNote').textContent = (parts.length > 1
    ? `This build needs ${parts.length} command blocks' worth of commands. Run part 1, then place a new command block in the same spot for part 2, and so on.${parts.length > 8 ? ' (That is a lot: fewer colours, dithering off or a smaller size cut it down, or use the .mcfunction file below.)' : ''}`
    : 'The whole build fits in one command.')
    + (rel ? ` The build starts ${origin.x} east, ${origin.y} up and ${origin.z} south of the command block.` : '');
  const box = $('#cmdParts');
  box.innerHTML = '';
  parts.forEach((cmd, i) => {
    const d = document.createElement('div');
    d.className = 'cmd-part';
    // many parts: copy buttons only (thousands of characters each would bog down a phone)
    const compact = parts.length > 3;
    d.innerHTML = `<div class="cmd-head"><span>${parts.length > 1 ? `Part ${i + 1} of ${parts.length}` : 'Command block command'} · ${cmd.length.toLocaleString()} characters</span><button class="btn small primary">Copy</button></div>${compact ? '' : '<textarea class="cmd" readonly rows="4" spellcheck="false"></textarea>'}`;
    if (!compact) d.querySelector('textarea').value = cmd;
    d.querySelector('button').onclick = e => copyText(cmd, e.currentTarget);
    box.appendChild(d);
  });
  const all = buildCommands(m, origin, { clear });
  $('#cmdAll').value = all.join('\n');
  $('#cmdStats').textContent = `${all.length.toLocaleString()} commands for ${m.total.toLocaleString()} blocks.` + (rel ? ' In chat, coordinates are relative to where you stand; type / in front of each command.' : '');
}
['#cmdOrigin', '#cmdX', '#cmdY', '#cmdZ', '#cmdClear'].forEach(id => $(id).addEventListener('input', renderCommands));
$('#cmdOrigin').addEventListener('change', () => {
  const rel = $('#cmdOrigin').value === 'relative';
  [['#cmdX', rel ? 2 : 0], ['#cmdY', rel ? 0 : 64], ['#cmdZ', 0]].forEach(([id, v]) => ($(id).value = v));
  renderCommands();
});
$('#btnCopyAll').onclick = e => copyText($('#cmdAll').value, e.currentTarget);
async function downloadSchematic() {
  const m = state.model;
  if (!m || m.type !== 'mc') return;
  const name = m.orient === '3d' ? 'leggo-sculpture' : 'leggo-pixel-art';
  const blob = await schematicFile(m);
  download(`${name}.schem`, blob, 'application/octet-stream');
}
$('#btnSchem').onclick = downloadSchematic;
$('#btnSchem2').onclick = downloadSchematic;
$('#btnFunc').onclick = () => download('build.mcfunction', $('#cmdAll').value + '\n', 'text/plain');

window.addEventListener('resize', () => {
  if (!$('#step-design').classList.contains('active') || !state.model) return;
  const m = state.model;
  if (m.type === 'mosaic') drawMosaic($('#mosaicCanvas'), m, { maxPx: previewMax() });
  if (m.type === 'mc' && m.orient !== '3d') drawBlockGrid($('#mosaicCanvas'), m.gw, m.gh, (i, j) => m.grid[j * m.gw + i], { maxPx: previewMax() });
});

// swipe on the step drawing to move between steps
let swipeX = null, swipeY = 0;
$('#stepCanvas').addEventListener('touchstart', e => { swipeX = e.touches[0].clientX; swipeY = e.touches[0].clientY; }, { passive: true });
$('#stepCanvas').addEventListener('touchend', e => {
  if (swipeX === null) return;
  const dx = e.changedTouches[0].clientX - swipeX, dy = e.changedTouches[0].clientY - swipeY;
  swipeX = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? $('#stepNext') : $('#stepPrev')).click();
});

/* ---------------- install as an app ---------------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('service worker:', err));
}
try {
  if (isIOS() && !isStandalone() && !localStorage.getItem('leggo-install-tip')) {
    setTimeout(() => $('#installTip').classList.remove('hidden'), 1500);
  }
} catch { /* storage unavailable */ }
$('#installClose').onclick = () => {
  $('#installTip').classList.add('hidden');
  try { localStorage.setItem('leggo-install-tip', '1'); } catch { /* ignore */ }
};

// expose for debugging / tests
window.__leggo = { state, go };
