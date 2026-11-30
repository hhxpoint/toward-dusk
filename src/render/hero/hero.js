// FIRST VERSION of the wanderer: the healing silhouette (pale straw hat, blue bell of a cloak with an ochre hem,
// thin brown legs) in healing's cel paint, on a simple rig. The hero module proper replaces this with the full
// procedural figure, cloth and animation; the interface (createHero(ctx) -> { group, update(dt, info) }) stays.

import { makeMaterial } from '../materials.js';
import { ALPHA } from '../glsl.js';

export const CLOTHES = {
  CLOAK: [[0.14, 0.32, 0.64], [0.07, 0.13, 0.4]],
  HAT: [[0.95, 0.74, 0.34], [0.66, 0.46, 0.26]],
  SHIRT: [[0.92, 0.86, 0.72], [0.52, 0.52, 0.66]],
  TROUSERS: [[0.5, 0.33, 0.2], [0.27, 0.17, 0.14]],
  SKIN: [[0.95, 0.68, 0.5], [0.62, 0.36, 0.3]],
  BOOTS: [[0.3, 0.19, 0.12], [0.15, 0.09, 0.08]],
  HAIR: [[0.24, 0.15, 0.09], [0.11, 0.07, 0.07]],
};

const VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uLit;
uniform vec3 uShadeP;
uniform float uId;
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec3 N = normalize(vN);
  if (dot(N, uCamPos - vWorld) < 0.0) N = -N;
  float lit = smoothstep(0.0, 0.035, dot(N, uSunDir) + 0.06);
  vec3 sun = uSunColor * 0.42 + uSkyColor * 0.3;
  float grey = dot(uSkyColor, vec3(0.333));
  vec3 sky = mix(uSkyColor, vec3(grey), 0.8) * 1.15 + 0.2 * (1.0 - 0.8 * uNight);
  vec3 col = mix(uShadeP * sky, uLit * sun, lit);
  col += uLit * lampLight(vWorld) * 0.6;
  gl_FragColor = outColor(applyFog(col, vWorld), uId);
}
`;

export function createHero(ctx) {
  const THREE = ctx.THREE;
  const mat = (part) =>
    makeMaterial(ctx, {
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uLit: { value: new THREE.Color(...CLOTHES[part][0]) },
        uShadeP: { value: new THREE.Color(...CLOTHES[part][1]) },
        uId: { value: ALPHA[part] },
      },
      side: THREE.DoubleSide,
    });
  const M = { cloak: mat('CLOAK'), hat: mat('HAT'), legs: mat('TROUSERS'), boots: mat('BOOTS'), skin: mat('SKIN') };
  const group = new THREE.Group();
  group.name = 'hero';
  const body = new THREE.Group();
  group.add(body);
  // legs
  const legGeo = new THREE.CylinderGeometry(0.065, 0.05, 0.9, 10);
  legGeo.translate(0, -0.45, 0);
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1, 0.95, 0);
    const leg = new THREE.Mesh(legGeo, M.legs);
    hip.add(leg);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.26), M.boots);
    boot.position.set(0, -0.88, 0.05);
    hip.add(boot);
    body.add(hip);
    legs.push(hip);
  }
  // cloak: an open bell from the collar to the knees
  const cloakGeo = new THREE.CylinderGeometry(0.2, 0.42, 1.05, 24, 1, true);
  cloakGeo.translate(0, 1.03, 0);
  body.add(new THREE.Mesh(cloakGeo, M.cloak));
  // head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), M.skin);
  head.scale.set(0.85, 1.15, 1);
  head.position.set(0, 1.7, 0);
  body.add(head);
  // hat: healing's exact profile
  const profile = [[0, 0.15], [0.05, 0.143], [0.095, 0.11], [0.118, 0.05], [0.125, 0.0], [0.21, -0.035], [0.3, -0.075], [0.37, -0.105]].map(([r, y]) => new THREE.Vector2(r, y));
  const hat = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), M.hat);
  hat.position.set(0, 1.805, -0.012);
  hat.rotation.x = -0.1;
  body.add(hat);

  let phase = 0;
  return {
    group,
    hat,
    update(dt, info) {
      // info: { pose:{px,py,pz,yaw}, runner, state }
      const r = info.runner;
      group.position.set(info.pose.px, info.pose.py, info.pose.pz);
      group.rotation.y = info.pose.yaw;
      const running = info.state === 'run' || info.state === 'intro';
      const v = running && r ? r.speed : 0;
      phase += dt * (v > 0.5 ? 2.9 + 0.08 * (v - 6) : 0) * Math.PI;
      const swing = v > 0.5 ? 0.75 : 0;
      legs[0].rotation.x = Math.sin(phase) * swing;
      legs[1].rotation.x = -Math.sin(phase) * swing;
      body.position.y = v > 0.5 ? Math.abs(Math.sin(phase)) * 0.06 : Math.sin(performance.now() / 900) * 0.006;
      body.rotation.x = v > 0.5 ? 0.18 : 0;
      const slide = r && r.sliding;
      body.scale.y = slide ? 0.55 : 1;
      hat.visible = !r || r.hatOn;
    },
  };
}
