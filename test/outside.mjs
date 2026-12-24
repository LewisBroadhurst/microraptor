// Tries Raptor on someone else's site: fetches it at a fixed commit, builds it with React and
// with Raptor, and compares the two. Fails on a crash, an error or a page that goes elsewhere.
//   node test/outside.mjs blog|portfolio|dashboard|tailadmin|nextadmin
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NEXT, NEXT_VERSION, RAPTOR, run } from './sites.mjs';

const SITES = {
  blog: { repo: 'vercel/next.js', commit: 'c68d18c507a278079581f54b13b2c98c79dc8374', folder: 'examples/blog-starter' },
  portfolio: { repo: 'magicuidesign/portfolio', commit: '5ef12e4c8bd0de3e22e89c2181ee77a35925ec8b' },
  dashboard: { repo: 'arhamkhnz/next-shadcn-admin-dashboard', commit: '3ec8ae6351bc60007d165209ce38563c4be0d804', add: { 'react-is': '^19.3.1' } },
  tailadmin: { repo: 'TailAdmin/free-nextjs-admin-dashboard', commit: '28d5c8c98d87965fdd7fd387ad084b848e2b8807', add: { 'temporal-polyfill': '^1.0.1' }, params: 'locale=en' },
  nextadmin: { repo: 'NextAdminHQ/nextjs-admin-dashboard', commit: '430dd0fd0d0caf30e63e3464168c1deaa5977a43', drop: '@tailgrids/cli' },
};
const name = process.argv[2];
const site = SITES[name];
if (!site) throw new Error(`Name one of: ${Object.keys(SITES).join(', ')}`);

const work = path.join(realpathSync(os.tmpdir()), 'raptor-outside', NEXT_VERSION);
const [react, raptor] = ['react', 'raptor'].map((kind) => path.join(work, `${name}-${kind}`));
mkdirSync(work, { recursive: true });
if (!existsSync(path.join(react, 'node_modules/next'))) {
  const clone = path.join(work, `${name}-clone`);
  for (const folder of [clone, react]) rmSync(folder, { recursive: true, force: true });
  run(work, 'git', 'clone', '--quiet', '--filter=blob:none', '--no-checkout', `https://github.com/${site.repo}.git`, clone);
  if (site.folder) run(clone, 'git', 'sparse-checkout', 'set', site.folder);
  run(clone, 'git', 'checkout', '--quiet', site.commit);
  cpSync(path.join(clone, site.folder ?? '.'), react, { recursive: true });
  rmSync(clone, { recursive: true, force: true });
  const file = path.join(react, 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  Object.assign(pkg.dependencies, { next: NEXT_VERSION }, site.add);
  delete pkg.dependencies[site.drop]; // Points at a file on its author's computer.
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  // It's someone else's code: no install scripts.
  run(react, 'npm', 'install', '--no-audit', '--no-fund', '--legacy-peer-deps', '--ignore-scripts');
}
run(react, 'node', NEXT, 'build');
rmSync(raptor, { recursive: true, force: true });
cpSync(react, raptor, { recursive: true, filter: (file) => file !== path.join(react, '.next') });
run(raptor, 'node', RAPTOR);
run(raptor, 'node', NEXT, 'build');
const { status } = spawnSync('node', [path.join(import.meta.dirname, 'compare.mjs'), work, name, process.env.PORT ?? '4720'], {
  stdio: 'inherit', env: { PRESSES: '6', LINKS: '2', WAIT: '1800', PARAMS: site.params ?? '', ...process.env, STRICT: '1' },
});
process.exit(status ?? 1);
