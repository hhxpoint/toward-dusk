// Sound, all synthesized in code — no files, no samples. Three layers on one master bus:
//
//   music    a slow pentatonic piece that changes its instruments with the hour (bright piano and harp by day,
//            strings at dusk, a music box and long strings at night); scheduled a bar ahead, never a hard cut
//   ambience wind (filtered noise, follows the run), birds by day, water in the brook, crickets at night
//   effects  one short voice per event: a chime for light, a warm bell for a lantern, wood and cloth for the body
//
// Everything degrades to silence when there is no AudioContext (an old phone, a headless browser, a mini-game
// runtime without WebAudio). Nothing here allocates per frame.

const SCALE = [0, 2, 4, 7, 9]; // the pentatonic degrees, in semitones
const semi = (n) => 440 * Math.pow(2, (n - 69) / 12); // midi -> Hz

/** A short noise buffer, made once, reused by every noise voice. */
function noiseBuffer(ac, seconds = 2) {
  const n = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    // pinkish: a leaky integrator over white noise reads like air rather than hiss
    const w = Math.random() * 2 - 1;
    last = 0.97 * last + 0.03 * w;
    d[i] = last * 3.2;
  }
  return buf;
}

export function createAudio({ platform, game, save, world }) {
  let ac = null;
  let master = null;
  let musicBus = null;
  let ambBus = null;
  let sfxBus = null;
  let noise = null;
  let unlocked = false;
  let failed = false;
  let muted = false;
  let musicOn = true;
  let t = 0;

  // scheduler state
  let nextBar = 0;
  let bar = 0;
  let lastCollect = 0;
  let collectStreak = 0;
  let lastHourBand = -1;
  let tension = 0; // 0 calm .. 1 a stumble just happened

  // ambience voices (created on unlock)
  let windGain = null;
  let windFilter = null;
  let waterGain = null;
  let cricketGain = null;
  let birdTimer = 0;
  let cricketTimer = 0;

  const settings = () => (save && save.data && save.data.settings) || {};

  function unlock() {
    if (unlocked || failed) return;
    try {
      const ctx = platform.audioContext ? platform.audioContext() : null;
      if (!ctx) {
        failed = true;
        return;
      }
      ac = ctx;
      if (ac.state === 'suspended' && ac.resume) ac.resume();
      noise = noiseBuffer(ac);

      master = ac.createGain();
      master.gain.value = 0.9;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 3;
      comp.attack.value = 0.01;
      comp.release.value = 0.3;
      master.connect(comp);
      comp.connect(ac.destination);

      musicBus = ac.createGain();
      musicBus.gain.value = 0.34;
      musicBus.connect(master);
      ambBus = ac.createGain();
      ambBus.gain.value = 0.3;
      ambBus.connect(master);
      sfxBus = ac.createGain();
      sfxBus.gain.value = 0.75;
      sfxBus.connect(master);

      // wind: noise through a low-pass that opens with speed
      const wsrc = ac.createBufferSource();
      wsrc.buffer = noise;
      wsrc.loop = true;
      windFilter = ac.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.6;
      windGain = ac.createGain();
      windGain.gain.value = 0.0;
      wsrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ambBus);
      wsrc.start();

      // water: noise, band-passed higher, silent unless the road is in the brook
      const bsrc = ac.createBufferSource();
      bsrc.buffer = noise;
      bsrc.loop = true;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 0.8;
      waterGain = ac.createGain();
      waterGain.gain.value = 0;
      bsrc.connect(bp);
      bp.connect(waterGain);
      waterGain.connect(ambBus);
      bsrc.start();

      // crickets: a very narrow high band, gated in update
      const csrc = ac.createBufferSource();
      csrc.buffer = noise;
      csrc.loop = true;
      const hp = ac.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 4200;
      hp.Q.value = 14;
      cricketGain = ac.createGain();
      cricketGain.gain.value = 0;
      csrc.connect(hp);
      hp.connect(cricketGain);
      cricketGain.connect(ambBus);
      csrc.start();

      unlocked = true;
      applyMute();
    } catch {
      failed = true;
      ac = null;
    }
  }

  function applyMute() {
    if (!ac) return;
    const s = settings();
    musicOn = s.music !== false;
    muted = s.sound === false;
    const now = ac.currentTime;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, now, 0.05);
    if (musicBus) musicBus.gain.setTargetAtTime(musicOn && !muted ? 0.34 : 0, now, 0.4);
  }

  // ------------------------------------------------------------------ voices
  /** One plucked / struck note. kind: 'piano' | 'harp' | 'box' | 'string' */
  function note(when, freq, dur, vel, kind, dest) {
    if (!ac) return;
    const g = ac.createGain();
    const osc = ac.createOscillator();
    const out = dest || musicBus;
    let type = 'triangle';
    let attack = 0.008;
    let release = dur;
    let cutoff = 3800;
    if (kind === 'harp') {
      type = 'sawtooth';
      attack = 0.004;
      cutoff = 2600;
    } else if (kind === 'box') {
      type = 'sine';
      attack = 0.002;
      cutoff = 5200;
    } else if (kind === 'string') {
      type = 'sawtooth';
      attack = 0.35;
      release = dur * 1.6;
      cutoff = 1200;
    }
    osc.type = type;
    osc.frequency.value = freq;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, when);
    lp.frequency.exponentialRampToValueAtTime(Math.max(220, cutoff * 0.35), when + Math.max(0.08, dur));
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + release);
    osc.connect(lp);
    lp.connect(g);
    g.connect(out);
    osc.start(when);
    osc.stop(when + release + 0.05);
  }

  function bell(when, freq, vel) {
    if (!ac) return;
    // a warm stone-lantern chime: a fundamental and two partials, long decay
    const partials = [1, 2.01, 2.98];
    for (let i = 0; i < partials.length; i++) {
      const g = ac.createGain();
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * partials[i];
      const amp = vel / (1 + i * 1.7);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(amp, when + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 1.6 + i * 0.4);
      o.connect(g);
      g.connect(sfxBus);
      o.start(when);
      o.stop(when + 2.2);
    }
  }

  function burst(when, dur, gain, freq, q, type) {
    if (!ac) return;
    const s = ac.createBufferSource();
    s.buffer = noise;
    const f = ac.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(gain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    s.connect(f);
    f.connect(g);
    g.connect(sfxBus);
    s.start(when);
    s.stop(when + dur + 0.02);
  }

  /** A short tonal blip (jump, slide, turn, pickup). */
  function blip(when, from, to, dur, vel, type) {
    if (!ac) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, to), when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vel, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(sfxBus);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  // ------------------------------------------------------------------ music
  /** Which band of the day we are in: 0 afternoon, 1 golden, 2 dusk, 3 night, 4 dawn. */
  function hourBand(h) {
    if (h < 17.0) return 0;
    if (h < 18.4) return 1;
    if (h < 19.7) return 2;
    if (h < 23.5) return 3;
    return 4;
  }

  const BAND = [
    // afternoon: bright, sparse, a harp and a piano
    { root: 62, chord: [0, 4, 7, 11], inst: 'piano', rate: 1.0, voices: 3 },
    // golden hour: warmer, a little slower
    { root: 60, chord: [0, 3, 7, 10], inst: 'harp', rate: 0.85, voices: 3 },
    // dusk: strings come in, the piece opens up
    { root: 57, chord: [0, 5, 7, 12], inst: 'string', rate: 0.7, voices: 4 },
    // night: a music box, wide and slow
    { root: 55, chord: [0, 3, 7, 10], inst: 'box', rate: 0.55, voices: 3 },
    // dawn: back to the harp, hopeful
    { root: 60, chord: [0, 2, 7, 9], inst: 'harp', rate: 0.9, voices: 3 },
  ];

  function scheduleBar(when, bandIdx) {
    const b = BAND[bandIdx];
    const barSeconds = 4.4 / b.rate;
    // a bass note on the downbeat
    note(when, semi(b.root - 12), barSeconds * 0.9, 0.13, b.inst === 'box' ? 'box' : 'piano');
    // the chord, spread
    for (let i = 1; i < b.chord.length; i++) {
      const deg = b.chord[i];
      note(when + i * 0.06, semi(b.root + deg), barSeconds * 0.6, 0.06, b.inst);
    }
    // a pentatonic line over it, sparse and unhurried
    const beats = 4;
    for (let k = 0; k < b.voices; k++) {
      const pos = (k + (bar % 2)) % beats;
      const oct = (k % 3 === 1 ? 12 : 0) + (k % 4 === 2 ? 24 : 0);
      const deg = SCALE[(k * 2 + bar) % SCALE.length];
      note(when + (pos * barSeconds) / beats, semi(b.root + deg + oct), 0.9 + Math.random() * 0.6, 0.05 + Math.random() * 0.03, b.inst);
    }
    return barSeconds;
  }

  // ------------------------------------------------------------------ API
  return {
    unlock,

    onEvent(type, p) {
      if (!ac || muted) return;
      const now = ac.currentTime;
      if (type === 'collect') {
        // a wind chime that climbs while he keeps collecting
        const gap = now - lastCollect;
        collectStreak = gap < 0.7 ? Math.min(7, collectStreak + 1) : 0;
        lastCollect = now;
        const deg = SCALE[collectStreak % SCALE.length];
        blip(now, semi(74 + deg), semi(74 + deg), 0.16, 0.16, 'sine');
        blip(now + 0.02, semi(86 + deg), semi(86 + deg), 0.1, 0.07, 'sine');
      } else if (type === 'lanternLit') {
        bell(now, semi(60), 0.34);
        bell(now + 0.12, semi(67), 0.22);
      } else if (type === 'jump') {
        burst(now, 0.09, 0.06, 900, 1.2);
        blip(now, 320, 520, 0.1, 0.05);
      } else if (type === 'land' && p && p.air > 0.3) {
        burst(now, 0.12, 0.1, 260, 0.9, 'lowpass');
      } else if (type === 'slide') {
        burst(now, 0.34, 0.09, 1500, 0.7, 'bandpass');
      } else if (type === 'turn') {
        blip(now, 420, 300, 0.09, 0.05, 'triangle');
      } else if (type === 'stumble') {
        tension = 1;
        burst(now, 0.22, 0.16, 240, 0.8, 'lowpass');
        blip(now, 180, 90, 0.3, 0.09, 'triangle');
      } else if (type === 'hatBack') {
        // the swallow: a rising arpeggio
        for (let i = 0; i < 4; i++) blip(now + i * 0.07, semi(76 + i * 3), semi(76 + i * 3), 0.16, 0.06, 'sine');
      } else if (type === 'power') {
        for (let i = 0; i < 3; i++) blip(now + i * 0.05, semi(72 + i * 4), semi(72 + i * 4), 0.2, 0.06, 'sine');
      } else if (type === 'powerEnd' && p && p.broken) {
        burst(now, 0.25, 0.12, 1200, 0.6);
      } else if (type === 'crash') {
        tension = 1;
        burst(now, 0.4, 0.2, 180, 0.7, 'lowpass');
      } else if (type === 'state' && p && p.to === 'over') {
        tension = 1;
      }
    },

    setMuted(sound, music) {
      const s = settings();
      if (typeof sound === 'boolean') s.sound = sound;
      if (typeof music === 'boolean') s.music = music;
      applyMute();
    },

    update(dt, info) {
      if (!ac || failed) return;
      t += dt;
      const g = info && info.game ? info.game : game;
      const w = info && info.world ? info.world : world;
      const st = g.state;
      const running = st === 'run' || st === 'intro';
      const speed = running && g.runner ? g.runner.speed : 0;
      const hour = w && w.field ? w.field.hour : g.hour;
      const zone = g.zone && g.zone.id ? g.zone.id : String(g.zone || 'meadow');

      tension = Math.max(0, tension - dt * 0.35);

      // --- ambience ---------------------------------------------------------------------------------
      const now = ac.currentTime;
      const night = Math.min(1, Math.max(0, (hour - 18.6) / 2.4));
      if (windGain) {
        const target = running ? 0.1 + Math.min(0.35, speed / 40) : 0.05;
        windGain.gain.setTargetAtTime(muted ? 0 : target, now, 0.6);
        if (windFilter) windFilter.frequency.setTargetAtTime(running ? 380 + speed * 26 : 300, now, 0.5);
      }
      if (waterGain) waterGain.gain.setTargetAtTime(muted ? 0 : zone === 'brook' || zone === 'lake' ? 0.16 : 0, now, 1.2);
      if (cricketGain) {
        // a slow pulse rather than a constant hiss
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
        cricketGain.gain.setTargetAtTime(night > 0.35 && st !== 'boot' ? 0.05 * night * (0.4 + 0.6 * pulse) : 0, now, 0.5);
      }
      birdTimer -= dt;
      if (birdTimer <= 0) {
        birdTimer = 3 + Math.random() * 9;
        if (night < 0.5 && st !== 'boot' && ac) {
          // two or three bright notes, a bird somewhere off the road
          const base = 2200 + Math.random() * 1400;
          const n = 2 + Math.floor(Math.random() * 2);
          for (let i = 0; i < n; i++) blip(now + i * 0.09, base, base * (0.8 + Math.random() * 0.5), 0.07, 0.035, 'sine');
        }
      }

      // --- music ------------------------------------------------------------------------------------
      if (!musicOn || muted || st === 'boot') {
        return;
      }
      const band = hourBand(hour);
      if (band !== lastHourBand) {
        lastHourBand = band;
        // let the old instruments ring out; the new bar fades in through the bus
        nextBar = Math.max(nextBar, now + 0.15);
        bar += 1;
      }
      // keep two bars scheduled ahead
      let guard = 0;
      while (nextBar < now + 0.6 && guard < 3) {
        const b = BAND[band];
        const len = scheduleBar(nextBar, band);
        nextBar += len / Math.max(0.5, b.rate);
        bar += 1;
        guard++;
      }
      if (nextBar < now) nextBar = now + 0.1;
    },
  };
}
