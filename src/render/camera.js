// The chase camera, and the title / ending moves. Smooth by construction: every quantity follows its target with a
// critically damped spring, so a 90-degree junction turn becomes a ~0.35 s swing and a lane change a gentle slide.
//
// Portrait screens (phones, WeChat) fix the HORIZONTAL field of view so the three lanes always fit; landscape fixes
// the vertical one.

import { spring, damp, angleDiff, clamp, smoothstep, easeInOutSine } from '../core/math.js';
import { CFG } from '../core/config.js';

export function createChaseCamera(THREE) {
  const cam = new THREE.PerspectiveCamera(52, 1, 0.15, 2200);
  const st = {
    yaw: 0,
    yawV: [0],
    x: 0,
    y: 2,
    z: 6,
    lookY: 1,
    shake: 0,
    shakeT: 0,
    fovKick: 0,
    mode: 'title', // title | chase | ending
    modeT: 0,
    blend: 0, // title -> chase
    aspect: 1,
    titleYaw: 0,
  };
  const tmp = new THREE.Vector3();
  const look = new THREE.Vector3();
  const sv = [0];

  function frameFor(aspect) {
    if (aspect < 1) {
      // portrait: lanes must fit across
      const hfov = (60 * Math.PI) / 180;
      const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect);
      return { vfov: clamp((vfov * 180) / Math.PI, 50, 84), back: 5.0, up: 3.3, ahead: 9.5, lookUp: 0.6 };
    }
    return { vfov: aspect > 1.9 ? 48 : 52, back: 5.9, up: 2.85, ahead: 12.5, lookUp: 1.15 };
  }

  const api = {
    camera: cam,
    state: st,
    setAspect(aspect) {
      st.aspect = aspect;
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    },
    setMode(mode) {
      if (st.mode === mode) return;
      st.mode = mode;
      st.modeT = 0;
    },
    kick(amount = 1) {
      st.shake = Math.max(st.shake, 0.06 * amount);
      st.shakeT = 0;
    },
    /** Snap everything to the runner (new run / after a teleport). */
    snap(pose) {
      st.yaw = pose.yaw;
      st.yawV[0] = 0;
      const F = frameFor(st.aspect);
      const fx = -Math.sin(pose.yaw);
      const fz = -Math.cos(pose.yaw);
      st.x = pose.px - fx * F.back;
      st.z = pose.pz - fz * F.back;
      st.y = pose.py + F.up;
      st.lookY = pose.py + F.lookUp;
    },
    /**
     * pose: interpolated runner pose {px,py,pz,yaw} (feet). runner: the sim (for airborne, gliding, speed).
     * ground: height of the road under him (for the camera's vertical follow).
     */
    update(dt, pose, runner, ground) {
      st.modeT += dt;
      const F = frameFor(st.aspect);
      // yaw: spring toward the run heading
      const target = st.yaw + angleDiff(st.yaw, pose.yaw);
      st.yaw = spring(st.yaw, st.yawV[0], target, 9.5, dt, sv);
      st.yawV[0] = sv[0];
      const fx = -Math.sin(st.yaw);
      const fz = -Math.cos(st.yaw);
      const rx = -fz;
      const rz = fx;
      // feet height the camera follows: the road, plus a share of any jump (all of it while gliding)
      const air = pose.py - ground;
      const follow = runner && runner.gliding ? 0.85 : 0.35;
      const baseY = ground + air * follow;
      const wantX = pose.px - fx * F.back;
      const wantZ = pose.pz - fz * F.back;
      const wantY = baseY + F.up;
      // the camera keeps a little of the lane it was in: lane changes read as movement across the frame
      const k = 1 - Math.pow(2, -dt / 0.07);
      const kl = 1 - Math.pow(2, -dt / 0.16);
      const dxw = wantX - st.x;
      const dzw = wantZ - st.z;
      const along = dxw * fx + dzw * fz;
      const lat = dxw * rx + dzw * rz;
      st.x += fx * along * k + rx * lat * kl;
      st.z += fz * along * k + rz * lat * kl;
      st.y = damp(st.y, wantY, 0.12, dt);
      st.lookY = damp(st.lookY, baseY + F.lookUp, 0.1, dt);
      // look ahead along the run
      let lx = pose.px + fx * F.ahead;
      let ly = st.lookY;
      let lz = pose.pz + fz * F.ahead;
      let cx = st.x;
      let cy = st.y;
      let cz = st.z;
      let fov = F.vfov;
      // power-ups and speed: a little more width when the wind takes him
      st.fovKick = damp(st.fovKick, runner && runner.power === 'wind' ? 7 : 0, 0.25, dt);
      fov += st.fovKick + (runner ? clamp((runner.speed - CFG.speedStart) / (CFG.speedMax - CFG.speedStart), 0, 1) * 3 : 0);

      if (st.mode === 'title' || st.blend < 1) {
        // the title view: from in front and to the side, low, looking past him down the road and up at the sky
        const t = st.mode === 'title' ? 0 : easeInOutSine(Math.min(1, st.modeT / 1.35));
        st.blend = st.mode === 'title' ? 0 : t;
        st.titleYaw += dt * 0.018;
        const orbit = 2.55 + Math.sin(st.titleYaw) * 0.18;
        const ty = pose.yaw + orbit;
        const dist = st.aspect < 1 ? 6.2 : 5.2;
        const tcx = pose.px - Math.sin(ty) * dist;
        const tcz = pose.pz - Math.cos(ty) * dist;
        const tcy = ground + (st.aspect < 1 ? 1.55 : 1.25);
        const tlx = pose.px + fx * 2.0 + rx * 0.6;
        const tlz = pose.pz + fz * 2.0 + rz * 0.6;
        const tly = ground + (st.aspect < 1 ? 1.75 : 1.6);
        cx = tcx + (cx - tcx) * t;
        cy = tcy + (cy - tcy) * t;
        cz = tcz + (cz - tcz) * t;
        lx = tlx + (lx - tlx) * t;
        ly = tly + (ly - tly) * t;
        lz = tlz + (lz - tlz) * t;
        fov = (st.aspect < 1 ? Math.max(F.vfov - 6, 50) : 46) + (fov - (st.aspect < 1 ? Math.max(F.vfov - 6, 50) : 46)) * t;
      }
      if (st.mode === 'ending') {
        // rise slowly and lift the eyes to the sky
        const t = smoothstep(0, 2.4, st.modeT);
        cy += t * 2.6;
        cx -= fx * t * 1.5;
        cz -= fz * t * 1.5;
        ly += t * 7.5;
        lx += fx * t * 8;
        lz += fz * t * 8;
      }
      // shake (a stumble): a short damped tremble, never a jolt
      if (st.shake > 0.0005) {
        st.shakeT += dt;
        const a = st.shake * Math.exp(-st.shakeT * 7);
        cx += Math.sin(st.shakeT * 53) * a;
        cy += Math.sin(st.shakeT * 61 + 1.3) * a * 0.7;
        if (st.shakeT > 0.8) st.shake = 0;
      }
      cam.position.set(cx, cy, cz);
      look.set(lx, ly, lz);
      cam.lookAt(look);
      if (Math.abs(cam.fov - fov) > 0.01) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      return cam;
    },
  };
  void tmp;
  return api;
}
