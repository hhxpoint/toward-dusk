// Versioned save with an injected storage ({ get(key): string|null, set(key, string) }), so the same code runs on
// localStorage, Electron and wx.setStorageSync. Reads never throw: bad or old data is migrated or cleaned.

export const SAVE_KEY = 'toward-dusk.save';
export const SAVE_VERSION = 1;

export const CLOAKS = [
  { id: 'blue', need: 0, name: '旅人蓝', en: 'Wayfarer blue' },
  { id: 'ember', need: 300, name: '晚霞', en: 'Afterglow' },
  { id: 'moss', need: 900, name: '苔绿', en: 'Moss' },
  { id: 'dusk', need: 1800, name: '暮紫', en: 'Dusk' },
  { id: 'snow', need: 3200, name: '初雪', en: 'First snow' },
];

export function defaults() {
  return {
    v: SAVE_VERSION,
    best: { dist: 0, lit: 0, light: 0, hour: 15 },
    totals: { runs: 0, dist: 0, light: 0, lit: 0, time: 0 },
    settings: { sound: true, music: true, vibrate: true, quality: 'auto', lang: 'zh' },
    tutorialDone: false,
    cloak: 'blue',
    cloaks: ['blue'],
    places: {},
  };
}

const num = (v, d, lo = 0, hi = 1e12) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);

/** Bring any parsed object (any version, any garbage) to a valid current save. */
export function sanitize(raw) {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const b = raw.best || {};
  const t = raw.totals || {};
  const s = raw.settings || {};
  d.best.dist = num(b.dist, 0);
  d.best.lit = num(b.lit, 0);
  d.best.light = num(b.light, 0);
  d.best.hour = num(b.hour, 15, 0, 1e6);
  d.totals.runs = num(t.runs, 0);
  d.totals.dist = num(t.dist, 0);
  d.totals.light = num(t.light, 0);
  d.totals.lit = num(t.lit, 0);
  d.totals.time = num(t.time, 0);
  d.settings.sound = bool(s.sound, true);
  d.settings.music = bool(s.music, true);
  d.settings.vibrate = bool(s.vibrate, true);
  d.settings.quality = ['auto', 'low', 'medium', 'high'].includes(s.quality) ? s.quality : 'auto';
  d.settings.lang = s.lang === 'en' ? 'en' : 'zh';
  d.tutorialDone = bool(raw.tutorialDone, false);
  const known = new Set(CLOAKS.map((c) => c.id));
  d.cloaks = Array.isArray(raw.cloaks) ? raw.cloaks.filter((c) => known.has(c)) : ['blue'];
  if (!d.cloaks.includes('blue')) d.cloaks.unshift('blue');
  d.cloak = known.has(raw.cloak) && d.cloaks.includes(raw.cloak) ? raw.cloak : 'blue';
  if (raw.places && typeof raw.places === 'object') {
    for (const [k, v] of Object.entries(raw.places)) if (typeof k === 'string' && k.length < 24) d.places[k] = num(v, 0);
  }
  // version migrations go here (v0 had no `places`; nothing else to do yet)
  return d;
}

export class Save {
  constructor(storage) {
    this.storage = storage;
    this.lastError = null;
    this.data = this.load();
  }

  load() {
    try {
      const str = this.storage && this.storage.get(SAVE_KEY);
      if (!str) return defaults();
      return sanitize(JSON.parse(str));
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return defaults();
    }
  }

  write() {
    try {
      if (this.storage) this.storage.set(SAVE_KEY, JSON.stringify(this.data));
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return false;
    }
  }

  /** Fold a finished run into the save. Returns what is new, for the postcard. */
  recordRun(r) {
    const d = this.data;
    const res = { newBest: false, unlocked: [] };
    d.totals.runs += 1;
    d.totals.dist += r.dist;
    d.totals.light += r.light;
    d.totals.lit += r.lit;
    d.totals.time += r.time;
    if (r.dist > d.best.dist) {
      d.best.dist = r.dist;
      res.newBest = true;
    }
    d.best.lit = Math.max(d.best.lit, r.lit);
    d.best.light = Math.max(d.best.light, r.light);
    d.best.hour = Math.max(d.best.hour, r.hour);
    if (r.places) for (const z of r.places) d.places[z] = (d.places[z] || 0) + 1;
    for (const c of CLOAKS) {
      if (!d.cloaks.includes(c.id) && d.totals.light >= c.need) {
        d.cloaks.push(c.id);
        res.unlocked.push(c.id);
      }
    }
    this.write();
    return res;
  }
}

/** In-memory storage for tests and for platforms where storage fails. */
export function memoryStorage() {
  const m = new Map();
  return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, String(v)) };
}
