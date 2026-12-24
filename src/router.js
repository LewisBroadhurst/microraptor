'use client';
'use strict';
// A small browser router for Next's App Router, in place of Next's own.
// Next splits every page into segments, prefetches them one by one and guesses
// at routes it hasn't seen. This asks for a built page whole, in one file, and for
// one the server draws only when it's opened. Layouts shared with the page on screen keep their state.
//
// bin/raptor.mjs packs it with the parts of Next it uses, as next/dist/client/raptor.js.
// The imports are from next/dist/esm/client. What other files take from Next's
// router (links, navigator, layout-router, sequential-call-server) is exported here.
// Another root layout is loaded as a new document, as in Next.
// Not here yet: Cache Components.
import React from 'react';
import { jsx, jsxs } from 'react/jsx-runtime';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { createFromReadableStream, createTemporaryReferenceSet, loadReply } from 'react-server-dom-webpack/client';
import * as Contexts from '../shared/lib/app-router-context.shared-runtime';
import * as Hooks from '../shared/lib/hooks-client-context.shared-runtime';
import { ErrorBoundary } from './components/error-boundary';
import { HTTPAccessFallbackBoundary } from './components/http-access-fallback/error-boundary';
import { isRedirectError } from './components/redirect-error';
import { getRedirectTypeFromError, getURLFromRedirectError } from './components/redirect';
import { AppRouterAnnouncer } from './components/app-router-announcer';
import { getParamValueFromCacheKey } from './route-params';
import { onRecoverableError } from './react-client-callbacks/on-recoverable-error';
import { onCaughtError, onUncaughtError } from './react-client-callbacks/error-boundary-callbacks';
import { addBasePath } from './add-base-path';
import { removeBasePath } from './remove-base-path';
import { setCacheBustingSearchParam } from './components/router-reducer/set-cache-busting-search-param';

const { Fragment, Suspense, startTransition, use, useContext, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState } = React;
const { LayoutRouterContext, TemplateContext } = Contexts;
export const IDLE_LINK_STATUS = { pending: false };
export const PENDING_LINK_STATUS = { pending: true };
const NO_SCROLL = 1;
const HAS_LOADING = 4; // Next's PrefetchHint for a segment with a loading.js
const PATIENCE = 100; // ms a page may take before its loading.js is asked for by itself
const WHOLE = ['full', 'prefetch', 'navigation']; // kinds of prefetch that ask for all of a page
const never = new Promise(() => {});

// ---- Pages -----------------------------------------------------------------

// `page` is what the reader has asked for: on screen, or about to be.
let page;
let show;
let turn = 0;
let waiting = false;
let build;
let instrumentation = [];
let ids = 0;
const started = Date.now().toString(36);
const visited = new Map(); // history entry -> page, so Back needs no request
const fetched = new Map(); // address -> { answer, until }

const isPage = (segment) => typeof segment === 'string' && segment.startsWith('__PAGE__');
const keyOf = (segment) => (typeof segment === 'string' ? (isPage(segment) ? '__PAGE__' : segment) : segment.slice(0, 3).join('|'));

/** Next's wire format for a segment and what is under it, as we use it. */
function read(wire, search) {
  const segment = typeof wire.s === 'string' ? wire.s : [wire.s.n, wire.s.k ?? '', wire.s.t, wire.s.s];
  const slots = {};
  for (const [name, child] of wire.c ?? []) slots[name] = read(child, search);
  return Object.assign(node(segment, wire.d, slots, search), { hints: wire.h });
}

function node(segment, data, slots, search) {
  // `tree` is the shape Next's own hooks read, such as useSelectedLayoutSegment.
  const tree = [segment, Object.fromEntries(Object.entries(slots).map(([name, slot]) => [name, slot.tree]))];
  if (isPage(segment)) tree[5] = search;
  return { segment, data, slots, tree };
}

/** The new page, with the layouts it shares with the old one left as they are. */
function merge(old, next, search) {
  if (!old?.data || keyOf(old.segment) !== keyOf(next.segment) || isPage(next.segment)) {
    next.isNew = true;
    return next;
  }
  const slots = {};
  let changed = false;
  for (const name in next.slots) {
    const [was, now] = [old.slots[name], next.slots[name]];
    slots[name] = was && now.segment === '__DEFAULT__' ? was : merge(was, now, search);
    if (!was || keyOf(was.segment) !== keyOf(slots[name].segment)) changed = true;
  }
  const merged = node(old.segment, old.data, slots, search);
  merged.isChanged = changed;
  return merged;
}

