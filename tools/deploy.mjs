// Publish the web build to GitHub Pages: build dist/, commit it to the gh-pages branch, push.
//
//   node tools/deploy.mjs            -> https://<user>.github.io/toward-dusk/
//   node tools/deploy.mjs --dry      -> build only
//
// Pages for this repo is set to serve the gh-pages branch (docs/DEVLOG.md has the why: the Actions runner's
// npm registry connection is unreliable from here, and a build that never leaves this machine cannot fail
// on the network).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const remote = 'https://github.com/hhxpoint/toward-dusk.git';

const git = (args, cwd) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();

// build
execFileSync(process.execPath, [path.join(root, 'tools/build-web.mjs')], { stdio: 'inherit', cwd: root });
if (process.argv.includes('--dry')) process.exit(0);

// a throwaway repo holding exactly dist/, so the branch never carries history or junk
const stage = path.join(root, 'tmp', 'pages-stage');
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
fs.cpSync(path.join(root, 'dist'), stage, { recursive: true });
fs.writeFileSync(path.join(stage, '.nojekyll'), '');

const sha = git(['rev-parse', '--short', 'HEAD'], root);
git(['init', '-q'], stage);
git(['add', '-A'], stage);
git(['-c', 'user.name=hhxpoint', '-c', 'user.email=hhxpoint@users.noreply.github.com', 'commit', '-qm', `deploy: toward-dusk @ ${sha}`], stage);

// the same proxy the repo uses for github, when one is configured
const proxy = (() => {
  try {
    return git(['config', '--get', 'http.proxy'], root);
  } catch {
    return '';
  }
})();
const args = [];
if (proxy) args.push('-c', `http.proxy=${proxy}`, '-c', `https.proxy=${proxy}`);
args.push('push', '-q', '-f', remote, 'HEAD:gh-pages');
git(args, stage);

console.log(`deployed ${sha} to https://hhxpoint.github.io/toward-dusk/ (gh-pages)`);
