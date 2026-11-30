// The field: the uniforms every material shares (light, haze, wind, the hero's shadow, the lamps), and the one
// tiling noise texture they all read. Change the hour once here and the whole picture follows.

import { sampleSky, makeSkySample } from './hours.js';

export function createField(THREE) {
  const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const col = () => new THREE.Color(0, 0, 0);
  const noise = makeNoiseTexture(THREE);
  const lamps = [];
  for (let i = 0; i < 4; i++) lamps.push(new THREE.Vector4(0, -999, 0, 0));
  const u = {
    uTime: { value: 0 },
    uCamPos: { value: v3() },
    uSunDir: { value: v3(0.3, 0.6, -0.7).normalize() },
    uSunColor: { value: col() },
    uSkyColor: { value: col() },
    uBounceColor: { value: col() },
    uFogColor: { value: col() },
    uFogSunColor: { value: col() },
    uFogDensity: { value: 0.00017 },
    uFogFar: { value: 260 },
    uNight: { value: 0 },
    uExposure: { value: 1 },
    uWind: { value: new THREE.Vector4(0.6, -0.8, 2.6, 0.4) },
    uWindScroll: { value: new THREE.Vector2(0, 0) },
    uWorldShift: { value: new THREE.Vector2(0, 0) },
    uWalker: { value: new THREE.Vector4(0, 0, 0.72, 0) },
    uWalker2: { value: new THREE.Vector4(0, 0.37, 0, 0) },
    uHeroLamp: { value: new THREE.Vector4(0, -999, 0, 0) },
    uLamps: { value: lamps },
    uCloudShade: { value: 0.15 },
    tNoise: { value: noise },
  };

  // sky colours used by the dome and by anything that reflects the sky (water)
  const sky = {
    uZenith: { value: col() },
    uMid: { value: col() },
    uHorizon: { value: col() },
    uGlow: { value: col() },
    uCloudLit: { value: col() },
    uCloudMid: { value: col() },
    uCloudShadeC: { value: col() },
    uCloudUnder: { value: col() },
    uStars: { value: 0 },
    uSunUp: { value: 1 },
    uMoonUp: { value: 0 },
    uTrueSunDir: { value: v3(0, 1, 0) },
    uMoonDir: { value: v3(0, 1, 0) },
    uSunMix: { value: 0 },
  };

  const sample = makeSkySample();
  const field = {
    uniforms: u,
    skyUniforms: sky,
    sample,
    hour: 15,
    /** Light the world for an hour (any real number; wraps). Cheap: call every frame. */
    setHour(hour) {
      field.hour = hour;
      sampleSky(hour, sample);
      const s = sample;
      u.uSunDir.value.set(s.lightDir[0], s.lightDir[1], s.lightDir[2]);
      u.uSunColor.value.setRGB(s.sun[0], s.sun[1], s.sun[2]);
      u.uSkyColor.value.setRGB(s.amb[0], s.amb[1], s.amb[2]);
      u.uBounceColor.value.setRGB(s.bounce[0], s.bounce[1], s.bounce[2]);
      u.uFogColor.value.setRGB(s.fog[0], s.fog[1], s.fog[2]);
      u.uFogSunColor.value.setRGB(s.fogSun[0], s.fogSun[1], s.fogSun[2]);
      u.uFogDensity.value = s.haze;
      u.uNight.value = s.night;
      u.uExposure.value = s.exposure;
      sky.uZenith.value.setRGB(s.zenith[0], s.zenith[1], s.zenith[2]);
      sky.uMid.value.setRGB(s.mid[0], s.mid[1], s.mid[2]);
      sky.uHorizon.value.setRGB(s.horizon[0], s.horizon[1], s.horizon[2]);
      sky.uGlow.value.setRGB(s.glow[0], s.glow[1], s.glow[2]);
      sky.uCloudLit.value.setRGB(s.cloudLit[0], s.cloudLit[1], s.cloudLit[2]);
      sky.uCloudMid.value.setRGB(s.cloudMid[0], s.cloudMid[1], s.cloudMid[2]);
      sky.uCloudShadeC.value.setRGB(s.cloudShade[0], s.cloudShade[1], s.cloudShade[2]);
      sky.uCloudUnder.value.setRGB(s.cloudUnder[0], s.cloudUnder[1], s.cloudUnder[2]);
      sky.uStars.value = s.stars;
      sky.uSunUp.value = s.sunUp;
      sky.uMoonUp.value = s.moonUp;
      sky.uTrueSunDir.value.set(s.sunDir[0], s.sunDir[1], s.sunDir[2]);
      sky.uMoonDir.value.set(s.moonDir[0], s.moonDir[1], s.moonDir[2]);
      sky.uSunMix.value = s.sunMix;
    },
    /** Per frame: time, camera, wind. */
    update(dt, camera) {
      u.uTime.value += dt;
      u.uCamPos.value.copy(camera.position);
      const w = u.uWind.value;
      u.uWindScroll.value.x += w.x * w.z * dt;
      u.uWindScroll.value.y += w.y * w.z * dt;
      // keep the shader's world coordinates small: shift by whole 2048 m tiles (all patterns tile at 2048 / 2^k)
      u.uWorldShift.value.set(Math.floor(camera.position.x / 2048) * 2048, Math.floor(camera.position.z / 2048) * 2048);
      // the wind scroll may wrap by whole 2048 m tiles too: every wind-borne pattern repeats at 2048 m
      if (Math.abs(u.uWindScroll.value.x) > 4096) u.uWindScroll.value.x -= Math.sign(u.uWindScroll.value.x) * 2048;
      if (Math.abs(u.uWindScroll.value.y) > 4096) u.uWindScroll.value.y -= Math.sign(u.uWindScroll.value.y) * 2048;
    },
    dispose() {
      noise.dispose();
    },
  };
  field.setHour(15);
  return field;
}

