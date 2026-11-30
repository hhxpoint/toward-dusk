// A tiny static server for development and for testing builds (no dependencies).
//   node tools/serve.mjs            -> serves the source tree: http://127.0.0.1:5390/  (web/index.html)
//   node tools/serve.mjs dist/web   -> serves a build
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)), process.argv[2] || '.');
const port = Number(process.env.PORT || process.argv[3] || 5390);
const THREE_PATH = '/node_modules/three/build/three.module.js';
const THREE_FALLBACK = 'D:/00-Workspace/Projects/toward-dusk/node_modules/three/build/three.module.js';
const index = fs.existsSync(path.join(root, 'web', 'index.html')) ? '/web/index.html' : '/index.html';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.md': 'text/plain; charset=utf-8',
};

http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let p = decodeURIComponent(u.pathname);
    // the page must live at its own folder so its relative paths resolve as they will when deployed
    if ((p === '/' || p === '') && index !== '/index.html') {
      res.writeHead(302, { location: '/web/' + u.search }).end();
      return;
    }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    let target = file;
    // A git worktree has no node_modules of its own. Exactly one dependency file is served from the main checkout
    // (a fixed path, never derived from the request).
    if (p === THREE_PATH && !fs.existsSync(target)) target = THREE_FALLBACK;
    fs.stat(target, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found: ' + p);
        return;
      }
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-cache',
        'cross-origin-opener-policy': 'same-origin',
      });
      fs.createReadStream(target).pipe(res);
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`serving ${root} at http://127.0.0.1:${port}/`));
