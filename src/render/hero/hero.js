// The wanderer: the procedural figure (figure.js) moved joint by joint on a small rig, with a cloak simulated as
// cloth, the straw hat that can be blown off and brought back by the swallow, the lantern at his hip, the paper
// lantern (shield), the dandelion (glide) and the swallow itself.
//
// One merged buffer, one draw call: every vertex carries the joint it rides on (aInfo.x), its paint (aLit/aShade)
// and its ink id (aInfo.z). The joints' matrices are uploaded as mat4[22] each frame. Faces the -Z, +X is his right.
// Colours and the cel rule are healing's (after healing / painted-valley, Patch, MIT) — see palette.js.

import { makeMaterial } from '../materials.js';
import { ALPHA } from '../glsl.js';
import { buildFigure, buildRig, J, NJ, REST } from './figure.js';
import { CLOAK_PAINTS, PARTS } from './palette.js';

const FORWARD_HULL = 0.0075; // world metres the outline hull is pushed out in the forward tier

const VERT = /* glsl */ `
attribute vec4 aInfo;   // x joint, y sheet, z ink id, w emissive channel
attribute vec3 aOut;
attribute vec3 aLit;
attribute vec3 aShade;
uniform mat4 uJoints[22];
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying float vId;
varying float vEmit;

void main() {
  int j = int(aInfo.x + 0.5);
  mat4 J = uJoints[0];
  for (int i = 1; i < 22; i++) { if (i == j) J = uJoints[i]; }
  vec4 w = modelMatrix * (J * vec4(position, 1.0));
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * (mat3(J) * normal));
  vLit = aLit;
  vShade = aShade;
  vId = aInfo.z;
  vEmit = aInfo.w;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const HULL_VERT = /* glsl */ `
attribute vec4 aInfo;
attribute vec3 aOut;
uniform mat4 uJoints[22];
void main() {
  int j = int(aInfo.x + 0.5);
  mat4 J = uJoints[0];
  for (int i = 1; i < 22; i++) { if (i == j) J = uJoints[i]; }
  vec4 p = J * vec4(position, 1.0);
  p.xyz += (mat3(J) * aOut) * ${FORWARD_HULL.toFixed(4)};
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
}
`;

const HULL_FRAG = /* glsl */ `
void main() { gl_FragColor = vec4(0.045, 0.037, 0.06, 1.0); }
`;

const FRAG = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying float vId;
varying float vEmit;

void main() {
  vec3 V = normalize(uCamPos - vWorld);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  // the brim's shadow falls across his face, his neck and his shoulders
  float open = 1.0 - brimShade(vWorld);
  vec3 col = celPaint(vLit, vShade, N, open);
  col += rimPaint(vLit, vShade, N, V, 0.42);
  // the sky reaches a form from above: a third tone, lighter where it turns up, deeper where it turns under
  col *= mix(0.86, 1.1, smoothstep(-0.5, 0.75, N.y));
  // and in the shade a limb still turns: a soft fill from over the viewer's left shoulder keeps it round
  float sunAmt = smoothstep(0.0, 0.035, dot(N, uSunDir) + 0.06) * open;
  vec3 Rv = cross(vec3(0.0, 1.0, 0.0), V);
  float rl = length(Rv);
  Rv = rl > 0.05 ? Rv / rl : vec3(1.0, 0.0, 0.0);
  float fill = smoothstep(-0.25, 0.3, dot(N, normalize(V * 0.5 - Rv * 0.6 + vec3(0.0, 0.45, 0.0))));
  col *= mix(1.0, mix(0.9, 1.07, fill), 1.0 - sunAmt);
  col += vLit * lampLight(vWorld) * 0.5;
  if (vEmit > 0.5) {
    // 1: the glass at his hip (as full as the light he carries), 2: the paper lantern's paper
    float e = vEmit < 1.5 ? uHeroLamp.w : 1.0;
    col += vec3(1.0, 0.55, 0.22) * e * (0.3 + 0.7 * uNight) * 0.9;
  }
  gl_FragColor = outColor(applyFog(col, vWorld), vId);
}
`;

const CLOAK_VERT = /* glsl */ `
attribute vec3 aLit;
attribute vec3 aShade;
attribute vec3 aCloak;   // rest lateral (m), rest height (m), the ring angle (rad)
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying vec3 vCloak;

void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vLit = aLit;
  vShade = aShade;
  vCloak = aCloak;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const CLOAK_FRAG = /* glsl */ `
uniform vec3 uTrim;
uniform vec3 uLiningLit;
uniform vec3 uLiningShade;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying vec3 vCloak;

// a tapered limb from a (radius r0) to b (radius r1): negative inside
float limb(vec2 p, vec2 a, vec2 b, float r0, float r1) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * t) - mix(r0, r1, t);
}

// the swallow between the shoulders: body, head, two swept wings, a forked tail
float swallow(vec2 p) {
  float d = length(p * vec2(1.0, 0.8)) - 0.13;
  d = min(d, length(p - vec2(0.0, 0.13)) - 0.085);
  d = min(d, limb(p, vec2(0.0, 0.02), vec2(0.62, 0.3), 0.1, 0.015));
  d = min(d, limb(p, vec2(0.0, 0.02), vec2(-0.62, 0.3), 0.1, 0.015));
  d = min(d, limb(p, vec2(0.0, -0.06), vec2(0.2, -0.42), 0.06, 0.01));
  d = min(d, limb(p, vec2(0.0, -0.06), vec2(-0.2, -0.42), 0.06, 0.01));
  return d;
}

