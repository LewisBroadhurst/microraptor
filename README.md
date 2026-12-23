<img src="assets/raptor.svg" alt="" width="120">

# Raptor

[![Tests](https://github.com/LewisBroadhurst/raptor/actions/workflows/test.yml/badge.svg)](https://github.com/LewisBroadhurst/raptor/actions/workflows/test.yml)

A smaller React and router for the browser half of a Next.js site. Your code doesn't change, and the server keeps the
real React.

> **Experimental.** It needs Next 16.5 or newer and replaces files inside Next. Don't put it on a site people rely
on.

## Results

JavaScript an average page downloads, gzipped, on production builds of four sites:

| Site | React and Next | Raptor | Less |
| --- | --- | --- | --- |
| [Next.js blog starter](https://github.com/vercel/next.js/tree/canary/examples/blog-starter) | 146 KB | 47 KB | 68% |
| [StratDeck](https://www.stratdeck.uk), my own site, 138 pages | 191 KB | 93 KB | 51% |
| [shadcn admin dashboard](https://github.com/arhamkhnz/next-shadcn-admin-dashboard), 38 pages | 358 KB | 255 KB | 29% |
| [Magic UI portfolio](https://github.com/magicuidesign/portfolio), 9 pages | 360 KB | 263 KB | 27% |

Raptor saves about 100 KB a page, so the lighter the site, the bigger the share. The three open-source sites were
moved to Next 16.5.2 first.

How soon a tap works, averaged over six StratDeck pages, five runs each, over HTTP/2:

| Connection | React and Next | Raptor | Sooner |
| --- | --- | --- | --- |
| Slow 4G (1.6 Mbps, 150 ms) | 2,038 ms | 1,473 ms | 28% |
| 4G (9 Mbps, 85 ms) | 754 ms | 583 ms | 23% |
| Broadband (50 Mbps, 20 ms) | 182 ms | 150 ms | 18% |
| 4G, repeat visit | 283 ms | 270 ms | 5% |

Pages don't *appear* any sooner, because the server already draws them. All of this was measured on one Mac with the
processor and network slowed down, not on real phones. The load times were measured on
an earlier version that was about 6 KB bigger. StratDeck's live site still runs React.

## Try it

In a site on Next 16.5 or newer that uses the App Router:

```bash
npx @big-shared/raptor
```

Then build as usual. To go back:

```bash
npx @big-shared/raptor --restore
```

Installing packages can undo it, so run it again afterwards.

It's tested on every release from 16.5.0 to 16.5.3. On a newer one it tells you if Next has changed the files it
replaces, so check your site before you put it live.

## What it does

- **The library** is a fork of [Preact](https://github.com/preactjs/preact) that reads React Server Components and
  attaches to a page in parts: what's on screen first, the rest when the browser is idle, and whatever you touch at
  once. It's 15.3 KB gzipped, where the `react-dom` file it replaces is 73.3 KB.
- **The router** is new. Next's fetches a page in segments and predicts routes. This one fetches the page whole, from
  the file Next already built, and keeps the layouts two pages share.
- **The rest of Next** that every page loads is about 70 small files. Raptor packs what it needs of them into one,
  and leaves the crash screen and the code for sending server actions until they're needed.

## What works

Links, layouts, templates, dynamic and parallel routes, intercepted routes, streaming, `loading.js`, `error.js`,
`not-found.js`, redirects, `proxy.js`, search params, metadata, server actions, form actions, `useActionState`,
`useFormStatus`, `useOptimistic`, `<Activity>`, and `next/link`, `form`, `image`, `script` and `dynamic`. `next dev`
runs the real React.

## What doesn't work

- Cache Components. Raptor won't install on a site that turns them on.
- `<ViewTransition>`: the content changes without the animation.
- Effects inside a hidden `<Activity>` keep running. React stops them.
- A server action that redirects loads the new page in full.
- In Safari's engine, a page with `<Suspense>` but no `loading.js` can sometimes take about a second longer to appear.
- On one dashboard page, a chart is drawn about 16 pixels shorter than with React.
- Chart styles made from `useId()` can break if the id's underscores are stripped out.
- Untested: Firefox, real phones and the Pages Router.

## How it's checked

[Playwright](https://playwright.dev) runs 53 checks of Next's features on the same site with React and with Raptor,
in Chromium and WebKit, and expects the same result. All but the view transition animation match. It also checks that
`--restore` puts Next back, that `next dev` works, and that a page stays under a size limit. This runs on every change,
for each Next 16.5 release, and each week on the newest Next and the preview of the next one.

`test/compare.mjs` opens a site's pages in both versions, presses the controls, follows links, goes back, and lists
every difference. Trying it on other people's sites found two bugs that StratDeck never hit: a crash with Recharts,
which freezes the elements it stores, and charts losing their colours. Both are fixed. StratDeck's 34 end-to-end tests
pass too, apart from one that sometimes fails with React as well.

In Safari on an iPhone 18 Pro simulator, 29 of the same features gave the same result with React and with Raptor. That
was a one-off, by hand.

Those three open-source sites are also built and compared in CI, each week and whenever Raptor's code changes.

```bash
npm install
npx playwright install chromium webkit
npm test                                     # everything on the test site
NEXT_VERSION=16.5.0 npm test                 # on another version of Next
node test/outside.mjs blog                   # or portfolio, dashboard
node test/compare.mjs <folder> <name> 4600   # compares <folder>/<name>-react with <folder>/<name>-raptor
```

## How it was made

Built over Christmas 2026 by [Lewis Broadhurst](https://github.com/LewisBroadhurst) with Claude Code. I chose the goal,
the trade-offs and when it wasn't good enough. Claude wrote most of the code.

## Licence

MIT. The library is based on Preact, copyright Jason Miller, also MIT: see `LICENSE-preact`. Raptor isn't
affiliated with Meta, Vercel or the Preact team.