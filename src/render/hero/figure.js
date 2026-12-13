// The wanderer as built: healing's proportions (a normal adult, ~7.5 heads; the fantasy is in the costume) on a
// small joint tree, every rigid part merged into one buffer that a vertex shader moves joint by joint.
// Dimensions from healing's starter-man skeleton and costume (reference notes, character-and-frame.md §10, §14.2);
// the hat is healing's exact lathe — after healing / painted-valley (Patch, MIT).

import { Builder, rings, ellipsoid, capsule, surface } from './geometry.js';
import { PARTS } from './palette.js';

// the joints (indices into the joint uniform)
export const J = {
  HIPS: 0,
  CHEST: 1,
  HEAD: 2,
  HAT: 3,
  THIGH_L: 4,
  SHIN_L: 5,
  FOOT_L: 6,
  THIGH_R: 7,
  SHIN_R: 8,
  FOOT_R: 9,
  ARM_L: 10,
  FORE_L: 11,
  HAND_L: 12,
  ARM_R: 13,
  FORE_R: 14,
  HAND_R: 15,
  LANTERN: 16,
  PAPER: 17,
  DANDELION: 18,
  BIRD: 19,
  WING_L: 20,
  WING_R: 21,
};
export const NJ = 22;

// rest offsets from the parent joint (metres; the figure faces -Z, +X is his right, +Y up)
export const REST = {
  hipsY: 0.98,
  chest: [0, 0.06, 0],
  head: [0, 0.52, 0.006],
  thigh: [0.1, 0.02, 0],
  shin: [0, -0.454, 0],
  foot: [0, -0.453, 0],
  arm: [0.186, 0.45, 0.018],
  fore: [0, -0.264, 0],
  hand: [0, -0.255, 0],
  // where the hat sits on the head joint, and its tilt back (front of the brim raised)
  hat: [0, 0.248, 0.012],
  hatTilt: 0.1,
  // the hooks at his hips (on the pelvis), right for the lantern, left for the paper lantern
  lanternHook: [0.205, -0.04, -0.035],
  paperHook: [-0.215, -0.04, -0.02],
  wing: [0.022, 0.012, -0.01],
};

// healing's hat, exactly: crown 0.25 m across and 0.15 m tall, brim 0.74 m across drooping 0.105 m
export const HAT_PROFILE = [
  [0, 0.15],
  [0.05, 0.143],
  [0.095, 0.11],
  [0.118, 0.05],
  [0.125, 0.0],
  [0.21, -0.035],
  [0.3, -0.075],
  [0.37, -0.105],
];

