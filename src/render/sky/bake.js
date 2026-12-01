// The sky's bake: clouds and the far country painted once into recolourable masks, time-sliced behind the loading
// screen. `createSkyBake(ctx)` returns the target textures at once (the dome can bind them before they are drawn)
// and a pump(ms) that advances the work a scissored strip at a time, yielding between strips; on WebGL2 a fence
// keeps no more than one frame's strips queued on the GPU.
//
// Passes (all RGBA8, one output each — no MRT, no float targets):
//   billows 528^2 atlas -> far clouds: march G-buffer, masks M0, M1 -> near clouds: same -> far-country heights ->
//   far-country march G-buffer -> paint light, paint shade, paint air. Temporaries are freed as soon as possible.

import { makeMaterial } from '../materials.js';
import { BAKE_VERT, BILLOW_FRAG, CLOUD_MARCH_FRAG, CLOUD_MASK_FRAG, HEIGHT_FRAG, BACK_MARCH_FRAG, BACK_PAINT_FRAG } from './shaders.js';
import { farClouds, nearClouds, packClouds, MAX_CLOUDS, MAX_PER_CLOUD, PEAKS, BANK, MOON_SHOW_EL } from './layout.js';
import { SUN_AZ, MOON_AZ } from '../hours.js';

const RAD = Math.PI / 180;
export const CLOUD_EL = [0, 48 * RAD];
export const BACK_EL = [-2.5 * RAD, 20 * RAD];

/** Sizes for a tier: desktop gets twice the texels round the horizon. */
export function bakeSizes(engine) {
  const big = engine.tier === 'A';
  const max = engine.caps.maxTex || 4096;
  // Painted clouds and far country are low-frequency: half the resolution is invisible under the brush and the
  // bake finishes in a fraction of the GPU time (a 4096x512 march is ~16x the cost of 2048x256).
  const cw = Math.min(max, big ? 2048 : 1024);
  const bw = Math.min(max, big ? 4096 : 2048);
  return {
    cloudW: cw,
    cloudH: cw / 8,
    backW: bw,
    backH: bw / 16,
    ground: Math.min(max, big ? 2048 : 1024),
  };
}

function dirAt(azRad, elDeg) {
  // a direction at a bearing (radians clockwise from north) and elevation (degrees)
  const e = elDeg * RAD;
  return [Math.sin(azRad) * Math.cos(e), Math.sin(e), -Math.cos(azRad) * Math.cos(e)];
}

