#!/usr/bin/env node
// Puts Rex where Next looks for the browser's React and router, inside this
// site's node_modules. The server keeps its own React.
//   rex-next               install
//   rex-next --restore     put React and Next's router back
//   rex-next --next-router install the library, keep Next's router
//   rex-next --debug       readable names
//   rex-next --force       try it on another version of Next
import { copyFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const TESTED = '16.5.2';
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
if (pkg.version !== TESTED && !restore && !flag('force')) {
  fail(`Rex works with Next ${TESTED}, and this site has ${pkg.version}. To try it anyway, add --force.`);
}

const compiled = path.join(next, 'dist/compiled');
const client = path.join(next, 'dist/client');
// Package managers may share files between sites, so replace a file, never write into it.
const put = (target, text) => { rmSync(target, { force: true }); writeFileSync(target, text); };
const keep = (target, original) => { if (!existsSync(original)) copyFileSync(target, original); return readFileSync(original, 'utf8'); };

const LIBRARY = {
  'react/index.js': ['./rex.js', 'React'],
  'react/jsx-runtime.js': ['./rex.js', 'JSX'],
  'react/compiler-runtime.js': ['./rex.js', 'Compiler'],
  'react-dom/index.js': ['../react/rex.js', 'ReactDOM'],
  'react-dom/client.js': ['../react/rex.js', 'Client'],
};
const ROUTER = {
  'sequential-call-server': `module.exports = { callServer: require('./rex-router').callServer };`,
  'components/navigator': `const { navigate, router, refresh } = require('../rex-router'); module.exports = { navigate, push: router.push, replace: router.replace, refresh };`,
  'components/links': `module.exports = require('../rex-router').Links;`,
  'components/layout-router': `const { LayoutRouter, LoadingBoundaryProvider } = require('../rex-router'); module.exports = { __esModule: true, default: LayoutRouter, LoadingBoundaryProvider };`,
};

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
const choose = (rex, original) => `module.exports = process.env.NODE_ENV === 'production' ? ${rex} : require('${original}');`;

for (const [file, [from, name]] of Object.entries(LIBRARY)) {
  const target = path.join(compiled, file);
  const original = target.replace(/\.js$/, '.next.js');
  const text = keep(target, original);
  put(target, restore ? text : `'use strict';\n${choose(`require('${from}').${name}`, `./${path.basename(original)}`)}\n`);
}
put(path.join(compiled, 'react/rex.js'), code);

const router = !restore && !flag('next-router');
const swap = (target, body) => {
  const text = keep(target, target.replace(/\.js$/, '.next.js'));
  put(target, router ? `'use client';\n'use strict';\n${body}\n` : text);
};
swap(path.join(client, 'app-index.js'), choose(`require('./rex-router')`, './app-index.next.js'));
// Next ships its client twice, as CommonJS and as ES modules, and uses both.
// The package's import map gives the browser Rex and the server the original.
const imports = {};
for (const [file, body] of Object.entries(ROUTER)) {
  put(path.join(client, `${file}.rex.js`), `'use client';\n'use strict';\n${body}\n`);
  for (const dir of ['client', 'esm/client']) {
    const name = `#rex/${dir}/${file}`;
    imports[name] = { development: `./dist/${dir}/${file}.next.js`, browser: `./dist/client/${file}.rex.js`, default: `./dist/${dir}/${file}.next.js` };
    swap(path.join(next, 'dist', dir, `${file}.js`), `module.exports = require('${name}');`);
  }
}
put(manifest, `${JSON.stringify(router ? { ...pkg, imports } : pkg, null, 2)}\n`);
put(path.join(client, 'rex-router.js'), readFileSync(path.join(src, 'router.js'), 'utf8'));

console.log(restore ? "React and Next's router are back. Build your site again."
  : `Rex is in: ${(gzipSync(code, { level: 9 }).length / 1000).toFixed(1)} KB gzipped. Build your site as usual.`);
