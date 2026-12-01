// Build the web version into dist/ (a static folder: GitHub Pages, or any file server).
//
//   node tools/build-web.mjs            -> dist/index.html + dist/app.js
//   node tools/build-web.mjs --serve    -> also serve dist/ on 5391 for a last look
//
// esbuild bundles three r162 with the game into one module script; the dev index.html uses an import map instead,
// so the built page swaps that out (no node_modules on the host).

import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const t0 = Date.now();
const result = await esbuild.build({
  entryPoints: [path.join(root, 'web/main.js')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  outfile: path.join(dist, 'app.js'),
  metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

const size = fs.statSync(path.join(dist, 'app.js')).size;
const html = fs
  .readFileSync(path.join(root, 'web/index.html'), 'utf8')
  .replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '')
  .replace('./main.js', './app.js');
fs.writeFileSync(path.join(dist, 'index.html'), html);
// the icon and everything else is inline; nothing else to copy
fs.writeFileSync(path.join(dist, '.nojekyll'), '');

console.log(`dist/ built in ${Date.now() - t0} ms: app.js ${(size / 1024).toFixed(0)} kB, index.html ${(html.length / 1024).toFixed(1)} kB`);
if (process.argv.includes('--serve')) {
  const { spawn } = await import('node:child_process');
  spawn(process.execPath, [path.join(root, 'tools/serve.mjs'), dist, '5391'], { stdio: 'inherit' });
}
void result;
