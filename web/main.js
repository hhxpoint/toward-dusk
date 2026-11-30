import { createWebPlatform } from '../src/platform/web.js';
import { createApp } from '../src/app.js';

const canvas = document.getElementById('game');
const note = (msg) => {
  const p = document.querySelector('#splash p');
  if (p) p.textContent = msg;
  document.title = msg.slice(0, 80);
};
window.addEventListener('error', (e) => note('出错了：' + (e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => note('出错了：' + (e.reason && e.reason.message ? e.reason.message : e.reason)));
const platform = createWebPlatform(canvas);
try {
  const app = createApp(platform);
  // a handle for debugging and for the screenshot tools (tools/shot.mjs)
  window.__td = app;
  canvas.focus();
  if (app.params.debug) {
    setInterval(() => {
      const st = app.world.streamer.stats;
      note(`state ${app.game.state} chunks ${st.chunks} queued ${st.queued} built ${st.built} errors ${app.errors.length} ${app.errors.length ? app.errors[app.errors.length - 1].msg : ''}`);
    }, 250);
  }
} catch (err) {
  const splash = document.getElementById('splash');
  if (splash) splash.querySelector('p').textContent = '这台设备暂时画不出这片山谷（' + (err && err.message ? err.message : err) + '）';
  throw err;
}
