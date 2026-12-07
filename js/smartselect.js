// Tap-to-select: on-device object segmentation with MediaPipe's
// Interactive Segmenter ("magic touch" model). Everything runs in the
// browser; the ~20 MB of model + runtime is fetched the first time it is used
// and then kept by the service worker for offline use.

let segmenterPromise = null;

export function smartSelectLoaded() {
  return segmenterPromise !== null;
}

async function createSegmenter() {
  const base = new URL('../vendor/mediapipe/', import.meta.url).href;
  const { FilesetResolver, InteractiveSegmenterLegacy } = await import('../vendor/mediapipe/vision_bundle.js');
  const fileset = await FilesetResolver.forVisionTasks(base + 'wasm');
  const make = delegate => InteractiveSegmenterLegacy.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + 'magic_touch.tflite', delegate },
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  try {
    return await make('GPU');
  } catch (err) {
    console.warn('GPU segmentation unavailable, using CPU', err);
    return make('CPU');
  }
}

export function loadSmartSelect() {
  if (!segmenterPromise) {
    segmenterPromise = createSegmenter().catch(err => { segmenterPromise = null; throw err; });
  }
  return segmenterPromise;
}

// Segment the object under the point (x, y) (canvas pixels).
// Returns a Uint8Array mask (0/1) the size of the canvas.
export async function segmentAt(canvas, x, y) {
  const seg = await loadSmartSelect();
  const W = canvas.width, H = canvas.height;
  const roi = { keypoint: { x: x / W, y: y / H } };
  const result = seg.segment(canvas, roi);
  const masks = result.confidenceMasks || [];
  // pick the mask channel that is "on" at the tapped point
  let best = null, bestVal = -1, mw = 0, mh = 0;
  for (const m of masks) {
    const data = m.getAsFloat32Array();
    const px = Math.min(m.width - 1, Math.floor((x / W) * m.width));
    const py = Math.min(m.height - 1, Math.floor((y / H) * m.height));
    const v = data[py * m.width + px];
    if (v > bestVal) { bestVal = v; best = data.slice(); mw = m.width; mh = m.height; }
  }
  if (result.close) result.close();
  const out = new Uint8Array(W * H);
  if (!best) return out;
  for (let j = 0; j < H; j++) {
    const sy = Math.min(mh - 1, Math.floor((j / H) * mh));
    for (let i = 0; i < W; i++) {
      const sx = Math.min(mw - 1, Math.floor((i / W) * mw));
      out[j * W + i] = best[sy * mw + sx] > 0.5 ? 1 : 0;
    }
  }
  return out;
}