/**
 * Lets the page show before what is under a new `loading.js` is here.
 * React waits for all of a plain object, and not for one with a prototype.
 */
function showLoading(node, isNew) {
  isNew ||= node.isNew;
  if (node.data.r?.props?.loading && (isNew || node.isChanged)) {
    node.slots = Object.assign(Object.create({}), node.slots);
  } else for (const name in node.slots) showLoading(node.slots[name], isNew);
}

/**
 * Whether Next's answer to a prefetch can be shown: it has a new `loading.js`, and
 * everything whose data it leaves out is under one. Anything else would wait with
 * nothing to show, so every part is looked at, also under layouts that stay.
 */
function isShell(tree) {
  let found = false;
  const canShow = (node, isNew) => {
    if (!node.data) return false;
    isNew ||= node.isNew;
    const slots = Object.values(node.slots);
    if (node.data.r?.props?.loading && (isNew || node.isChanged)) {
      found = true;
      // A layout that stays may have a closer loading.js under it, which this answer leaves out.
      return isNew || !slots.some(hasLoading);
    }
    return slots.every((slot) => canShow(slot, isNew));
  };
  return canShow(tree) && found;
}
const hasLoading = ({ hints, slots }) => (hints & HAS_LOADING) !== 0 || Object.values(slots).some(hasLoading);

const remember = (map, key, value, most) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > most) map.delete(map.keys().next().value);
};

const decode = (body, temporaryReferences) => createFromReadableStream(body, { callServer, temporaryReferences });

/** Runs a server action. If it changed what pages show, or sent the reader elsewhere, that follows. */
export async function callServer(id, args) {
  const { encodeReply } = await loadReply();
  const references = createTemporaryReferenceSet();
  const response = await fetch(location.pathname + location.search, {
    method: 'POST',
    headers: { accept: 'text/x-component', 'next-action': id },
    body: await encodeReply(args, { temporaryReferences: references }),
  });
  const to = response.headers.get('x-action-redirect')?.split(';')[0];
  if (to) {
    location.assign(new URL(addBasePath(to), location.href));
    return never;
  }
  const isData = response.headers.get('content-type')?.startsWith('text/x-component');
  if (!isData) throw new Error(response.status >= 400 ? await response.text() : 'Unexpected answer from the server.');
  const { a: result } = await decode(response.body, references);
  const changed = response.headers.get('x-action-revalidated');
  if (changed && changed !== '0') {
    await refresh();
  }
  return result;
}

/** A page's data, or null when only the browser itself can open the address. */
async function request(url, priority, from, isPrefetch) {
  const to = new URL(url);
  to.hash = '';
  const headers = { rsc: '1' };
  if (isPrefetch) headers['next-router-prefetch'] = '1';
  if (from) headers['next-url'] = from;
  if (from || isPrefetch) {
    await setCacheBustingSearchParam(to, headers);
  } else to.search += `${to.search ? '&' : '?'}_rsc`;
  const response = await fetch(to, { headers, credentials: 'same-origin', priority });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/x-component')) return null;
  const root = await decode(response.body);
  if (root.b !== build || root.n !== undefined || !root.t) return null;
  let href;
  if (response.redirected) {
    const at = new URL(response.url);
    at.searchParams.delete('_rsc');
    href = at.pathname + at.search;
  }
  return { root, href, fixed: response.headers.has('x-nextjs-prerender') };
}

/** `from` is the page on screen, for a route that shows over it, such as a photo in a dialog. */
function load(url, priority, from) {
  const plain = loadAs(url.pathname + url.search, url, priority);
  return from ? plain.then((answer) => (answer?.root.i ? loadAs(`${url.pathname + url.search} ${from}`, url, priority, from) : answer)) : plain;
}

