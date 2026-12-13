// The renderer and the frame. Two tiers share every material:
//
//  A  desktop (WebGL2 + half-float targets): the scene renders linear HDR into a 4x MSAA target, each pixel's alpha
//     carrying an id; one final pass inks the hero and the props where ids meet, brushes the middle distance with a
//     soft Kuwahara (high quality only), and grades the frame to paper and ink (healing's frame.js, Patch, MIT).
//  C  forward (WebGL1, WeChat, phones): no render target at all. Every material finishes its own colour (FORWARD
//     define), the canvas is antialiased, the hero's line is an inverted hull, and a vignette is laid over the top.
//
// UI overlays (2D canvas textures) are drawn last, on top of either.

export const QUALITY = {
  high: { name: 'high', dpr: 1.5, paint: 2, samples: 4, grass: 1, flowers: 1, trees: 1, fluff: 1, shadowDetail: 1, pixelBudget: 4.2e6 },
  medium: { name: 'medium', dpr: 1.75, paint: 0, samples: 4, grass: 0.55, flowers: 0.6, trees: 0.8, fluff: 0.5, shadowDetail: 0.6, pixelBudget: 1.5e6 },
  low: { name: 'low', dpr: 1.25, paint: 0, samples: 0, grass: 0.3, flowers: 0.35, trees: 0.6, fluff: 0.25, shadowDetail: 0.3, pixelBudget: 0.9e6 },
};

/** Probe a GL context (logged once, shipped in error reports). */
export function probeGL(gl) {
  const ext = (n) => {
    try {
      const e = gl.getExtension(n);
      return !!(e && typeof e === 'object') || e === true;
    } catch {
      return false;
    }
  };
  let renderer = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    renderer = 'unknown';
  }
  const webgl2 = typeof gl.texImage3D === 'function';
  let fragHighp = true;
  try {
    const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    fragHighp = !!(hp && hp.precision > 0);
  } catch {
    /* keep default */
  }
  return {
    webgl2,
    renderer,
    instancing: webgl2 || ext('ANGLE_instanced_arrays'),
    derivatives: webgl2 || ext('OES_standard_derivatives'),
    uint32Index: webgl2 || ext('OES_element_index_uint'),
    halfFloatRT: webgl2 ? ext('EXT_color_buffer_float') || ext('EXT_color_buffer_half_float') : false,
    depthTexture: webgl2 || ext('WEBGL_depth_texture'),
    fragHighp,
    vertexTextures: (() => {
      try {
        return gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 0;
      } catch {
        return false;
      }
    })(),
    maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
}

const FINAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Tier A final pass. ES 1.00-safe: constant loop bounds, no textureLod (the targets have no mipmaps).
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform vec2 uTexel;       // 1 / target size
uniform vec2 uInkW;        // ink offset in uv (>= 1 px, scales with the short side)
uniform float uPaint;      // 0 off, 1..2 brush radius in the middle distance
uniform float uExposure;
uniform float uVignette;
uniform float uNear, uFar;
uniform float uInkOn;
uniform float uDim;        // 0..1: darken the frame (pause, postcard)
varying vec2 vUv;

float linDepth(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }

float inkAt(vec2 uv) {
  float a = texture2D(tScene, uv).a;
  float da = texture2D(tDepth, uv).r;
  float e = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(-1.0, 0.0) : k == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
    float b = texture2D(tScene, uv + o * uInkW).a;
    if (min(a, b) >= 0.3) continue;
    float db = texture2D(tDepth, uv + o * uInkW).r;
    // no line where something that is not a figure stands in front of the figure (grass at his feet)
    if (max(a, b) >= 0.3 && (a < b ? db < da : da < db)) continue;
    e = max(e, abs(a - b));
  }
  return smoothstep(0.008, 0.022, e);
}

