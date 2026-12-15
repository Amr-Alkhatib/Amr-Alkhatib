// Shared helpers for the profile cards: config, colours, text, fonts, icons and the animation timeline.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

export const DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(DIR, '..');
const require = createRequire(import.meta.url);

export async function loadConfig() {
  return JSON.parse(await readFile(path.join(DIR, 'config.json'), 'utf8'));
}

// ---------- colours ----------
const hexToRgb = (h) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbToHex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const toLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const fromLin = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
function toOklab(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return rgbToHex([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(fromLin));
}
export function mix(a, b, t) { const A = toOklab(a), B = toOklab(b); return fromOklab(A.map((v, i) => v + (B[i] - v) * t)); }
// a colour at position t (0..1) along a ramp of stops
export function ramp(stops, t) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}

export function themes(config) {
  const out = {};
  for (const mode of ['light', 'dark']) {
    const c = config.colors[mode];
    out[mode] = { mode, bg: c.card, border: c.border, text: c.text, muted: c.secondary, sq: c.squares,
      // 7 shades of the accent for the photo, from just above "empty" to full
      shades: Array.from({ length: 7 }, (_, i) => ramp(c.squares, (i + 1) / 7)),
      // inner panels (behind the photo, the name, chips) sit one small step off the card
      panel: mix(c.card, c.squares[0], 0.6) };
  }
  return out;
}

// ---------- text ----------
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const CHAR_W = 0.6;                       // JetBrains Mono advance width, in em
export const textWidth = (s, size) => [...String(s)].length * size * CHAR_W;
export function wrap(text, maxChars, maxLines = Infinity) {
  const words = String(text).split(/\s+/).filter(Boolean), lines = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if ((line + ' ' + w).length <= maxChars) line += ' ' + w;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > maxChars - 1) last = last.slice(0, last.lastIndexOf(' ') > 0 ? last.lastIndexOf(' ') : maxChars - 1);
    kept[maxLines - 1] = last.replace(/[,.;:]?$/, '…');
    return kept;
  }
  return lines;
}
export const fit = (s, maxChars) => ([...s].length <= maxChars ? s : [...s].slice(0, maxChars - 1).join('') + '…');
export const shortHash = (text) => createHash('sha1').update(text).digest('hex').slice(0, 7);
export const fmt = (n) => Number(n).toLocaleString('en-US');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const month = (iso) => MON[Number(iso.slice(5, 7)) - 1];
export const shortDate = (iso) => `${month(iso)} ${Number(iso.slice(8, 10))}`;
export const longDate = (iso) => `${shortDate(iso)}, ${iso.slice(0, 4)}`;
export function range(a, b) {
  if (!a) return '';
  if (a === b) return longDate(a);
  return a.slice(0, 4) === b.slice(0, 4) ? `${shortDate(a)} – ${longDate(b)}` : `${longDate(a)} – ${longDate(b)}`;
}

// deterministic random numbers, so a render with the same data gives the same file
export function rng(seedText) {
  let s = parseInt(createHash('sha1').update(seedText).digest('hex').slice(0, 8), 16) >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- 5x7 pixel font ----------
const G = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', B: '####.|#...#|#...#|####.|#...#|#...#|####.', C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.', E: '#####|#....|#....|####.|#....|#....|#####', F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.###.', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#', I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..', K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', N: '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#', O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....', Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.', T: '#####|..#..|..#..|..#..|..#..|..#..|..#..', U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..', W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.', X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  0: '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', 1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.', 2: '.###.|#...#|....#|...#.|..#..|.#...|#####',
  3: '#####|...#.|..#..|...#.|....#|#...#|.###.', 4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', 5: '#####|#....|####.|....#|....#|#...#|.###.',
  6: '..##.|.#...|#....|####.|#...#|#...#|.###.', 7: '#####|....#|...#.|..#..|.#...|.#...|.#...', 8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  9: '.###.|#...#|#...#|.####|....#|...#.|.##..', '-': '.....|.....|.....|.###.|.....|.....|.....', '.': '.....|.....|.....|.....|.....|.##..|.##..',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
};
// the name as a set of lit cells: [{col, row}], and its width in columns
export function pixelName(name) {
  const cells = []; let col = 0;
  for (const ch of name.toUpperCase()) {
    const g = (G[ch] || G[' ']).split('|');
    g.forEach((row, r) => [...row].forEach((c, k) => { if (c === '#') cells.push({ col: col + k, row: r }); }));
    col += 6;
  }
  return { cells, width: Math.max(0, col - 1) };
}