void main() {
  vec3 V = normalize(uCamPos - vWorld);
  vec3 Nout = normalize(vN);
  // the cloth is one sheet: when we look at its inner face we see the lining
  float inside = step(dot(Nout, V), 0.0);
  vec3 N = inside > 0.5 ? -Nout : Nout;
  vec3 lit = mix(vLit, uLiningLit, inside);
  vec3 shade = mix(vShade, uLiningShade, inside);

  // the cloth's own structure, kept in rest space so it rides with the folds: pleats that deepen toward the hem
  // (the same two waves the cut is shaped by), and a shoulder that takes more sky than the hem does
  float h = vCloak.y;
  float a = vCloak.z;
  float t = clamp((1.44 - h) / 0.92, 0.0, 1.0); // the yoke down to the hem, as the cut is shaped
  float ramp = smoothstep(0.08, 0.62, t);
  float crest = (0.72 * sin(a * 6.0 + 1.2) + 0.28 * sin(a * 11.0 - 0.4)) * ramp;
  // each pleat is two planes with a clean edge between them, the way the cel turn splits a limb
  float plane = smoothstep(-0.2, 0.2, crest);
  float fall = mix(1.08, 0.9, smoothstep(0.0, 1.0, t));
  lit *= fall * mix(0.84, 1.06, plane);
  shade *= fall * mix(0.7, 1.08, plane);

  // the pleats of the cut as a slope round the ring: the cloth's normal leans with them, so the cel line follows
  // the folds instead of running straight across the cloak, and the flank that turns from the sun takes the shade
  vec3 T = cross(vec3(0.0, 1.0, 0.0), Nout); // the way round the ring, toward a larger angle
  float tl = length(T);
  T = tl > 0.05 ? T / tl : vec3(0.0);
  float slope = (0.54 * cos(a * 6.0 + 1.2) + 0.44 * t * cos(a * 11.0 - 0.4)) * ramp;
  // folds only catch the sun where the cloth itself is turned toward it: a back that faces away stays in shade
  float lean = 1.3 * smoothstep(-0.35, 0.2, dot(N, uSunDir));
  vec3 Nf = N; // the cloth as it hangs, before the pleats lean it: the sky's rim belongs to the silhouette
  N = normalize(N - T * slope * lean * (inside > 0.5 ? -1.0 : 1.0));
  float flank = slope * dot(T, uSunDir);
  float open = (1.0 - brimShade(vWorld)) * (1.0 - 0.7 * smoothstep(0.02, 0.2, flank));

  // the hem band and the thread above it, measured up from the hem so they ride the cloth
  float hb = h - 0.52;
  float band = smoothstep(0.032, 0.04, hb) * (1.0 - smoothstep(0.082, 0.09, hb));
  float thread = smoothstep(0.106, 0.111, hb) * (1.0 - smoothstep(0.12, 0.125, hb));
  float trim = max(band, thread);
  float back = cos(a);
  if (back > 0.3 && inside < 0.5) {
    vec2 p = vec2(vCloak.x, h - 1.2) / 0.16;
    trim = max(trim, (1.0 - smoothstep(-0.02, 0.03, swallow(p))) * smoothstep(0.3, 0.55, back));
  }
  lit = mix(lit, uTrim, trim);
  shade = mix(shade, uTrim * 0.55, trim);

  // the yoke: a curved seam across the shoulders, the piece above it taking a little more of the sky
  float ys = 1.3 - 0.09 * (1.0 - cos(a));
  float yoke = smoothstep(ys - 0.004, ys + 0.004, h);
  float seam = 1.0 - smoothstep(0.0035, 0.008, abs(h - ys));
  lit *= mix(1.0, 1.05, yoke) * (1.0 - 0.3 * seam);
  shade *= mix(1.0, 1.06, yoke) * (1.0 - 0.3 * seam);

  vec3 col = celPaint(lit, shade, N, open);
  // the bottom of each fold keeps a line of the darker paint
  col *= 1.0 - 0.2 * smoothstep(0.74, 0.95, -crest);
  col += rimPaint(lit, shade, Nf, V, 0.28) * (1.0 - inside);
  // in the shade the bell still turns: a soft fill from over the viewer's left shoulder
  float sunAmt = smoothstep(0.0, 0.035, dot(N, uSunDir) + 0.06) * open;
  vec3 Rv = cross(vec3(0.0, 1.0, 0.0), V);
  float rl = length(Rv);
  Rv = rl > 0.05 ? Rv / rl : vec3(1.0, 0.0, 0.0);
  float fill = smoothstep(-0.25, 0.3, dot(Nf, normalize(V * 0.5 - Rv * 0.6 + vec3(0.0, 0.45, 0.0))));
  col *= mix(1.0, mix(0.93, 1.06, fill), 1.0 - sunAmt);
  // the cloth catches the lantern at night, and the hem is a touch warmer where it turns
  col += lit * lampLight(vWorld) * 0.55;
  gl_FragColor = outColor(applyFog(col, vWorld), ${ALPHA.CLOAK.toFixed(3)});
}
`;

const CLOAK_HULL_VERT = /* glsl */ `
void main() {
  vec4 w = modelMatrix * vec4(position + normal * ${FORWARD_HULL.toFixed(4)}, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const CLOAK_HULL_FRAG = /* glsl */ `
void main() { gl_FragColor = vec4(0.045, 0.037, 0.06, 1.0); }
`;

// --------------------------------------------------------------------------------------------- cloth
// A closed bell from a yoke on the shoulders to just below the knee, as a spring lattice. The top ring is pinned to
// the chest joint, the rest falls under gravity and the wind of his own speed, and the body pushes it out: the
// cloth rides over the shoulders, the swinging arms and the running legs instead of passing through them.
// Two substeps' worth of damping and three constraint passes: enough for a cloak at a run, and nothing is
// allocated after creation.

const CU = 32; // around
const CV = 12; // down
const C_N = CU * (CV + 1);
const C_PIN = 2; // the collar and the yoke ride the chest joint; the rows below fall
const C_YOKE_V = 1 / CV; // the row that sits on the shoulder line
const C_COLLAR_Y = 1.5; // the collar: a band round the base of the neck, lying on the shoulders
const C_COLLAR_RX = 0.155; // ...it tucks under the sleeves at the sides
const C_COLLAR_RZ = 0.118;
const C_YOKE_Y = 1.44; // the row the cloth falls from, across the upper back
const C_RX0 = 0.17; // its half-width: inside the figure's silhouette, so the arms swing outside the cloth
const C_RZ0 = 0.145; // its half-depth: just clear of the shirt's back
const C_BOT_Y = 0.52; // the hem, at the knee: the feet swing out below it
const C_R1 = 0.42; // the hem
const C_OPEN = 2.2; // how far round the falling cloth reaches (126 deg): the arms and the shirt stay in front of it
const C_CHEST_Y = REST.hipsY + REST.chest[1]; // where the chest joint sits at rest (the yoke is pinned to it)
const TRUNK_RX = 0.15; // the figure's own ellipse, which the cloth may not fall inside of
const TRUNK_RZ = 0.136; // (narrower than the shirt in width, deeper than it at the back)

export function createHero(ctx) {
  const THREE = ctx.THREE;
  const group = new THREE.Group();
  group.name = 'hero';

  const { root, nodes } = buildRig(THREE);
  const geo = buildFigure(THREE);

  // --- joints: one flat mat4[22], uploaded as it is
  const jointData = new Float32Array(NJ * 16);
  // the brim as a disc in world space, for the shadow it throws on him (no radius while the hat is off his head)
  const hatU = { value: new THREE.Vector4(0, 0, 0, 0) };
  const hatN = { value: new THREE.Vector3(0, 1, 0) };
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uJoints: { value: jointData }, uHat: hatU, uHatN: hatN },
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'hero-figure';
  group.add(mesh);
  ctx.warm(mesh.clone());

  // tier C draws the line as an inverted hull (tier A inks it in the final pass from the alpha ids)
  if (ctx.engine.tier !== 'A') {
    const hullMat = makeMaterial(ctx, {
      vertexShader: HULL_VERT,
      fragmentShader: HULL_FRAG,
      uniforms: { uJoints: { value: jointData } },
      side: THREE.BackSide,
    });
    const hull = new THREE.Mesh(geo, hullMat);
    hull.frustumCulled = false;
    group.add(hull);
    ctx.warm(hull.clone());
  }

  // --- the cloak: the paint is the one the save has equipped (healing's blue until another is earned)
  const wanted = ctx.game && ctx.game.save && ctx.game.save.data ? ctx.game.save.data.cloak : 'blue';
  const cloakPaint = CLOAK_PAINTS[wanted] || CLOAK_PAINTS.blue;
  const cloak = buildCloak(THREE, ctx, cloakPaint, { uHat: hatU, uHatN: hatN });
  group.add(cloak.mesh);
  if (ctx.engine.tier !== 'A') {
    // tier A inks the cloak from its alpha id; the forward tier needs the hull
    const cloakHullMat = makeMaterial(ctx, {
      vertexShader: CLOAK_HULL_VERT,
      fragmentShader: CLOAK_HULL_FRAG,
      side: THREE.BackSide,
    });
    const cloakHull = new THREE.Mesh(cloak.mesh.geometry, cloakHullMat);
    cloakHull.frustumCulled = false;
    cloakHull.name = 'hero-cloak-hull';
    group.add(cloakHull);
    ctx.warm(cloakHull.clone());
  }

  // --- state
  let clock = 0;
  let phase = 0;
  let lean = 0; // side lean from turning, smoothed
  let lastYaw = null;
  let yawVel = 0;
  let airBlend = 0;
  let slideBlend = 0;
  let stumble = 0;
  let hatFly = 0; // 0..1 how far the hat has been blown off (drives both the hat and the swallow)
  let hatSettled = 0;
  let birdT = -1; // seconds since the swallow appeared
  let power = null;

  const tmpM = new THREE.Matrix4();
  const tmpM2 = new THREE.Matrix4();
  const tmpRot = new THREE.Matrix4();
  const headM = new THREE.Matrix4();
  const hatLocal = new THREE.Matrix4().makeTranslation(REST.hat[0], REST.hat[1], REST.hat[2]);
  const hatTilt = new THREE.Matrix4().makeRotationX(REST.hatTilt);
  hatLocal.multiply(hatTilt);

  // the body as capsules the cloth cannot pass through: [joint a, joint b, radius, b's local offset]
  // the limbs as capsules the cloth is kept out of: [joint a, joint b, radius, b's offset xyz]. The trunk is
  // not a capsule: it is the ellipse below, which lets the cloth tuck in at the sides and stay out at the back
  const CAPS = [
    [J.ARM_L, J.FORE_L, 0.074, 0, 0, 0],
    [J.FORE_L, J.HAND_L, 0.064, 0, -0.075, 0],
    [J.ARM_R, J.FORE_R, 0.074, 0, 0, 0],
    [J.FORE_R, J.HAND_R, 0.064, 0, -0.075, 0],
    [J.THIGH_L, J.SHIN_L, 0.095, 0, 0, 0],
    [J.SHIN_L, J.FOOT_L, 0.075, 0, 0, 0],
    [J.THIGH_R, J.SHIN_R, 0.095, 0, 0, 0],
    [J.SHIN_R, J.FOOT_R, 0.075, 0, 0, 0],
  ];
  const caps = CAPS.map(() => ({ ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, r: 0 }));
  const anchor = [0, 0, 0];
  // where the glass lantern is in the world, for the light it throws on the road
  const lampWorld = new THREE.Vector3();

  const hidden = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);

  // every joint starts at its rest pose
  const setScale = (j, s) => {
    nodes[j].scale.setScalar(s);
  };

  return {
    group,
    lampWorld,
    get hat() {
      return nodes[J.HAT];
    },
    onEvent(type, p) {
      if (type === 'stumble' || type === 'crash') {
        stumble = 1;
        hatFly = 0;
        hatSettled = 0;
        birdT = -1;
      } else if (type === 'hatBack') {
        birdT = -1;
      } else if (type === 'power') {
        power = p && p.power;
      } else if (type === 'powerEnd') {
        power = null;
      }
    },
    update(dt, info) {
      clock += dt;
      const r = info.runner;
      const state = info.state;
      const speed = r ? r.speed : 0;
      const running = (state === 'run' || state === 'intro') && !!r;
      const grounded = r ? r.grounded : true;
      const sliding = !!(r && r.sliding);
      const alive = r ? r.alive !== false : true;

      // ---- the run cycle: one stride per 3.3 m, eased in as he picks up speed
      const gait = running && speed > 0.4 ? 1 : 0;
      phase += dt * (speed / 3.3) * Math.PI * 2 * gait;
      const swing = 0.42 + 0.075 * Math.max(0, speed - 6);
      const amp = gait * (0.62 + 0.03 * Math.max(0, speed - 8));

      airBlend += ((grounded ? 0 : 1) - airBlend) * Math.min(1, dt * 12);
      slideBlend += ((sliding ? 1 : 0) - slideBlend) * Math.min(1, dt * 14);
      stumble = Math.max(0, stumble - dt * 1.6);

      // side lean follows the rate the body turns (the road's bends, lane changes)
      if (r) {
        const yaw = info.pose.yaw;
        if (lastYaw !== null) {
          let d = yaw - lastYaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          yawVel += (d / Math.max(dt, 0.001) - yawVel) * Math.min(1, dt * 8);
        }
        lastYaw = yaw;
      }
      const leanTarget = Math.max(-0.5, Math.min(0.5, -yawVel * 0.16 * Math.min(1, speed / 9)));
      lean += (leanTarget - lean) * Math.min(1, dt * 6);

      // ---- place the body under the camera-facing group
      group.position.set(info.pose.px, info.pose.py, info.pose.pz);
      group.rotation.y = info.pose.yaw;

      const n = nodes;
      const breathe = Math.sin(clock * 1.7) * 0.008 * (1 - gait);

      // hips: the bob of a run, the crouch of a slide, the drop of a stumble
      const bob = gait * Math.abs(Math.sin(phase)) * 0.035;
      n[J.HIPS].position.set(0, REST.hipsY + bob - slideBlend * 0.42 + breathe * 0.5, 0);
      n[J.HIPS].rotation.set(0, 0, Math.sin(phase) * 0.05 * gait + lean * 0.5);
      n[J.CHEST].rotation.set(
        0.1 * gait + 0.06 + slideBlend * 0.85 + stumble * 0.5 + airBlend * -0.12,
        Math.sin(phase) * 0.1 * gait,
        -lean * 0.4,
      );
      n[J.HEAD].rotation.set(
        -0.08 * gait - slideBlend * 0.9 - stumble * 0.3 + airBlend * 0.1,
        -Math.sin(phase) * 0.05 * gait,
        lean * 0.3,
      );

      // legs: one forward, one back; the trailing knee bends. A jump tucks them, a slide throws them forward.
      const legPhase = [phase, phase + Math.PI];
      const legSign = [1, -1];
      for (let k = 0; k < 2; k++) {
        const thigh = k === 0 ? J.THIGH_L : J.THIGH_R;
        const shin = k === 0 ? J.SHIN_L : J.SHIN_R;
        const foot = k === 0 ? J.FOOT_L : J.FOOT_R;
        const s = Math.sin(legPhase[k]);
        const c = Math.cos(legPhase[k]);
        let th = s * amp * 1.05;
        let sh = -Math.max(0, -s) * amp * 1.5 - 0.06;
        let ft = -th * 0.35 - sh * 0.3;
        // jump: knees up, a little split in the air
        th = th * (1 - airBlend) + (0.85 + 0.25 * legSign[k]) * airBlend;
        sh = sh * (1 - airBlend) + -1.15 * airBlend;
        ft = ft * (1 - airBlend) + 0.25 * airBlend;
        // slide: the leading leg straight forward, the other folded under
        const slideTh = k === 0 ? 1.25 : 0.5;
        const slideSh = k === 0 ? -0.15 : -1.5;
        th = th * (1 - slideBlend) + slideTh * slideBlend;
        sh = sh * (1 - slideBlend) + slideSh * slideBlend;
        ft = ft * (1 - slideBlend) + (k === 0 ? -0.5 : 0.5) * slideBlend;
        // a stumble throws the feet out from under him
        th += stumble * 0.35;
        n[thigh].rotation.x = th;
        n[shin].rotation.x = sh;
        n[foot].rotation.x = ft;
        n[thigh].rotation.z = (k === 0 ? 1 : -1) * (0.03 + lean * 0.1);
      }

      // arms: opposite the legs, forward on a jump, back on a slide, wide on a stumble. The elbow only ever folds
      // forward (a hand that trails behind the elbow would come up through the cloak's back)
      for (let k = 0; k < 2; k++) {
        const arm = k === 0 ? J.ARM_L : J.ARM_R;
        const fore = k === 0 ? J.FORE_L : J.FORE_R;
        const hand = k === 0 ? J.HAND_L : J.HAND_R;
        const s = Math.sin(phase + Math.PI + k * Math.PI);
        let a = s * amp * 0.85;
        let f = 0.5 + 0.2 * s;
        a = a * (1 - airBlend) + (-1.15 + 0.15 * k) * airBlend;
        f = f * (1 - airBlend) + 0.55 * airBlend;
        a = a * (1 - slideBlend) + (0.55 + 0.2 * k) * slideBlend;
        f = f * (1 - slideBlend) + 0.35 * slideBlend;
        a += stumble * (k === 0 ? 1.0 : 0.7);
        n[arm].rotation.set(a, 0, (k === 0 ? 1 : -1) * (0.12 + 0.28 * Math.abs(lean)));
        n[fore].rotation.x = f;
        n[hand].rotation.x = 0.05;
      }

      // ---- the things he carries: only what is in play is built (a zero scale takes the rest away)
      setScale(J.LANTERN, 1);
      n[J.LANTERN].rotation.x = -0.12 - gait * Math.sin(phase + 1) * 0.12;
      n[J.LANTERN].rotation.z = Math.sin(clock * 2.1) * 0.05 + lean * 0.3;

      const paper = !!(r && (r.shield || power === 'shield'));
      setScale(J.PAPER, paper ? 1 : 0.0001);
      n[J.PAPER].rotation.x = Math.sin(clock * 1.9) * 0.07;
      n[J.PAPER].rotation.z = Math.cos(clock * 1.3) * 0.06 + lean * 0.35;

      const dandelion = power === 'glide';
      setScale(J.DANDELION, dandelion ? 1 : 0.0001);
      if (dandelion) {
        n[J.DANDELION].rotation.z = Math.sin(clock * 2.3) * 0.1;
      }

      // ---- matrices: the body first, then the hat (it rides the head until it is blown off)
      setScale(J.HAT, 1);
      n[J.HAT].position.set(0, 0, 0);
      n[J.HAT].rotation.set(0, 0, 0);
      root.updateMatrixWorld(true);

      const hatOn = !r || r.hatOn || !alive;
      if (hatOn) {
        hatFly = Math.max(0, hatFly - dt * 3);
        hatSettled = 0;
        tmpM.multiplyMatrices(n[J.HEAD].matrixWorld, hatLocal);
        n[J.HAT].matrixAutoUpdate = false;
        n[J.HAT].matrix.copy(tmpM);
      } else {
        // blown off: it tumbles up and away, lands behind him, and the swallow comes for it
        hatFly = Math.min(1, hatFly + dt * 2.2);
        const left = Math.max(0, r.hatT);
        if (birdT >= 0) birdT += dt;
        else if (left < 2.6) birdT = 0;
        // where the hat is: a rising arc that settles into the grass a little behind him
        const t = Math.min(1, hatFly);
        const up = Math.sin(t * Math.PI) * 0.6;
        const back = 0.35 + t * 1.6;
        const hx = Math.sin(t * 9) * 0.16 * (1 - t);
        tmpM2.makeTranslation(hx, 1.6 + up - t * 1.42, back);
        tmpRot.makeRotationX(-t * 2.6);
        tmpM2.multiply(tmpRot);
        tmpRot.makeRotationZ(t * 1.4);
        tmpM2.multiply(tmpRot);
        n[J.HAT].matrixAutoUpdate = false;
        n[J.HAT].matrix.copy(tmpM2);
      }

      // the swallow: down from behind-right, snatching the hat, then up and gone
      const birdOn = !hatOn && birdT >= 0;
      setScale(J.BIRD, birdOn ? 1 : 0.0001);
      if (birdOn) {
        const b = Math.min(1.6, birdT);
        const swoop = Math.min(1, b / 0.9);
        const c = Math.max(0, b - 0.9);
        const bx = 1.9 - swoop * 1.7 + c * 0.6;
        const by = 1.5 - swoop * 0.35 + c * 1.1;
        const bz = 2.2 - swoop * 0.9 - c * 1.3;
        n[J.BIRD].position.set(bx, by, bz);
        n[J.BIRD].rotation.set(0, -0.6 + c * 0.9, -0.25 + swoop * 0.4);
        const flap = Math.sin(clock * 16) * 0.9;
        n[J.WING_L].rotation.z = flap;
        n[J.WING_R].rotation.z = -flap;
      }

      // ---- the cloak: the body as capsules it cannot pass through, then the cloth (the lanterns hang on it)
      root.updateMatrixWorld(true);
      for (let c = 0; c < CAPS.length; c++) {
        const def = CAPS[c];
        const a = n[def[0]].matrixWorld.elements;
        const b = n[def[1]].matrixWorld.elements;
        const cp = caps[c];
        cp.ax = a[12];
        cp.ay = a[13];
        cp.az = a[14];
        cp.bx = b[0] * def[3] + b[4] * def[4] + b[8] * def[5] + b[12];
        cp.by = b[1] * def[3] + b[5] * def[4] + b[9] * def[5] + b[13];
        cp.bz = b[2] * def[3] + b[6] * def[4] + b[10] * def[5] + b[14];
        cp.r = def[2];
      }
      cloak.update(dt, { speed, gait, lean, vy: r ? r.vy : 0, chest: n[J.CHEST].matrixWorld, caps });

      // the lanterns hang from the hem of the cloak, at its sides. The bell is far wider than the hips (at a run it
      // trails a full metre behind him), so nothing hung higher stays outside it; at the hem the cloth ends, and
      // the cord reaches the cloth it hangs from
      cloak.pointAt(0.85, 1, anchor);
      n[J.LANTERN].position.set(anchor[0], Math.max(anchor[1], 0.34), anchor[2]);
      cloak.pointAt(0.15, 1, anchor);
      n[J.PAPER].position.set(anchor[0], Math.max(anchor[1], 0.36), anchor[2]);

      // ---- upload the joints
      root.updateMatrixWorld(true);
      for (let j = 0; j < NJ; j++) {
        const e = n[j].matrixWorld.elements;
        jointData.set(e, j * 16);
      }
      // the hat's matrix is outside the tree once it is independent
      jointData.set(n[J.HAT].matrix.elements, J.HAT * 16);

      // the brim, as the disc that throws its shadow on him
      group.updateMatrixWorld(true);
      tmpM.multiplyMatrices(group.matrixWorld, n[J.HAT].matrix);
      const he = tmpM.elements;
      hatU.value.set(he[12] - he[4] * 0.05, he[13] - he[5] * 0.05, he[14] - he[6] * 0.05, hatOn ? 0.36 : 0);
      hatN.value.set(he[4], he[5], he[6]);
      // the glass of the lantern, in the world: the light it throws on the road follows it
      tmpM.multiplyMatrices(group.matrixWorld, n[J.LANTERN].matrixWorld);
      lampWorld.set(tmpM.elements[12], tmpM.elements[13] - 0.2, tmpM.elements[14]);
    },
  };
}

