// Builds test/features twice, with React and with Raptor, in a temporary folder.
//   node test/sites.mjs
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
export const KINDS = ['react', 'raptor'];
export const PORTS = [4700, 4701];
export const ORIGINS = PORTS.map((port) => `http://localhost:${port}`);
export const NEXT = 'node_modules/next/dist/bin/next';
export const RAPTOR = path.join(here, '../bin/raptor.mjs');
export const siteOf = (kind) => path.join(realpathSync(os.tmpdir()), 'raptor-features', kind);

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
    if (!existsSync(path.join(site, 'node_modules'))) run(site, 'npm', 'install', '--no-audit', '--no-fund');
    if (kind === 'raptor') run(site, 'node', RAPTOR);
    run(site, 'node', NEXT, 'build');
    console.log(`Built the ${kind} site.`);
  }
}
