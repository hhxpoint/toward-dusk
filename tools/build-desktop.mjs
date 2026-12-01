// Build the Windows desktop client: a green (portable) Electron folder under release/.
//
//   node tools/build-desktop.mjs          -> release/toward-dusk-win32-x64/toward-dusk.exe
//
// The unpacked Electron runtime lives in .electron/ (see .gitignore); the web build in dist/ is shipped inside
// resources/app. Nothing here needs the network.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const runtime = path.join(root, '.electron');
const dist = path.join(root, 'dist');
const out = path.join(root, 'release', 'toward-dusk-win32-x64');

if (!fs.existsSync(path.join(runtime, process.platform === 'win32' ? 'electron.exe' : 'electron'))) {
  console.error('desktop: the Electron runtime is missing in .electron/ (see docs/BUILD.md)');
  process.exit(1);
}

// 1. the web build (always fresh: the client ships exactly what the site ships)
execFileSync(process.execPath, [path.join(root, 'tools/build-web.mjs')], { stdio: 'inherit', cwd: root });

// 2. the runtime
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(runtime, out, { recursive: true });

// 3. resources/app: the shell, the build, a package.json with an entry point
const appDir = path.join(out, 'resources', 'app');
fs.mkdirSync(appDir, { recursive: true });
fs.copyFileSync(path.join(root, 'desktop', 'main.js'), path.join(appDir, 'main.js'));
fs.cpSync(dist, path.join(appDir, 'dist'), { recursive: true });
fs.writeFileSync(
  path.join(appDir, 'package.json'),
  JSON.stringify(
    {
      name: 'toward-dusk',
      productName: '一路向晚',
      version: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
      main: 'main.js',
      description: '一路向晚 · Toward Dusk',
      author: 'hhxpoint',
      license: 'MIT',
    },
    null,
    2,
  ),
);

// 4. a friendlier executable name
const exe = path.join(out, process.platform === 'win32' ? 'electron.exe' : 'electron');
if (fs.existsSync(exe)) {
  const named = path.join(out, process.platform === 'win32' ? 'toward-dusk.exe' : 'toward-dusk');
  fs.renameSync(exe, named);
}

const mb = (p) => {
  let total = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else total += fs.statSync(f).size;
    }
  };
  walk(p);
  return (total / 1024 / 1024).toFixed(0);
};
console.log(`desktop built: ${path.relative(root, out)} (${mb(out)} MB)`);