/** Build the merged figure (with the hat, both lanterns, the dandelion and the swallow) as one geometry. */
export function buildFigure(THREE) {
  const B = new Builder();
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const V = new THREE.Vector3();
  const S = new THREE.Vector3(1, 1, 1);
  const place = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => {
    E.set(rx, ry, rz);
    Q.setFromEuler(E);
    V.set(x, y, z);
    S.set(s, s, s);
    return M.compose(V, Q, S);
  };
  // parts that are only a bump on a bigger form (an ear, a nose): their outline hull is drawn inside them, so the
  // forward tier does not ring them with ink (the id pass of tier A leaves them alone too)
  const inward = (p, n, o) => {
    o[0] = -n[0];
    o[1] = -n[1];
    o[2] = -n[2];
  };
  // a mark on the face (a brow, the mouth): its hull is pushed straight back into the head, so the forward tier
  // draws no line round it (a lens this thin would be turned inside out by the inward push, and show its back)
  const sunk = (p, n, o) => {
    o[0] = 0;
    o[1] = 0;
    o[2] = 2;
  };

  // --- the pelvis (trousers) and the torso (shirt)
  B.add(
    rings(
      [
        [-0.17, 0, 0],
        [-0.15, 0.09, 0.075],
        [-0.1, 0.145, 0.105],
        [-0.03, 0.163, 0.118],
        [0.04, 0.16, 0.117],
        [0.08, 0, 0],
      ],
      12,
    ),
    J.HIPS,
    PARTS.TROUSERS,
  );
  B.add(
    rings(
      [
        [-0.09, 0, 0],
        [-0.075, 0.152, 0.112],
        [0.02, 0.16, 0.118],
        [0.17, 0.172, 0.124, 0, -0.006],
        [0.33, 0.19, 0.128, 0, -0.008],
        [0.43, 0.183, 0.118],
        [0.485, 0.13, 0.095],
        [0.51, 0.06, 0.055],
        [0.515, 0, 0],
      ],
      12,
    ),
    J.CHEST,
    PARTS.SHIRT,
  );
  // the shirt's collar, standing at the neck
  B.add(
    rings(
      [
        [0.452, 0.125, 0.098],
        [0.47, 0.108, 0.088],
        [0.5, 0.082, 0.074],
        [0.535, 0.066, 0.064],
        [0.54, 0.05, 0.05],
      ],
      12,
    ),
    J.CHEST,
    PARTS.SHIRT,
  );
  // the belt at his waist and its brass buckle (the cloak covers its back and its sides)
  B.add(
    rings(
      [
        [-0.074, 0.145, 0.105],
        [-0.068, 0.17, 0.127],
        [-0.022, 0.172, 0.128],
        [-0.016, 0.15, 0.11],
      ],
      12,
    ),
    J.CHEST,
    PARTS.BELT,
  );
  B.add(ellipsoid(0.024, 0.022, 0.01, 8, 4, 0, -0.045, -0.128), J.CHEST, PARTS.BRASS);
  // the cloak's clasp: a brass disc where each end of the collar sits on his shoulders, and the chain between them
  for (const side of [-1, 1]) {
    B.add(ellipsoid(0.024, 0.024, 0.012, 8, 5, side * 0.118, 0.452, -0.094), J.CHEST, PARTS.BRASS);
  }
  B.add(
    surface(5, 12, (u, v, out) => {
      const a = u * Math.PI * 2;
      const s = (v - 0.5) * 2;
      const bow = 1 - s * s;
      out[0] = s * 0.118;
      out[1] = 0.452 - 0.02 * bow + Math.cos(a) * 0.005;
      out[2] = -0.094 - 0.04 * bow + Math.sin(a) * 0.005;
    }),
    J.CHEST,
    PARTS.BRASS,
  );

  // --- neck, head, face, hair
  B.add(capsule(0.12, 0.048, 0.046, 8, 1), J.HEAD, PARTS.SKIN, { m: place(0, 0.1, 0.004) });
  B.add(ellipsoid(0.085, 0.115, 0.098, 12, 8, 0, 0.155, -0.008), J.HEAD, PARTS.SKIN);
  for (const side of [-1, 1]) {
    B.add(ellipsoid(0.0105, 0.017, 0.007, 6, 4, side * 0.032, 0.168, -0.098), J.HEAD, PARTS.EYES, { outFn: inward });
    B.add(ellipsoid(0.013, 0.025, 0.017, 6, 4, side * 0.084, 0.152, 0.004), J.HEAD, PARTS.SKIN, { outFn: inward });
    // a brow each, the outer end a little lower
    B.add(ellipsoid(0.013, 0.0034, 0.005, 6, 4), J.HEAD, PARTS.HAIR, { m: place(side * 0.03, 0.196, -0.0935, 0, side * -0.43, side * -0.12), outFn: sunk });
  }
  B.add(ellipsoid(0.012, 0.016, 0.014, 6, 4, 0, 0.142, -0.107), J.HEAD, PARTS.SKIN, { outFn: inward });
  // the mouth: a short warm line
  B.add(ellipsoid(0.016, 0.004, 0.006, 8, 4, 0, 0.118, -0.0985), J.HEAD, PARTS.MOUTH, { outFn: sunk });
  // hair: a cap over the crown that comes down to the nape at the back and to the brow at the front
  B.add(
    surface(
      12,
      6,
      (u, v, out) => {
        const a = u * Math.PI * 2; // 0 = the back (+Z)
        const reach = Math.PI * (0.37 + 0.27 * (0.5 + 0.5 * Math.cos(a)) ** 1.5);
        const b = v * reach;
        const s = Math.sin(b);
        out[0] = 0.093 * s * Math.sin(a);
        out[1] = 0.165 + 0.123 * Math.cos(b);
        out[2] = -0.002 + 0.107 * s * Math.cos(a);
      },
      { orient: true },
    ),
    J.HEAD,
    PARTS.HAIR,
    { sheet: 1 },
  );

  // --- arms (shirt sleeves) and hands
  for (const [arm, fore, hand, side] of [
    [J.ARM_L, J.FORE_L, J.HAND_L, -1],
    [J.ARM_R, J.FORE_R, J.HAND_R, 1],
  ]) {
    B.add(capsule(0.264, 0.052, 0.044, 12, 2), arm, PARTS.SHIRT);
    B.add(capsule(0.25, 0.044, 0.036, 12, 2), fore, PARTS.SHIRT);
    // the cuff of the sleeve, turned back at the wrist
    B.add(
      rings(
        [
          [-0.19, 0.038, 0.038],
          [-0.196, 0.05, 0.05],
          [-0.238, 0.047, 0.047],
          [-0.244, 0.034, 0.034],
        ],
        12,
      ),
      fore,
      PARTS.BAND,
    );
    B.add(ellipsoid(0.033, 0.058, 0.026, 8, 6, 0, -0.06, -0.004), hand, PARTS.SKIN);
    B.add(ellipsoid(0.013, 0.03, 0.013, 6, 4, side * -0.026, -0.035, -0.022), hand, PARTS.SKIN, { m: place(0, 0, 0, 0, 0, side * 0.4) });
  }

  // --- legs (trousers) and boots
  for (const [thigh, shin, foot] of [
    [J.THIGH_L, J.SHIN_L, J.FOOT_L],
    [J.THIGH_R, J.SHIN_R, J.FOOT_R],
  ]) {
    B.add(capsule(0.454, 0.084, 0.06, 12, 2), thigh, PARTS.TROUSERS);
    B.add(capsule(0.33, 0.058, 0.047, 12, 2), shin, PARTS.TROUSERS);
    // the boot's shaft, to just below the calf, with its cuff folded over the top
    B.add(
      rings(
        [
          [0.17, 0, 0],
          [0.16, 0.054, 0.058],
          [0.06, 0.052, 0.056],
          [-0.02, 0.054, 0.06],
          [-0.03, 0, 0],
        ],
        12,
      ),
      foot,
      PARTS.BOOTS,
    );
    B.add(
      rings(
        [
          [0.165, 0.02, 0.02],
          [0.168, 0.068, 0.072],
          [0.128, 0.068, 0.072],
          [0.122, 0.05, 0.054],
        ],
        12,
      ),
      foot,
      PARTS.LEATHER,
    );
    // the foot, built along +Y and laid forward (-Z), sole flat at the ground
    B.add(
      rings(
        [
          [-0.08, 0, 0],
          [-0.07, 0.046, 0.04],
          [-0.03, 0.054, 0.052],
          [0.05, 0.056, 0.046],
          [0.13, 0.052, 0.04, 0, -0.006],
          [0.185, 0.04, 0.032, 0, -0.01],
          [0.205, 0, 0, 0, -0.012],
        ],
        12,
      ),
      foot,
      PARTS.BOOTS,
      { m: place(0, -0.048, -0.01, -Math.PI / 2, 0, 0) },
    );
    // the sole: a dark slab a little wider than the upper, so its rim shows all round the foot
    B.add(
      rings(
        [
          [-0.088, 0, 0, 0, -0.046],
          [-0.08, 0.062, 0.02, 0, -0.046],
          [0.19, 0.06, 0.02, 0, -0.046],
          [0.208, 0, 0, 0, -0.046],
        ],
        12,
      ),
      foot,
      PARTS.SOLE,
      { m: place(0, -0.048, -0.01, -Math.PI / 2, 0, 0) },
    );
  }

  // --- the hat (a sheet: both faces painted by their own normal); the brim's rim draws its line outward. The
  // brim is hand-woven rather than turned: it lifts and dips three times round, and its edge is a little scalloped
  const hat = surface(
    28,
    HAT_PROFILE.length - 1,
    (u, v, out) => {
      const p = HAT_PROFILE[Math.round(v * (HAT_PROFILE.length - 1))];
      const a = u * Math.PI * 2;
      const k = Math.max(0, (p[0] - 0.125) / 0.245); // 0 at the crown .. 1 at the edge
      const r = p[0] * (1 + k * 0.03 * Math.sin(a * 7 + 0.4));
      out[0] = r * Math.sin(a);
      out[1] = p[1] + k * k * (0.02 * Math.sin(a * 3 + 0.7) + 0.011 * Math.sin(a * 5 - 1.1));
      out[2] = r * Math.cos(a);
    },
    { orient: true },
  );
  B.add(hat, J.HAT, PARTS.HAT, {
    sheet: 1,
    outFn: (p, n, o) => {
      const r = Math.hypot(p[0], p[2]);
      if (r > 0.3) {
        o[0] = n[0] * 0.3 + (p[0] / r) * 1.0;
        o[1] = n[1] * 0.3;
        o[2] = n[2] * 0.3 + (p[2] / r) * 1.0;
      }
    },
  });
  // the ribbon round the crown, and a feather tucked into it at the back
  B.add(
    rings(
      [
        [0.004, 0.116, 0.116],
        [0.01, 0.133, 0.133],
        [0.048, 0.129, 0.129],
        [0.056, 0.112, 0.112],
      ],
      28,
    ),
    J.HAT,
    PARTS.BAND,
  );
  // a feather tucked into the ribbon at the back: a thin closed vane, so the ink line draws round it
  const feather = surface(
    8,
    7,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const w = 0.027 * Math.sin(Math.pow(v, 0.75) * Math.PI) * (0.7 + 0.3 * v);
      out[0] = Math.cos(a) * w + 0.035 * v * v;
      out[1] = v * 0.22;
      out[2] = Math.sin(a) * 0.0045;
    },
    { orient: true },
  );
  B.add(feather, J.HAT, PARTS.FEATHER, { m: place(-0.072, 0.028, 0.1, 0.3, 0, 0.5) });

  // --- the little glass lantern at his right hip (hangs from its hook down -Y)
  const LS = 1.2;
  B.add(capsule(0.1, 0.007, 0.007, 4, 1), J.LANTERN, PARTS.BRASS);
  B.add(
    rings(
      [
        [-0.095, 0, 0],
        [-0.105, 0.022, 0.022],
        [-0.125, 0.045, 0.045],
        [-0.134, 0.043, 0.043],
        [-0.138, 0, 0],
      ].map(([y, a, b]) => [y * LS, a * LS, b * LS]),
      10,
    ),
    J.LANTERN,
    PARTS.BRASS,
  );
  B.add(
    rings(
      [
        [-0.13, 0, 0],
        [-0.134, 0.034, 0.034],
        [-0.16, 0.041, 0.041],
        [-0.205, 0.04, 0.04],
        [-0.224, 0.031, 0.031],
        [-0.228, 0, 0],
      ].map(([y, a, b]) => [y * LS, a * LS, b * LS]),
      10,
    ),
    J.LANTERN,
    PARTS.GLASS,
  );
  B.add(
    rings(
      [
        [-0.218, 0, 0],
        [-0.22, 0.045, 0.045],
        [-0.238, 0.045, 0.045],
        [-0.242, 0, 0],
      ].map(([y, a, b]) => [y * LS, a * LS, b * LS]),
      10,
    ),
    J.LANTERN,
    PARTS.BRASS,
  );

  // --- the paper lantern (shield) at his left hip
  B.add(capsule(0.09, 0.006, 0.006, 4, 1), J.PAPER, PARTS.RIB);
  B.add(
    rings(
      [
        [-0.085, 0, 0],
        [-0.09, 0.035, 0.035],
        [-0.104, 0.04, 0.04],
        [-0.108, 0, 0],
      ],
      10,
    ),
    J.PAPER,
    PARTS.RIB,
  );
  B.add(
    rings(
      [
        [-0.1, 0, 0],
        [-0.102, 0.05, 0.05],
        [-0.125, 0.085, 0.085],
        [-0.165, 0.1, 0.1],
        [-0.205, 0.097, 0.097],
        [-0.245, 0.08, 0.08],
        [-0.268, 0.048, 0.048],
        [-0.27, 0, 0],
      ],
      10,
    ),
    J.PAPER,
    PARTS.PAPER,
  );
  B.add(
    rings(
      [
        [-0.262, 0, 0],
        [-0.264, 0.044, 0.044],
        [-0.28, 0.04, 0.04],
        [-0.284, 0, 0],
      ],
      10,
    ),
    J.PAPER,
    PARTS.RIB,
  );

  // --- the dandelion he glides under, held in his right hand: stalk up (the hand's -Y), a clock of seed tufts
  B.add(capsule(1.05, 0.014, 0.011, 5, 1), J.DANDELION, PARTS.STALK);
  const head = -1.12;
  B.add(ellipsoid(0.06, 0.06, 0.06, 8, 5, 0, head, 0), J.DANDELION, PARTS.SEED);
  const tufts = 26;
  const tuft = rings(
    [
      [0.03, 0, 0],
      [0.2, 0.007, 0.007],
      [0.215, 0.05, 0.05],
      [0.226, 0, 0],
    ],
    5,
  );
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < tufts; k++) {
    // Fibonacci sphere, a little irregular
    const y = 1 - ((k + 0.5) / tufts) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = k * 2.39996 + 0.3 * Math.sin(k * 7.1);
    V.set(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    Q.setFromUnitVectors(up, V);
    const s = 1.25 + 0.15 * Math.sin(k * 3.7);
    S.set(s, s, s);
    M.compose(V.set(0, head, 0), Q, S);
    B.add(tuft, J.DANDELION, PARTS.SEED, { m: M });
  }

  // --- the swallow (faces -Z): a dark body, a cream belly, a rust throat, a forked tail, two sickle wings
  const BS = 1.35;
  B.add(ellipsoid(0.036 * BS, 0.032 * BS, 0.1 * BS, 8, 6, 0, 0, 0), J.BIRD, PARTS.BIRD);
  B.add(ellipsoid(0.031 * BS, 0.029 * BS, 0.085 * BS, 8, 5, 0, -0.012 * BS, 0.0), J.BIRD, PARTS.BELLY);
  B.add(ellipsoid(0.028 * BS, 0.027 * BS, 0.033 * BS, 8, 5, 0, 0.012 * BS, -0.09 * BS), J.BIRD, PARTS.BIRD);
  B.add(ellipsoid(0.019 * BS, 0.016 * BS, 0.02 * BS, 6, 4, 0, -0.006 * BS, -0.106 * BS), J.BIRD, PARTS.THROAT);
  const flat = (pts) => {
    // a flat polygon in xz (a fan from the first point), facing up; drawn both sides
    const pos = new Float32Array(pts.length * 3);
    const nrm = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => {
      pos.set([p[0] * BS, (p[1] || 0) * BS, p[2] * BS], i * 3);
      nrm.set([0, 1, 0], i * 3);
    });
    const idx = [];
    for (let i = 1; i + 1 < pts.length; i++) idx.push(0, i + 1, i);
    return { pos, nrm, idx };
  };
  for (const side of [-1, 1]) {
    // tail streamers
    B.add(
      flat([
        [side * 0.004, 0.004, 0.06],
        [side * 0.03, 0.004, 0.08],
        [side * 0.07, 0.004, 0.25],
        [side * 0.05, 0.004, 0.2],
        [side * 0.006, 0.004, 0.15],
      ]),
      J.BIRD,
      PARTS.BIRD,
      { sheet: 1 },
    );
  }
  for (const [wing, side] of [
    [J.WING_L, -1],
    [J.WING_R, 1],
  ]) {
    B.add(
      flat([
        [0, 0, -0.03],
        [side * 0.1, 0, -0.045],
        [side * 0.2, 0, -0.01],
        [side * 0.29, 0, 0.09],
        [side * 0.17, 0, 0.035],
        [side * 0.08, 0, 0.045],
        [0, 0, 0.05],
      ]),
      wing,
      PARTS.BIRD,
      { sheet: 1 },
    );
  }

  return B.build(THREE);
}

