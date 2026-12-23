// The browser's `react`, `react/jsx-runtime`, `react-dom` and
// `react-dom/client`, in one file because they share state.
import {
	cloneElement as coreClone,
	Component,
	createContext,
	createElement,
	createRef,
	Fragment,
	hydrate,
	options,
	render
} from 'preact';
import * as hooks from 'preact/hooks';
import { createVNode } from './core/create-element';
import {
	builtins,
	ELEMENT,
	ensure,
	settle,
	toVNode
} from './core/react-nodes';
import { VNODE_MARKER } from './core/constants';
import { finish, hurry } from './core/slice';
import { Children } from './compat/Children';
import { forwardRef } from './compat/forwardRef';
import { memo } from './compat/memo';
import { createPortal } from './compat/portals';
import { PureComponent } from './compat/PureComponent';
import { use, useSyncExternalStore } from './compat/render';
import { lazy, Suspense } from './compat/suspense';

const {
	transition,
	useCallback,
	useContext,
	useDebugValue,
	useEffect,
	useId,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
	useState
} = hooks;

const version = '19.3.0';
const isValidElement = x => !!x && x.$$typeof === ELEMENT;

function cloneElement(el, ...rest) {
	return coreClone(el.constructor === VNODE_MARKER ? el : toVNode(el), ...rest);
}

function jsx(type, props, key) {
	if ('ref' in props && typeof type != 'function') {
		const { ref, ...rest } = props;
		return createVNode(type, rest, key, ref);
	}
	return createVNode(type, props, key);
}

function startTransition(fn) {
	const previous = transition.current;
	const t = (transition.current = { n: 1, done: [] });
	const finish = () => {
		if (!--t.n) t.done.splice(0).forEach(f => f());
	};
	let result;
	try {
		result = fn();
	} finally {
		transition.current = previous;
		if (result && result.then) result.then(finish, finish);
		else finish();
	}
	return t;
}

const whenDone = (t, f) => (t.n ? t.done.push(f) : f());

function useTransition() {
	const [pending, setPending] = useState(false);
	const start = useCallback(fn => {
		setPending(true);
		whenDone(startTransition(fn), () => setPending(false));
	}, []);
	return [pending, start];
}

function useOptimistic(value, reducer) {
	const [guess, setGuess] = useState(null);
	const latest = useRef();
	latest.current = [guess ? guess[0] : value, reducer];
	const add = useCallback(action => {
		const t = transition.current;
		const [now, reduce] = latest.current;
		if (!t) return;
		// The guess itself shows at once, so it is no part of what is held.
		transition.current = null;
		setGuess([
			reduce
				? reduce(now, action)
				: typeof action == 'function'
					? action(now)
					: action
		]);
		transition.current = t;
		t.done.push(() => setGuess(null));
	}, []);
	return [latest.current[0], add];
}

function useDeferredValue(value, initial) {
	const [shown, show] = useState(() => (initial === undefined ? value : initial));
	useLayoutEffect(() => {
		let live = shown !== value;
		const swap = () => {
			if (!live) return;
			const wait = settle(value);
			if (wait) wait.then(swap);
			else show(() => value);
		};
		swap();
		return () => (live = false);
	}, [value, shown]);
	return shown;
}

function useActionState(action, initial) {
	const [state, setState] = useState(initial);
	const [pending, start] = useTransition();
	const latest = useRef();
	latest.current = [action, state];
	const dispatch = useCallback(payload => {
		start(async () => {
			const [run, now] = latest.current;
			setState(await run(now, payload));
		});
	}, []);
	return [state, dispatch, pending];
}

function useEffectEvent(fn) {
	const ref = useRef();
	ref.current = fn;
	return useCallback((...args) => ref.current(...args), []);
}

const Activity = p => (p.mode == 'hidden' ? null : p.children);
builtins['react.activity'] = Activity;

const noop = () => {};

