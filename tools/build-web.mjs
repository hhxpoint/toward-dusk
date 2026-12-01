// The web build: one minified ES module (three.js tree-shaken to what the game touches) and an index.html, with
// relative paths only, so the folder works from any static host, under any sub-path (GitHub Pages /toward-dusk/) and
// inside the desktop client's app:// protocol.
//
//   node tools/build-web.mjs                 -> dist/web/{index.html, assets/main.js, .nojekyll, LICENSE.txt?, CREDITS.md?}
//   node tools/build-web.mjs --sourcemap     -> also assets/main.js.map (linked from the bundle)
//   node tools/build-web.mjs --no-minify     -> readable output, for debugging a build-only problem
//   node tools/build-web.mjs --out <dir>     -> somewhere else than dist/web
//   npm run serve:web                        -> serves dist/web at http://127.0.0.1:5391/
//
// The build never deletes anything: every file has a fixed name and is overwritten. The page asks for
// `assets/main.js?v=<content hash>`, so a host's cache can never pair a new page with an old bundle.
//
// three.js: every module receives THREE as a namespace object (`import * as THREE` in src/app.js), which no bundler
// can tree-shake. So 'three' resolves to a generated module that re-exports only the names the bundled sources
// mention (comments stripped first). A name mentioned but unused costs a few bytes; a name used but never mentioned
// (`THREE[name]`) would be missing, so dynamic access switches the build back to all of three.
//
// The page gets a strict Content-Security-Policy (<meta>): no inline code except the two blocks of web/index.html,
// allowed by their sha256. The desktop client repeats it as a response header (desktop/main.js reads it from the page).

import * as esbuild from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const WEB = path.join(ROOT, 'web');
const ENTRY = path.join(WEB, 'main.js');
const HTML = path.join(WEB, 'index.html');
const THREE_FILE = fileURLToPath(import.meta.resolve('three'));

/** The policy of the built page; `{script}` / `{style}` become the hashes of the page's own inline blocks. */
const CSP = [
  "default-src 'none'",
  "script-src 'self' {script}",
  "style-src 'self' {style}",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
];

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const kb = (n) => (n / 1024).toFixed(1).padStart(8) + ' KB';
const within = (child, parent) => {
  const r = path.relative(parent, child);
  return !r.startsWith('..') && !path.isAbsolute(r);
};

/** The sources the bundle is made of (three itself excluded), from a quick pass with 'three' left external. */
async function bundledSources() {
  const r = await esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    external: ['three'],
    logLevel: 'silent',
    absWorkingDir: ROOT,
  });
  return Object.keys(r.metafile.inputs).map((p) => path.resolve(ROOT, p));
}

/** The names three.js exports (read statically from the module, not executed). */
async function threeExports() {
  const r = await esbuild.build({ entryPoints: [THREE_FILE], bundle: false, write: false, metafile: true, format: 'esm', logLevel: 'silent' });
  return Object.values(r.metafile.outputs)[0].exports;
}

/** Which of three's exports the game mentions; names = null when it reads THREE dynamically (keep everything). */
async function threeNamesUsed(files) {
  const all = await threeExports();
  const words = new Set();
  const dynamic = [];
  for (const file of files) {
    if (path.resolve(file) === path.resolve(THREE_FILE)) continue;
    // esbuild drops comments, so words in prose ("no Sprite or Points materials") don't count
    const { code } = await esbuild.transform(fs.readFileSync(file, 'utf8'), { loader: 'js', target: 'esnext', logLevel: 'silent' });
    if (/\bTHREE\s*\[/.test(code)) dynamic.push(rel(file));
    for (const m of code.matchAll(/[A-Za-z_$][\w$]*/g)) words.add(m[0]);
  }
  if (dynamic.length) return { names: null, total: all.length, dynamic };
  return { names: all.filter((n) => words.has(n)).sort(), total: all.length, dynamic };
}

function threePlugin(names) {
  const from = `'./${path.basename(THREE_FILE)}'`;
  return {
    name: 'three-used-only',
    setup(build) {
      build.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'td-three' }));
      build.onLoad({ filter: /.*/, namespace: 'td-three' }, () => ({
        contents: names ? `export { ${names.join(', ')} } from ${from};\n` : `export * from ${from};\n`,
        resolveDir: path.dirname(THREE_FILE),
        loader: 'js',
      }));
    },
  };
}

const sha256 = (text) => "'sha256-" + crypto.createHash('sha256').update(text, 'utf8').digest('base64') + "'";

/**
 * index.html for the build: no import map, the module script pointing at the bundle, a CSP that allows exactly the
 * inline blocks that remain. HTML parsing turns CRLF into LF before the browser hashes a block, so we do too.
 */