/**
 * The joint tree as THREE.Object3D nodes (never added to a scene: only their matrices are read).
 * Returns { root, nodes[NJ] }. Lantern, paper lantern, hat and bird are placed by hand each frame.
 */
export function buildRig(THREE) {
  const O = () => {
    const o = new THREE.Object3D();
    o.matrixAutoUpdate = true;
    return o;
  };
  const nodes = [];
  for (let i = 0; i < NJ; i++) nodes.push(O());
  const root = O();
  const n = nodes;
  root.add(n[J.HIPS]);
  n[J.HIPS].position.set(0, REST.hipsY, 0);
  n[J.HIPS].add(n[J.CHEST]);
  n[J.CHEST].position.fromArray(REST.chest);
  n[J.CHEST].add(n[J.HEAD]);
  n[J.HEAD].position.fromArray(REST.head);
  for (const [t, s, f, side] of [
    [J.THIGH_L, J.SHIN_L, J.FOOT_L, -1],
    [J.THIGH_R, J.SHIN_R, J.FOOT_R, 1],
  ]) {
    n[J.HIPS].add(n[t]);
    n[t].position.set(REST.thigh[0] * side, REST.thigh[1], REST.thigh[2]);
    n[t].add(n[s]);
    n[s].position.fromArray(REST.shin);
    n[s].add(n[f]);
    n[f].position.fromArray(REST.foot);
  }
  for (const [a, f, h, side] of [
    [J.ARM_L, J.FORE_L, J.HAND_L, -1],
    [J.ARM_R, J.FORE_R, J.HAND_R, 1],
  ]) {
    n[J.CHEST].add(n[a]);
    n[a].position.set(REST.arm[0] * side, REST.arm[1], REST.arm[2]);
    n[a].add(n[f]);
    n[f].position.fromArray(REST.fore);
    n[f].add(n[h]);
    n[h].position.fromArray(REST.hand);
  }
  for (const j of [J.HAT, J.LANTERN, J.PAPER, J.BIRD]) root.add(n[j]);
  n[J.HAND_R].add(n[J.DANDELION]);
  n[J.DANDELION].position.set(0, -0.06, 0);
  n[J.BIRD].add(n[J.WING_L]);
  n[J.BIRD].add(n[J.WING_R]);
  n[J.WING_L].position.set(-REST.wing[0] * 1.35, REST.wing[1] * 1.35, REST.wing[2] * 1.35);
  n[J.WING_R].position.set(REST.wing[0] * 1.35, REST.wing[1] * 1.35, REST.wing[2] * 1.35);
  return { root, nodes };
}