function loadAs(at, url, priority, from) {
  const hit = getFetched(at);
  if (hit) return hit.answer;
  const early = getFetched(`${at}#`);
  if (early?.fixed) return early.answer;
  const whole = request(url, priority, from);
  // Still on its way, what was fetched ahead may be the whole page, and here first.
  return keep(at, early ? Promise.race([whole, early.answer.then((answer) => (answer?.fixed ? answer : whole))]) : whole, 30_000);
}

/**
 * What Next gives ahead of a click: all of a page that is built already, and of one the
 * server has to draw only what shows while it does. Kept apart, under an address with a #.
 */
function loadAhead(url, from) {
  const at = url.pathname + url.search;
  const as = (key, over) => (getFetched(key) ?? getFetched(`${key}#`))?.answer ?? keep(`${key}#`, request(url, 'low', over, true), 300_000);
  const plain = as(at);
  if (from) plain.then((answer) => answer?.root.i && as(`${at} ${from}`, from));
}

const getFetched = (at) => {
  const hit = fetched.get(at);
  return hit?.until > Date.now() ? hit : null;
};

function keep(at, coming, time) {
  const entry = { answer: coming.catch(() => null), asked: Date.now(), until: Date.now() + time };
  remember(fetched, at, entry, 100);
  entry.answer.then((answer) => {
    if (answer) answer.at ??= at;
    if (answer?.fixed) Object.assign(entry, { fixed: true, until: Date.now() + 300_000 });
    else if (!answer && fetched.get(at) === entry) fetched.delete(at);
  });
  return entry.answer;
}

let pendingLink = null;
function markLink(link) {
  pendingLink?.setOptimisticLinkStatus?.(IDLE_LINK_STATUS);
  link?.setOptimisticLinkStatus?.(PENDING_LINK_STATUS);
  pendingLink = link;
}

/** Whether a page shows over the one it was opened from: its folder starts (.) or (..). */
const isOver = ({ segment, slots }) => /"\(\.{1,3}\)/.test(JSON.stringify([segment])) || Object.values(slots).some(isOver);
const under = () => page.under ?? removeBasePath(location.pathname);

const hrefOf = (url) => url.pathname + url.search + url.hash;

/** Loads an address and shows it once it and its code are here. */
function open(url, { write, scroll = false, link = null, fresh = false, from, id = page.id }) {
  const mine = ++turn;
  const before = page;
  let full;
  waiting = true;
  const turnTo = (tree, { root, href }, more) => {
    page = {
      tree,
      head: root.t.h,
      id: write === 'push' ? `${started}-${++ids}` : id,
      href: href ? href + url.hash : hrefOf(url),
      write, scroll, under: null, ...more,
    };
    return page;
  };
  const loading = load(url, undefined, from);
  const next = loading.then((answer) => {
    if (mine !== turn) return never;
    waiting = false;
    if (!answer) {
      if (write === 'push') location.assign(url); else location.replace(url);
      return never;
    }
    const { root, fixed } = answer;
    if (!fixed) fetched.delete(answer.at);
    let tree = read(root.t.t, root.q);
    const over = from && isOver(tree);
    if (!fresh || over) {
      tree = merge(page.tree, tree, root.q);
      if (!fixed && !fresh) showLoading(tree);
    }
    return (full = turnTo(tree, answer, over ? { scroll: false, under: from } : null));
  });
  startTransition(() => {
    markLink(link);
    show(next);
  });
  if (!fresh) showLoadingScreen();
  return loading;

  // A slow page streams its loading.js first, but Safari can hold back the end of what
  // has come so far. So a page that is late has its loading.js fetched as well.
  async function showLoadingScreen() {
    const at = url.pathname + url.search;
    const hit = fetched.get(at);
    if (!hit) return; // All of it was fetched ahead.
    const { answer: coming, asked } = hit;
    await new Promise((done) => setTimeout(done, asked + PATIENCE - Date.now()));
    const isLate = () => mine === turn && !full?.isShown;
    if (!isLate() || (full && (await coming)?.fixed)) return;
    const answer = await (getFetched(`${at}#`)?.answer ?? request(url, undefined, null, true).catch(() => null));
    if (!isLate() || !answer || answer.fixed || answer.root.i) return;
    const tree = merge(before.tree, read(answer.root.t.t, answer.root.q), answer.root.q);
    if (!isShell(tree)) return;
    if (full) id = full.id;
    const isShown = new Promise((onShow) => turnTo(tree, answer, { isShell: true, onShow, ...(full && { id }) }));
    const shell = page;
    // The page itself now takes this one's place.
    write = 'replace';
    id = shell.id;
    scroll &&= url.hash !== '';
    startTransition(() => show(shell));
    await Promise.all([isShown, next]);
    if (mine !== turn) return;
    page = Object.assign(full, { id, write, scroll });
    startTransition(() => show(full));
  }
}

