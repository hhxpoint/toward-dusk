// The WeChat splash: the web page's #splash (web/index.html) painted in WebGL, since a mini-game has no DOM. It lies
// over the first frames while the land is built and the shaders compile behind it, and fades out (0.8 s, as the web
// splash does) when the game calls platform.ready(). Same picture on every platform: a paper gradient, 一路向晚, the
// breathing lamp-dot and 山谷正在画出来. One draw call while it shows; everything is freed when it is gone.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec2 uSize;      // screen, css px
uniform vec4 uText;      // the words' box: left, top, width, height (css px)
uniform vec3 uDot;       // the dot: centre x, y, radius (css px)
uniform float uTime;
uniform float uAlpha;
uniform sampler2D tText;
varying vec2 vUv;

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uSize; // css px, y down
  // radial-gradient(ellipse at 50% 38%, #fdf6e8 0%, #f3e6cf 55%, #e9d6b6 100%), farthest-corner, in display values
  float t = length((p - vec2(0.5, 0.38) * uSize) / (vec2(0.9568, 0.7272) * uSize));
  vec3 col = t < 0.55
    ? mix(vec3(0.992, 0.965, 0.910), vec3(0.953, 0.902, 0.812), t / 0.55)
    : mix(vec3(0.953, 0.902, 0.812), vec3(0.914, 0.839, 0.714), clamp((t - 0.55) / 0.45, 0.0, 1.0));
  // the lamp-dot #f2b860 and its glow #f6c46a, breathing: scale .75..1.1, opacity .6..1, 2.2 s
  float b = 0.5 - 0.5 * cos(uTime * 2.8559933);
  float s = mix(0.75, 1.1, b);
  float op = mix(0.6, 1.0, b);
  float d = length(p - uDot.xy);
  float sig = 9.6 * s;
  col = mix(col, vec3(0.965, 0.769, 0.416), exp(-0.5 * d * d / (sig * sig)) * 0.22 * op);
  col = mix(col, vec3(0.949, 0.722, 0.376), clamp(uDot.z * s - d + 0.5, 0.0, 1.0) * op);
  // the words (straight alpha from the 2D canvas)
  vec2 tu = (p - uText.xy) / uText.zw;
  if (tu.x > 0.0 && tu.x < 1.0 && tu.y > 0.0 && tu.y < 1.0) {
    vec4 w = texture2D(tText, vec2(tu.x, 1.0 - tu.y));
    col = mix(col, w.rgb, w.a);
  }
  // a little dither: phone panels band on gradients this soft
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(col + (n - 0.5) / 255.0, uAlpha);
}
`;

const SERIF = '"Songti SC","STSong","Noto Serif SC","Noto Serif CJK SC","Source Han Serif SC","SimSun",serif';
const INK = '#6b5544';

/** createSplash(app, platform) -> { frame(), hide(), get active() } */
export function createSplash(app, platform) {
  const { THREE, engine } = app;
  const renderer = engine.renderer;
  const canvas = platform.createCanvas(4, 4);
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const uniforms = {
    uSize: { value: new THREE.Vector2(1, 1) },
    uText: { value: new THREE.Vector4(0, 0, 1, 1) },
    uDot: { value: new THREE.Vector3(0, 0, 4) },
    uTime: { value: 0 },
    uAlpha: { value: 1 },
    tText: { value: tex },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false });
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(tri, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let active = true;
  let fadeFrom = 0;
  const t0 = platform.now();

  // letter-spaced text, centred the way CSS centres it (the spacing follows every glyph, the last one included)
  function spaced(text, cx, cy, size, weight, spacing, color) {
    g.font = `${weight} ${size}px ${SERIF}`;
    g.fillStyle = color;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const sp = spacing * size;
    let total = 0;
    for (const ch of text) total += g.measureText(ch).width + sp;
    let x = cx - total / 2;
    for (const ch of text) {
      g.fillText(ch, x, cy);
      x += g.measureText(ch).width + sp;
    }
  }

  // #splash: a centred flex column, gap 1.2em (16 px font): h1 min(12vw,12vh) .18em, dot .5em, p min(3.4vw,2.6vh) .3em
  function layout() {
    const { w, h, dpr } = platform.size();
    const T = Math.min(0.12 * w, 0.12 * h);
    const P = Math.min(0.034 * w, 0.026 * h);
    const gap = 19.2;
    const h1 = T * 1.25;
    const p = P * 1.4;
    const total = h1 + gap + 8 + gap + p;
    const top = (h - total) / 2;
    const s = Math.min(2, Math.max(1, dpr));
    canvas.width = Math.max(4, Math.ceil(w * s));
    canvas.height = Math.max(4, Math.ceil(total * s));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(s, 0, 0, s, 0, 0);
    spaced('一路向晚', w / 2, h1 / 2, Math.round(T), 600, 0.18, INK);
    spaced('山谷正在画出来', w / 2, total - p / 2, Math.round(P), 400, 0.3, 'rgba(107,85,68,0.75)');
    tex.dispose(); // re-allocate at the new size
    tex.needsUpdate = true;
    uniforms.uSize.value.set(w, h);
    uniforms.uText.value.set(0, top, w, total);
    uniforms.uDot.value.set(w / 2, top + h1 + gap + 4, 4);
  }
  layout();
  platform.onResize(() => {
    if (active) layout();
  });

  function dispose() {
    active = false;
    scene.remove(mesh);
    tri.dispose();
    mat.dispose();
    tex.dispose();
    canvas.width = 1; // a wx canvas holds its pixels until the object is collected
    canvas.height = 1;
  }

  return {
    get active() {
      return active;
    },
    /** Paint over the frame just drawn (call after every frame; free once gone). */
    frame() {
      if (!active) return;
      const t = platform.now();
      uniforms.uTime.value = (t - t0) / 1000;
      if (fadeFrom) {
        const x = Math.min(1, (t - fadeFrom) / 800);
        uniforms.uAlpha.value = 1 - x * x * (3 - 2 * x);
        if (x >= 1) {
          dispose();
          return;
        }
      }
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    },
    /** The game is ready: fade away. */
    hide() {
      if (active && !fadeFrom) fadeFrom = platform.now();
    },
  };
}
