// FIRST VERSION of what stands on the road: obstacles, light motes, lanterns, power-ups and signposts as simple
// painted forms, so the game is fully playable while the props module paints the real ones. The props module
// replaces this file's `buildSegment` with zone-dressed versions; the event handling (collect / lantern / power)
// stays the same shape.

import { CFG } from '../../core/config.js';
import { GEOM, laneX } from '../../core/spawner.js';
import { makeMaterial } from '../materials.js';
import { ALPHA } from '../glsl.js';

const CEL_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const CEL_FRAG = /* glsl */ `
uniform vec3 uLit;
uniform float uId;
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec3 N = normalize(vN);
  float open = cloudAt(vWorld.xz, wxz(vWorld));
  vec3 col = celPaint(uLit, shadeOf(uLit), N, open);
  col += uLit * lampLight(vWorld);
  gl_FragColor = outColor(applyFog(col, vWorld), uId);
}
`;
const GLOW_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  // a camera-facing quad around the object's origin
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  c.xy += position.xy * uSize;
  vUv = position.xy;
  vWorld = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  gl_Position = projectionMatrix * c;
}
`;
const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  float r = length(vUv);
  float core = 1.0 - smoothstep(0.16, 0.24, r);
  float halo = pow(max(0.0, 1.0 - r), 2.4) * 0.55;
  float a = (core + halo) * uAlpha;
  if (a < 0.003) discard;
  vec3 c = mix(uColor, vec3(1.0, 0.97, 0.88), core);
#ifdef FORWARD
  gl_FragColor = vec4(finish(c * 1.2), a);
#else
  gl_FragColor = vec4(c * a * 1.6, 0.0);
#endif
}
`;

