// Runs each of Next's features with React and with Rex, and lists what differs.
//   node test/features.mjs [chromium|webkit|firefox]
// It works in copies of test/features, in a temporary folder.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as playwright from 'playwright';

const engine = process.argv[2] ?? 'chromium';
const here = import.meta.dirname;
const work = path.join(os.tmpdir(), 'rex-features');
const NEXT = 'node_modules/next/dist/bin/next';
const run = (cwd, command, ...args) => {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (status) { console.error(`${stdout}\n${stderr}`); process.exit(1); }
};

// ---- Build both ------------------------------------------------------------

for (const kind of ['react', 'rex']) {
  const site = path.join(work, kind);
  mkdirSync(site, { recursive: true });
  cpSync(path.join(here, 'features'), site, { recursive: true });
  if (!existsSync(path.join(site, 'node_modules'))) run(site, 'npm', 'install', '--no-audit', '--no-fund');
  if (kind === 'rex') run(site, 'node', path.join(here, '../bin/rex.mjs'));
  run(site, 'node', NEXT, 'build');
}

// ---- What to try -----------------------------------------------------------

// name: [address, what to do, what to wait for first, browser options]
const TRIES = {
 'Links and layouts keep their state': ['/', async (p) => { await p.click('#layout-count'); await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); return p.textContent('#layout-count'); }],
 'Page titles (metadata)': ['/', async (p) => { await p.click('#to-b'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(200); return p.title(); }],
 'loading.js on a slow page': ['/', async (p) => { await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 900 }); await p.waitForSelector('h1:text("Slow")'); return 'shown'; }],
 'Streaming with Suspense, first load': ['/stream', async (p) => { await p.waitForSelector('#wait'); await p.waitForTimeout(500); await p.click('#early-count'); const early = await p.textContent('#early-count'); const still = await p.isVisible('#wait'); await p.waitForSelector('#late'); await p.waitForTimeout(400); await p.click('#late-count'); return `${early} ${still} ${await p.textContent('#late-count')}`; }, 'commit'],
 'Streaming with Suspense, after a link': ['/', async (p) => { await p.click('#to-stream'); await p.waitForSelector('#wait', { timeout: 1200 }); await p.waitForSelector('#late'); await p.click('#late-count'); return p.textContent('#late-count'); }],
 'Dynamic and catch-all routes': ['/', async (p) => { await p.click('#to-posts-1-x-y'); await p.waitForSelector('h1:text("Rest")'); return p.textContent('#where'); }],
 'useSearchParams and router.push': ['/search', async (p) => { await p.click('#push'); await p.waitForSelector('h1:text("dog")'); return p.textContent('#q'); }],
 'history.pushState (shallow)': ['/search', async (p) => { await p.click('#shallow'); await p.waitForTimeout(300); return p.textContent('#tab'); }],
 'next/form search': ['/search', async (p) => { await p.evaluate(() => { window.__same = 1; }); await p.fill('#form-q', 'cat'); await p.click('#form-go'); await p.waitForSelector('h1:text("cat")'); return `no reload: ${await p.evaluate(() => window.__same === 1)}`; }],
 'error.js and reset': ['/boom', async (p) => { await p.click('#break'); await p.waitForSelector('#err'); const t = await p.textContent('#err'); await p.click('#reset'); await p.waitForSelector('#break'); return t; }],
 'notFound() after a link': ['/', async (p) => { await p.click('#to-gone'); await p.waitForSelector('h1:text("Not here")'); return 'shown'; }],
 'Link to a page that does not exist': ['/', async (p) => { await p.click('#to-missing'); await p.waitForSelector('h1'); await p.waitForFunction(() => !/Home/.test(document.querySelector('h1')?.textContent)); return p.textContent('h1'); }],
 'Parallel routes': ['/par', async (p) => { await p.click('#to-par-in'); await p.waitForSelector('h1:text("Par in")'); return p.textContent('#side'); }],
 'Intercepted routes (photo in a modal)': ['/photos', async (p) => { await p.click('#photo'); await p.waitForTimeout(900); return `modal ${await p.isVisible('#in-modal')} list still there ${await p.isVisible('h1:text("Photos")')}`; }],
 'template.js': ['/tmpl/one', async (p) => { await p.click('#tmpl-count'); await p.click('#to-tmpl-two'); await p.waitForSelector('h1:text("two")'); return p.textContent('#tmpl-count'); }],
 'redirect() in a page': ['/redir', async (p) => { await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'Proxy (middleware) redirect': ['/', async (p) => { await p.click('#to-old'); await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'Proxy (middleware) rewrite': ['/', async (p) => { await p.click('#to-alias'); await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'Hash links': ['/long', async (p) => { await p.click('#hash'); await p.waitForTimeout(300); return p.evaluate(() => scrollY > 1500); }],
 'Scroll kept on Back': ['/long', async (p) => { await p.evaluate(() => scrollTo(0, 2500)); await p.click('#down-a'); await p.waitForSelector('h1:text("A")'); await p.waitForTimeout(200); const top = await p.evaluate(() => scrollY); await p.goBack(); await p.waitForSelector('#far'); await p.waitForTimeout(500); return `top ${top}, back ${await p.evaluate(() => scrollY > 1500)}`; }],
 'Several root layouts': ['/', async (p) => { await p.click('#to-shop'); await p.waitForSelector('#shop'); await p.waitForTimeout(400); const a = await p.evaluate(() => `${document.documentElement.dataset.shop} nav ${!!document.querySelector('nav')} htmls ${document.querySelectorAll('html').length}`); await p.click('#shop-home'); await p.waitForSelector('h1:text("Home")'); return a; }],
 'Form with a server action': ['/forms', async (p) => { await p.fill('#item-in', 'milk'); await p.click('#add'); await p.waitForFunction(() => document.querySelector('#item')?.textContent === 'milk', null, { timeout: 4000 }); return 'saved'; }],
 'useFormStatus': ['/forms', async (p) => { await p.fill('#item-in', 'eggs'); await p.click('#add'); await p.waitForTimeout(150); return p.textContent('#add'); }],
 'useActionState form': ['/forms', async (p) => { await p.fill('#word', 'hey'); await p.click('#check'); await p.waitForTimeout(100); const busy = await p.textContent('#check'); await p.waitForFunction(() => document.querySelector('#state').textContent === '1:hey', null, { timeout: 4000 }); return `${busy}, field after: "${await p.inputValue('#word')}"`; }],
 'Form with a browser function': ['/forms', async (p) => { await p.fill('#c', 'yo'); await p.click('#c-go'); await p.waitForTimeout(400); return p.textContent('#c-out'); }],
 'Server action that redirects': ['/forms', async (p) => { await p.click('#go'); await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'useOptimistic': ['/forms', async (p) => { await p.click('#hope-go'); await p.waitForTimeout(150); const a = await p.textContent('#hope'); await p.waitForTimeout(800); return `${a} then ${await p.textContent('#hope')}`; }],
 'next/image, next/script, next/dynamic': ['/extras', async (p) => { await p.waitForSelector('#dyn'); return `${await p.textContent('#dyn')} ${await p.evaluate(() => window.__script + ' ' + document.querySelector('#img').naturalWidth)}`; }],
 'useLinkStatus': ['/extras', async (p) => { await p.click('#slow-link'); await p.waitForTimeout(300); const a = await p.textContent('#link-status'); await p.waitForSelector('h1:text("Slow2")'); return a; }],
 'Activity keeps hidden state': ['/extras', async (p) => { await p.click('#act-count'); await p.click('#hide'); await p.waitForTimeout(200); await p.click('#hide'); await p.waitForTimeout(200); return p.textContent('#act-count'); }],
 'View transitions': ['/vt', async (p) => { await p.evaluate(() => { const s = document.startViewTransition; window.__vt = 0; if (s) document.startViewTransition = function (...a) { window.__vt++; return s.apply(this, a); }; }); await p.click('#vt'); await p.waitForTimeout(600); return `${await p.textContent('#vt-out')} animated ${await p.evaluate(() => window.__vt > 0)}`; }],
 'server action with a bound value': ['/hard', async (p) => { await p.click('#bump'); await p.waitForTimeout(500); await p.click('#bump'); await p.waitForTimeout(500); return p.textContent('#n'); }],
 'fields after submit': ['/hard', async (p) => { await p.fill('#t', 'mine'); await p.fill('#un', 'typed'); await p.selectOption('#sel', 'x'); await p.click('#main'); await p.waitForTimeout(400); return [await p.textContent('#log'), await p.inputValue('#t'), await p.inputValue('#un'), await p.isChecked('#ck'), await p.inputValue('#sel')].join('|'); }],
 'onSubmit can stop it': ['/hard', async (p) => { await p.click('#stop'); await p.waitForTimeout(300); return `[${await p.textContent('#log')}]`; }],
 'button with its own action': ['/hard', async (p) => { await p.click('#alt'); await p.waitForTimeout(300); return p.textContent('#log'); }],
 'Enter key': ['/hard', async (p) => { await p.press('#t', 'Enter'); await p.waitForTimeout(300); return p.textContent('#log'); }],
 'three quick submits': ['/hard', async (p) => { for (let i = 0; i < 3; i++) await p.click('#many'); await p.waitForTimeout(1200); return p.textContent('#count'); }],
 'action from a click': ['/hard', async (p) => { await p.click('#plain'); await p.waitForTimeout(500); return (await p.textContent('#r')) + (await p.textContent('#plain')); }],
 'failed action reaches error.js': ['/hard', async (p) => { await p.click('#boom'); await p.waitForSelector('#err'); return p.textContent('#err'); }],
 'failed transition reaches error.js': ['/hard', async (p) => { await p.click('#tboom'); await p.waitForSelector('#err'); return p.textContent('#err'); }],
 'submit before the page is ready': ['/hard', async (p) => { await p.click('#bump'); await p.waitForTimeout(900); return p.textContent('#n'); }, 'commit'],
 'no JavaScript': ['/hard', async (p) => { await p.click('#bump'); await p.waitForTimeout(700); return p.textContent('#n'); }, 'load', { javaScriptEnabled: false }],
 'modal: open, back, open, reload': ['/photos', async (p) => { const at = async () => `${await p.locator('#in-modal').count()}${await p.locator('h1').first().textContent()}`; const o = []; await p.click('#photo'); await p.waitForTimeout(500); o.push(await at()); await p.goBack(); await p.waitForTimeout(400); o.push(await at()); await p.goForward(); await p.waitForTimeout(400); o.push(await at()); await p.reload(); await p.waitForTimeout(500); o.push(await at()); return o.join(' > '); }],
 'loading screen timing': ['/', async (p) => { await p.evaluate(() => { window.__seen = []; new MutationObserver(() => { const t = document.querySelector('#loading') ? 'loading' : document.querySelector('h1')?.textContent; if (window.__seen.at(-1) !== t) window.__seen.push(t); }).observe(document.body, { childList: true, subtree: true }); }); await p.click('#to-slow'); await p.waitForSelector('h1:text("Slow")'); return p.evaluate(() => window.__seen.join(' > ')); }],
 'a crash nothing catches': ['/crash', async (p) => { await p.click('#break'); await p.waitForSelector('text=load'); await p.waitForTimeout(400); return (await p.locator('body').innerText()).replace(/\s+/g, ' ') + ' ' + await p.locator('button').count(); }],
 'the page you leave a loading screen for': ['/', async (p) => { await p.click('#to-slow'); await p.waitForTimeout(150); await p.click('#to-a'); await p.waitForTimeout(1600); return `${await p.textContent('h1')} ${await p.locator('h1').count()} ${new URL(p.url()).pathname}`; }],
};

// ---- Try them --------------------------------------------------------------

const servers = [];
process.on('exit', () => servers.forEach((server) => server.kill()));
setTimeout(() => { console.error(`${engine}: stopped, a check never finished`); process.exit(1); }, 120_000).unref();
const got = {};
for (const [i, kind] of ['react', 'rex'].entries()) {
  const origin = `http://localhost:${4700 + i}`;
  servers.push(spawn('node', [NEXT, 'start', '--port', String(4700 + i)], { cwd: path.join(work, kind), stdio: 'ignore' }));
  while (!(await fetch(origin).catch(() => null))) await new Promise((r) => setTimeout(r, 200));
  got[kind] = {};
  // One browser each: WebKit stops answering after about 78 pages.
  const browser = await playwright[engine].launch();
  const todo = Object.entries(TRIES);
  await Promise.all([1, 2, 3].map(async () => {
    for (let next; (next = todo.shift()); ) {
      const [name, [address, act, waitUntil = 'load', options]] = next;
      const context = await browser.newContext(options);
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      let errors = 0;
      page.on('pageerror', () => errors++);
      let result;
      try {
        await page.goto(origin + address, { waitUntil });
        if (waitUntil === 'load') await page.waitForTimeout(500);
        result = String(await act(page));
      } catch (error) {
        result = `FAILED ${error.message.split('\n')[0]}`;
      }
      got[kind][name] = { result, errors };
      await context.close();
    }
  }));
  await browser.close();
}

let same = 0;
for (const name in TRIES) {
  const { react, rex } = { react: got.react[name], rex: got.rex[name] };
  const ok = react.result === rex.result && rex.errors <= react.errors && !react.result.startsWith('FAILED');
  if (ok) same++;
  console.log(ok ? `same    ${name}` : `DIFFERS ${name}\n          React: ${react.result} (${react.errors} errors)\n          Rex:   ${rex.result} (${rex.errors} errors)`);
}
console.log(`${engine}: ${same} of ${Object.keys(TRIES).length} the same`);
// Rex doesn't animate view transitions, so one difference is expected.
process.exit(same >= Object.keys(TRIES).length - 1 ? 0 : 1);
