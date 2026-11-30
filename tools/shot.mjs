// Headless (or headed) screenshots and measurements of the running game.
//
//   node tools/shot.mjs --q "seed=3&start=1&autoplay=1" --size 1280x720 --t 6 --out tmp/run.png
//   node tools/shot.mjs --q "seed=3&hour=19.2" --size 390x844 --dpr 3 --mobile --t 3 --out tmp/phone.png
//   node tools/shot.mjs --q "..." --frames tmp/film --every 0.5 --t 10      (a sequence of stills)
//
// Uses the installed Chrome (or CHROME=path). Needs the dev server (npm run dev) or --base http://host:port/.

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split(/\s--/)
    .map((s) => s.replace(/^--/, '').trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf(' ');
      return i < 0 ? [s, true] : [s.slice(0, i), s.slice(i + 1).trim()];
    }),
);

const base = args.base || 'http://127.0.0.1:5390/';
const [w, h] = String(args.size || '1280x720').split('x').map(Number);
const dpr = Number(args.dpr || 1);
const waitT = Number(args.t || 4);
const out = args.out || 'tmp/shot.png';
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({
  executablePath: chrome,
  headless: !args.headed,
  args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({
  viewport: { width: w, height: h },
  deviceScaleFactor: dpr,
  isMobile: !!args.mobile,
  hasTouch: !!args.mobile,
  userAgent: args.mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' : undefined,
});
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const url = base + (args.q ? '?' + args.q : '');
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__td && window.__td.game && window.__td.game.state !== 'boot', null, { timeout: 60000 });
const bootMs = await page.evaluate(() => performance.now());

if (args.frames) {
  fs.mkdirSync(args.frames, { recursive: true });
  const every = Number(args.every || 0.5);
  const n = Math.round(waitT / every);
  for (let i = 0; i < n; i++) {
    await page.waitForTimeout(every * 1000);
    await page.screenshot({ path: path.join(args.frames, `f${String(i).padStart(3, '0')}.png`) });
  }
} else {
  if (args.keys) {
    for (const step of String(args.keys).split(',')) {
      const [k, d] = step.split(':');
      if (k === 'wait') await page.waitForTimeout(Number(d) * 1000);
      else await page.keyboard.press(k);
    }
  }
  await page.waitForTimeout(waitT * 1000);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out });
}

const info = await page.evaluate(() => {
  const a = window.__td;
  const r = a.engine.info();
  return {
    tier: a.engine.tier,
    quality: a.engine.quality.name,
    gl: a.engine.caps.renderer,
    webgl2: a.engine.caps.webgl2,
    buffer: [a.engine.width, a.engine.height],
    fps: Math.round(a.stats.fps * 10) / 10,
    frameMs: Math.round(a.stats.ms * 10) / 10,
    calls: r.calls,
    tris: r.triangles,
    programs: r.programs,
    state: a.game.state,
    dist: Math.round(a.game.runner.dist),
    hour: Math.round(a.game.hour * 100) / 100,
    zone: a.game.zone,
    chunks: a.world.streamer.stats.chunks,
    queued: a.world.streamer.stats.queued,
    errors: a.errors.slice(-5),
  };
});
console.log(JSON.stringify({ url, out: args.frames || out, bootMs: Math.round(bootMs), ...info }, null, 1));
if (logs.length) console.log(logs.slice(0, 20).join('\n'));
await browser.close();