export function createEntities(ctx) {
  const THREE = ctx.THREE;
  const cel = (rgb, id = ALPHA.PROP) =>
    makeMaterial(ctx, { vertexShader: CEL_VERT, fragmentShader: CEL_FRAG, uniforms: { uLit: { value: new THREE.Color(...rgb) }, uId: { value: id } } });
  const glowOpts = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    // keep the alpha ids beneath untouched (tier A): add colour only
    blendSrc: ctx.engine.tier === 'A' ? THREE.OneFactor : THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  };
  const glow = (rgb, size) => makeMaterial(ctx, { vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms: { uColor: { value: new THREE.Color(...rgb) }, uSize: { value: size }, uAlpha: { value: 1 } }, ...glowOpts });

  const M = {
    stone: cel([0.62, 0.6, 0.52]),
    wood: cel([0.5, 0.33, 0.18]),
    hay: cel([0.86, 0.7, 0.32]),
    cart: cel([0.62, 0.36, 0.2]),
    post: cel([0.4, 0.28, 0.17], ALPHA.DONE),
    board: cel([0.8, 0.66, 0.44], ALPHA.DONE),
    lantern: cel([0.6, 0.58, 0.54], ALPHA.DONE),
    hedge: cel([0.1, 0.3, 0.1], 1.0),
  };
  const moteMat = glow([1.0, 0.78, 0.36], 0.55);
  const lampMat = glow([1.0, 0.7, 0.3], 1.6);
  const powerMats = {
    glide: glow([0.95, 0.95, 0.9], 0.9),
    magnet: glow([0.75, 1.0, 0.55], 0.9),
    shield: glow([1.0, 0.6, 0.35], 0.9),
    wind: glow([0.6, 0.85, 1.0], 0.9),
  };
  const quad = new THREE.PlaneGeometry(2, 2);
  quad.userData.shared = true;
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  box.userData.shared = true;
  const f = {};
  const motes = new Map(); // entity id -> mesh
  const lamps = new Map(); // entity id -> { mesh, glow, lit }
  const powers = new Map();

  function place(obj, seg, s, x, y = 0) {
    seg.frame(s, x, f);
    obj.position.set(f.px, f.py + y, f.pz);
    obj.rotation.y = f.yaw;
  }

  function obstacle(seg, e, group) {
    const w = laneX(e.lane1) - laneX(e.lane0) + GEOM.obstacleHalfW * 2;
    const mid = (laneX(e.lane0) + laneX(e.lane1)) / 2;
    const depth = e.s1 - e.s;
    if (e.kind === 'jump') {
      const m = new THREE.Mesh(box, M.stone);
      m.scale.set(w, GEOM.jump.top, depth);
      place(m, seg, (e.s + e.s1) / 2, mid);
      group.add(m);
    } else if (e.kind === 'slide') {
      const bar = new THREE.Mesh(box, M.wood);
      bar.scale.set(w + 0.4, 0.3, depth);
      place(bar, seg, (e.s + e.s1) / 2, mid, GEOM.slide.bottom);
      group.add(bar);
      for (const sx of [-1, 1]) {
        const p = new THREE.Mesh(box, M.post);
        p.scale.set(0.16, GEOM.slide.bottom + 0.3, 0.16);
        place(p, seg, (e.s + e.s1) / 2, mid + sx * (w / 2 + 0.25));
        group.add(p);
      }
    } else if (e.kind === 'block') {
      const m = new THREE.Mesh(box, e.variant % 2 ? M.hay : M.cart);
      m.scale.set(w, GEOM.block.top, depth);
      place(m, seg, (e.s + e.s1) / 2, mid);
      group.add(m);
    } else if (e.kind === 'gap' && e.bridge >= -1) {
      const m = new THREE.Mesh(box, M.wood);
      m.scale.set(1.3, 0.12, depth + 0.6);
      place(m, seg, (e.s + e.s1) / 2, laneX(e.bridge), -0.1);
      group.add(m);
    }
  }

  return {
    name: 'entities',
    buildSegment(seg) {
      const group = new THREE.Group();
      group.name = `entities ${seg.id}`;
      const ents = ctx.game.entities.get(seg.id) || [];
      for (const e of ents) {
        if (e.kind === 'mote') {
          if (e.taken) continue;
          const m = new THREE.Mesh(quad, moteMat);
          place(m, seg, e.s, e.x, e.y);
          m.frustumCulled = false;
          m.userData.base = m.position.y;
          m.userData.phase = (e.id % 17) * 0.37;
          group.add(m);
          motes.set(e.id, m);
        } else if (e.kind === 'lantern') {
          const post = new THREE.Mesh(box, M.lantern);
          post.scale.set(0.34, 1.3, 0.34);
          place(post, seg, e.s, e.x);
          group.add(post);
          const g = new THREE.Mesh(quad, lampMat.clone());
          g.material.uniforms = Object.assign({}, lampMat.uniforms, { uAlpha: { value: e.lit ? 1 : 0.08 } });
          g.material.userData.owned = true;
          place(g, seg, e.s, e.x, 1.15);
          g.frustumCulled = false;
          group.add(g);
          lamps.set(e.id, { glow: g, e, pos: g.position.clone() });
        } else if (e.kind === 'power') {
          if (e.taken) continue;
          const m = new THREE.Mesh(quad, powerMats[e.power]);
          place(m, seg, e.s, e.x, e.y);
          m.frustumCulled = false;
          m.userData.base = m.position.y;
          group.add(m);
          powers.set(e.id, m);
        } else if (e.kind === 'sign') {
          const p = new THREE.Mesh(box, M.post);
          p.scale.set(0.14, 1.8, 0.14);
          place(p, seg, e.s, e.x + 1.2);
          group.add(p);
          const b = new THREE.Mesh(box, M.board);
          b.scale.set(1.3, 0.34, 0.08);
          place(b, seg, e.s, e.x + 1.2, 1.35);
          group.add(b);
          // the far side of a junction that does not go on: a hedge
          if (seg.endType !== 'T') {
            const h = new THREE.Mesh(box, M.hedge);
            h.scale.set(CFG.junctionHalf * 2 + 2, 1.6, 1.4);
            place(h, seg, seg.L + CFG.junctionHalf + 1.6, 0);
            group.add(h);
          }
        } else obstacle(seg, e, group);
      }
      ctx.worldGroup.add(group);
      return {
        group,
        dispose() {
          for (const e of ents) {
            motes.delete(e.id);
            lamps.delete(e.id);
            powers.delete(e.id);
          }
          ctx.worldGroup.remove(group);
          group.traverse((o) => {
            if (o.material && o.material.userData.owned) o.material.dispose();
          });
        },
      };
    },
    onEvent(type, p) {
      if (type === 'collect') {
        const m = motes.get(p.id);
        if (m) {
          m.visible = false;
          motes.delete(p.id);
        }
      } else if (type === 'lanternLit') {
        const l = lamps.get(p.id);
        if (l) l.glow.material.uniforms.uAlpha.value = 1;
      } else if (type === 'power' && p.e) {
        const m = powers.get(p.e.id);
        if (m) m.visible = false;
      }
    },
    entAdd(seg, list) {
      // sky motes (dandelion glide) appear mid-run
      const group = new THREE.Group();
      for (const e of list) {
        const m = new THREE.Mesh(quad, moteMat);
        place(m, seg, e.s, e.x, e.y);
        m.frustumCulled = false;
        m.userData.base = m.position.y;
        m.userData.phase = (e.id % 17) * 0.37;
        group.add(m);
        motes.set(e.id, m);
      }
      ctx.worldGroup.add(group);
    },
    update(dt) {
      const t = ctx.field.uniforms.uTime.value;
      for (const m of motes.values()) m.position.y = m.userData.base + Math.sin(t * 2.2 + m.userData.phase) * 0.08;
      for (const [id, m] of powers) {
        m.position.y = m.userData.base + Math.sin(t * 1.7) * 0.12;
        void id;
      }
      // nearest lit lanterns light the land at night
      const lampsU = ctx.field.uniforms.uLamps.value;
      const cam = ctx.camera.position;
      const lit = [];
      for (const l of lamps.values()) if (l.e.lit) lit.push(l);
      lit.sort((a, b) => a.pos.distanceToSquared(cam) - b.pos.distanceToSquared(cam));
      for (let i = 0; i < 4; i++) {
        const l = lit[i];
        if (l) lampsU[i].set(l.pos.x, l.pos.y, l.pos.z, 1.6);
        else lampsU[i].set(0, -999, 0, 0);
      }
    },
    hidePower(id) {
      const m = powers.get(id);
      if (m) m.visible = false;
    },
  };
}