export function createSkyBake(ctx) {
  const { THREE, engine } = ctx;
  const renderer = engine.renderer;
  const gl = renderer.getContext();
  const sizes = bakeSizes(engine);
  const now = () => ctx.platform.now();

  const rt = (w, h, linear, wrapS) => {
    const t = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: linear ? THREE.LinearFilter : THREE.NearestFilter,
      magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter,
      wrapS: wrapS ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
      depthBuffer: false,
      stencilBuffer: false,
    });
    t.texture.colorSpace = THREE.NoColorSpace;
    return t;
  };

  // the results, kept for the dome
  const out = {
    far0: rt(sizes.cloudW, sizes.cloudH, true, true),
    far1: rt(sizes.cloudW, sizes.cloudH, true, true),
    near0: rt(sizes.cloudW, sizes.cloudH, true, true),
    near1: rt(sizes.cloudW, sizes.cloudH, true, true),
    back0: rt(sizes.backW, sizes.backH, true, true),
    back1: rt(sizes.backW, sizes.backH, true, true),
    back2: rt(sizes.backW, sizes.backH, true, true),
  };

  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const cam = new THREE.Camera();
  const stages = [];
  const stage = (fragmentShader, uniforms, defines) => {
    const material = makeMaterial(ctx, { vertexShader: BAKE_VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(tri, material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const s = { scene, material };
    stages.push(s);
    return s;
  };

  // ------------------------------------------------------------------ cloud data
  const sunA = dirAt(SUN_AZ, 50);
  const sunB = dirAt(SUN_AZ, 2);
  const sunM = dirAt(SUN_AZ, 20);
  const moon = dirAt(MOON_AZ, MOON_SHOW_EL);
  const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const band = (clouds) => {
    const pk = packClouds(clouds);
    const tex = new THREE.DataTexture(pk.data, pk.width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    const spheres = [];
    const info = [];
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const s = pk.spheres[i] || [0, -1e6, 0, 0];
      const n = pk.info[i] || [0, 0, 0, 1];
      spheres.push(new THREE.Vector4(s[0], s[1], s[2], s[3]));
      info.push(new THREE.Vector4(n[0], n[1], n[2], n[3]));
    }
    return { tex, spheres, info, count: pk.count, width: pk.width };
  };
  const bands = [band(farClouds()), band(nearClouds())];

  const billow = rt(528, 528, true, false);
  const billowStage = stage(BILLOW_FRAG, {});
  const cloudU = () => ({
    tBillow: { value: billow.texture },
    tPuffs: { value: null },
    uPuffW: { value: 64 },
    uClouds: { value: bands[0].spheres },
    uCloudInfo: { value: bands[0].info },
    uCount: { value: 0 },
    uEl: { value: new THREE.Vector2(CLOUD_EL[0], CLOUD_EL[1]) },
    uTexel: { value: (3 * Math.PI * 2) / sizes.cloudW },
    tMarch: { value: null },
    uSunA: { value: v3(sunA) },
    uSunB: { value: v3(sunB) },
    uSunM: { value: v3(sunM) },
    uMoon: { value: v3(moon) },
  });
  const marchStage = stage(CLOUD_MARCH_FRAG(MAX_CLOUDS, MAX_PER_CLOUD), cloudU());
  const mask0Stage = stage(CLOUD_MASK_FRAG(MAX_CLOUDS, MAX_PER_CLOUD), cloudU(), { MASK: 0 });
  const mask1Stage = stage(CLOUD_MASK_FRAG(MAX_CLOUDS, MAX_PER_CLOUD), cloudU(), { MASK: 1 });

  // ------------------------------------------------------------------ far country
  const SPAN = 86;
  const peaks = [];
  for (const [b, d, s, w] of PEAKS) peaks.push(new THREE.Vector4(Math.sin(b * RAD) * d, -Math.cos(b * RAD) * d, s, w));
  const heights = rt(sizes.ground, sizes.ground, true, false);
  const heightStage = stage(HEIGHT_FRAG, { uDetail: { value: sizes.ground > 2048 ? 10 : 9 }, uPeaks: { value: peaks } });
  const backU = () => ({
    tHeight: { value: heights.texture },
    uTexel: { value: SPAN / sizes.ground },
    uSide: { value: new THREE.Vector2(Math.sin(SUN_AZ), -Math.cos(SUN_AZ)) },
    uEl: { value: new THREE.Vector2(BACK_EL[0], BACK_EL[1]) },
    uEye: { value: 0.06 },
    uBankA: { value: new THREE.Vector4(...BANK.map((b) => b[0] * RAD)) },
    uBankB: { value: new THREE.Vector4(...BANK.map((b) => b[1] * RAD)) },
    tMarch: { value: null },
  });
  const backMarchStage = stage(BACK_MARCH_FRAG, backU());
  const paintStages = [0, 1, 2].map((o) => stage(BACK_PAINT_FRAG, backU(), { OUT: o }));

  // ------------------------------------------------------------------ scheduling
  const stats = { started: 0, compiled: 0, done: 0, strips: 0, passes: {} };
  let fence = null;
  const webgl2 = typeof gl.fenceSync === 'function';

  /** Draw `s` into `target`, in `strips` upright strips, yielding after each. */
  function* draw(name, s, target, strips) {
    const w = target.width;
    const h = target.height;
    const step = Math.ceil(w / strips);
    const t0 = now();
    for (let i = 0; i < strips; i++) {
      target.scissor.set(i * step, 0, Math.min(step, w - i * step), h);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(s.scene, cam);
      target.scissorTest = false;
      stats.strips++;
      yield 1;
    }
    stats.passes[name] = Math.round(now() - t0);
  }

  function* run() {
    stats.started = now();
    // compile every bake program (in parallel where KHR_parallel_shader_compile exists), then wait for them
    const props = renderer.properties;
    const debug = !!(ctx.platform.params && ctx.platform.params.skydebug);
    stats.compileEach = [];
    for (const s of stages) {
      const t0 = now();
      renderer.compile(s.scene, cam);
      if (debug) {
        props.get(s.material).currentProgram.getUniforms();
        stats.compileEach.push(Math.round(now() - t0));
      }
    }
    for (;;) {
      let ready = true;
      for (const s of stages) {
        const p = props.get(s.material).currentProgram;
        if (p && p.isReady && !p.isReady()) ready = false;
      }
      if (ready) break;
      yield 0;
    }
    stats.compiled = Math.round(now() - stats.started);
    yield* draw('billow', billowStage, billow, 2);
    const strips = engine.tier === "A" ? 6 : 5;
    const marchG = rt(sizes.cloudW, sizes.cloudH, false, false);
    const names = ['far', 'near'];
    for (let b = 0; b < 2; b++) {
      const bd = bands[b];
      for (const s of [marchStage, mask0Stage, mask1Stage]) {
        const u = s.material.uniforms;
        u.tPuffs.value = bd.tex;
        u.uPuffW.value = bd.width;
        u.uClouds.value = bd.spheres;
        u.uCloudInfo.value = bd.info;
        u.uCount.value = bd.count;
        u.tMarch.value = marchG.texture;
      }
      yield* draw(names[b] + 'March', marchStage, marchG, strips);
      yield* draw(names[b] + 'M0', mask0Stage, b ? out.near0 : out.far0, strips);
      yield* draw(names[b] + 'M1', mask1Stage, b ? out.near1 : out.far1, strips);
    }
    marchG.dispose();
    billow.dispose();
    for (const bd of bands) bd.tex.dispose();
    yield* draw('heights', heightStage, heights, 8);
    const backG = rt(sizes.backW, sizes.backH, false, false);
    backMarchStage.material.uniforms.tMarch.value = backG.texture;
    for (const s of paintStages) s.material.uniforms.tMarch.value = backG.texture;
    yield* draw('backMarch', backMarchStage, backG, strips);
    yield* draw('light', paintStages[0], out.back0, strips);
    yield* draw('shade', paintStages[1], out.back1, strips);
    yield* draw('air', paintStages[2], out.back2, strips);
    renderer.setRenderTarget(null);
    backG.dispose();
    heights.dispose();
    for (const s of stages) s.material.dispose();
    tri.dispose();
    stats.done = Math.round(now() - stats.started);
  }

  const gen = run();
  const bake = {
    textures: out,
    sizes,
    stats,
    ready: false,
    /**
     * Link the bake's own programs in parallel (the boot compile does not see these scenes). Without this the
     * generator sits in its "waiting for the compiler" loop for seconds before the first strip is drawn.
     */
    async compileAsync() {
      if (typeof renderer.compileAsync !== 'function') {
        for (const s of stages) renderer.compile(s.scene, cam);
        return;
      }
      await Promise.all(stages.map((s) => renderer.compileAsync(s.scene, cam).catch(() => {})));
    },
    /**
     * Advance the bake for about `ms` of this frame. Returns true once everything is painted.
     * `sync` (debug) waits for the GPU after each strip so the timings are true.
     */
    pump(ms = 8, sync = false) {
      if (bake.ready) return true;
      if (fence) {
        // the GPU has not finished last frame's strips: give it this frame
        const st = gl.getSyncParameter(fence, gl.SYNC_STATUS);
        if (st !== gl.SIGNALED) return false;
        gl.deleteSync(fence);
        fence = null;
      }
      const prev = renderer.getRenderTarget();
      const t0 = now();
      let issued = 0;
      for (;;) {
        const r = gen.next();
        if (r.done) {
          bake.ready = true;
          break;
        }
        if (r.value === 1) {
          issued++;
          if (sync) gl.finish();
        }
        if (now() - t0 > ms || issued >= (webgl2 ? 3 : 2)) break;
        if (r.value === 0) break; // waiting for the compiler
      }
      renderer.setRenderTarget(prev);
      if (issued && webgl2 && !bake.ready) fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      return bake.ready;
    },
    dispose() {
      for (const k in out) out[k].dispose();
    },
  };
  return bake;
}