// ---------- fonts ----------
const FONT_FILES = { 400: 'jetbrains-mono-latin-400-normal.woff2', 700: 'jetbrains-mono-latin-700-normal.woff2' };
const fontCache = {};
async function fontBuffer(weight) {
  if (!fontCache[weight]) fontCache[weight] = readFile(require.resolve('@fontsource/jetbrains-mono/files/' + FONT_FILES[weight]));
  return fontCache[weight];
}
async function fontFaces(chars) {
  const out = [];
  for (const weight of [400, 700]) {
    const text = [...chars[weight]].join('');
    if (!text.trim()) continue;
    const sub = await subsetFont(await fontBuffer(weight), text, { targetFormat: 'woff2' });
    out.push(`@font-face{font-family:J;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format("woff2")}`);
  }
  return out.join('');
}

// ---------- icons ----------
// simple-icons logos are filled 24x24 paths; the ones it lacks are drawn as simple line icons
const LINE_ICONS = {
  linkedin: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 10.5V17M8 7.2v.1M12 17v-6.5M12 13.5a2.5 2.5 0 0 1 5 0V17',
  email: 'M4 5.5h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM3.5 6.5 12 13l8.5-6.5',
  website: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z',
  playwright: 'M3 5h18v14H3zM3 9h18M6 7h.1M8.5 7h.1M10.5 12v5l4.5-2.5z',
  code: 'M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15',
  repo: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6',
};
// brand colours for the line icons, where a brand has one
const LINE_HEX = { linkedin: '#0A66C2', playwright: '#2EAD33' };