export function navigate(href, type = 'push', scrolling = 0, link = null, transitionTypes, intent) {
  if (/^[\s\u0000-\u001f]*j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/i.test(href)) {
    throw new Error('Next.js has blocked a javascript: URL as a security precaution.');
  }
  const url = new URL(addBasePath(href), location.href);
  announce(href, type);
  if (url.origin !== location.origin) {
    if (type === 'push') location.assign(url); else location.replace(url);
    return;
  }
  const scroll = scrolling !== NO_SCROLL;
  if (url.hash && url.pathname === location.pathname && url.search === location.search) {
    turn++;
    waiting = false;
    page = { ...page, href: hrefOf(url), write: type, scroll, id: type === 'push' ? `${started}-${++ids}` : page.id };
    startTransition(() => { markLink(link); show(page); });
    return;
  }
  open(url, { write: type, scroll, link, from: under() });
}

function announce(url, type) {
  for (const hooks of instrumentation) {
    try { hooks?.onRouterTransitionStart?.(url, type, null); } catch (error) { console.error(error); }
  }
}

export const refresh = () => {
  fetched.clear();
  return open(new URL(location.href), { write: 'replace', fresh: true, from: page.under });
};

const prefetch = (href, options) => {
  const url = new URL(addBasePath(href), location.href);
  if (url.origin !== location.origin || navigator.connection?.saveData) return;
  if (WHOLE.includes(options?.kind)) load(url, 'low', under());
  else loadAhead(url, under());
};

export const router = {
  back: () => history.back(),
  forward: () => history.forward(),
  push: (href, options) => navigate(href, 'push', options?.scroll === false ? NO_SCROLL : 0),
  replace: (href, options) => navigate(href, 'replace', options?.scroll === false ? NO_SCROLL : 0),
  prefetch, refresh: () => void refresh(), hmrRefresh: refresh, bfcacheId: '0',
};

// ---- History ---------------------------------------------------------------

function travel(state) {
  if (!state) return;
  if (!state.__NA) return location.reload();
  announce(location.href, 'traverse');
  const kept = visited.get(state.__raptor);
  if (!kept || kept.isShell) return open(new URL(location.href), { write: 'replace', id: state.__raptor ?? `${started}-${++ids}` });
  turn++;
  waiting = false;
  page = { ...kept, href: hrefOf(location), write: null, scroll: false };
  // At once, so the page is tall enough when the browser puts the scroll back.
  flushSync(() => show(page));
}

function watchHistory() {
  for (const name of ['pushState', 'replaceState']) {
    const real = history[name].bind(history);
    history[name] = (data, unused, url) => {
      if (data?.__NA || data?._N) return real(data, unused, url);
      const { __NA = true, __raptor = page.id } = history.state ?? {};
      real({ ...data, __NA, __raptor }, unused, url);
      if (!url || waiting) return;
      page = { ...page, href: hrefOf(location), write: null, scroll: false };
      startTransition(() => show(page));
    };
  }
  addEventListener('popstate', (event) => travel(event.state));
  addEventListener('pageshow', (event) => event.persisted && show(page));
  const redirected = (event) => {
    const error = event.reason ?? event.error;
    if (!isRedirectError(error)) return;
    event.preventDefault();
    router.replace(getURLFromRedirectError(error));
  };
  addEventListener('error', redirected);
  addEventListener('unhandledrejection', redirected);
  // The reader pressed Back while this page was still loading.
  const { activation, currentEntry } = window.navigation ?? {};
  if (activation?.entry && currentEntry && activation.entry.key !== currentEntry.key && history.state?.__NA) travel(history.state);
}

