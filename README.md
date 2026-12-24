<img src="assets/raptor.svg" alt="" width="120">

# Raptor

[![Tests](https://github.com/LewisBroadhurst/raptor/actions/workflows/test.yml/badge.svg)](https://github.com/LewisBroadhurst/raptor/actions/workflows/test.yml)

Raptor replaces the React and the router that a Next.js site sends to the browser with much smaller ones. Your code
doesn't change, and the server keeps the real React.

> **Experimental.** It needs Next 16.5 or newer and replaces files inside Next. Don't put it on a site people rely
on.

## Install

**Don't uninstall React or Next.** Keep both in your `package.json` and run one command in your site's folder:

```bash
npx @big-shared/raptor
```

Then build as usual. Your visitors download Raptor instead of React, never both.

| | Now | With Raptor |
| --- | --- | --- |
| React in the browser (`react`, `react-dom`) | React | **Raptor** |
| Next's router in the browser | Next | **Raptor** |
| React on the server | React | React |
| `next dev` | React and Next | React and Next |
| Your code | | No change |

It works by changing files in `node_modules/next`, so installing packages can undo it. To have it on every build, put it
in your build script:

```json
"build": "npx @big-shared/raptor && next build"
```

To go back to React, take it out of the script, run this and build again:

```bash
npx @big-shared/raptor --restore
```

It needs the App Router. It's tested on every release from 16.5.0 to 16.5.3, and on a newer one it tells you if Next has
changed the files it replaces, so check your site before you put it live.

## Results

JavaScript an average page downloads, gzipped, on production builds of six sites:

| Site | React and Next | Raptor | Less |
| --- | --- | --- | --- |
| [Next.js blog starter](https://github.com/vercel/next.js/tree/canary/examples/blog-starter) | 146 KB | 47 KB | 68% |
| [StratDeck](https://www.stratdeck.uk), my own site, 138 pages | 191 KB | 94 KB | 51% |
| [shadcn admin dashboard](https://github.com/arhamkhnz/next-shadcn-admin-dashboard), 38 pages | 358 KB | 255 KB | 29% |
| [Magic UI portfolio](https://github.com/magicuidesign/portfolio), 9 pages | 360 KB | 263 KB | 27% |
| [NextAdmin](https://github.com/NextAdminHQ/nextjs-admin-dashboard), 19 pages | 472 KB | 371 KB | 21% |
| [TailAdmin](https://github.com/TailAdmin/free-nextjs-admin-dashboard), 17 pages | 378 KB | 392 KB | 4% more |

Raptor takes about 100 KB off a page, so the lighter the site, the bigger the share. TailAdmin's pages are lighter too,
but Raptor also fetches the pages they link to, one with a large calendar, and Next doesn't. The open-source sites were
moved to Next 16.5 first, and their figures include code fetched ahead for other pages. StratDeck's is each page's own
code: with what's fetched ahead it's 227 KB to 129 KB, 43% less.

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

## What it does

- **The library** is a fork of [Preact](https://github.com/preactjs/preact) that reads React Server Components and
  attaches to a page in parts: what's on screen first, the rest when the browser is idle, and whatever you touch at
  once. It's 16.0 KB gzipped, where the `react-dom` file it replaces is 73.3 KB.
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
- A page linked from the one on screen is fetched whole in advance, even if the server has to draw it on request. Next
  fetches less of those, so a site with many of them sees more server work and downloads.
- A server action that redirects loads the new page in full.
- In Safari's engine, a page with `<Suspense>` but no `loading.js` can sometimes take about a second longer to appear.
- On one dashboard page, a chart is drawn about 16 pixels shorter than with React.
- Chart styles made from `useId()` can break if the id's underscores are stripped out.
- Untested: Firefox, real phones and the Pages Router.

## How it's checked

[Playwright](https://playwright.dev) runs 58 checks of Next's features on the same site with React and with Raptor,
in Chromium and WebKit, and expects the same result. All but the view transition animation match. It also checks that
`--restore` puts Next back, that `next dev` works, and that a page stays under a size limit. This runs on every change,
for each Next 16.5 release, and each week on the newest Next and the preview of the next one.

`test/compare.mjs` opens a site's pages in both versions, presses the controls, follows links, goes back, and lists
every difference. Five open-source sites go through it in CI, each week and whenever Raptor's code changes:

| Site | What it adds |
| --- | --- |
| [Next.js blog starter](https://github.com/vercel/next.js/tree/canary/examples/blog-starter) | The smallest real site |
| [Magic UI portfolio](https://github.com/magicuidesign/portfolio) | Motion |
| [shadcn admin dashboard](https://github.com/arhamkhnz/next-shadcn-admin-dashboard) | Radix, Recharts |
| [TailAdmin](https://github.com/TailAdmin/free-nextjs-admin-dashboard) | Base UI, ApexCharts, FullCalendar, next-intl |
| [NextAdmin](https://github.com/NextAdminHQ/nextjs-admin-dashboard) | React Aria, Leaflet |

They have found five bugs that StratDeck never hit, all fixed: crashes with Recharts and React Aria, charts losing their
colours, closed menus showing their links, and a button showing `[object Object]`. StratDeck's 34 end-to-end tests pass
too, apart from one that sometimes fails with React as well.

In Safari on an iPhone 18 Pro simulator, 29 of the same features gave the same result with React and with Raptor. That
was a one-off, by hand.

```bash
npm install
npx playwright install chromium webkit
npm test                                     # everything on the test site
NEXT_VERSION=16.5.0 npm test                 # on another version of Next
node test/outside.mjs blog                   # or portfolio, dashboard, tailadmin, nextadmin
node test/compare.mjs <folder> <name> 4600   # compares <folder>/<name>-react with <folder>/<name>-raptor
```

## How it was made

Built over Christmas 2026 by [Lewis Broadhurst](https://github.com/LewisBroadhurst) with Claude Code. I chose the goal,
the trade-offs and when it wasn't good enough. Claude wrote most of the code.

## Licence

MIT. The library is based on Preact, copyright Jason Miller, also MIT: see `LICENSE-preact`. Raptor isn't
affiliated with Meta, Vercel or the Preact team.