vec3 painted(vec2 uv) {
  vec4 s0 = texture2D(tScene, uv);
  if (uPaint < 0.5 || s0.a < 0.6) return s0.rgb;
  float dz = texture2D(tDepth, uv).r;
  // the sky writes no depth: its clouds are baked brushwork already, and the quadrant filter would only soften the
  // stars (and cost a 25-tap loop on the half of the frame that is sky)
  if (dz > 0.9999) return s0.rgb;
  float z = linDepth(dz);
  float rf = (z < 16.0 || z > 140.0) ? 1.0 : min(uPaint, 2.0);
  vec3 m0 = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), m3 = vec3(0.0);
  vec3 q0 = vec3(0.0), q1 = vec3(0.0), q2 = vec3(0.0), q3 = vec3(0.0);
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      float fi = float(i);
      float fj = float(j);
      if (abs(fi) > rf || abs(fj) > rf) continue;
      vec3 c = texture2D(tScene, uv + vec2(fi, fj) * uTexel).rgb;
      c = c / (1.0 + c);
      vec3 cc = c * c;
      if (fi <= 0.0 && fj <= 0.0) { m0 += c; q0 += cc; }
      if (fi >= 0.0 && fj <= 0.0) { m1 += c; q1 += cc; }
      if (fi <= 0.0 && fj >= 0.0) { m2 += c; q2 += cc; }
      if (fi >= 0.0 && fj >= 0.0) { m3 += c; q3 += cc; }
    }
  }
  float n = (rf + 1.0) * (rf + 1.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  vec3 mean; vec3 var; float v; float w;
  mean = m0 / n; var = abs(q0 / n - mean * mean); v = var.r + var.g + var.b; w = 1.0 / (1e-7 + v * v * v * v * 1e12); sum += mean * w; total += w;
  mean = m1 / n; var = abs(q1 / n - mean * mean); v = var.r + var.g + var.b; w = 1.0 / (1e-7 + v * v * v * v * 1e12); sum += mean * w; total += w;
  mean = m2 / n; var = abs(q2 / n - mean * mean); v = var.r + var.g + var.b; w = 1.0 / (1e-7 + v * v * v * v * 1e12); sum += mean * w; total += w;
  mean = m3 / n; var = abs(q3 / n - mean * mean); v = var.r + var.g + var.b; w = 1.0 / (1e-7 + v * v * v * v * 1e12); sum += mean * w; total += w;
  vec3 o = sum / total;
  return o / (1.0 - min(o, vec3(0.985)));
}

