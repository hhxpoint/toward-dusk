// Build the game as a bundle for the WeChat Mini Program subpackage (hhxpoint/answer -> packageDusk/engine).
//
//   node tools/build-miniprogram.mjs
//
// Same esbuild recipe as build-wechat.mjs: one CJS file with three.js r162 inlined, ES2017, minified.
// The difference is the entry (miniprogram/bootstrap.js, which exports start(opts)) and the platform
// adapter (miniprogram/platform.js). The game core under src/ is byte-for-byte unchanged.
//
// Optional env: DUSK_OUT=<absolute path to bundle.js> to override the destination (used by the migration).

import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outFile = process.env.DUSK_OUT
  ? path.resolve(process.env.DUSK_OUT)
  : path.join(root, 'release', 'miniprogram', 'bundle.js');
fs.mkdirSync(path.dirname(outFile), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(root, 'miniprogram/bootstrap.js')],
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  target: 'es2017',
  minify: true,
  legalComments: 'none',
  outfile: outFile,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

const size = fs.statSync(outFile).size;
console.log(`miniprogram built: ${outFile} ${(size / 1024).toFixed(0)} kB`);
