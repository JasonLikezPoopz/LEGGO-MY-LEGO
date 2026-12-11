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


// Minecraft blocks (Java/Bedrock block ids) with their approximate average colour.
export const MC_GROUPS = ['Concrete', 'Wool', 'Terracotta', 'Other'];
PALETTE.push(
  { name: 'White Concrete', hex: '#CFD5D6', mc: 'white_concrete', group: 'Concrete' },
  { name: 'Orange Concrete', hex: '#E06101', mc: 'orange_concrete', group: 'Concrete' },
  { name: 'Magenta Concrete', hex: '#A9309F', mc: 'magenta_concrete', group: 'Concrete' },
  { name: 'Light Blue Concrete', hex: '#2489C7', mc: 'light_blue_concrete', group: 'Concrete' },
  { name: 'Yellow Concrete', hex: '#F1AF15', mc: 'yellow_concrete', group: 'Concrete' },
  { name: 'Lime Concrete', hex: '#5EA918', mc: 'lime_concrete', group: 'Concrete' },
  { name: 'Pink Concrete', hex: '#D5658F', mc: 'pink_concrete', group: 'Concrete' },
  { name: 'Gray Concrete', hex: '#373A3E', mc: 'gray_concrete', group: 'Concrete' },
  { name: 'Light Gray Concrete', hex: '#7D7D73', mc: 'light_gray_concrete', group: 'Concrete' },
  { name: 'Cyan Concrete', hex: '#157788', mc: 'cyan_concrete', group: 'Concrete' },
  { name: 'Purple Concrete', hex: '#64209C', mc: 'purple_concrete', group: 'Concrete' },
  { name: 'Blue Concrete', hex: '#2D2F8F', mc: 'blue_concrete', group: 'Concrete' },
  { name: 'Brown Concrete', hex: '#603C20', mc: 'brown_concrete', group: 'Concrete' },
  { name: 'Green Concrete', hex: '#495B24', mc: 'green_concrete', group: 'Concrete' },
  { name: 'Red Concrete', hex: '#8E2121', mc: 'red_concrete', group: 'Concrete' },
  { name: 'Black Concrete', hex: '#080A0F', mc: 'black_concrete', group: 'Concrete' },
  { name: 'White Wool', hex: '#E9ECEC', mc: 'white_wool', group: 'Wool' },
  { name: 'Orange Wool', hex: '#F07613', mc: 'orange_wool', group: 'Wool' },
  { name: 'Magenta Wool', hex: '#BD44B3', mc: 'magenta_wool', group: 'Wool' },
  { name: 'Light Blue Wool', hex: '#3AAFD9', mc: 'light_blue_wool', group: 'Wool' },
  { name: 'Yellow Wool', hex: '#F8C627', mc: 'yellow_wool', group: 'Wool' },
  { name: 'Lime Wool', hex: '#70B919', mc: 'lime_wool', group: 'Wool' },
  { name: 'Pink Wool', hex: '#ED8DAC', mc: 'pink_wool', group: 'Wool' },
  { name: 'Gray Wool', hex: '#3E4447', mc: 'gray_wool', group: 'Wool' },
  { name: 'Light Gray Wool', hex: '#8E8E86', mc: 'light_gray_wool', group: 'Wool' },
  { name: 'Cyan Wool', hex: '#158991', mc: 'cyan_wool', group: 'Wool' },
  { name: 'Purple Wool', hex: '#792AAC', mc: 'purple_wool', group: 'Wool' },
  { name: 'Blue Wool', hex: '#35399D', mc: 'blue_wool', group: 'Wool' },
  { name: 'Brown Wool', hex: '#724728', mc: 'brown_wool', group: 'Wool' },
  { name: 'Green Wool', hex: '#546D1B', mc: 'green_wool', group: 'Wool' },
  { name: 'Red Wool', hex: '#A12722', mc: 'red_wool', group: 'Wool' },
  { name: 'Black Wool', hex: '#141519', mc: 'black_wool', group: 'Wool' },
  { name: 'White Terracotta', hex: '#D1B2A1', mc: 'white_terracotta', group: 'Terracotta' },
  { name: 'Orange Terracotta', hex: '#A15325', mc: 'orange_terracotta', group: 'Terracotta' },
  { name: 'Magenta Terracotta', hex: '#95576C', mc: 'magenta_terracotta', group: 'Terracotta' },
  { name: 'Light Blue Terracotta', hex: '#706C8A', mc: 'light_blue_terracotta', group: 'Terracotta' },
  { name: 'Yellow Terracotta', hex: '#BA8523', mc: 'yellow_terracotta', group: 'Terracotta' },
  { name: 'Lime Terracotta', hex: '#677534', mc: 'lime_terracotta', group: 'Terracotta' },
  { name: 'Pink Terracotta', hex: '#A14E4E', mc: 'pink_terracotta', group: 'Terracotta' },
  { name: 'Gray Terracotta', hex: '#392A23', mc: 'gray_terracotta', group: 'Terracotta' },
  { name: 'Light Gray Terracotta', hex: '#876A61', mc: 'light_gray_terracotta', group: 'Terracotta' },
  { name: 'Cyan Terracotta', hex: '#575B5B', mc: 'cyan_terracotta', group: 'Terracotta' },
  { name: 'Purple Terracotta', hex: '#764656', mc: 'purple_terracotta', group: 'Terracotta' },
  { name: 'Blue Terracotta', hex: '#4A3B5B', mc: 'blue_terracotta', group: 'Terracotta' },
  { name: 'Brown Terracotta', hex: '#4D3323', mc: 'brown_terracotta', group: 'Terracotta' },
  { name: 'Green Terracotta', hex: '#4C532A', mc: 'green_terracotta', group: 'Terracotta' },
  { name: 'Red Terracotta', hex: '#8F3D2E', mc: 'red_terracotta', group: 'Terracotta' },
  { name: 'Black Terracotta', hex: '#251610', mc: 'black_terracotta', group: 'Terracotta' },
  { name: 'Terracotta', hex: '#985E43', mc: 'terracotta', group: 'Other' },
  { name: 'Stone', hex: '#7E7E7E', mc: 'stone', group: 'Other' },
  { name: 'Smooth Stone', hex: '#9E9E9E', mc: 'smooth_stone', group: 'Other' },
  { name: 'Polished Deepslate', hex: '#484849', mc: 'polished_deepslate', group: 'Other' },
  { name: 'Oak Planks', hex: '#A2834F', mc: 'oak_planks', group: 'Other' },
  { name: 'Spruce Planks', hex: '#735531', mc: 'spruce_planks', group: 'Other' },
  { name: 'Birch Planks', hex: '#C0AF79', mc: 'birch_planks', group: 'Other' },
  { name: 'Dark Oak Planks', hex: '#422B14', mc: 'dark_oak_planks', group: 'Other' },
  { name: 'Sandstone', hex: '#D8CB9B', mc: 'sandstone', group: 'Other' },
  { name: 'Bricks', hex: '#966153', mc: 'bricks', group: 'Other' },
  { name: 'Block of Quartz', hex: '#ECE6DF', mc: 'quartz_block', group: 'Other' },
  { name: 'Snow Block', hex: '#F9FEFE', mc: 'snow_block', group: 'Other' },
  { name: 'Block of Gold', hex: '#F6D03D', mc: 'gold_block', group: 'Other' },
  { name: 'Block of Iron', hex: '#DCDCDC', mc: 'iron_block', group: 'Other' },
  { name: 'Block of Emerald', hex: '#2ACB57', mc: 'emerald_block', group: 'Other' },
  { name: 'Block of Lapis Lazuli', hex: '#1F438C', mc: 'lapis_block', group: 'Other' },
  { name: 'Block of Diamond', hex: '#62EDE4', mc: 'diamond_block', group: 'Other' },
  { name: 'Block of Redstone', hex: '#AF1805', mc: 'redstone_block', group: 'Other' },
  { name: 'Block of Coal', hex: '#101010', mc: 'coal_block', group: 'Other' },
  { name: 'Prismarine', hex: '#63A08F', mc: 'prismarine', group: 'Other' },
  { name: 'Dark Prismarine', hex: '#335B4B', mc: 'dark_prismarine', group: 'Other' },
);

PALETTE.forEach((c, i) => {
  c.id = i;
  c.set = c.mc ? 'mc' : 'lego';
  c.rgb = hexToRgb(c.hex);
  c.lab = rgbToLab(...c.rgb);
});

export const GRAY_ID = PALETTE.findIndex(c => c.name === 'Light Bluish Gray');
export const WHITE_ID = PALETTE.findIndex(c => c.name === 'White');
export const LEGO_IDS = PALETTE.filter(c => c.set === 'lego').map(c => c.id);
export const MC_IDS = PALETTE.filter(c => c.set === 'mc').map(c => c.id);
export const MC_WHITE_ID = PALETTE.findIndex(c => c.mc === 'white_concrete');
export const MC_STONE_ID = PALETTE.findIndex(c => c.mc === 'stone');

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
