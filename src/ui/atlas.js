// Sprites for the interface: text and line icons drawn ONCE into 2D canvases (pages) and sampled by the quad batch.
//
// Every sprite carries three coverages in its colour channels, so one picture serves every context:
//   R = the glyph / line itself, G = a wide soft glow, B = a tight halo.
// The batch shader composites them with per-quad colours: white handwriting with an ink glow on the painting, or
// plain ink on paper. Nothing here runs per frame: a Sheet is built once per (language, scale) — time-sliced behind
// the loading screen — and uploaded once. A small DynSheet takes the few strings that depend on a run (the
// postcard's lines), drawn when they change.

import { FONT_CJK, FONT_LATIN, FONT_NUM } from './look.js';
import { ICONS } from './icons.js';

const GUTTER = 2;

function family(st, lang) {
  if (st.font === 'num') return FONT_NUM;
  if (st.font === 'cjk') return FONT_CJK;
  if (st.font === 'latin') return FONT_LATIN;
  return lang === 'en' ? FONT_LATIN : FONT_CJK;
}

const CJK_RE = /[⺀-鿿豈-﫿＀-￯　-〿]/;

/** Shared measuring/drawing helpers for one language and scale. */
class Painter {
  constructor(platform, lang, F) {
    this.platform = platform;
    this.lang = lang;
    this.F = F;
    this.scratch = null;
    this.sg = null;
    this.cw = 0;
    this.ch = 0;
  }

  ensureScratch(w, h) {
    if (this.scratch && this.cw >= w && this.ch >= h) return;
    const cw = Math.max(w, this.cw, 256);
    const ch = Math.max(h, this.ch, 128);
    if (!this.scratch) this.scratch = this.platform.createCanvas(cw, ch);
    else {
      this.scratch.width = cw;
      this.scratch.height = ch;
    }
    this.cw = cw;
    this.ch = ch;
    this.sg = this.scratch.getContext('2d');
  }

  /** Measure a text spec: fills spec.adv/asc/desc/pad (design px) and the glyph layout. */
  measureText(spec, styles) {
    const st = styles[spec.style];
    const F = this.F;
    this.ensureScratch(8, 8);
    const g = this.sg;
    const size = st.size;
    const spacingEm = this.lang === 'en' && st.spacingEn !== undefined ? st.spacingEn : st.spacing || 0;
    const spacing = spacingEm * size; // design px
    g.font = `${st.weight || 400} ${(size * F).toFixed(2)}px ${family(st, this.lang)}`;
    spec.font = g.font;
    const chars = Array.from(spec.text);
    const perGlyph = spacing > 0.01 && (CJK_RE.test(spec.text) || !('letterSpacing' in g));
    let adv;
    if (perGlyph) {
      spec.xs = [];
      let x = 0;
      for (let i = 0; i < chars.length; i++) {
        spec.xs.push(x);
        x += g.measureText(chars[i]).width / F + (i < chars.length - 1 ? spacing : 0);
      }
      adv = x;
      spec.chars = chars;
    } else {
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      adv = g.measureText(spec.text).width / F + spacing * Math.max(0, chars.length - 1);
      spec.chars = null;
    }
    spec.spacing = spacing;
    spec.adv = Math.max(1, adv);
    spec.asc = size * 0.98;
    spec.desc = size * 0.32;
    spec.mid = size * (st.font === 'num' ? 0.3 : spec.text && CJK_RE.test(spec.text) ? 0.37 : 0.33);
    spec.pad = Math.max(st.glow || 0, (st.halo || 0) * 1.6) + 2;
    spec.st = st;
    spec.bw = spec.adv + spec.pad * 2;
    spec.bh = spec.asc + spec.desc + spec.pad * 2;
  }

  measureIcon(spec) {
    const ic = ICONS[spec.icon];
    spec.ic = ic;
    spec.adv = ic.w;
    spec.pad = ic.pad !== undefined ? ic.pad : 10;
    spec.asc = ic.h / 2;
    spec.desc = ic.h / 2;
    spec.mid = 0;
    spec.st = { glow: spec.pad > 2 ? 8 : 0, halo: spec.pad > 2 ? 2.2 : 0 };
    spec.bw = ic.w + spec.pad * 2;
    spec.bh = ic.h + spec.pad * 2;
  }