/** Writes the address as the page appears, before its layout effects read it. */
function Address({ page }) {
  useInsertionEffect(() => {
    remember(visited, page.id, page, 30);
    page.isShown = true;
    page.onShow?.();
    if (!page.write) return;
    const state = { ...(page.write === 'first' ? history.state : null), __NA: true, __raptor: page.id };
    const push = page.write === 'push' && hrefOf(location) !== page.href;
    page.write = null;
    history[push ? 'pushState' : 'replaceState'](state, '', page.href);
  }, [page]);
  return null;
}

// ---- Rendering -------------------------------------------------------------

function paramsOf(node, params = {}) {
  if (Array.isArray(node.segment)) {
    const value = getParamValueFromCacheKey(node.segment[1], node.segment[2]);
    if (value !== null) params[node.segment[0]] = value;
  }
  for (const name in node.slots) paramsOf(node.slots[name], params);
  return params;
}

function Router({ first, globalError }) {
  const [state, setState] = useState(first);
  show = setState;
  const page = typeof state.then === 'function' ? use(state) : state;
  const { tree, head, href } = page;
  const [pathname, search] = useMemo(() => {
    const url = new URL(href, location.href);
    return [removeBasePath(url.pathname), url.searchParams];
  }, [href]);
  const params = useMemo(() => paramsOf(tree), [tree]);
  const layout = useMemo(() => ({
    parentRenderTree: tree, parentTree: tree.tree, parentSegmentPath: null, parentParams: {}, parentLoadingData: null,
    url: href, isActive: true, page,
  }), [tree, page]);
  React.useEffect(watchHistory, []);
  const provide = (context, value, children) => jsx(context.Provider, { value, children });
  const content = jsxs(RedirectBoundary, {
    page, children: [jsx(Fragment, { children: head.r }, page.head.key ??= `h${++ids}`), tree.data.r, jsx(AppRouterAnnouncer, { tree })],
  });
  return jsxs(Fragment, {
    children: [
      jsx(Address, { page }),
      provide(Hooks.PathParamsContext, params, provide(Hooks.PathnameContext, pathname, provide(Hooks.SearchParamsContext, search,
        provide(Contexts.AppRouterContext, router, provide(LayoutRouterContext, layout,
          jsx(ErrorBoundary, { errorComponent: globalError[0], errorStyles: globalError[1], children: content })))))),
    ],
  });
}

/** Draws nothing from a redirect until another page is here: drawn again before that, it would only redirect again. */
class RedirectBoundary extends React.Component {
  state = { to: null, page: null };
  static getDerivedStateFromError(error) {
    if (!isRedirectError(error)) throw error;
    return { to: 'handled' in error ? null : { href: getURLFromRedirectError(error), type: getRedirectTypeFromError(error) } };
  }
  static getDerivedStateFromProps = ({ page }, state) => (page === state.page ? null : { page, to: null });
  render() { return this.state.to ? jsx(Redirect, this.state.to) : this.props.children; }
}
function Redirect({ href, type }) {
  React.useEffect(() => startTransition(() => router[type === 'push' ? 'push' : 'replace'](href)), [href, type]);
  return null;
}

/** Next's rule: go to the top unless the new part's top is already in view. */
function Scroll({ node, page, children }) {
  const part = useRef(null);
  useLayoutEffect(() => {
    if (!page.scroll || !(node.isNew || page.href.includes('#'))) return;
    const hash = page.href.split('#')[1];
    page.scroll = false;
    if (hash && hash !== 'top') {
      const id = decodeURIComponent(hash);
      (document.getElementById(id) ?? document.getElementsByName(id)[0])?.scrollIntoView();
      return;
    }
    const root = document.documentElement;
    const top = Math.min(...[...(part.current?.getClientRects?.() ?? [])].map((r) => r.top));
    const from = Number.parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
    if (!hash && top >= from && top <= root.clientHeight) return;
    root.scrollTo({ top: 0, behavior: 'instant' });
  });
  return jsx(Fragment, { ref: part, children });
}

function Segment({ node, params, page, path }) {
  const value = useMemo(() => ({
    parentRenderTree: node, parentTree: node.tree, parentSegmentPath: path, parentParams: params, parentLoadingData: null,
    url: page.href, isActive: true, page,
  }), [node, page]);
  if (!node.data) use(never); // Under a loading.js that came by itself.
  let content = node.data.r;
  if (typeof content?.then === 'function') content = use(content);
  if (content === null) use(never);
  return jsx(LayoutRouterContext.Provider, { value, children: content });
}