// WCAG contrast between two colours
const lum = (hex) => { const [r, g, b] = hexToRgb(hex).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// a logo's own colour, unless it would be hard to see on this background
export const brandOn = (hex, bg, fallback) => (hex && contrast(hex, bg) >= 1.9 ? hex : fallback);
export function icon(slug) {
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  const si = simpleIcons[key];
  if (si) return { kind: 'fill', path: si.path, title: si.title, hex: '#' + si.hex };
  return { kind: 'line', path: LINE_ICONS[slug] || LINE_ICONS.code, title: slug, hex: LINE_HEX[slug] || null };
}
// an icon placed at (x, y) with size s, in colour c
export function iconSvg(ic, x, y, s, c, cls = '') {
  const k = s / 24, attrs = cls ? ` class="${cls}"` : '';
  return ic.kind === 'fill'
    ? `<path${attrs} transform="translate(${x} ${y}) scale(${k})" fill="${c}" d="${ic.path}"/>`
    : `<path${attrs} transform="translate(${x} ${y}) scale(${k})" fill="none" stroke="${c}" stroke-width="${(1.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" d="${ic.path}"/>`;
}

// ---------- cards ----------
// A card collects its text (for the font subset) and its animations. Every animation runs on the card's own loop of T
// seconds: an element is hidden until its start time, builds in, holds, and everything clears together at T - 1.5 s.
// Without animation (prefers-reduced-motion, or a viewer that ignores CSS) every element shows its finished state.
export class Card {
  constructor({ w, h, T = 12, theme }) {
    Object.assign(this, { w, h, T, th: theme, Tc: T - 1.5 });
    this.chars = { 400: new Set(), 700: new Set() };
    this.kf = new Map(); this.css = [];
  }
  pct(t) { return (Math.max(0, Math.min(this.T, t)) / this.T * 100).toFixed(2).replace(/\.?0+$/, '') + '%'; }
  // returns a class name for an animation of `type` starting at time t (rounded to 20 ms so equal starts share CSS)
  anim(type, t, opts = {}) {
    t = Math.round(t * 50) / 50;
    const key = type + '|' + t + '|' + JSON.stringify(opts);
    if (this.kf.has(key)) return this.kf.get(key);
    const name = 'a' + this.kf.size.toString(36);
    this.kf.set(key, name);
    const p = (x) => this.pct(x), T = this.T, Tc = this.Tc;
    let frames, extra = '';
    if (type === 'pop') {
      frames = `0%,${p(t)}{opacity:0;transform:scale(.25)}${p(t + 0.16)}{opacity:1;transform:scale(1.18)}${p(t + 0.3)},${p(Tc)}{opacity:1;transform:scale(1)}${p(Tc + 0.35)},100%{opacity:0;transform:scale(.25)}`;
      extra = 'transform-box:fill-box;transform-origin:center;';
    } else if (type === 'fade') {
      const dy = opts.dy ?? 6;
      frames = `0%,${p(t)}{opacity:0;transform:translateY(${dy}px)}${p(t + 0.45)},${p(Tc)}{opacity:1;transform:translateY(0)}${p(Tc + 0.35)},100%{opacity:0;transform:translateY(0)}`;
    } else if (type === 'show') {     // appears at once (typed characters)
      frames = `0%,${p(t)}{opacity:0}${p(t + 0.02)},${p(Tc)}{opacity:1}${p(Tc + 0.35)},100%{opacity:0}`;
    } else if (type === 'flip') {
      frames = `0%,${p(t)}{opacity:0;transform:scaleX(0)}${p(t + 0.05)}{opacity:1}${p(t + 0.38)},${p(Tc)}{opacity:1;transform:scaleX(1)}${p(Tc + 0.35)},100%{opacity:0;transform:scaleX(0)}`;
      extra = 'transform-box:fill-box;transform-origin:center;';
    } else if (type === 'drop') {
      frames = `0%,${p(t)}{opacity:0;transform:translateY(-${opts.h ?? 60}px)}${p(t + 0.28)}{opacity:1;transform:translateY(2px)}${p(t + 0.38)},${p(Tc)}{opacity:1;transform:translateY(0)}${p(Tc + 0.35)},100%{opacity:0;transform:translateY(0)}`;
    } else if (type === 'grow') {     // scales up from the top edge
      frames = `0%,${p(t)}{transform:scaleY(0)}${p(t + (opts.d ?? 0.3))},${p(Tc)}{transform:scaleY(1);opacity:1}${p(Tc + 0.35)},100%{transform:scaleY(1);opacity:0}`;
      extra = 'transform-box:fill-box;transform-origin:50% 0;';
    } else if (type === 'growx') {    // fills in from the left edge
      frames = `0%,${p(t)}{transform:scaleX(0)}${p(t + (opts.d ?? 0.3))},${p(Tc)}{transform:scaleX(1);opacity:1}${p(Tc + 0.35)},100%{transform:scaleX(1);opacity:0}`;
      extra = 'transform-box:fill-box;transform-origin:0 50%;';
    } else if (type === 'fill') {     // colour change at t; pair it with pop for the clear
      frames = `0%,${p(t)}{fill:${opts.from}}${p(t + 0.3)},100%{fill:${opts.to}}`;
    } else if (type === 'sweep') {    // a soft light that crosses once from t to t + d
      frames = `0%,${p(t)}{opacity:0;transform:translateX(0)}${p(t + 0.05)}{opacity:1}${p(t + opts.d - 0.05)}{opacity:1}${p(t + opts.d)},100%{opacity:0;transform:translateX(${opts.dx}px)}`;
    } else throw new Error('unknown animation ' + type);
    this.css.push(`.${name}{animation:${name} ${T}s linear infinite;${extra}}@keyframes ${name}{${frames}}`);
    return name;
  }
  // several animations on one element
  cls(...names) { return names.filter(Boolean).join(' '); }
  // text, recorded for the font subset
  text(x, y, str, { size = 20, weight = 400, fill = this.th.text, anchor = 'start', cls = '', extra = '' } = {}) {
    str = String(str);
    for (const ch of str) this.chars[weight].add(ch);
    const a = anchor === 'start' ? '' : ` text-anchor="${anchor}"`;
    const w = weight === 400 ? '' : ` font-weight="${weight}"`;
    const c = cls ? ` class="${cls}"` : '';
    return `<text x="${x}" y="${y}" font-size="${size}"${w} fill="${fill}"${a}${c}${extra}>${esc(str)}</text>`;
  }
  // a small "Sample data" tag in the top-right corner
  sampleTag() {
    const label = 'Sample data', size = 14, w = textWidth(label, size) + 20;
    return `<g><rect x="${this.w - w - 20}" y="18" width="${w}" height="26" rx="5" fill="none" stroke="${this.th.muted}" stroke-dasharray="3 3"/>` +
      this.text(this.w - 30, 36, label, { size, fill: this.th.muted, anchor: 'end' }) + '</g>';
  }
  async svg(body, { title, desc, frame = true }) {
    const fonts = await fontFaces(this.chars);
    const style = `${fonts}text{font-family:J,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}${this.css.join('')}` +
      `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
    // the card is filled with GitHub's own page colour and has no outline, so it melts into the README
    const bg = frame ? `<rect width="${this.w}" height="${this.h}" fill="${this.th.bg}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-labelledby="t d">` +
      `<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc><style>${style}</style>${bg}${body}</svg>\n`;
  }
}
