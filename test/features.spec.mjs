// Runs each of Next's features on the same site with React and with Raptor. Both must do the same.
import { expect, test } from '@playwright/test';
import { ORIGINS } from './sites.mjs';

// name: [address, what to do and report, when to start, browser options]
const TRIES = {
 'Links and layouts keep their state': ['/', async (p) => { await p.click('#layout-count'); await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); return p.textContent('#layout-count'); }],
 'Page titles (metadata)': ['/', async (p) => { await p.click('#to-b'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(200); return p.title(); }],
 'loading.js on a slow page': ['/', async (p) => { await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 900 }); await p.waitForSelector('h1:text("Slow")'); return 'shown'; }],
 'Streaming with Suspense, first load': ['/stream', async (p) => { await p.waitForSelector('#wait'); await p.waitForTimeout(500); await p.click('#early-count'); const early = await p.textContent('#early-count'); const still = await p.isVisible('#wait'); await p.waitForSelector('#late'); await p.waitForTimeout(400); await p.click('#late-count'); return `${early} ${still} ${await p.textContent('#late-count')}`; }, 'commit'],
 // Safari can hold back the first part until the rest is here (see the README).
 'Streaming with Suspense, after a link': ['/', async (p) => { await p.click('#to-stream'); if (p.context().browser().browserType().name() !== 'webkit') await p.waitForSelector('#wait', { timeout: 1200 }); await p.waitForSelector('#late'); await p.click('#late-count'); return p.textContent('#late-count'); }],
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
 'loading screen of a page already on its way': ['/', async (p) => { const seen = []; for (let i = 0; i < 6; i++) { await p.goto(new URL('/', p.url()).href); await p.waitForTimeout(500); await p.click('#to-slow'); await p.waitForTimeout(350); seen.push(await p.locator('#loading').count()); await p.waitForSelector('h1:text("Slow")'); } return seen.join(''); }],
 'Back and Forward from a loading screen': ['/', async (p) => { const o = []; await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); await p.click('#to-slow'); await p.waitForSelector('#loading'); await p.goBack(); await p.waitForTimeout(300); o.push(await p.textContent('h1')); await p.goForward(); await p.waitForSelector('h1:text("Slow")'); o.push(new URL(p.url()).pathname); await p.goBack(); await p.waitForTimeout(400); o.push(await p.textContent('h1'), new URL(p.url()).pathname); return o.join(' '); }],
 'reload, Back, Forward': ['/', async (p) => { const o = []; const at = async () => { await p.waitForTimeout(500); o.push(`${await p.textContent('h1')}${new URL(p.url()).pathname}`); }; await p.click('#to-a'); await at(); await p.click('#to-b'); await at(); await p.reload(); await at(); await p.goBack(); await at(); await p.goForward(); await at(); await p.goBack(); await at(); await p.goBack(); await at(); return o.join(' '); }],
 'a crash nothing catches': ['/crash', async (p) => { await p.click('#break'); await p.waitForSelector('text=load'); await p.waitForTimeout(400); return (await p.locator('body').innerText()).replace(/\s+/g, ' ') + ' ' + await p.locator('button').count(); }],
 'the page you leave a loading screen for': ['/', async (p) => { await p.click('#to-slow'); await p.waitForTimeout(150); await p.click('#to-a'); await p.waitForTimeout(1600); return `${await p.textContent('h1')} ${await p.locator('h1').count()} ${new URL(p.url()).pathname}`; }],
 // Safari can hold back the end of a page's data until more comes. This always does.
 'loading screen when the data is held back': ['/', async (p) => { await p.route(/\/slow\?/, async (r) => (r.request().headers()['next-router-prefetch'] || r.request().headers()['next-router-segment-prefetch'] ? r.continue() : r.fulfill({ response: await r.fetch() }))); await p.reload(); await p.waitForTimeout(300); await p.click('#layout-count'); await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 900 }); const at = new URL(p.url()).pathname; await p.waitForSelector('h1:text("Slow")'); return `${at} ${await p.locator('#loading').count()} ${await p.locator('h1').count()} ${await p.textContent('#layout-count')}`; }],
 'loading screen when the end of the data is held back': ['/', async (p) => { await p.addInitScript(() => { const real = window.fetch; window.fetch = async (...a) => { const r = await real(...a); if (!/\/slow\?/.test(r.url)) return r; const held = []; let size = 0; const body = r.body.pipeThrough(new TransformStream({ transform(x, c) { size += x.length; if (size > 5100) held.push(x); else c.enqueue(x); }, flush(c) { held.forEach((x) => c.enqueue(x)); } })); return Object.defineProperty(new Response(body, r), 'url', { value: r.url }); }; }); await p.reload(); await p.waitForTimeout(500); await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 600 }); await p.waitForSelector('h1:text("Slow")'); return `${await p.locator('#loading').count()} ${await p.locator('h1').count()} ${await p.title()}`; }],
 'slow page with no loading.js, under two layouts': ['/deep/one', async (p) => { await p.click('#layout-count'); await p.evaluate(() => { window.__seen = []; new MutationObserver(() => { const t = document.querySelector('h1')?.textContent ?? 'nothing'; if (window.__seen.at(-1) !== t) window.__seen.push(t); }).observe(document, { childList: true, subtree: true }); }); await p.click('#to-far'); await p.waitForTimeout(500); const during = await p.locator('h1').allTextContents(); await p.waitForSelector('h1:text("Far")'); return `${during} ${await p.evaluate(() => window.__seen.at(-1))} ${await p.textContent('#layout-count')} ${await p.locator('h1').count()} ${await p.evaluate(() => window.__seen.includes('nothing'))}`; }],
 'leaving while the next page\'s code loads': ['/', async (p) => { const own = await (await p.request.get(p.url())).text(); await p.route(/\/_next\/static\/chunks\/.*\.js/, async (r) => { if (!own.includes(new URL(r.request().url()).pathname)) await new Promise((q) => setTimeout(q, 1000)); await r.continue().catch(() => {}); }); await p.reload(); await p.waitForTimeout(300); await p.click('#to-search'); await p.waitForTimeout(200); await p.click('#to-b'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(1300); return `${await p.locator('h1').allTextContents()} ${new URL(p.url()).pathname}`; }],
 'pages the server draws are not drawn before a click': ['/a', async (p) => { const drawn = []; p.on('request', (r) => { const h = r.headers(); if (h.rsc && !h['next-router-prefetch']) drawn.push(new URL(r.url()).pathname); }); await p.goto(new URL('/libs', p.url()).href); await p.waitForTimeout(1000); await p.hover('#to-drawn'); await p.waitForTimeout(300); const o = [drawn.splice(0)]; await p.click('#to-drawn'); await p.waitForSelector('h1:text("Slow")'); return JSON.stringify([...o, drawn.filter((x) => x === '/slow')]); }],
 'a link to a page that redirects': ['/libs', async (p) => { await p.click('#layout-count'); await p.click('#to-moved'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(300); const o = [new URL(p.url()).pathname, await p.locator('h1').allTextContents(), await p.textContent('#layout-count')]; await p.goBack(); await p.waitForTimeout(500); return [...o, new URL(p.url()).pathname, await p.locator('h1').allTextContents()].join(' '); }],
 'React.Children': ['/libs', async (p) => { await p.waitForSelector('#kids:not(:empty)'); return p.textContent('#kids'); }],
 'a list drawn into a library\'s own document': ['/libs', async (p) => { for (let i = 0; i < 5; i++) { await p.click('#order'); await p.waitForTimeout(100); } return p.textContent('#orders'); }],
 'a context changes the page before effects run': ['/libs', async (p) => { const o = []; for (let i = 0; i < 3; i++) { o.push(await p.locator('#panel').evaluate((x) => `${x.getAttribute('hidden')} ${x.title} ${x.seen}`)); await p.click('#fold'); await p.waitForTimeout(100); } return o.join(' | '); }],
 'an element passed on by a server component': ['/libs', async (p) => { await p.waitForSelector('#late'); await p.waitForTimeout(300); const o = await p.locator('#handed').evaluate((x) => `${x.innerText} ${[...x.children].map((y) => y.outerHTML)}`); await p.click('#passed'); await p.waitForSelector('h1:text("A")'); return o; }],
};

// What Raptor doesn't do. A test here must fail, so it tells us when it starts to work.
const MISSING = ['View transitions'];

for (const [name, [address, act, waitUntil = 'load', options]] of Object.entries(TRIES)) {
  test(name, async ({ browser }) => {
    test.fail(MISSING.includes(name));
    const [react, raptor] = await Promise.all(ORIGINS.map(async (origin) => {
      const context = await browser.newContext(options);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(origin + address, { waitUntil });
      if (waitUntil === 'load') await page.waitForTimeout(500);
      const result = String(await act(page));
      await context.close();
      return { result, errors };
    }));
    expect(raptor.result, 'Raptor does what React does').toBe(react.result);
    expect(raptor.errors.length, `errors in Raptor: ${raptor.errors.join('; ')}`).toBeLessThanOrEqual(react.errors.length);
  });
}