export function LayoutRouter({ parallelRouterKey: name, error, errorStyles, errorScripts, templateStyles, templateScripts, template, notFound, forbidden, unauthorized }) {
  const { parentRenderTree, parentTree, parentSegmentPath, parentParams, parentLoadingData: loading, page } = useContext(LayoutRouterContext);
  const node = parentRenderTree.slots[name];
  if (!node) use(never);
  let params = parentParams;
  if (Array.isArray(node.segment)) {
    const value = getParamValueFromCacheKey(node.segment[1], node.segment[2]);
    if (value !== null) params = { ...params, [node.segment[0]]: value };
  }
  const path = parentSegmentPath === null ? [name] : [...parentSegmentPath, parentTree[0], name];
  let content = jsx(HTTPAccessFallbackBoundary, {
    notFound, forbidden, unauthorized,
    children: jsx(RedirectBoundary, { page, children: jsx(Segment, { node, params, page, path }) }),
  });
  // The key: what waits under a loading.js that came by itself never continues. The page replaces it.
  if (loading) content = jsx(Suspense, { fallback: jsxs(Fragment, { children: [loading[1], loading[2], loading[0]] }), children: content }, node.data ? 'page' : 'wait');
  return jsxs(TemplateContext.Provider, {
    value: jsx(Scroll, { node, page, children: jsx(ErrorBoundary, { errorComponent: error, errorStyles, errorScripts, children: content }) }),
    children: [templateStyles, templateScripts, template],
  }, keyOf(node.segment));
}

export function LoadingBoundaryProvider({ loading, children }) {
  const parent = useContext(LayoutRouterContext);
  return parent === null ? children : jsx(LayoutRouterContext.Provider, { value: { ...parent, parentLoadingData: loading }, children });
}

// ---- Links -----------------------------------------------------------------

const links = new WeakMap();
const inView = typeof IntersectionObserver === 'function' && new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) if (isIntersecting) prefetch(...links.get(target));
}, { rootMargin: '200px' });

export function mountLinkInstance(element, href, _router, stage, enabled, setOptimisticLinkStatus) {
  if (enabled) {
    links.set(element, [href, { kind: stage > 0 ? 'full' : 'auto' }]);
    if (inView) inView.observe(element);
  }
  return { setOptimisticLinkStatus };
}
export const mountFormInstance = (element, href) => mountLinkInstance(element, href, null, 0, true, null);
export function unmountPrefetchableInstance(element) {
  links.delete(element);
  if (inView) inView.unobserve(element);
}
export function unmountLinkForCurrentNavigation(link) { if (pendingLink === link) pendingLink = null; }
export const setLinkForCurrentNavigation = (link) => startTransition(() => markLink(link));
export const onNavigationIntent = (element) => links.has(element) && prefetch(...links.get(element));
export function onLinkVisibilityChanged() {}
export function pingVisibleLinks() {}

// ---- Start -----------------------------------------------------------------

/** The page's data, written into its HTML as it streams. */
function inlineData() {
  const encoder = new TextEncoder();
  let feed;
  const stream = new ReadableStream({ start(controller) { feed = controller; } });
  const take = ([kind, text]) => {
    if (kind === 1) feed.enqueue(encoder.encode(text));
    else if (kind === 3) feed.enqueue(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
  };
  const queue = (self.__next_f ||= []);
  queue.forEach(take);
  queue.length = 0;
  queue.push = take;
  const end = () => feed.close();
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', end); else setTimeout(end);
  return decode(stream);
}

export async function hydrate(modules) {
  instrumentation = modules ?? [];
  const root = await inlineData();
  build = root.b;
  if (window.next) window.next.router = router;
  page = {
    tree: read(root.t.t, root.q), head: root.t.h, id: `${started}-0`, href: hrefOf(location), write: 'first', scroll: false,
  };
  const app = jsx(Router, { first: page, globalError: root.G });
  const options = { onRecoverableError, onCaughtError, onUncaughtError };
  if (document.documentElement.id === '__next_error__') createRoot(document, options).render(app);
  else startTransition(() => { hydrateRoot(document, app, options); });
}

export const { push, replace } = router;
export default LayoutRouter;
