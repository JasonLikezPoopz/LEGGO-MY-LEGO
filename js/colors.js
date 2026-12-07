// Palette of common solid brick colours.
// hex values are close approximations of the real plastic; `bl` is the
// BrickLink colour id used for the wanted-list export.
export const PALETTE = [
  { name: 'White', hex: '#F4F4F4', bl: 1 },
  { name: 'Light Bluish Gray', hex: '#A0A5A9', bl: 86 },
  { name: 'Dark Bluish Gray', hex: '#6C6E68', bl: 85 },
  { name: 'Black', hex: '#1B2A34', bl: 11 },
  { name: 'Red', hex: '#C91A09', bl: 5 },
  { name: 'Dark Red', hex: '#720E0F', bl: 59 },
  { name: 'Coral', hex: '#FF698F', bl: 220 },
  { name: 'Bright Pink', hex: '#E4ADC8', bl: 104 },
  { name: 'Dark Pink', hex: '#C870A0', bl: 47 },
  { name: 'Magenta', hex: '#923978', bl: 71 },
  { name: 'Lavender', hex: '#E1D5ED', bl: 154 },
  { name: 'Medium Lavender', hex: '#AC78BA', bl: 157 },
  { name: 'Dark Purple', hex: '#3F3691', bl: 89 },
  { name: 'Dark Blue', hex: '#0A3463', bl: 63 },
  { name: 'Blue', hex: '#0055BF', bl: 7 },
  { name: 'Medium Blue', hex: '#5A93DB', bl: 42 },
  { name: 'Bright Light Blue', hex: '#9FC3E9', bl: 105 },
  { name: 'Sand Blue', hex: '#6074A1', bl: 55 },
  { name: 'Dark Azure', hex: '#078BC9', bl: 153 },
  { name: 'Medium Azure', hex: '#36AEBF', bl: 156 },
  { name: 'Light Aqua', hex: '#ADC3C0', bl: 152 },
  { name: 'Dark Turquoise', hex: '#008F9B', bl: 39 },
  { name: 'Dark Green', hex: '#184632', bl: 80 },
  { name: 'Green', hex: '#237841', bl: 6 },
  { name: 'Bright Green', hex: '#4B9F4A', bl: 36 },
  { name: 'Lime', hex: '#BBE90B', bl: 34 },
  { name: 'Olive Green', hex: '#9B9A5A', bl: 155 },
  { name: 'Sand Green', hex: '#A0BCAC', bl: 48 },
  { name: 'Bright Light Yellow', hex: '#FFF03A', bl: 103 },
  { name: 'Yellow', hex: '#F2CD37', bl: 3 },
  { name: 'Bright Light Orange', hex: '#F8BB3D', bl: 110 },
  { name: 'Orange', hex: '#FE8A18', bl: 4 },
  { name: 'Dark Orange', hex: '#A95500', bl: 68 },
  { name: 'Light Nougat', hex: '#F6D7B3', bl: 90 },
  { name: 'Nougat', hex: '#D09168', bl: 28 },
  { name: 'Medium Nougat', hex: '#AA7D55', bl: 150 },
  { name: 'Tan', hex: '#E4CD9E', bl: 2 },
  { name: 'Dark Tan', hex: '#958A73', bl: 69 },
  { name: 'Reddish Brown', hex: '#582A12', bl: 88 },
  { name: 'Dark Brown', hex: '#352100', bl: 120 },
];

PALETTE.forEach((c, i) => {
  c.id = i;
  c.rgb = hexToRgb(c.hex);
  c.lab = rgbToLab(...c.rgb);
});

export const GRAY_ID = PALETTE.findIndex(c => c.name === 'Light Bluish Gray');
export const WHITE_ID = PALETTE.findIndex(c => c.name === 'White');

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function srgbToLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function rgbToLab(r, g, b) {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// Nearest palette entry (by CIE76 distance in Lab) among `allowed` ids.
export function nearestColor(r, g, b, allowed) {
  const [L, A, B] = rgbToLab(r, g, b);
  let best = allowed[0], bestD = Infinity;
  for (const id of allowed) {
    const c = PALETTE[id].lab;
    const d = (L - c[0]) ** 2 + (A - c[1]) ** 2 + (B - c[2]) ** 2;
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

// Ink colour (black/white) that reads on top of a palette colour.
export function contrastInk(id) {
  return PALETTE[id].lab[0] > 60 ? '#1b1b1b' : '#ffffff';
}
