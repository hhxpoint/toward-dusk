// Upload the built mini-game to WeChat as a development build (the step before "设为体验版" in the backend).
//
//   node tools/upload-wechat.mjs "这次改了什么"      -> uploads release/wechat/ with the version in package.json
//   node tools/upload-wechat.mjs --preview           -> prints/saves a preview QR code instead (dev build, no upload)
//
// Needs the WeChat DevTools running with its service port on (Settings -> Security -> Service Port). The CLI is
// reached through the Electron binary with ELECTRON_RUN_AS_NODE, because the shipped cli.bat points at a path this
// install does not have.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const project = path.join(root, 'release', 'wechat');
const ideDir = process.env.WX_IDE || 'D:/develop_tool/1/微信web开发者工具';
const ideExe = path.join(ideDir, '微信开发者工具.exe');

if (!fs.existsSync(path.join(project, 'game.js'))) {
  console.error('upload: release/wechat/game.js is missing — run `npm run build:wechat` first');
  process.exit(1);
}
if (!fs.existsSync(ideExe)) {
  console.error(`upload: the WeChat DevTools was not found at ${ideExe} (set WX_IDE to its folder)`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const preview = process.argv.includes('--preview');
const desc = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'toward-dusk';

const cliArgs = [path.join(ideDir, 'resources/app.asar/js/common/cli/index.js')];
if (preview) {
  cliArgs.push('preview', '--project', project, '--qr-output', path.join(root, 'tmp', 'wechat-preview.png'), '--qr-format', 'image');
} else {
  cliArgs.push('upload', '--project', project, '--version', pkg.version, '--desc', desc, '--upload-info-output', path.join(root, 'tmp', 'upload-info.json'));
}

console.log(`${preview ? 'preview' : 'upload'} ${pkg.name}@${pkg.version} from ${path.relative(root, project)} …`);

const child = spawn(ideExe, cliArgs, {
  cwd: ideDir,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let out = '';
child.stdout.on('data', (d) => {
  out += d.toString();
  process.stdout.write(d);
});
child.stderr.on('data', (d) => {
  out += d.toString();
  process.stderr.write(d);
});

child.on('exit', (code) => {
  if (code !== 0) {
    if (/service port|服务端口/i.test(out)) {
      console.error('\nupload: the DevTools service port is off. In the DevTools: 设置 → 安全设置 → 服务端口 → 打开，然后重跑这条命令。');
    }
    process.exit(code || 1);
  }
  if (preview) console.log(`\npreview QR: ${path.relative(root, path.join(root, 'tmp', 'wechat-preview.png'))}`);
  else console.log('\nuploaded. In 微信公众平台 → 版本管理，把这版的开发版「设为体验版」，再加体验成员即可。');
});
