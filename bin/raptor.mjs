#!/usr/bin/env node
// Puts Raptor where Next looks for the browser's React and router, inside this
// site's node_modules. The server keeps its own React.
//   raptor               install
//   raptor --restore     put React and Next's router back
//   raptor --next-router install the library, keep Next's router
//   raptor --debug       readable names
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const TESTED = ['16.5.0', '16.5.1', '16.5.2', '16.5.3'];
// The same in every version above: the files of Next that Raptor stands in for.
const KNOWN = '9bd61eafb1636485';
const flag = (name) => process.argv.includes(`--${name}`);
const fail = (text) => { console.error(text); process.exit(1); };

const src = path.join(import.meta.dirname, '../src');
let next;
try {
  next = path.dirname(realpathSync(createRequire(path.join(process.cwd(), 'package.json')).resolve('next/package.json')));
} catch {
  fail("Next isn't installed here. Run this in your site's folder, after installing its packages.");
}
const manifest = path.join(next, 'package.json');
const { imports: _, ...pkg } = JSON.parse(readFileSync(manifest, 'utf8'));
const restore = flag('restore');

const compiled = path.join(next, 'dist/compiled');
const client = path.join(next, 'dist/client');
// Package managers may share files between sites, so replace a file, never write into it.
const put = (target, text) => { rmSync(target, { force: true }); writeFileSync(target, text); };
// Every file Raptor puts in Next's place names it. The ones it replaces don't.
const isNexts = (target) => existsSync(target) && !readFileSync(target, 'utf8').includes('raptor');
const kept = (target) => target.replace(/\.js$/, '.next.js');
/** Next's own text of a file, which stays beside it. A copy left from an older Next is replaced. */
const keep = (target) => { if (isNexts(target)) copyFileSync(target, kept(target)); return readFileSync(kept(target), 'utf8'); };

const LIBRARY = {
  'react/index.js': ['./raptor.js', 'React'],
  'react/jsx-runtime.js': ['./raptor.js', 'JSX'],
  'react/compiler-runtime.js': ['./raptor.js', 'Compiler'],
  'react-dom/index.js': ['../react/raptor.js', 'ReactDOM'],
  'react-dom/client.js': ['../react/raptor.js', 'Client'],
};
// Next's files that Raptor's router stands in for.
const ROUTER = ['client/sequential-call-server', 'client/components/navigator', 'client/components/links', 'client/components/layout-router'];
// Next's files that go in the same file as the router. The rest of Next, and the
// site, take them from there, so there is one of each.
const PACKED = [
  'client/app-dir/link',
  'client/components/builtin/global-error',
  'client/components/client-page',
  'client/components/client-segment',
  'client/components/error-boundary',
  'client/components/http-access-fallback/error-boundary',
  'client/components/navigation',
  'client/components/redirect-boundary',
  'client/components/render-from-template-context',
  'client/react-client-callbacks/on-recoverable-error',
  'lib/framework/boundary-components',
  'shared/lib/app-router-context.shared-runtime',
  'shared/lib/hooks-client-context.shared-runtime',
  'shared/lib/server-inserted-html.shared-runtime',
];

const READERS = ['turbopack', 'webpack'].map((bundler) => `compiled/react-server-dom-${bundler}/cjs/react-server-dom-${bundler}-client.browser.production`);

/** One hash for all of Next's own files, also when Raptor is in already. */
function fingerprint() {
  const hash = createHash('sha256');
  for (const file of [...[...ROUTER, ...PACKED].map((f) => `esm/${f}`), ...READERS, 'client/app-index']) {
    const target = path.join(next, 'dist', `${file}.js`);
    const original = isNexts(target) ? target : kept(target);
    hash.update(`${file}\n`).update(existsSync(original) ? readFileSync(original) : 'missing');
  }
  return hash.digest('hex').slice(0, 16);
}
const [major, minor] = pkg.version.split('.').map(Number);
if (!restore && (major < 16 || (major === 16 && minor < 5))) {
  fail(`Raptor needs Next 16.5 or newer, and this site has ${pkg.version}.`);
}
/** Whether the site turns Cache Components on, as Next itself reads the config. In a process of its own: a config can start things. */
function usesCacheComponents() {
  const read = `
    const { default: load } = require(${JSON.stringify(path.join(next, 'dist/server/config.js'))});
    load('phase-production-build', process.cwd()).then((config) => process.exit(config.cacheComponents ? 42 : 0), () => process.exit(0));`;
  return spawnSync(process.execPath, ['-e', read], { stdio: 'ignore', timeout: 20_000, env: { ...process.env, NODE_ENV: 'production' } }).status === 42;
}
if (!restore && usesCacheComponents()) {
  fail("Raptor doesn't support Cache Components yet, and this site turns them on (cacheComponents in the Next config). Nothing was changed.");
}
if (!restore && !TESTED.includes(pkg.version)) {
  console.log(fingerprint() === KNOWN
    ? `Raptor hasn't been tested with Next ${pkg.version}, but the files it replaces are the same as in ${TESTED.at(-1)}.`
    : `Next ${pkg.version} changed files that Raptor replaces, and this Raptor hasn't been tested with it. Check your site before you put it live.`);
}