// --------------------------------------------------------------------------------------------- cloak mesh
function buildCloak(THREE, ctx, paint, shared) {
  const pos = new Float32Array(C_N * 3);
  const prev = new Float32Array(C_N * 3);
  const rest = new Float32Array(C_N * 3);
  const nrm = new Float32Array(C_N * 3);
  const lit = new Float32Array(C_N * 3);
  const shade = new Float32Array(C_N * 3);

  // the ring angle of a column: every row uses the same columns (so no quad is ever sheared), and the collar
  // and the row under it simply close the ring at the front, where the falling cloth stays open
  const angleOf = (i) => -C_OPEN + (2 * C_OPEN * i) / (CU - 1);

  // the rest shape: a collar at the neck, the row under it hugging the upper back, then a bell that stays inside
  // the figure's silhouette down to the elbows and falls away below them, so the arms swing outside the cloth
  const shape = (i, j, out = [0, 0, 0]) => {
    const a = angleOf(i, j);
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    if (j < C_PIN) {
      const t = j / (C_PIN - 1);
      out[0] = sa * (C_COLLAR_RX + (C_RX0 - C_COLLAR_RX) * t);
      out[1] = C_COLLAR_Y + (C_YOKE_Y - C_COLLAR_Y) * t;
      out[2] = ca * (C_COLLAR_RZ + (C_RZ0 - C_COLLAR_RZ) * t);
      return out;
    }
    const t = (j / CV - C_YOKE_V) / (1 - C_YOKE_V);
    // close against the back until the elbows, then out into the pleated bell of the hem
    const g = Math.pow(Math.max(0, (t - 0.12) / 0.88), 1.25);
    const fold = 1 + 0.09 * Math.sin(a * 6 + 1.2) * t + 0.04 * Math.sin(a * 11 - 0.4) * t * t;
    const rx = (C_RX0 + (C_R1 - C_RX0) * g) * fold;
    const rz = (C_RZ0 + (C_R1 * 0.92 - C_RZ0) * g) * fold;
    out[0] = sa * rx;
    out[1] = C_YOKE_Y + (C_BOT_Y - C_YOKE_Y) * t;
    out[2] = ca * rz + Math.sin(t * Math.PI) * 0.02;
    return out;
  };
  const info = new Float32Array(C_N * 3); // rest lateral, rest height, the ring angle itself (so pleats can follow the folds)
  for (let j = 0; j <= CV; j++) {
    for (let i = 0; i < CU; i++) {
      const k = j * CU + i;
      const p = shape(i, j);
      rest[k * 3] = p[0];
      rest[k * 3 + 1] = p[1];
      rest[k * 3 + 2] = p[2];
      pos[k * 3] = p[0];
      pos[k * 3 + 1] = p[1];
      pos[k * 3 + 2] = p[2];
      prev[k * 3] = p[0];
      prev[k * 3 + 1] = p[1];
      prev[k * 3 + 2] = p[2];
      info[k * 3] = p[0];
      info[k * 3 + 1] = p[1];
      info[k * 3 + 2] = angleOf(i, j);
    }
  }

  // index buffer (two triangles per quad; the fall is open at the front, and so is the collar above it, whose
  // ends sit on the shoulders)
  const idx = [];
  for (let j = 0; j < CV; j++) {
    for (let i = 0; i < CU - 1; i++) {
      const a = j * CU + i;
      const b = j * CU + ((i + 1) % CU);
      const c = (j + 1) * CU + i;
      const d = (j + 1) * CU + ((i + 1) % CU);
      idx.push(a, c, b, b, c, d);
    }
  }

  // paint: the cloak takes one colour, a little lighter across the shoulders (static, uploaded once)
  for (let k = 0; k < C_N; k++) {
    const v = Math.floor(k / CU) / CV;
    const up = 1 - v * 0.35;
    lit[k * 3] = paint.lit[0] * up;
    lit[k * 3 + 1] = paint.lit[1] * up;
    lit[k * 3 + 2] = paint.lit[2] * up;
    shade[k * 3] = paint.shade[0];
    shade[k * 3 + 1] = paint.shade[1];
    shade[k * 3 + 2] = paint.shade[2];
  }

  // BufferAttribute, not Float32BufferAttribute: the latter copies the array, and the cloth writes into these
  // two buffers every frame
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  const nrmAttr = new THREE.BufferAttribute(nrm, 3);
  nrmAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('normal', nrmAttr);
  geo.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 3));
  geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 3));
  geo.setAttribute('aCloak', new THREE.Float32BufferAttribute(info, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);

  const mat = makeMaterial(ctx, {
    vertexShader: CLOAK_VERT,
    fragmentShader: CLOAK_FRAG,
    uniforms: {
      uTrim: { value: new THREE.Vector3(paint.trim[0], paint.trim[1], paint.trim[2]) },
      uLiningLit: { value: new THREE.Vector3(paint.lining[0][0], paint.lining[0][1], paint.lining[0][2]) },
      uLiningShade: { value: new THREE.Vector3(paint.lining[1][0], paint.lining[1][1], paint.lining[1][2]) },
      uHat: shared.uHat,
      uHatN: shared.uHatN,
    },
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'hero-cloak';
  ctx.warm(mesh.clone());

  // structural distances (around, down, shear) and a bend link every other row so the drape keeps its bell
  const links = [];
  const link = (a, b) => {
    const d = Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
    links.push({ a, b, d });
  };
  for (let j = 0; j <= CV; j++) {
    const closed = j < C_PIN;
    for (let i = 0; i < CU; i++) {
      const a = j * CU + i;
      const b = j * CU + ((i + 1) % CU);
      const last = closed || i < CU - 1;
      if (last) link(a, b); // around
      if (j < CV) {
        link(a, a + CU); // down
        if (last) link(b, a + CU); // shear
      }
      if (j + 2 <= CV) link(a, a + CU * 2); // bend
      if (j >= C_PIN && i + 2 < CU) link(a, a + 2); // across: the ring keeps its pleats instead of collapsing
    }
  }

  let t = 0;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const nv = new THREE.Vector3();

  function update(dt, info) {
    t += dt;
    const speed = info.speed;
    const wind = Math.min(1.6, speed / 12);
    // the wind of his own run pushes the hem back (+Z), the turn pushes it out (lean)
    const gust = 0.55 + 0.45 * Math.sin(t * 2.3) * Math.sin(t * 1.1 + 2);

    // the collar and the yoke ride the chest joint (the rest shape is authored around its rest position)
    const ch = info.chest.elements;
    for (let j = 0; j < C_PIN; j++) {
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const rx = rest[k];
        const ry = rest[k + 1] - C_CHEST_Y;
        const rz = rest[k + 2];
        const tx = ch[0] * rx + ch[4] * ry + ch[8] * rz + ch[12];
        const ty = ch[1] * rx + ch[5] * ry + ch[9] * rz + ch[13];
        const tz = ch[2] * rx + ch[6] * ry + ch[10] * rz + ch[14];
        pos[k] = tx;
        pos[k + 1] = ty;
        pos[k + 2] = tz;
        prev[k] = tx;
        prev[k + 1] = ty;
        prev[k + 2] = tz;
      }
    }

    // integrate the free rows
    const damp = 0.9;
    const g = -11 * dt * dt;
    const lag = -(info.vy || 0) * dt * dt * 3.2; // his own rise and fall: the cloth trails behind it
    for (let j = C_PIN; j <= CV; j++) {
      const v = j / CV;
      // the wind of his own run, as an acceleration (m/s^2): it presses the cloth back (+Z) and lifts the hem a
      // little. Against gravity that is a cape trailing about thirty degrees, not a flag
      const push = (1.5 + 5.5 * v * v) * wind * gust * dt * dt;
      const lift = (0.3 + 1.6 * v * v) * wind * gust * dt * dt;
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const px = pos[k];
        const py = pos[k + 1];
        const pz = pos[k + 2];
        // verlet with damping, plus gravity and the wind of the run (back and out)
        let nx = px + (px - prev[k]) * damp;
        let ny = py + (py - prev[k + 1]) * damp + g + lag * v;
        let nz = pz + (pz - prev[k + 2]) * damp;
        const side = Math.sin(angleOf(i, j));
        // the cut's own flare: the cloth is wider than the yoke it hangs from, so it stands off the body
        const flare = (1.0 + 2.2 * v) * dt * dt;
        nx += (side * (0.5 + 0.8 * v) * wind * gust + info.lean * v * 4) * dt * dt + side * flare;
        nz += Math.cos(angleOf(i, j)) * flare;
        ny += lift;
        nz += push;
        prev[k] = px;
        prev[k + 1] = py;
        prev[k + 2] = pz;
        pos[k] = nx;
        pos[k + 1] = ny;
        pos[k + 2] = nz;
      }
    }

    // constraints: distance, three relaxation passes, the body pushing the cloth out between them
    const caps = info.caps;
    const pinned = C_PIN * CU;
    for (let pass = 0; pass < 3; pass++) {
      for (let l = 0; l < links.length; l++) {
        const L = links[l];
        const ka = L.a * 3;
        const kb = L.b * 3;
        const dx = pos[kb] - pos[ka];
        const dy = pos[kb + 1] - pos[ka + 1];
        const dz = pos[kb + 2] - pos[ka + 2];
        const len = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = (len - L.d) / len * 0.5;
        const mx = dx * diff;
        const my = dy * diff;
        const mz = dz * diff;
        if (L.a >= pinned) {
          pos[ka] += mx;
          pos[ka + 1] += my;
          pos[ka + 2] += mz;
        }
        if (L.b >= pinned) {
          pos[kb] -= mx;
          pos[kb + 1] -= my;
          pos[kb + 2] -= mz;
        }
      }
      for (let j = C_PIN; j <= CV; j++) {
        for (let i = 0; i < CU; i++) {
          const k = (j * CU + i) * 3;
          for (let c = 0; c < caps.length; c++) {
            const cp = caps[c];
            const ex = cp.bx - cp.ax;
            const ey = cp.by - cp.ay;
            const ez = cp.bz - cp.az;
            let tt = ((pos[k] - cp.ax) * ex + (pos[k + 1] - cp.ay) * ey + (pos[k + 2] - cp.az) * ez) / (ex * ex + ey * ey + ez * ez || 1e-6);
            tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
            const ox = pos[k] - (cp.ax + ex * tt);
            const oy = pos[k + 1] - (cp.ay + ey * tt);
            const oz = pos[k + 2] - (cp.az + ez * tt);
            const d2 = ox * ox + oy * oy + oz * oz;
            if (d2 < cp.r * cp.r) {
              const d = Math.sqrt(d2) || 1e-5;
              const s = (cp.r - d) / d;
              pos[k] += ox * s;
              pos[k + 1] += oy * s;
              pos[k + 2] += oz * s;
            }
          }
        }
      }
    }

    // the trunk: the cloth may not fall inside the shirt, but at the sides it may tuck under the arms, so the
    // guard is the figure's own ellipse (narrower than the shirt in width, deeper than it at the back), carried
    // by the chest so it follows the lean of his run
    for (let j = C_PIN; j <= CV; j++) {
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const sy = (pos[k + 1] - ch[13]) / ch[5];
        const cx = ch[4] * sy + ch[12];
        const cz = ch[6] * sy + ch[14];
        const ex = (pos[k] - cx) / TRUNK_RX;
        const ez = (pos[k + 2] - cz) / TRUNK_RZ;
        const e = ex * ex + ez * ez;
        if (e < 1) {
          const s = 1 / Math.sqrt(e || 1e-6);
          pos[k] = cx + (pos[k] - cx) * s;
          pos[k + 2] = cz + (pos[k + 2] - cz) * s;
        }
      }
    }

    // the cut's own bell: the cloth may not fall inside the cone it is cut to, so the arms and the legs stay under
    // it and a limb swinging back never comes through its back
    for (let j = C_PIN; j <= CV; j++) {
      const t = (j / CV - C_YOKE_V) / (1 - C_YOKE_V);
      const g = Math.pow(Math.max(0, (t - 0.12) / 0.88), 1.25);
      const rMin = (C_RX0 + (C_R1 - C_RX0) * g) * 0.85;
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const dx = pos[k] - ch[12];
        const dz = pos[k + 2] - ch[14];
        const r = Math.hypot(dx, dz);
        if (r < rMin) {
          const s = rMin / (r || 1e-6);
          pos[k] = ch[12] + dx * s;
          pos[k + 2] = ch[14] + dz * s;
        }
      }
    }

    // normals from the lattice: one sheet, so the winding gives every normal the same side (down x around = out)
    for (let j = 0; j <= CV; j++) {
      const open = j >= C_PIN;
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const kR = (j * CU + (open ? Math.min(CU - 1, i + 1) : (i + 1) % CU)) * 3;
        const kL = (j * CU + (open ? Math.max(0, i - 1) : (i + CU - 1) % CU)) * 3;
        const kD = (Math.min(CV, j + 1) * CU + i) * 3;
        const kU = (Math.max(0, j - 1) * CU + i) * 3;
        v0.set(pos[kR] - pos[kL], pos[kR + 1] - pos[kL + 1], pos[kR + 2] - pos[kL + 2]);
        v1.set(pos[kD] - pos[kU], pos[kD + 1] - pos[kU + 1], pos[kD + 2] - pos[kU + 2]);
        nv.crossVectors(v1, v0).normalize();
        if (!isFinite(nv.x + nv.y + nv.z)) nv.set(pos[k], 0.25, pos[k + 2]).normalize();
        nrm[k] = nv.x;
        nrm[k + 1] = nv.y;
        nrm[k + 2] = nv.z;
      }
    }
    // the yoke is pinned, so its back point always knows which side of the sheet faces out
    const ky = (CU + CU / 2) * 3;
    const out = nrm[ky] * (pos[ky] - ch[12]) + nrm[ky + 1] * (pos[ky + 1] - ch[13]) + nrm[ky + 2] * (pos[ky + 2] - ch[14]);
    if (out < 0) {
      for (let k = 0; k < C_N * 3; k++) nrm[k] = -nrm[k];
    }

    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  }

  // where the cloth is at (u across the open fall, v down), bilinearly
  function pointAt(u, v, out) {
    const fu = Math.min(CU - 1.001, Math.max(0, u * (CU - 1)));
    const fv = Math.min(CV - 1e-4, Math.max(0, v * CV));
    const i0 = Math.floor(fu);
    const i1 = Math.min(CU - 1, i0 + 1);
    const tu = fu - i0;
    const j0 = Math.floor(fv);
    const j1 = Math.min(CV, j0 + 1);
    const tv = fv - j0;
    const a = (j0 * CU + i0) * 3;
    const b = (j0 * CU + i1) * 3;
    const c = (j1 * CU + i0) * 3;
    const d = (j1 * CU + i1) * 3;
    for (let m = 0; m < 3; m++) {
      const top = pos[a + m] + (pos[b + m] - pos[a + m]) * tu;
      const bot = pos[c + m] + (pos[d + m] - pos[c + m]) * tu;
      out[m] = top + (bot - top) * tv;
    }
    return out;
  }

  return { mesh, update, pointAt };
}
