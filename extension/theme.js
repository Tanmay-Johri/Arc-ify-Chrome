// How a space looks. No chrome.* calls here, so it can be unit tested in Node.
//
// A theme is { colors: [{ h, v }], depth, look, texture, amount, pic }
//   h: hue 0-360, v: vividness 0-1, one to three of them
//   depth: 0 pale (or near black) to 1 strong
//   look: 'auto' follows the computer, or 'light' / 'dark'
//   texture: one of TEXTURES, at strength `amount` 0-1; pic: which picture

export const HUE = { purple: 295, blue: 255, cyan: 210, green: 150, yellow: 95, orange: 60, red: 25, pink: 350, grey: 280 };
/** Pictures in textures/, made by tools/textures.mjs: [name, width in px, most opacity]. Kept low, to sit quietly behind the tabs. */
const TILES = {
  paper: ['Paper', 512, 0.22], crumpled: ['Crumpled paper', 640, 0.16], linen: ['Linen', 512, 0.2], leather: ['Leather', 512, 0.2],
  cement: ['Cement', 512, 0.24], brick: ['Brick', 512, 0.17], gravel: ['Gravel', 512, 0.2], grass: ['Grass', 512, 0.2],
  wood: ['Wood', 640, 0.22], marble: ['Marble', 900, 0.26], knurled: ['Knurled metal', 420, 0.18], brushed: ['Brushed metal', 512, 0.2],
  clouds: ['Clouds', 1024, 0.28], smoke: ['Smoke', 900, 0.26],
};
export const TEXTURES = ['none', 'grain', ...Object.keys(TILES), 'picture'];
export const textureName = t => TILES[t]?.[0] || { none: 'No texture', grain: 'Film grain', picture: 'Your picture' }[t];
export const MAX_COLORS = 3;

const clamp = (n, lo, hi, or) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or);
const turn = h => ((h % 360) + 360) % 360;
const round = (n, d = 3) => Number(n.toFixed(d));

/** Make a theme safe to use, whatever it came from. */
export function cleanTheme(t) {
  if (!t || typeof t !== 'object') return null;
  const colors = (Array.isArray(t.colors) ? t.colors : []).slice(0, MAX_COLORS)
    .map(c => ({ h: round(turn(clamp(c?.h, -720, 720, 0)), 1), v: round(clamp(c?.v, 0, 1, 0.6)) }));
  if (!colors.length) return null;
  const pic = typeof t.pic === 'string' ? t.pic : undefined;
  const texture = TEXTURES.includes(t.texture) && (t.texture !== 'picture' || pic) ? t.texture : 'none';
  return {
    colors, depth: round(clamp(t.depth, 0, 1, 0.4)), look: ['light', 'dark'].includes(t.look) ? t.look : 'auto',
    texture, amount: round(clamp(t.amount, 0, 1, 0.4)), ...(texture === 'picture' && { pic }),
  };
}

/** The look of a space that has only one of Chrome's group colours. */
export const plainTheme = color => ({
  colors: [{ h: HUE[color] ?? HUE.purple, v: color === 'grey' ? 0.08 : 0.6 }], depth: 0.4, look: 'auto', texture: 'grain', amount: 0.3,
});
/** The place for tabs in no space: plain black, always. */
export const BLACK_THEME = { colors: [{ h: 0, v: 0 }], depth: 0, look: 'dark', texture: 'none', amount: 0, black: true };
export const themeOf = s => (s.id === 'home' ? BLACK_THEME : s.theme || plainTheme(s.color));

const apart = (a, b) => Math.min(turn(a - b), turn(b - a));

/** Chrome's tab groups come in nine colours; pick the closest. */
export function nearestColor(theme) {
  const { h, v } = theme.colors[0];
  if (v < 0.15) return 'grey';
  return Object.keys(HUE).filter(c => c !== 'grey').reduce((a, b) => (apart(HUE[b], h) < apart(HUE[a], h) ? b : a));
}

/** A hue well away from the ones in use, for a new space. */
export function freshHue(themes) {
  const used = themes.flatMap(t => t.colors.filter(c => c.v > 0.1).map(c => c.h));
  let best = 255, far = -1;
  for (let h = 0; h < 360; h += 15) {
    const d = Math.min(180, ...used.map(u => apart(u, h)));
    if (d > far) { far = d; best = h; }
  }
  return best;
}

const muddy = h => h > 15 && h < 115; // yellows and oranges turn brown when dark, so use less colour

/** One colour as [lightness, chroma, hue]. `shift` nudges lightness along the gradient. */
export function shade({ h, v }, depth, dark, shift = 0) {
  return dark
    ? [0.21 + 0.14 * depth + shift, v * (0.05 + 0.08 * depth) * (muddy(h) ? 0.7 : 1), h]
    : [0.945 - 0.12 * depth + shift, v * (0.05 + 0.1 * depth), h];
}
const css = ([l, c, h]) => `oklch(${round(l)} ${round(c)} ${round(turn(h), 1)})`;

/** The three stops of a space's background. */
export function stops(theme, dark) {
  if (theme.black) return Array(3).fill('oklch(0 0 0)');
  const at = (c, shift) => css(shade(c, theme.depth, dark, shift));
  const [a, b, c] = theme.colors;
  if (c) return [at(a, 0.02), at(b, 0), at(c, -0.02)];
  if (b) return [at(a, 0.02), `color-mix(in oklab, ${at(a, 0)}, ${at(b, 0)})`, at(b, -0.02)];
  const drift = a.h > 60 && a.h < 115 ? -11 : 11; // yellow leans to gold, not olive
  return [at(a, 0.03), at({ ...a, h: a.h + drift }, 0), at({ ...a, h: a.h + 2 * drift }, -0.03)];
}

/** A strong picture needs stronger small print. The other textures are kept quiet enough. */
export const isLoud = t => t.amount > 0.5 && t.texture === 'picture';

/** A space's whole background, as CSS. */
export function backdrop(theme, dark) {
  const [a, b, c] = stops(theme, dark);
  return `linear-gradient(165deg, ${a}, ${b} 50%, ${c})`;
}

/** Small solid marks: the dots at the bottom, folders and menus. */
export const dotColor = ({ colors: [{ h, v }] }) => {
  const c = Math.min(1, v * 1.65);
  return `light-dark(oklch(.54 ${round(0.17 * c)} ${h}), oklch(.77 ${round(0.13 * c)} ${h}))`;
};
export const ringColor = ({ colors: [{ h, v }] }) => {
  const c = Math.min(1, v * 1.65);
  return `light-dark(oklch(.5 ${round(0.16 * c)} ${h}), oklch(.8 ${round(0.11 * c)} ${h}))`;
};

// ---------- textures ----------

/**
 * CSS for a texture layer: [background, most opacity it may have].
 * The tiles are see-through shade and light, so they suit any color. `pic` is an image address.
 */
export function texture(theme, dark, pic) {
  const tile = Object.hasOwn(TILES, theme.texture) && TILES[theme.texture];
  if (tile) return [`url("textures/${theme.texture}.webp") 0 0 / ${tile[1]}px`, tile[2] * (dark ? 0.86 : 1)];
  if (theme.texture === 'grain') return ['url("textures/grain.webp") 0 0 / 128px 128px', 0.24];
  if (theme.texture === 'picture' && pic) { // veiled towards light or dark, so text stays readable on any part of it
    const veil = dark ? 'rgb(0 0 0 / .68)' : 'rgb(255 255 255 / .5)';
    return [`linear-gradient(${veil}, ${veil}), url("${pic}") center / cover no-repeat`, dark ? 0.75 : 0.5];
  }
  return null;
}