vec3 toSrgbF(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec3 c = painted(vUv);
  float ink = uInkOn > 0.5 ? inkAt(vUv) : 0.0;
  c = mix(c, min(c, vec3(1.2)) * vec3(0.2, 0.14, 0.15), ink * 0.92);
  vec2 d = vUv - 0.5;
  c *= 1.0 - uVignette * dot(d, d) * 1.6;
  c *= uExposure * (1.0 - 0.45 * uDim);
  vec3 hi = max(c - 0.62, 0.0);
  c = min(c, 0.62) + 0.38 * (1.0 - exp(-hi / 0.38));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = toSrgbF(max(mix(vec3(l), c, 1.06 - 0.5 * uDim), 0.0));
  c = vec3(0.037, 0.040, 0.073) + c * vec3(0.961, 0.932, 0.852);
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}
`;

// Tier C: the frame's vignette (and dimming) laid over the finished canvas.
const VIGNETTE_FRAG = /* glsl */ `
uniform float uVignette;
uniform float uDim;
varying vec2 vUv;
void main() {
  vec2 d = vUv - 0.5;
  float k = uVignette * dot(d, d) * 1.6;
  gl_FragColor = vec4(0.02, 0.025, 0.05, clamp(k * 1.15 + 0.42 * uDim, 0.0, 1.0));
}
`;

export function createEngine(THREE, opts) {
  const { canvas, platform } = opts;
  const pref = opts.quality || 'auto';
  let gl = opts.context || null;
  let caps;
  // Context: WeChat hands us its own (WebGL1). On the web we pick: WebGL2 without canvas MSAA for the desktop frame,
  // otherwise WebGL1/2 with canvas MSAA for the forward tier.
  const mobile = !!(platform && platform.mobile);
  const attrs = { alpha: false, depth: true, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
  let tier = 'C';
  if (!gl) {
    const wantA = !mobile && pref !== 'low';
    if (wantA) {
      gl = canvas.getContext('webgl2', { ...attrs, antialias: false });
      if (gl) {
        caps = probeGL(gl);
        if (caps.halfFloatRT && caps.depthTexture) tier = 'A';
        else {
          // a WebGL2 without float targets: give it back and take an antialiased one for the forward tier
          gl = null;
        }
      }
    }
    if (!gl) gl = canvas.getContext('webgl2', { ...attrs, antialias: true }) || canvas.getContext('webgl', { ...attrs, antialias: true }) || canvas.getContext('experimental-webgl', { ...attrs, antialias: true });
  }
  if (!gl) throw new Error('WebGL is not available');
  caps = caps || probeGL(gl);

  let qname = pref;
  if (qname === 'auto') qname = tier === 'A' ? 'high' : mobile ? (caps.webgl2 ? 'medium' : 'low') : 'medium';
  const quality = { ...QUALITY[qname] };
  if (tier !== 'A') {
    quality.paint = 0;
    quality.samples = 0;
  }

  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: tier === 'C', alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
  renderer.autoClear = false;
  renderer.sortObjects = true;
  renderer.setClearColor(0x000000, 1);
  // our materials output exactly what they mean; three must not convert anything
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const defines = tier === 'C' ? { FORWARD: '' } : {};

  // fullscreen triangle
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const finalMat = new THREE.ShaderMaterial({
    vertexShader: FINAL_VERT,
    fragmentShader: FINAL_FRAG,
    uniforms: {
      tScene: { value: null },
      tDepth: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uInkW: { value: new THREE.Vector2() },
      uPaint: { value: quality.paint },
      uExposure: { value: 1 },
      uVignette: { value: 0.14 },
      uNear: { value: 0.1 },
      uFar: { value: 1000 },
      uInkOn: { value: 1 },
      uDim: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const finalMesh = new THREE.Mesh(tri, finalMat);
  finalMesh.frustumCulled = false;
  const finalScene = new THREE.Scene();
  finalScene.add(finalMesh);

  const vigMat = new THREE.ShaderMaterial({
    vertexShader: FINAL_VERT,
    fragmentShader: VIGNETTE_FRAG,
    uniforms: { uVignette: { value: 0.14 }, uDim: { value: 0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const vigMesh = new THREE.Mesh(tri, vigMat);
  vigMesh.frustumCulled = false;
  const vigScene = new THREE.Scene();
  vigScene.add(vigMesh);

  let target = null;
  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  let scale = 1; // dynamic resolution (0.6..1)
  const size = new THREE.Vector2();

  function makeTarget(w, h) {
    if (target) {
      target.depthTexture && target.depthTexture.dispose();
      target.dispose();
    }
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    target = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
      samples: quality.samples,
      depthTexture,
    });
    finalMat.uniforms.tScene.value = target.texture;
    finalMat.uniforms.tDepth.value = depthTexture;
  }

  function applySize() {
    const budget = quality.pixelBudget;
    let r = Math.min(dpr, quality.dpr);
    // keep the pixel count within budget on huge or dense screens
    const px = cssW * cssH * r * r;
    if (px > budget) r = Math.sqrt(budget / (cssW * cssH));
    r = Math.max(0.5, r);
    if (tier === 'A') {
      renderer.setPixelRatio(r);
      renderer.setSize(cssW, cssH, false);
      const w = Math.max(1, Math.round(cssW * r * scale));
      const h = Math.max(1, Math.round(cssH * r * scale));
      makeTarget(w, h);
      finalMat.uniforms.uTexel.value.set(1 / w, 1 / h);
      const k = Math.max(1, Math.min(w, h) / 1080);
      finalMat.uniforms.uInkW.value.set(k / w, k / h);
    } else {
      renderer.setPixelRatio(r * scale);
      renderer.setSize(cssW, cssH, false);
    }
    renderer.getDrawingBufferSize(size);
  }

  const engine = {
    THREE,
    renderer,
    gl,
    tier,
    caps,
    quality,
    defines,
    get width() {
      return size.x;
    },
    get height() {
      return size.y;
    },
    get cssWidth() {
      return cssW;
    },
    get cssHeight() {
      return cssH;
    },
    get scale() {
      return scale;
    },
    dim: 0,
    exposure: 1,
    inkOn: true,
    setSize(w, h, devicePixelRatio = 1) {
      cssW = Math.max(1, Math.floor(w));
      cssH = Math.max(1, Math.floor(h));
      dpr = devicePixelRatio || 1;
      applySize();
    },
    /** Dynamic resolution: 0.6..1 of the quality's pixel ratio. */
    setScale(s) {
      const n = Math.max(0.6, Math.min(1, s));
      if (Math.abs(n - scale) < 0.02) return;
      scale = n;
      applySize();
    },
    /**
     * Draw a frame: the world, then the overlays (each {scene, camera}) on top.
     * `camera` must be the world camera (its near/far feed the paint bands).
     */
    render(scene, camera, overlays) {
      if (tier === 'A') {
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 1);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        const u = finalMat.uniforms;
        u.uNear.value = camera.near;
        u.uFar.value = camera.far;
        u.uExposure.value = engine.exposure;
        u.uDim.value = engine.dim;
        u.uInkOn.value = engine.inkOn ? 1 : 0;
        renderer.render(finalScene, orthoCam);
      } else {
        renderer.setRenderTarget(null);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
        vigMat.uniforms.uDim.value = engine.dim;
        renderer.render(vigScene, orthoCam);
      }
      if (overlays) for (const o of overlays) if (o && o.scene) renderer.render(o.scene, o.camera);
    },
    /**
     * Render the world once into `rt` (an RGBA8 target) as a finished picture, for the postcard.
     * Tier A runs the final pass into it; tier C renders the (self-finishing) scene straight in.
     */
    capture(rt, scene, camera) {
      if (tier === 'A') {
        renderer.setRenderTarget(target);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
        const prevDim = finalMat.uniforms.uDim.value;
        finalMat.uniforms.uDim.value = 0;
        renderer.setRenderTarget(rt);
        renderer.render(finalScene, orthoCam);
        finalMat.uniforms.uDim.value = prevDim;
      } else {
        renderer.setRenderTarget(rt);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
      }
      renderer.setRenderTarget(null);
    },
    /** Compile every material in `scene` (with the right target bound) behind the loading screen. */
    compile(scene, camera) {
      if (tier === 'A') renderer.setRenderTarget(target);
      renderer.compile(scene, camera);
      renderer.setRenderTarget(null);
      renderer.compile(finalScene, orthoCam);
      renderer.compile(vigScene, orthoCam);
    },
    /**
     * The same, but linked in parallel on the driver (KHR_parallel_shader_compile) without blocking the main
     * thread: the first draw of a heavy shader otherwise stalls for seconds on integrated GPUs.
     */
    async compileAsync(scene, camera) {
      if (typeof renderer.compileAsync !== 'function') {
        this.compile(scene, camera);
        return;
      }
      if (tier === 'A') renderer.setRenderTarget(target);
      await renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      await renderer.compileAsync(finalScene, orthoCam);
      await renderer.compileAsync(vigScene, orthoCam);
    },
    /** Just the overlays (the loading screen): no scene draw, so nothing compiles before we ask it to. */
    renderOverlay(overlays) {
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x33302e, 1);
      renderer.clear(true, true, false);
      if (overlays) for (const o of overlays) if (o && o.scene) renderer.render(o.scene, o.camera);
    },
    info() {
      const i = renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs ? i.programs.length : 0 };
    },
    dispose() {
      if (target) target.dispose();
      renderer.dispose();
    },
  };
  return engine;
}
