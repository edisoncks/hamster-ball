/**
 * The single source for the limited Papercraft Toy-Box palette.
 * Pure data + tiny colour helpers (no Three.js import) so core code can use it.
 */
export const PALETTE = {
  paper: '#FFF3E0',
  sky: '#BFE3F2',
  wood: '#D9A066',
  terracotta: '#E07A5F',
  leaf: '#7FB069',
  sunflower: '#F2C14E',
  ink: '#2D3142',
  hazard: '#E63946',
  dash: '#3BCEAC',
  white: '#FFFFFF',
  stone: '#C9C2B6',
  grass: '#9BC77A',
} as const;

export const BALL_COLORS = {
  nibbles: '#F4A259',
  biscuit: '#E76F51',
  mochi: '#F6E7CB',
  peanut: '#9C6644',
} as const;

export type PaletteKey = keyof typeof PALETTE;

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Lighten (amount > 0) or darken (amount < 0) a hex colour by a fraction 0..1. */
export function shadeHex(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  if (amount >= 0) {
    return rgbToHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
  }
  const k = 1 + amount;
  return rgbToHex(r * k, g * k, b * k);
}

/** Blend two hex colours linearly. */
export function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
