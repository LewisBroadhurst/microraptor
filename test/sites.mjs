// Builds test/features twice, with React and with Raptor, in a temporary folder.
//   node test/sites.mjs
//   NEXT_VERSION=16.5.3 PORT=4730 npm test   another version of Next, on ports of its own
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
export const KINDS = ['react', 'raptor'];
const first = Number(process.env.PORT ?? 4700);
export const PORTS = [first, first + 1];
export const DEV_PORT = first + 10;
const pkg = JSON.parse(readFileSync(path.join(here, 'features/package.json'), 'utf8'));
export const NEXT_VERSION = process.env.NEXT_VERSION ?? pkg.dependencies.next;
export const ORIGINS = PORTS.map((port) => `http://localhost:${port}`);
export const NEXT = 'node_modules/next/dist/bin/next';
export const RAPTOR = path.join(here, '../bin/raptor.mjs');
export const siteOf = (kind) => path.join(realpathSync(os.tmpdir()), 'raptor-features', NEXT_VERSION, kind);

export function run(cwd, command, ...args) {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
  if (status !== 0) throw new Error(`${command} ${args.join(' ')} failed in ${cwd}\n${stdout}\n${stderr}`);
  return stdout;
}

if (process.argv[1] === import.meta.filename) {
  for (const kind of KINDS) {
    const site = siteOf(kind);
    mkdirSync(site, { recursive: true });
    rmSync(path.join(site, 'app'), { recursive: true, force: true });
    cpSync(path.join(here, 'features'), site, { recursive: true });
    writeFileSync(path.join(site, 'package.json'), JSON.stringify({ ...pkg, dependencies: { ...pkg.dependencies, next: NEXT_VERSION } }));
    if (!existsSync(path.join(site, 'node_modules'))) run(site, 'npm', 'install', '--no-audit', '--no-fund');
    if (kind === 'raptor') run(site, 'node', RAPTOR);
    run(site, 'node', NEXT, 'build');
    console.log(`Built the ${kind} site on Next ${NEXT_VERSION}.`);
  }
}
