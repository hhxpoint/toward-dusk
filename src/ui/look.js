// The interface's look in one place: colours (sRGB 0..1, as CSS would write them), text styles (sizes in design px,
// i.e. CSS px at a UI scale of 1) and the screen measure.
//
// The language is healing's (index.html): white handwriting on the painting with a soft blue-black glow, serif type,
// generous letter-spacing, thin lines, no hard boxes; and, for the one physical object (the postcard), warm paper
// with soft ink-brown writing.

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

export const C = {
  paper: hex('#fff8ec'), // handwriting on the painting
  paperNight: hex('#fbefd9'), // the same, warmed for the night sky
  ink: hex('#5b4636'), // writing on paper
  inkSoft: hex('#8a7360'),
  inkFaint: hex('#b9a58e'),
  glow: hex('#0e1a28'), // the glow under the handwriting (healing: rgba(8,26,44))
  card: hex('#f6eee0'), // postcard paper
  cardShade: hex('#2a1e14'),
  bootInk: hex('#6b5544'), // the splash in web/index.html
  lampHi: hex('#ffe2a0'),
  lampLo: hex('#ffb257'),
  lampGlow: hex('#ffc56b'),
  sun: hex('#fff0c4'),
  sunGlow: hex('#ffcf7a'),
  sunLow: hex('#ffb070'),
  moon: hex('#eaf0ff'),
  moonGlow: hex('#a9bde9'),
  seal: hex('#b5523b'), // muted vermilion: the postmark's "new" lines
  postmark: hex('#4a5d7a'), // ink-blue postmark
  dot: hex('#f2b860'), // the breathing light (web splash)
  dotGlow: hex('#f6c46a'),
  hat: hex('#f3dfa6'),
  veil: hex('#0b1220'),
};

/** Cloak swatches (display colours) — the hero module owns the real cloth palette. */
export const CLOAK_SWATCH = {
  blue: hex('#3f5cab'),
  ember: hex('#d9774a'),
  moss: hex('#6c8c4c'),
  dusk: hex('#6a5a9c'),
  snow: hex('#eceff1'),
};

// font stacks: Songti on Apple, Noto/Source Han serif elsewhere, the old Windows serifs last
export const FONT_CJK = '"Songti SC","Noto Serif SC","Source Han Serif SC","Noto Serif CJK SC","STSong","SimSun",serif';
export const FONT_LATIN = 'Georgia,"Times New Roman","Noto Serif SC","Songti SC","STSong",serif';
export const FONT_NUM = 'Georgia,"Times New Roman","Noto Serif SC","Songti SC",serif';

/**
 * Text styles. size: design px; spacing: em (Chinese) / spacingEn: em (Latin); glow/halo: blur radii (design px) of
 * the wide glow and the tight halo baked beside every glyph; font: 'text' follows the language, 'cjk' is always the
 * Chinese serif, 'num' is the numeral face (Georgia's old-style figures).
 */
export const STYLES = {
  logo: { size: 58, weight: 500, spacing: 0.3, spacingEn: 0.3, font: 'cjk', glow: 18, halo: 4 },
  logoEn: { size: 12.5, weight: 400, spacing: 0.62, spacingEn: 0.62, font: 'latin', glow: 8, halo: 2.2 },
  sub: { size: 14.5, weight: 400, spacing: 0.46, spacingEn: 0.16, font: 'text', glow: 9, halo: 2.4 },
  prompt: { size: 15, weight: 400, spacing: 0.36, spacingEn: 0.16, font: 'text', glow: 10, halo: 2.6 },
  body: { size: 14, weight: 400, spacing: 0.16, spacingEn: 0.04, font: 'text', glow: 8, halo: 2.2 },
  small: { size: 12, weight: 400, spacing: 0.22, spacingEn: 0.08, font: 'text', glow: 7, halo: 2 },
  place: { size: 34, weight: 400, spacing: 0.62, spacingEn: 0.2, font: 'text', glow: 15, halo: 3.6 },
  line: { size: 15, weight: 400, spacing: 0.22, spacingEn: 0.05, font: 'text', glow: 9, halo: 2.4 },
  mtitle: { size: 26, weight: 400, spacing: 0.42, spacingEn: 0.12, font: 'text', glow: 12, halo: 3 },
  menu: { size: 17, weight: 400, spacing: 0.3, spacingEn: 0.08, font: 'text', glow: 9, halo: 2.5 },
  numL: { size: 30, weight: 400, spacing: 0, font: 'num', glow: 11, halo: 3 },
  numM: { size: 19, weight: 400, spacing: 0, font: 'num', glow: 9, halo: 2.5 },
  numS: { size: 13.5, weight: 400, spacing: 0, font: 'num', glow: 7, halo: 2 },
  numXL: { size: 54, weight: 400, spacing: 0, font: 'num', glow: 16, halo: 3.5 },
  unit: { size: 13, weight: 400, spacing: 0, spacingEn: 0, font: 'text', glow: 7, halo: 2 },
  card: { size: 19, weight: 500, spacing: 0.3, spacingEn: 0.06, font: 'text', glow: 0, halo: 0 },
  cardBody: { size: 13.5, weight: 400, spacing: 0.14, spacingEn: 0.03, font: 'text', glow: 0, halo: 0 },
  cardNum: { size: 15, weight: 400, spacing: 0, font: 'num', glow: 0, halo: 0 },
  stamp: { size: 10.5, weight: 500, spacing: 0.3, spacingEn: 0.12, font: 'text', glow: 0, halo: 0 },
};

/** Digits and the few symbols numbers need, pre-drawn per numeral style. */
export const NUM_CHARS = '0123456789+:/.,·';

/**
 * The UI scale: CSS px per design px, from the short side of the screen. Phones (~390 wide) are 1; a 720p desktop
 * window is ~1.34, 1080p ~1.7, 4K ~2.85. Never below 0.86 (a 320 px wide phone).
 */
export function uiScale(w, h) {
  const m = Math.min(w, h);
  return Math.max(0.86, Math.min(3, 0.58 + m * 0.00105));
}