/**
 * A 256x256 RGBA tiling value-noise texture: r = fine (period 16 texels), g = medium (32), b = broad fbm (64),
 * a = another broad fbm (128). Power of two, repeat-wrapped, mipmapped: works on WebGL1 everywhere.
 */
export function makeNoiseTexture(THREE, size = 256) {
  const data = new Uint8Array(size * size * 4);
  const lattice = (period, seed) => {
    const g = new Float32Array(period * period);
    let s = seed >>> 0;
    for (let i = 0; i < g.length; i++) {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      g[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return g;
  };
  const sampler = (period, seed) => {
    const g = lattice(period, seed);
    const cell = size / period;
    return (x, y) => {
      const fx = x / cell;
      const fy = y / cell;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      let tx = fx - ix;
      let ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx);
      ty = ty * ty * (3 - 2 * ty);
      const x0 = ((ix % period) + period) % period;
      const y0 = ((iy % period) + period) % period;
      const x1 = (x0 + 1) % period;
      const y1 = (y0 + 1) % period;
      const a = g[y0 * period + x0];
      const b = g[y0 * period + x1];
      const c = g[y1 * period + x0];
      const d = g[y1 * period + x1];
      return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    };
  };
  const fbm = (octs) => (x, y) => {
    let v = 0;
    let w = 0;
    for (const [fn, amp] of octs) {
      v += fn(x, y) * amp;
      w += amp;
    }
    return v / w;
  };
  const r = fbm([
    [sampler(16, 11), 1],
    [sampler(32, 12), 0.5],
    [sampler(64, 13), 0.25],
  ]);
  const g = fbm([
    [sampler(8, 21), 1],
    [sampler(16, 22), 0.5],
    [sampler(32, 23), 0.25],
  ]);
  const b = fbm([
    [sampler(4, 31), 1],
    [sampler(8, 32), 0.5],
    [sampler(16, 33), 0.25],
    [sampler(32, 34), 0.125],
  ]);
  const a = fbm([
    [sampler(2, 41), 1],
    [sampler(4, 42), 0.5],
    [sampler(8, 43), 0.25],
    [sampler(16, 44), 0.125],
  ]);
  // stretch each channel to use the full range (fbm bunches around 0.5)
  const chans = [r, g, b, a];
  const raw = chans.map(() => new Float32Array(size * size));
  for (let c = 0; c < 4; c++) {
    let lo = 1;
    let hi = 0;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = chans[c](x, y);
        raw[c][y * size + x] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    const k = 1 / Math.max(1e-6, hi - lo);
    for (let i = 0; i < size * size; i++) data[i * 4 + c] = Math.round((raw[c][i] - lo) * k * 255);
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
