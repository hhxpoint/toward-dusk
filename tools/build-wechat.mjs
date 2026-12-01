// Build the WeChat mini-game: one CommonJS bundle (game.js) plus game.json and project.config.json, written to
// release/wechat/ — open that folder with the WeChat DevTools ("导入项目"), or upload it from there.
//
//   node tools/build-wechat.mjs
//
// Everything is in the bundle (three r162 included); the mini-game runtime has no modules and no DOM, so the
// entry (wechat/game.js) installs the handful of globals three probes and the platform adapter does the rest.

import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'release', 'wechat');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

await esbuild.build({
  entryPoints: [path.join(root, 'wechat/game.js')],
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  target: 'es2017',
  minify: true,
  legalComments: 'none',
  outfile: path.join(out, 'game.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

fs.writeFileSync(
  path.join(out, 'game.json'),
  JSON.stringify({ deviceOrientation: 'portrait', showStatusBar: false, networkTimeout: { request: 10000 }, subpackages: [] }, null, 2),
);
// The mini-game's AppID: set WX_APPID to override (a CI run or a different account), otherwise the one this
// project is registered under. `touristappid` only opens in the devtools and can never be uploaded.
const appid = process.env.WX_APPID || 'wxf7cf657b669dbaa0';

fs.writeFileSync(
  path.join(out, 'project.config.json'),
  JSON.stringify(
    {
      description: '一路向晚 · Toward Dusk — 手绘动画电影风格的跑酷，全部由代码画出',
      appid,
      projectname: 'toward-dusk',
      compileType: 'game',
      libVersion: '3.5.0',
      setting: { es6: false, minified: true, postcss: false, urlCheck: false, autoAudits: false, uploadWithSourceMap: false },
      packOptions: { ignore: [] },
    },
    null,
    2,
  ),
);

const size = fs.statSync(path.join(out, 'game.js')).size;
console.log(`wechat built: release/wechat/game.js ${(size / 1024).toFixed(0)} kB (open release/wechat in the WeChat DevTools)`);
void pkg;
