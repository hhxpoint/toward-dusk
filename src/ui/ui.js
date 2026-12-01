// FIRST VERSION of the interface: a 2D canvas drawn over the frame (title, HUD, pause, postcard text). The UI module
// proper replaces it; the contract stays: createUI(ctx) -> { overlay: {scene, camera}, resize(w,h,dpr,safe),
// update(dt), handle(action, info) -> bool }.

import { hourLabel } from '../render/hours.js';
import { ZONES } from '../core/zones.js';

export function createUI(ctx) {
  const { THREE, platform, game } = ctx;
  const canvas = platform.createCanvas(4, 4);
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tUI; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tUI, vUv); }',
    uniforms: { tUI: { value: tex } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(tri, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let W = 1;
  let H = 1;
  let S = 1;
  let last = '';
  let zoneCard = null;
  let shareBtn = null;
  game.events.on('zone', (p) => {
    zoneCard = { zone: p.zone, t: 0 };
  });

  function draw() {
    const r = game.runner;
    const st = game.state;
    const key = [st, Math.floor(r.dist), r.carry, r.lit, Math.floor(game.hour * 6), r.hatOn, zoneCard ? Math.floor(zoneCard.t * 10) : -1].join('|');
    if (key === last) return;
    last = key;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(S, 0, 0, S, 0, 0);
    const serif = '"Songti SC","STSong","Noto Serif SC","Source Han Serif SC","SimSun",serif';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(40,30,20,0.35)';
    g.shadowBlur = 6;
    g.fillStyle = 'rgba(255,250,240,0.96)';
    if (st === 'title' || st === 'boot') {
      g.textAlign = 'center';
      g.font = `600 ${Math.round(Math.min(W, H) * 0.12)}px ${serif}`;
      g.fillText('一路向晚', W / 2, H * 0.3);
      g.font = `400 ${Math.round(Math.min(W, H) * 0.032)}px ${serif}`;
      g.fillText(st === 'boot' ? '山谷正在画出来……' : '轻触开始 · 空格开始', W / 2, H * 0.78);
      // arrived from a friend's postcard: say so, quietly
      if (st === 'title' && platform.params && platform.params.from === 'share') {
        const d = Number(platform.params.d) || 0;
        const l = Number(platform.params.l) || 0;
        g.font = `400 ${Math.round(Math.min(W, H) * 0.027)}px ${serif}`;
        g.fillStyle = 'rgba(255, 250, 240, 0.86)';
        g.fillText(d > 0 ? `朋友的明信片：走了 ${d} 米，点亮 ${l} 盏灯` : '朋友的明信片：来走一程', W / 2, H * 0.86);
      }
    } else if (st === 'run' || st === 'intro' || st === 'pause' || st === 'ending') {
      g.textAlign = 'left';
      g.font = `500 ${Math.round(Math.min(W, H) * 0.05)}px ${serif}`;
      g.fillText(`${Math.floor(r.dist)} 米`, 24, 44);
      g.textAlign = 'right';
      g.fillText(`光 ${r.carry} · 灯 ${r.lit}`, W - 24, 44);
      const shownHour = ctx.world && ctx.world.field ? ctx.world.field.hour : game.hour;
      const hl = hourLabel(shownHour);
      g.textAlign = 'center';
      g.font = `400 ${Math.round(Math.min(W, H) * 0.03)}px ${serif}`;
      g.fillText(`${hl.name} ${hl.clock}${r.hatOn ? '' : ' · 帽子被吹走了'}`, W / 2, 40);
      if (zoneCard && zoneCard.t < 3.2) {
        const a = Math.min(1, zoneCard.t / 0.6) * Math.min(1, (3.2 - zoneCard.t) / 0.8);
        g.globalAlpha = a;
        g.font = `600 ${Math.round(Math.min(W, H) * 0.06)}px ${serif}`;
        g.fillText(zoneCard.zone.name, W / 2, H * 0.2);
        g.font = `400 ${Math.round(Math.min(W, H) * 0.028)}px ${serif}`;
        g.fillText(zoneCard.zone.lines[0], W / 2, H * 0.2 + Math.min(W, H) * 0.06);
        g.globalAlpha = 1;
      }
      if (st === 'pause') {
        g.font = `600 ${Math.round(Math.min(W, H) * 0.07)}px ${serif}`;
        g.fillText('歇一会儿', W / 2, H * 0.45);
      }
    } else if (st === 'over' && game.result) {
      const res = game.result;
      const hl = hourLabel(res.hour);
      g.textAlign = 'center';
      g.font = `600 ${Math.round(Math.min(W, H) * 0.06)}px ${serif}`;
      g.fillText(`${ZONES[res.zone] ? ZONES[res.zone].name : ''} · ${hl.name} ${hl.clock}`, W / 2, H * 0.34);
      g.font = `400 ${Math.round(Math.min(W, H) * 0.036)}px ${serif}`;
      g.fillText(`走了 ${res.dist} 米 · 拾光 ${res.light} · 点灯 ${res.lit} 盏${res.newBest ? ' · 新纪录' : ''}`, W / 2, H * 0.46);
      g.fillText('轻触再走一程', W / 2, H * 0.66);
      // a postcard for a friend, where the platform can share (WeChat)
      shareBtn = null;
      if (platform.share) {
        const bw = Math.min(W * 0.62, Math.min(W, H) * 0.62);
        const bh = Math.min(W, H) * 0.085;
        const bx = W / 2 - bw / 2;
        const by = H * 0.76;
        g.fillStyle = 'rgba(255, 250, 240, 0.14)';
        g.strokeStyle = 'rgba(255, 250, 240, 0.7)';
        g.lineWidth = Math.max(1, Math.min(W, H) * 0.003);
        const r = bh / 2;
        g.beginPath();
        g.moveTo(bx + r, by);
        g.arcTo(bx + bw, by, bx + bw, by + bh, r);
        g.arcTo(bx + bw, by + bh, bx, by + bh, r);
        g.arcTo(bx, by + bh, bx, by, r);
        g.arcTo(bx, by, bx + bw, by, r);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = 'rgba(255, 250, 240, 0.96)';
        g.font = `400 ${Math.round(Math.min(W, H) * 0.032)}px ${serif}`;
        g.fillText('寄一张明信片给朋友', W / 2, by + bh / 2);
        shareBtn = { x: bx, y: by, w: bw, h: bh };
      }
    }
    tex.needsUpdate = true;
  }

  return {
    overlay: { scene, camera },
    resize(w, h, dpr) {
      W = w;
      H = h;
      S = Math.min(2, dpr || 1);
      canvas.width = Math.max(1, Math.round(w * S));
      canvas.height = Math.max(1, Math.round(h * S));
      last = '';
      tex.dispose();
    },
    update(dt) {
      if (zoneCard) zoneCard.t += dt;
      draw();
    },
    handle(action, info) {
      const st = game.state;
      const tap = action === 'tap' || action === 'confirm';
      // the postcard button comes before "one more run": it sits below and must not be swallowed by it
      if (st === 'over' && tap && shareBtn && info && typeof info.x === 'number') {
        const inX = info.x >= shareBtn.x && info.x <= shareBtn.x + shareBtn.w;
        const inY = info.y >= shareBtn.y - shareBtn.h && info.y <= shareBtn.y + shareBtn.h * 1.4;
        if (inX && inY) {
          const res = game.result;
          if (res && platform.share) platform.share(sharePayload(res));
          return true;
        }
      }
      if (st === 'title' && (action === 'tap' || action === 'confirm' || action === 'up')) {
        game.start();
        return true;
      }
      if (st === 'over' && game.stateT > 0.8 && (action === 'tap' || action === 'confirm' || action === 'up')) {
        game.again((Math.random() * 1e9) >>> 0);
        ctx.onNewWorld && ctx.onNewWorld();
        return true;
      }
      if (st === 'pause' && (action === 'tap' || action === 'confirm')) {
        game.resume();
        return true;
      }
      return false;
    },

    /** What a share says: the run's own numbers when there is a result, the promise when there is not. */
    sharePayload(res) {
      const r = res || game.result;
      if (r && r.dist > 20) {
        const hl = hourLabel(r.hour);
        return {
          title: `我走到${hl.name}，点亮了 ${r.lit} 盏灯 · 一路向晚`,
          query: `from=share&d=${Math.round(r.dist)}&l=${r.lit}`,
        };
      }
      return { title: '拾光点灯，天就跟着晚下来 · 一路向晚', query: 'from=share' };
    },
  };
}