const { outputFiles } = await build({
  entryPoints: [path.join(src, 'react.js')],
  bundle: true, write: false, format: 'cjs', target: 'es2022',
  define: { STRESS: String(flag('stress')), LOG_PARTS: 'false', SLICE_MS: flag('stress') ? '-1' : '5' },
  minify: !flag('debug'),
  mangleProps: flag('debug') ? undefined : /^_[^_]/,
  reserveProps: /^_(payload|init|reactRetry|debugInfo)$/,
  alias: { preact: path.join(src, 'core/index.js'), 'preact/hooks': path.join(src, 'hooks/index.js') },
});
const code = outputFiles[0].text;

// `next dev` keeps React and Next's router, whose warnings and hot reloading it is built on.
const choose = (raptor, original) => `module.exports = process.env.NODE_ENV === 'production' ? ${raptor} : require('${original}');`;

for (const [file, [from, name]] of Object.entries(LIBRARY)) {
  const target = path.join(compiled, file);
  const original = kept(target);
  const text = keep(target);
  put(target, restore ? text : `'use strict';\n${choose(`require('${from}').${name}`, `./${path.basename(original)}`)}\n`);
}
put(path.join(compiled, 'react/raptor.js'), code);

const router = !restore && !flag('next-router');
const dist = path.join(next, 'dist');
const imports = {};
// First, so the router is made from this Next's files.
for (const file of [...ROUTER, ...PACKED]) for (const dir of ['', 'esm/']) keep(path.join(dist, dir, `${file}.js`));
if (router) {
  const esm = path.join(dist, 'esm');
  const ours = path.join(src, 'router.js');
  const crash = path.join(src, 'global-error.js');
  const crashFile = path.join(esm, 'client/components/builtin/global-error');
  // Next's own file, also when Raptor is in already.
  const original = (file) => [`${file}.browser.js`, `${file}.next.js`, `${file}.js`].find((f) => existsSync(f));
  const { outputFiles } = await build({
    stdin: {
      contents: [
        `import * as router from 'raptor-router';`,
        ...PACKED.map((file, i) => `import * as m${i} from ${JSON.stringify(path.join(esm, file))};`),
        `const all = [router, ${PACKED.map((_, i) => `m${i}`).join(', ')}];`,
        `for (const m of all) Object.defineProperty(m, '__esModule', { value: true });`,
        'module.exports = all;',
      ].join('\n'),
      resolveDir: esm,
    },
    bundle: true, write: false, format: 'cjs', target: 'es2022', legalComments: 'none',
    minify: !flag('debug'),
    // Next's build fills in the rest of `process.env`.
    define: {
      'process.env.NODE_ENV': '"production"', 'process.env.__NEXT_DEV_SERVER': 'false',
      'process.env.__NEXT_CACHE_COMPONENTS': 'false', 'process.env.__NEXT_EXPOSE_TESTING_API': 'false',
    },
    plugins: [{
      name: 'next',
      setup(build) {
        build.onResolve({ filter: /.*/ }, ({ path: id, resolveDir, kind }) => {
          if (id === 'raptor-router') return { path: ours };
          if (!/^[./]/.test(id) || kind === 'dynamic-import') return { path: id, external: true };
          const file = path.resolve(resolveDir, id).replace(/\.js$/, '');
          if (ROUTER.includes(path.relative(esm, file))) return { path: ours };
          if (file === crashFile) return { path: crash };
          return { path: original(file) ?? original(path.join(file, 'index')), sideEffects: false };
        });
        build.onLoad({ filter: /\.js$/ }, ({ path: file }) => ({
          contents: readFileSync(file, 'utf8').replaceAll('typeof window', '"object"'),
          resolveDir: file === ours ? path.join(esm, 'client') : path.dirname(file),
        }));
      },
    }],
  });
  put(path.join(client, 'raptor.js'), outputFiles[0].text);
}