  /** Draw a measured spec in white into the scratch canvas at (0,0); returns pixel size. */
  paintWhite(spec, wPx, hPx) {
    this.ensureScratch(wPx, hPx);
    const g = this.sg;
    const F = this.F;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.shadowColor = 'rgba(0,0,0,0)';
    g.shadowBlur = 0;
    g.clearRect(0, 0, wPx + 4, hPx + 4);
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    if (spec.ic) {
      g.setTransform(F, 0, 0, F, (spec.pad + 0) * F + 1, (spec.pad + 0) * F + 1);
      spec.ic.draw(g);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    g.font = spec.font;
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    const ox = spec.pad * F + 1;
    const oy = (spec.pad + spec.asc) * F + 1;
    if (spec.chars) {
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      for (let i = 0; i < spec.chars.length; i++) g.fillText(spec.chars[i], ox + spec.xs[i] * F, oy);
    } else {
      if ('letterSpacing' in g) g.letterSpacing = `${(spec.spacing * F).toFixed(2)}px`;
      g.fillText(spec.text, ox, oy);
      if ('letterSpacing' in g) g.letterSpacing = '0px';
    }
  }

  /** Composite the white scratch picture into `dst` at (x,y) as R glyph + G glow + B halo. */
  composite(dst, spec, x, y, wPx, hPx) {
    const sg = this.sg;
    const F = this.F;
    const st = spec.st;
    const passes = [];
    if (st.glow > 0) passes.push(['rgb(0,255,0)', st.glow * F, Math.max(0.6, st.glow * 0.08) * F]);
    if (st.halo > 0) passes.push(['rgb(0,0,255)', st.halo * F, 0]);
    passes.push(['rgb(255,0,0)', 0, 0]);
    dst.save();
    dst.globalCompositeOperation = 'lighter';
    for (const [col, blur, dy] of passes) {
      sg.globalCompositeOperation = 'source-in';
      sg.fillStyle = col;
      sg.fillRect(0, 0, wPx, hPx);
      sg.globalCompositeOperation = 'source-over';
      if (blur > 0) {
        dst.shadowColor = col;
        dst.shadowBlur = blur;
        dst.shadowOffsetX = 0;
        dst.shadowOffsetY = dy;
      } else {
        dst.shadowColor = 'rgba(0,0,0,0)';
        dst.shadowBlur = 0;
        dst.shadowOffsetY = 0;
      }
      dst.drawImage(this.scratch, 0, 0, wPx, hPx, x, y, wPx, hPx);
    }
    dst.restore();
  }
}

function makeSprite(spec, F, page, x, y, wPx, hPx, PW, PH) {
  const icon = !!spec.ic;
  return {
    key: spec.key,
    page,
    u0: x / PW,
    v0: y / PH,
    u1: (x + wPx) / PW,
    v1: (y + hPx) / PH,
    w: wPx / F, // image size in design px (incl. glow padding)
    h: hPx / F,
    // offset from the anchor to the image's top-left: text anchors at the left end of its baseline, icons at
    // their centre
    ox: icon ? -(spec.adv / 2 + spec.pad) - 1 / F : -spec.pad - 1 / F,
    oy: icon ? -(spec.bh / 2) - 1 / F : -(spec.pad + spec.asc) - 1 / F,
    adv: spec.adv,
    asc: spec.asc,
    desc: spec.desc,
    mid: spec.mid,
    iw: icon ? spec.ic.w : spec.adv,
    ih: icon ? spec.ic.h : spec.asc + spec.desc,
  };
}

function canvasTexture(THREE, canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * A built set of sprites for one language and scale: one to three pages of up to 2048 px.
 * Build with `sheet.job(specs)` (a generator: yields between sprites), then `sheet.get(key)`.
 */
export class Sheet {
  constructor(env, lang, F) {
    this.env = env;
    this.lang = lang;
    this.F = F;
    this.pages = []; // { canvas, g, tex, w, h }
    this.sprites = new Map();
    this.ready = false;
    this.painter = new Painter(env.platform, lang, F);
  }

  get(key) {
    return this.sprites.get(key) || null;
  }

  *job(specs) {
    const { THREE, styles } = this.env;
    const F = this.F;
    const P = this.painter;
    const maxW = Math.min(2048, this.env.maxTex || 2048);
    const maxH = maxW;
    // 1. measure
    for (const s of specs) {
      if (s.icon) P.measureIcon(s);
      else P.measureText(s, styles);
      s.wPx = Math.ceil(s.bw * F) + 2;
      s.hPx = Math.ceil(s.bh * F) + 2;
      if (s.wPx > maxW) s.wPx = maxW; // never happens at sane scales; clipped rather than lost
    }
    // 2. pack: shelves, tallest first
    const order = specs.slice().sort((a, b) => b.hPx - a.hPx || b.wPx - a.wPx);
    const pages = [{ w: maxW, h: 0, shelfY: 0, shelfH: 0, x: 0 }];
    for (const s of order) {
      let pg = pages[pages.length - 1];
      if (pg.x + s.wPx > maxW) {
        pg.shelfY += pg.shelfH + GUTTER;
        pg.shelfH = 0;
        pg.x = 0;
      }
      if (pg.shelfY + s.hPx > maxH) {
        pg = { w: maxW, h: 0, shelfY: 0, shelfH: 0, x: 0 };
        pages.push(pg);
      }
      s.page = pages.length - 1;
      s.x = pg.x;
      s.y = pg.shelfY;
      pg.x += s.wPx + GUTTER;
      pg.shelfH = Math.max(pg.shelfH, s.hPx);
      pg.h = Math.max(pg.h, pg.shelfY + pg.shelfH);
    }
    if (pages.length > 3) throw new Error('ui atlas overflow');
    // 3. pages (heights trimmed to what is used)
    for (const p of pages) {
      const w = p.w;
      const h = Math.max(8, Math.ceil((p.h + GUTTER) / 8) * 8);
      const canvas = this.env.platform.createCanvas(w, h);
      const g = canvas.getContext('2d');
      this.pages.push({ canvas, g, tex: null, w, h });
    }
    yield;
    // 4. draw
    for (const s of specs) {
      const pg = this.pages[s.page];
      P.paintWhite(s, s.wPx, s.hPx);
      P.composite(pg.g, s, s.x, s.y, s.wPx, s.hPx);
      this.sprites.set(s.key, makeSprite(s, F, s.page, s.x, s.y, s.wPx, s.hPx, pg.w, pg.h));
      yield;
    }
    for (const pg of this.pages) {
      pg.tex = canvasTexture(THREE, pg.canvas);
      pg.tex.needsUpdate = true;
    }
    this.ready = true;
  }

  /**
   * Hand the pages to the GPU now (one page per call, so a rebuild never uploads everything in one frame).
   * With `release`, the 2D canvas is shrunk afterwards: static pages are never redrawn, and on phones the memory is
   * worth more than the ability to re-upload. Returns true when every page is on the GPU.
   */
  uploadStep(renderer, release) {
    for (const pg of this.pages) {
      if (pg.uploaded) continue;
      if (renderer && renderer.initTexture) renderer.initTexture(pg.tex);
      pg.uploaded = true;
      if (release && renderer && renderer.initTexture) {
        pg.canvas.width = 1;
        pg.canvas.height = 1;
      }
      return false;
    }
    return true;
  }

  dispose() {
    for (const pg of this.pages) {
      if (pg.tex) pg.tex.dispose();
      if (pg.canvas) {
        pg.canvas.width = 1;
        pg.canvas.height = 1;
      }
    }
    this.pages.length = 0;
    this.sprites.clear();
    if (this.painter.scratch) {
      this.painter.scratch.width = 1;
      this.painter.scratch.height = 1;
      this.painter.scratch = null;
    }
  }

  /** The scratch canvas is only needed while building. */
  dropScratch() {
    if (this.painter.scratch) {
      this.painter.scratch.width = 1;
      this.painter.scratch.height = 1;
      this.painter.scratch = null;
      this.painter.cw = 0;
      this.painter.ch = 0;
    }
  }
}

/**
 * One page for strings that depend on the run (the postcard's lines, the title's record, short notes).
 * `text(key, str, style)` returns a sprite, drawing it if `str` changed; the page is uploaded at most once a frame.
 */
export class DynSheet {
  constructor(env, lang, F) {
    this.env = env;
    this.lang = lang;
    this.F = F;
    this.painter = new Painter(env.platform, lang, F);
    const W = Math.min(2048, env.maxTex || 2048);
    const H = Math.min(W, F > 2.6 ? 2048 : 1024);
    this.w = W;
    this.h = H;
    this.canvas = env.platform.createCanvas(W, H);
    this.g = this.canvas.getContext('2d');
    this.tex = canvasTexture(env.THREE, this.canvas);
    this.tex.needsUpdate = true;
    this.entries = new Map();
    this.x = 0;
    this.shelfY = 0;
    this.shelfH = 0;
    this.dirty = false;
    this.resetThisFrame = false;
  }

  reset() {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.w, this.h);
    this.entries.clear();
    this.x = 0;
    this.shelfY = 0;
    this.shelfH = 0;
    this.dirty = true;
  }

  _alloc(wPx, hPx) {
    if (this.x + wPx > this.w) {
      this.shelfY += this.shelfH + GUTTER;
      this.shelfH = 0;
      this.x = 0;
    }
    if (this.shelfY + hPx > this.h || wPx > this.w) return null;
    const at = { x: this.x, y: this.shelfY };
    this.x += wPx + GUTTER;
    this.shelfH = Math.max(this.shelfH, hPx);
    return at;
  }

  text(key, str, style) {
    const e = this.entries.get(key);
    if (e && e.str === str && e.style === style) return e.sprite;
    if (!str) return null;
    const spec = { key, text: str, style };
    const P = this.painter;
    P.measureText(spec, this.env.styles);
    const F = this.F;
    const wPx = Math.min(this.w, Math.ceil(spec.bw * F) + 2);
    const hPx = Math.ceil(spec.bh * F) + 2;
    let at = this._alloc(wPx, hPx);
    if (!at) {
      if (this.resetThisFrame) return null;
      this.reset();
      this.resetThisFrame = true;
      at = this._alloc(wPx, hPx);
      if (!at) return null;
    }
    P.paintWhite(spec, wPx, hPx);
    P.composite(this.g, spec, at.x, at.y, wPx, hPx);
    const sprite = makeSprite(spec, F, 2, at.x, at.y, wPx, hPx, this.w, this.h);
    this.entries.set(key, { str, style, sprite });
    this.dirty = true;
    return sprite;
  }

  /** End of frame: hand changed pixels to the GPU. */
  flush() {
    this.resetThisFrame = false;
    if (this.dirty) {
      this.tex.needsUpdate = true;
      this.dirty = false;
    }
  }

  dispose() {
    this.tex.dispose();
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.entries.clear();
  }
}
