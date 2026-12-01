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
  vec3 N = normalize(vN);
  if (dot(N, uCamPos - vWorld) < 0.0) N = -N;
  vec3 col = celPaint(vLit, vShade, N, 1.0);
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
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;

void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vLit = aLit;
  vShade = aShade;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const CLOAK_FRAG = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;

void main() {
  vec3 N = normalize(vN);
  if (dot(N, uCamPos - vWorld) < 0.0) N = -N;
  vec3 col = celPaint(vLit, vShade, N, 1.0);
  // the cloth catches the lantern at night, and the hem is a touch warmer where it turns
  col += vLit * lampLight(vWorld) * 0.55;
  gl_FragColor = outColor(applyFog(col, vWorld), ${ALPHA.CLOAK.toFixed(3)});
}
`;

// --------------------------------------------------------------------------------------------- cloth
// A closed bell from the shoulders to just below the knee, as a spring lattice. The top ring is pinned to the
// shoulders (the chest joint), the rest falls under gravity and the wind of his own speed. Two substeps per frame,
// three constraint passes: enough for a cloak at a run, and nothing is allocated after creation.

const CU = 20; // around
const CV = 9; // down
const C_N = CU * (CV + 1);
const C_TOP_Y = 1.44;
const C_BOT_Y = 0.47;
const C_R0 = 0.14;
const C_R1 = 0.355;

export function createHero(ctx) {
  const THREE = ctx.THREE;
  const group = new THREE.Group();
  group.name = 'hero';

  const { root, nodes } = buildRig(THREE);
  const geo = buildFigure(THREE);

  // --- joints: one flat mat4[22], uploaded as it is
  const jointData = new Float32Array(NJ * 16);
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uJoints: { value: jointData } },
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

  // --- the cloak
  const cloak = buildCloak(THREE, ctx, CLOAK_PAINTS.blue);
  group.add(cloak.mesh);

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

  const cloakPaint = CLOAK_PAINTS.blue;
  const cloakLit = new THREE.Color(...cloakPaint.lit);
  const cloakShade = new THREE.Color(...cloakPaint.shade);

  const hidden = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);

  // every joint starts at its rest pose
  const setScale = (j, s) => {
    nodes[j].scale.setScalar(s);
  };

  return {
    group,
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

      // arms: opposite the legs, forward on a jump, back on a slide, wide on a stumble
      for (let k = 0; k < 2; k++) {
        const arm = k === 0 ? J.ARM_L : J.ARM_R;
        const fore = k === 0 ? J.FORE_L : J.FORE_R;
        const hand = k === 0 ? J.HAND_L : J.HAND_R;
        const s = Math.sin(phase + Math.PI + k * Math.PI);
        let a = s * amp * 0.85;
        let f = -0.32 - Math.max(0, -s) * 0.55;
        a = a * (1 - airBlend) + (-1.15 + 0.15 * k) * airBlend;
        f = f * (1 - airBlend) + -0.55 * airBlend;
        a = a * (1 - slideBlend) + (0.55 + 0.2 * k) * slideBlend;
        f = f * (1 - slideBlend) + -0.35 * slideBlend;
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

      // ---- upload the joints
      root.updateMatrixWorld(true);
      for (let j = 0; j < NJ; j++) {
        const e = n[j].matrixWorld.elements;
        jointData.set(e, j * 16);
      }
      // the hat's matrix is outside the tree once it is independent
      jointData.set(n[J.HAT].matrix.elements, J.HAT * 16);

      // ---- the cloak
      cloak.update(dt, {
        speed,
        gait,
        lean,
        sliding: slideBlend,
        air: airBlend,
        chest: n[J.CHEST].matrixWorld,
        lit: cloakLit,
        shade: cloakShade,
      });
    },
  };
}

// --------------------------------------------------------------------------------------------- cloak mesh
function buildCloak(THREE, ctx, paint) {
  const pos = new Float32Array(C_N * 3);
  const prev = new Float32Array(C_N * 3);
  const rest = new Float32Array(C_N * 3);
  const nrm = new Float32Array(C_N * 3);
  const lit = new Float32Array(C_N * 3);
  const shade = new Float32Array(C_N * 3);

  // the rest shape: a bell that flares from the shoulders, with a few soft folds down its length
  const shape = (u, v, out = [0, 0, 0]) => {
    const a = u * Math.PI * 2;
    const fold = 1 + 0.045 * Math.sin(a * 5 + 1.2) * v + 0.02 * Math.sin(a * 8 - 0.4) * v * v;
    // healing's silhouette: close at the shoulders, pinched at the waist, flaring to the hem
    const waist = 1 - 0.26 * Math.sin(Math.min(1, v * 1.7) * Math.PI);
    const r = (C_R0 + (C_R1 - C_R0) * Math.pow(v, 1.35)) * waist * fold;
    out[0] = Math.sin(a) * r;
    out[1] = C_TOP_Y + (C_BOT_Y - C_TOP_Y) * v;
    out[2] = Math.cos(a) * r * 0.94 + Math.sin(v * Math.PI) * 0.02;
    return out;
  };
  for (let j = 0; j <= CV; j++) {
    for (let i = 0; i < CU; i++) {
      const k = j * CU + i;
      const p = shape(i / CU, j / CV);
      rest[k * 3] = p[0];
      rest[k * 3 + 1] = p[1];
      rest[k * 3 + 2] = p[2];
      pos[k * 3] = p[0];
      pos[k * 3 + 1] = p[1];
      pos[k * 3 + 2] = p[2];
      prev[k * 3] = p[0];
      prev[k * 3 + 1] = p[1];
      prev[k * 3 + 2] = p[2];
    }
  }

  // index buffer (two triangles per quad, closed around)
  const idx = [];
  for (let j = 0; j < CV; j++) {
    for (let i = 0; i < CU; i++) {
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

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.Float32BufferAttribute(pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  const nrmAttr = new THREE.Float32BufferAttribute(nrm, 3);
  nrmAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('normal', nrmAttr);
  geo.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 3));
  geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);

  const mat = makeMaterial(ctx, {
    vertexShader: CLOAK_VERT,
    fragmentShader: CLOAK_FRAG,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'hero-cloak';
  ctx.warm(mesh.clone());

  // pinned top ring, structural distances
  const links = [];
  const link = (a, b) => {
    const d = Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    links.push({ a, b, d });
  };
  for (let j = 0; j < CV; j++) {
    for (let i = 0; i < CU; i++) {
      link(j * CU + i, j * CU + ((i + 1) % CU)); // around
      link(j * CU + i, (j + 1) * CU + i); // down
      if (j + 1 <= CV) link(j * CU + ((i + 1) % CU), (j + 1) * CU + i); // shear
    }
  }

  let t = 0;
  const chestM = new THREE.Matrix4();
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const nv = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  function update(dt, info) {
    t += dt;
    const speed = info.speed;
    const wind = Math.min(1.6, speed / 12);
    // the wind of his own run pushes the hem back (+Z), the turn pushes it out (lean)
    const gust = 0.55 + 0.45 * Math.sin(t * 2.3) * Math.sin(t * 1.1 + 2);

    // the pinned ring follows the chest (its height and side lean), the shape itself stays the bell's
    const chestY = info.chest.elements[13];
    const dY = chestY - (REST.hipsY + 0.06);
    for (let i = 0; i < CU; i++) {
      const k = i * 3;
      const targetX = rest[k] + info.lean * 0.05;
      const targetY = rest[k + 1] + dY;
      const targetZ = rest[k + 2];
      pos[k] = targetX;
      pos[k + 1] = targetY - 0.05;
      pos[k + 2] = targetZ;
      prev[k] = targetX;
      prev[k + 1] = targetY - 0.05;
      prev[k + 2] = targetZ;
    }

    // integrate the free rows
    const damp = 0.9;
    const g = -11 * dt * dt;
    for (let j = 1; j <= CV; j++) {
      const v = j / CV;
      // the wind of his own run: it presses the cloth back (+Z) and lifts the hem as he speeds up
      const push = (1.2 + 3.6 * v * v) * wind * gust * dt * dt * 26;
      const lift = (0.2 + 1.1 * v * v) * wind * gust * dt * dt * 9;
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const px = pos[k];
        const py = pos[k + 1];
        const pz = pos[k + 2];
        // verlet with damping, plus gravity and the wind of the run (back and out)
        let nx = px + (px - prev[k]) * damp;
        let ny = py + (py - prev[k + 1]) * damp + g;
        let nz = pz + (pz - prev[k + 2]) * damp;
        const a = (i / CU) * Math.PI * 2;
        const side = Math.sin(a);
        nx += side * (0.6 + 0.9 * v) * wind * gust * dt * dt * 2.2 + info.lean * v * 1.6 * dt * dt;
        ny += lift;
        nz += push;
        // keep it off the body: no closer to the spine than a soft minimum radius
        const rad = Math.hypot(nx, nz);
        const minR = 0.16 + 0.1 * v;
        if (rad < minR && ny > 0.55) {
          const s = minR / Math.max(rad, 1e-4);
          nx *= s;
          nz *= s;
        }
        prev[k] = px;
        prev[k + 1] = py;
        prev[k + 2] = pz;
        pos[k] = nx;
        pos[k + 1] = ny;
        pos[k + 2] = nz;
      }
    }

    // constraints: distance, three relaxation passes
    for (let pass = 0; pass < 3; pass++) {
      for (let l = 0; l < links.length; l++) {
        const { a, b, d } = links[l];
        const ka = a * 3;
        const kb = b * 3;
        const dx = pos[kb] - pos[ka];
        const dy = pos[kb + 1] - pos[ka + 1];
        const dz = pos[kb + 2] - pos[ka + 2];
        const len = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = (len - d) / len * 0.5;
        const mx = dx * diff;
        const my = dy * diff;
        const mz = dz * diff;
        if (a >= CU) {
          pos[ka] += mx;
          pos[ka + 1] += my;
          pos[ka + 2] += mz;
        }
        if (b >= CU) {
          pos[kb] -= mx;
          pos[kb + 1] -= my;
          pos[kb + 2] -= mz;
        }
      }
    }

    // normals from the lattice (a smooth bell is enough: outward from the seam, tilted by the gradient)
    for (let j = 0; j <= CV; j++) {
      for (let i = 0; i < CU; i++) {
        const k = (j * CU + i) * 3;
        const kR = (j * CU + ((i + 1) % CU)) * 3;
        const kL = (j * CU + ((i + CU - 1) % CU)) * 3;
        const kD = (Math.min(CV, j + 1) * CU + i) * 3;
        const kU = (Math.max(0, j - 1) * CU + i) * 3;
        v0.set(pos[kR] - pos[kL], pos[kR + 1] - pos[kL + 1], pos[kR + 2] - pos[kL + 2]);
        v1.set(pos[kD] - pos[kU], pos[kD + 1] - pos[kU + 1], pos[kD + 2] - pos[kU + 2]);
        nv.crossVectors(v0, v1).normalize();
        if (!isFinite(nv.x)) nv.set(pos[k], 0.25, pos[k + 2]).normalize();
        nrm[k] = nv.x;
        nrm[k + 1] = nv.y;
        nrm[k + 2] = nv.z;
      }
    }

    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  }

  return { mesh, update };
}
