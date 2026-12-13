// Preview / upload the built mini-game through the official miniprogram-ci module.
//
//   node tools/ci-wechat.mjs preview
//   node tools/ci-wechat.mjs upload [--version 1.0.0] [--desc "这次改了什么"]
//
// Unlike tools/upload-wechat.mjs (which drives the WeChat DevTools over its service port), this path
// never starts the IDE and needs no login session — it authenticates with the 小程序代码上传密钥
// downloaded from 微信公众平台 → 开发管理 → 开发设置 → 小程序代码上传, stored at
// tmp/private.<appid>.key (gitignored) or pointed to by WX_UPLOAD_KEY.
//
// For uploads/previews to work the MP backend must allow this machine's egress IP
// (IP 白名单 in the same 小程序代码上传 block, or the whitelist protection turned off).

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ci = require('miniprogram-ci');

const root = path.resolve(import.meta.dirname, '..');
const projectDir = path.join(root, 'release', 'wechat');
const args = process.argv.slice(2);
const mode = args[0] === 'preview' || args[0] === 'upload' ? args[0] : null;
const argOf = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (!mode) {
  console.error('usage: node tools/ci-wechat.mjs <preview|upload> [--version x.y.z] [--desc "..."]');
  process.exit(1);
}

if (!fs.existsSync(path.join(projectDir, 'game.js'))) {
  console.error('ci: release/wechat/game.js is missing — run `npm run build:wechat` first');
  process.exit(1);
}

const projectConfig = JSON.parse(fs.readFileSync(path.join(projectDir, 'project.config.json'), 'utf8'));
const appid = projectConfig.appid;
if (!/^wx[0-9a-f]{16}$/.test(appid || '')) {
  console.error(`ci: release/wechat/project.config.json has no valid appid (got ${JSON.stringify(appid)})`);
  process.exit(1);
}

const keyPath = process.env.WX_UPLOAD_KEY || path.join(root, 'tmp', `private.${appid}.key`);
if (!fs.existsSync(keyPath)) {
  console.error(
    `ci: upload key not found at ${keyPath}\n` +
      '    微信公众平台 → 开发管理 → 开发设置 → 小程序代码上传 → 生成并下载代码上传密钥，\n' +
      `    保存为 tmp/private.${appid}.key（tmp/ 已在 .gitignore 里），或设置 WX_UPLOAD_KEY=<路径>。`,
  );
  process.exit(1);
}
const keyAppid = path.basename(keyPath).match(/private\.(wx[0-9a-f]{16})\.key/i)?.[1];
if (keyAppid && keyAppid !== appid) {
  console.error(`ci: key ${path.basename(keyPath)} belongs to ${keyAppid}, but the project is ${appid}`);
  process.exit(1);
}

// Same compile options the project.config.json pins for the DevTools build (bundle is pre-minified by esbuild).
const setting = { es6: false, es7: false, minify: true, minifyJS: true, minifyWXSS: true, minifyWXML: true };

const project = new ci.Project({
  appid,
  type: 'miniGame',
  projectPath: projectDir,
  privateKeyPath: keyPath,
  ignores: [],
});

const summary = (res) => {
  const rows = res?.subPackageInfo ?? res;
  try {
    console.log(JSON.stringify(rows, null, 2));
  } catch {
    console.log(String(rows));
  }
};

try {
  if (mode === 'preview') {
    const out = path.join(root, 'tmp', 'wechat-preview.png');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    console.log(`ci: preview ${appid} (miniGame) from ${path.relative(root, projectDir)} …`);
    const res = await ci.preview({
      project,
      desc: argOf('--desc') || '一路向晚 · 真机预览',
      setting,
      robot: 1,
      qrcodeFormat: 'image',
      qrcodeOutputDest: out,
      onProgressUpdate: console.log,
    });
    if (!fs.existsSync(out)) throw new Error(`preview finished but the QR image was not written to ${out}`);
    console.log(`\npreview QR: ${path.relative(root, out)} (${fs.statSync(out).size} bytes)`);
    summary(res);
  } else {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const version = argOf('--version') || pkg.version;
    const desc = argOf('--desc') || '一路向晚 · 手绘动画电影风格跑酷';
    console.log(`ci: upload ${appid} (miniGame) v${version} from ${path.relative(root, projectDir)} …`);
    const res = await ci.upload({
      project,
      version,
      desc,
      setting,
      robot: 1,
      onProgressUpdate: console.log,
    });
    console.log('\nci: uploaded. Next: 公众平台 → 版本管理 → 把该开发版「设为体验版」，并在「成员管理」添加体验成员。');
    summary(res);
  }
} catch (err) {
  const msg = (err && err.message) || String(err);
  console.error(`\nci: ${mode} failed — ${msg}`);
  if (/ip|whitelist|白名单/i.test(msg)) {
    console.error('hint: 公众平台 → 开发管理 → 开发设置 → 小程序代码上传 → IP 白名单：加入本机出口 IP，或关闭白名单保护后再试。');
  } else if (/appid|app id|权限|permission/i.test(msg)) {
    console.error('hint: 确认密钥属于该 AppID，且登录公众平台的账号是该小游戏的管理员。');
  } else if (/network|timeout|ECONN|socket/i.test(msg)) {
    console.error('hint: 网络不通；直连试试，或用 WX_UPLOAD_KEY 的同时检查系统代理。');
  }
  process.exit(1);
}