export const React = {
	Activity,
	Children,
	Component,
	Fragment,
	Profiler: Fragment,
	PureComponent,
	StrictMode: Fragment,
	Suspense,
	addTransitionType: noop,
	cache: fn => fn,
	captureOwnerStack: noop,
	cloneElement,
	createContext,
	createElement,
	createRef,
	forwardRef,
	isValidElement,
	lazy,
	memo,
	startTransition: fn => void startTransition(fn),
	use,
	useActionState,
	useCallback,
	useContext,
	useDebugValue,
	useDeferredValue,
	useEffect,
	useEffectEvent,
	useId,
	useImperativeHandle,
	useInsertionEffect: useLayoutEffect,
	useLayoutEffect,
	useMemo,
	useOptimistic,
	useReducer,
	useRef,
	useState,
	useSyncExternalStore,
	useTransition,
	version
};

export const JSX = { Fragment, jsx, jsxs: jsx };

const EMPTY = Symbol.for('react.memo_cache_sentinel');
export const Compiler = {
	c: size => useMemo(() => Array(size).fill(EMPTY), [])
};

function flushSync(fn) {
	finish();
	hurry();
	const { debounceRendering, _flushEffects } = options;
	let flush;
	options.debounceRendering = f => (flush = f);
	transition.sync++;
	try {
		const result = fn && fn();
		options._flushEffects = undefined;
		if (flush) flush();
		return result;
	} finally {
		transition.sync--;
		options.debounceRendering = debounceRendering;
		options._flushEffects = _flushEffects;
	}
}

const link = (rel, href, o = {}) =>
	void ensure(
		'link',
		{
			rel,
			href,
			as: o.as,
			crossorigin: o.crossOrigin,
			integrity: o.integrity,
			type: o.type,
			nonce: o.nonce,
			fetchpriority: o.fetchPriority,
			imagesrcset: o.imageSrcSet,
			imagesizes: o.imageSizes,
			media: o.media,
			'data-precedence': o.precedence
		},
		true
	);
const script = (src, o = {}) =>
	void ensure(
		'script',
		{
			src,
			async: '',
			type: o.type,
			crossorigin: o.crossOrigin,
			integrity: o.integrity,
			nonce: o.nonce
		},
		true
	);

// The names the Flight client calls to fetch a page's files early.
const hints = {
	f: () => false,
	r: noop,
	D: href => link('dns-prefetch', href),
	C: (href, crossOrigin) => link('preconnect', href, { crossOrigin }),
	L: (href, as, o) => link('preload', href, { ...o, as }),
	m: (href, o) => link('modulepreload', href, o),
	X: script,
	S: (href, precedence, o) => link('stylesheet', href, { ...o, precedence }),
	M: (src, o) => script(src, { ...o, type: 'module' })
};

export const ReactDOM = {
	__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: {
		d: hints,
		p: 0,
		findDOMNode: null
	},
	// Next reads this with `use` to stop on the server. Here it goes straight on.
	browser: () => ({ status: 'fulfilled', then: noop }),
	createPortal,
	flushSync,
	preconnect: (href, o) => hints.C(href, o && o.crossOrigin),
	prefetchDNS: hints.D,
	preinit: (href, o) =>
		o.as == 'style' ? hints.S(href, o.precedence || 'default', o) : script(href, o),
	preinitModule: hints.M,
	preload: (href, o) => hints.L(href, o.as, o),
	preloadModule: hints.m,
	requestFormReset: form => form.reset(),
	unstable_batchedUpdates: (fn, arg) => fn(arg),
	useFormState: useActionState,
	useFormStatus: () => ({ pending: false, data: null, method: null, action: null }),
	version
};

const rootOf = children => createElement(Suspense, { fallback: null }, children);

function report({ onCaughtError } = {}) {
	if (onCaughtError)
		options._caught = (error, errorBoundary) =>
			onCaughtError(error, { componentStack: '', errorBoundary });
}

function createRoot(container, opts, started) {
	report(opts);
	let latest;
	return {
		render(children) {
			latest = children;
			const draw = () => {
				if (latest !== children) return;
				const wait = settle(children);
				if (wait) return void wait.then(draw);
				// Next draws a 404 over the server's empty document.
				if (!started && container.nodeType == 9)
					for (const el of [...container.body.children])
						if (el.localName != 'script') el.remove();
				started = true;
				render(rootOf(children), container);
			};
			draw();
		},
		unmount: () => render(null, container)
	};
}

function hydrateRoot(container, children, opts) {
	const root = createRoot(container, opts, true);
	hydrate(rootOf(children), container);
	return root;
}

export const Client = { createRoot, hydrateRoot, version };