// What reads a page's data. Packing up what a server action is given is about a quarter
// of it, so that part is fetched once a page has an action.
for (const bundler of ['turbopack', 'webpack']) {
  const folder = path.join(compiled, `react-server-dom-${bundler}`);
  const target = path.join(folder, 'client.browser.js');
  const text = keep(target);
  put(target, router ? `'use strict';\n${choose(`require('./raptor-client.js')`, './client.browser.next.js')}\n` : text);
  if (!router) continue;
  const known = /knownServerReferences = new WeakMap\(\)/;
  const register = /function registerBoundServerReference\([^)]*\) \{/;
  const source = readFileSync(path.join(folder, `cjs/react-server-dom-${bundler}-client.browser.production.js`), 'utf8');
  if (!known.test(source) || !register.test(source)) fail("This copy of Next has a page reader Raptor doesn't know.");
  const module = source.replace('"use strict";', '')
    .replace(/^var (\w+) = require\("([^"]+)"\);/gm, 'import * as $1 from "$2";')
    .replace(/^exports\.(\w+) = /gm, 'export const $1 = ');
  const client = `${module.replace(register, (start) => `${start}\n  loadReply().catch(() => {});`)}
export const known = knownServerReferences;
let reply;
export function loadReply() {
  return (reply ??= import('./raptor-reply.js').catch((error) => { reply = null; throw error; }));
}`;
  const pack = async (file, names, contents) => {
    const { outputFiles } = await build({
      stdin: { contents: `export { ${names} } from 'whole';`, resolveDir: folder },
      bundle: true, write: false, format: 'cjs', target: 'es2022', legalComments: 'none', minify: !flag('debug'),
      external: ['react-dom', './raptor-client.js', './raptor-reply.js'],
      plugins: [{
        name: 'whole',
        setup(build) {
          build.onResolve({ filter: /^whole$/ }, () => ({ path: 'whole', namespace: 'whole' }));
          build.onLoad({ filter: /.*/, namespace: 'whole' }, () => ({ contents, resolveDir: folder }));
        },
      }],
    });
    put(path.join(folder, file), outputFiles[0].text);
  };
  await pack('raptor-client.js', 'createFromFetch, createFromReadableStream, createServerReference, createTemporaryReferenceSet, registerServerReference, known, loadReply', client);
  await pack('raptor-reply.js', 'encodeReply', `import { known as shared } from './raptor-client.js';\n${module.replace(known, 'knownServerReferences = shared')}`);
}

const index = path.join(client, 'app-index.js');
const indexText = keep(index);
put(index, router ? `'use strict';\n${choose(`require('./raptor')[0]`, './app-index.next.js')}\n` : indexText);
// Next ships its client twice, as CommonJS and as ES modules, and uses both.
// The package's import map gives the browser Raptor and the server the original.
for (const [i, file] of [...ROUTER, ...PACKED].entries()) {
  const part = Math.max(0, i - ROUTER.length + 1);
  for (const dir of ['', 'esm/']) {
    const target = path.join(dist, dir, `${file}.js`);
    const text = keep(target);
    const start = /^['"]use client['"]/.test(text) ? `'use client';\n'use strict';\n` : `'use strict';\n`;
    const name = `#raptor/${dir}${file}`;
    const own = `./dist/${dir}${file}.next.js`;
    imports[name] = { development: own, browser: `./dist/${file}.raptor.js`, default: own };
    put(target, router ? `${start}module.exports = require('${name}');\n` : text);
    const to = path.relative(path.dirname(path.join(dist, file)), path.join(client, 'raptor'));
    // Turbopack copies a small group of shared modules into every file that needs it, and
    // counts comments in the size. Without this, what a site keeps beside its links is sent
    // several times. The comment is gone from what a browser gets.
    const weight = file === 'client/app-dir/link' ? `/* ${'As big as the file it replaces. '.repeat(Math.ceil(text.length / 32))}*/\n` : '';
    put(path.join(dist, `${file}.raptor.js`), `${start}${weight}module.exports = require('${to.startsWith('.') ? to : `./${to}`}')[${part}];\n`);
  }
}
put(manifest, `${JSON.stringify(router ? { ...pkg, imports } : pkg, null, 2)}\n`);

if (restore) {
  const replaced = [
    ...Object.keys(LIBRARY).map((file) => `compiled/${file}`),
    ...['turbopack', 'webpack'].map((bundler) => `compiled/react-server-dom-${bundler}/client.browser.js`),
    'client/app-index.js',
    ...[...ROUTER, ...PACKED].flatMap((file) => [`${file}.js`, `esm/${file}.js`]),
  ].map((file) => kept(path.join(dist, file)));
  const added = [
    'compiled/react/raptor.js', 'client/raptor.js',
    ...['turbopack', 'webpack'].flatMap((bundler) => ['client', 'reply'].map((half) => `compiled/react-server-dom-${bundler}/raptor-${half}.js`)),
    ...[...ROUTER, ...PACKED].map((file) => `${file}.raptor.js`),
  ].map((file) => path.join(dist, file));
  for (const file of [...replaced, ...added]) rmSync(file, { force: true });
}

console.log(restore ? "React and Next's router are back. Build your site again."
  : `Raptor is in: ${(gzipSync(code, { level: 9 }).length / 1000).toFixed(1)} KB gzipped. Build your site as usual.`);