function buildHtml(source, src) {
  let html = source.replace(/\r\n?/g, '\n');
  const importMap = /[ \t]*<script type="importmap">[\s\S]*?<\/script>\n?/;
  const entry = /<script type="module" src="\.\/main\.js"><\/script>/;
  if (!importMap.test(html) || !entry.test(html)) throw new Error('web/index.html: expected the import map and <script type="module" src="./main.js">');
  if (/http-equiv="Content-Security-Policy"/i.test(html)) throw new Error('web/index.html already has a CSP <meta>; the build writes its own');
  html = html.replace(importMap, '').replace(entry, `<script type="module" src="${src}"></script>`);
  const blocks = (tag) =>
    [...html.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].filter((m) => !/\ssrc=/.test(m[1] || '')).map((m) => m[2]);
  const csp = CSP.join('; ')
    .replace('{script}', blocks('script').map(sha256).join(' '))
    .replace('{style}', blocks('style').map(sha256).join(' '))
    .replace(/ +;/g, ';');
  const withCsp = html.replace(/(<meta charset="utf-8"\s*\/?>)/i, `$1\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
  if (withCsp === html) throw new Error('web/index.html: no <meta charset="utf-8"> to put the CSP after');
  return { html: withCsp, csp };
}

/** Build the site. Returns { out, files: [{ file, bytes, gzip }], csp, bundle, three }. */
export async function buildWeb(opts = {}) {
  const out = path.resolve(ROOT, opts.out || 'dist/web');
  const minify = opts.minify !== false;
  const log = opts.quiet ? () => {} : (...a) => console.log(...a);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const t0 = Date.now();

  // never into the repository root or a source folder (index.html would land on a source file)
  if (within(ROOT, out) || ['src', 'web', 'tools', 'docs', 'tests', 'desktop', 'wechat', 'node_modules'].some((d) => within(out, path.join(ROOT, d))))
    throw new Error('refusing to build into ' + out);
  fs.mkdirSync(path.join(out, 'assets'), { recursive: true });

  const sources = await bundledSources();
  let three = await threeNamesUsed(sources);
  if (three.dynamic.length) log(`three: dynamic THREE[...] access in ${three.dynamic.join(', ')} -> keeping all of three.js`);

  const run = (names) =>
    esbuild.build({
      entryPoints: { main: ENTRY },
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2019',
      minify,
      charset: 'utf8',
      legalComments: 'eof',
      sourcemap: opts.sourcemap ? 'linked' : false,
      outdir: path.join(out, 'assets'),
      entryNames: '[name]',
      metafile: true,
      banner: { js: `/* 一路向晚 · Toward Dusk ${pkg.version} (${pkg.license}) */` },
      plugins: [threePlugin(names)],
      absWorkingDir: ROOT,
      logLevel: 'silent',
    });
  let result;
  try {
    result = await run(three.names);
    // `THREE.X` with X filtered out would only be a warning ("will always be undefined"): treat it as fatal
    const missing = result.warnings.filter((w) => /will always be undefined|no matching export/i.test(w.text));
    if (missing.length && three.names) throw new Error(missing.map((w) => w.text).join('\n'));
  } catch (err) {
    if (!three.names) throw err;
    log('three: the trimmed module was not enough (' + String(err.message).split('\n')[0] + ') -> keeping all of three.js');
    three = { ...three, names: null };
    result = await run(null); // same file names: overwrites
  }
  for (const w of result.warnings) log('warning: ' + w.text + (w.location ? ` (${w.location.file}:${w.location.line})` : ''));

  const [bundleFile, meta] = Object.entries(result.metafile.outputs).find(([f]) => f.endsWith('.js'));
  const bundlePath = path.resolve(ROOT, bundleFile);
  const bundleRel = path.relative(out, bundlePath).split(path.sep).join('/');
  const version = crypto.createHash('sha256').update(fs.readFileSync(bundlePath)).digest('hex').slice(0, 10);
  let threeBytes = 0;
  for (const [input, v] of Object.entries(meta.inputs)) if (/three[\\/]build[\\/]/.test(input)) threeBytes += v.bytesInOutput;

  const { html, csp } = buildHtml(fs.readFileSync(HTML, 'utf8'), `./${bundleRel}?v=${version}`);
  const written = Object.keys(result.metafile.outputs).map((f) => path.relative(out, path.resolve(ROOT, f)).split(path.sep).join('/'));
  fs.writeFileSync(path.join(out, 'index.html'), html);
  written.push('index.html');
  // GitHub Pages: serve the folder as it is (no Jekyll pass)
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  for (const [from, to] of [
    ['LICENSE', 'LICENSE.txt'],
    ['docs/CREDITS.md', 'CREDITS.md'],
  ]) {
    if (!fs.existsSync(path.join(ROOT, from))) continue;
    fs.copyFileSync(path.join(ROOT, from), path.join(out, to));
    written.push(to);
  }

  const files = written
    .map((f) => {
      const buf = fs.readFileSync(path.join(out, f));
      return { file: f, bytes: buf.length, gzip: zlib.gzipSync(buf, { level: 9 }).length };
    })
    .sort((a, b) => b.bytes - a.bytes);

  log(`\nbuilt ${rel(out)}/ in ${Date.now() - t0} ms (${minify ? 'minified' : 'not minified'}, es2019, esm, bundle v=${version})`);
  for (const f of files) log(`  ${f.file.padEnd(28)}${kb(f.bytes)}   gzip ${kb(f.gzip)}`);
  const total = files.reduce((a, f) => [a[0] + f.bytes, a[1] + f.gzip], [0, 0]);
  log(`  ${'total'.padEnd(28)}${kb(total[0])}   gzip ${kb(total[1])}`);
  log(`  three.js in the bundle: ${kb(threeBytes).trim()} (${three.names ? `${three.names.length} of ${three.total} exports referenced` : 'all of it'})`);
  return { out, files, csp, bundle: bundleRel, version, three: { bytes: threeBytes, names: three.names } };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const argv = process.argv.slice(2);
  const outAt = argv.indexOf('--out');
  buildWeb({
    out: outAt >= 0 ? argv[outAt + 1] : undefined,
    minify: !argv.includes('--no-minify'),
    sourcemap: argv.includes('--sourcemap'),
  }).catch((err) => {
    const list = err && err.errors && err.errors.length ? err.errors.map((e) => e.text + (e.location ? ` (${e.location.file}:${e.location.line})` : '')).join('\n') : null;
    console.error('build-web failed:\n' + (list || (err && err.stack) || err));
    process.exitCode = 1;
  });
}
