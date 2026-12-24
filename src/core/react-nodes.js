// Turns what Next's Flight client hands over (React elements, lazy chunks and
// built-in symbols) into vnodes, and waits for the parts still downloading.
import { BaseComponent } from './component';
import { createElement, createVNode, Fragment } from './create-element';
import { SVG_NAMESPACE, VNODE_MARKER } from './constants';

export const ELEMENT = Symbol.for('react.transitional.element');
const LAZY = Symbol.for('react.lazy');
const REACT_FRAGMENT = Symbol.for('react.fragment');

/** Filled in by compat: Suspense and Activity live above core. */
export const builtins = {};

const lazyTypes = new WeakMap();
const lazyNodes = new WeakSet();
const converted = new WeakMap();

/** The props of what came in the page's data, not drawn by a component. */
export const fromServer = new WeakSet();

export const isLazy = x => x.$$typeof === LAZY;
export const read = lazy => lazy._init(lazy._payload);

function LazyNode(props) {
	return read(props.l);
}

/** A promise's value, or throws: itself while pending, its error if it failed. */
export function readThenable(p) {
	if (p.status == 'fulfilled') return p.value;
	if (p.status == 'rejected') throw p.reason;
	if (!p.status) {
		p.status = 'pending';
		p.then(
			value => {
				p.status = 'fulfilled';
				p.value = value;
			},
			reason => {
				p.status = 'rejected';
				p.reason = reason;
			}
		);
	}
	throw p;
}

function Awaited(props) {
	return readThenable(props.p);
}

export function resolveType(type) {
	if (typeof type == 'symbol') return builtins[type.description] || Fragment;
	if (type && typeof type == 'object' && isLazy(type)) {
		let wrapper = lazyTypes.get(type);
		if (!wrapper) {
			wrapper = props => createElement((wrapper._real = read(type)), props);
			wrapper._peek = () => {
				try {
					wrapper._real = read(type);
				} catch (e) {}
			};
			lazyTypes.set(type, wrapper);
		}
		return wrapper;
	}
	return type;
}

/** Page data fetched again wraps the same component afresh: keep its state. */
export const sameType = (a, b) => a == b || !!(a && b && a._real && a._real == loaded(b));

function loaded(wrapper) {
	if (!wrapper._real && wrapper._peek) wrapper._peek();
	return wrapper._real;
}

export function toVNode(el) {
	let vnode = converted.get(el);
	if (!vnode) {
		vnode = createElement(
			resolveType(el.type),
			el.key == null ? el.props : { ...el.props, key: el.key }
		);
		converted.set(el, vnode);
		fromServer.add(vnode.props);
	}
	return vnode;
}

export function coerce(child, namespace) {
	while (child.constructor !== VNODE_MARKER) {
		if (child.$$typeof === ELEMENT) child = toVNode(child);
		else if (isLazy(child)) {
			// Once drawn through LazyNode it stays there, or it would remount.
			if (!lazyNodes.has(child)) {
				try {
					child = read(child);
					if (child == null || typeof child != 'object' || Array.isArray(child))
						return child;
					continue;
				} catch (e) {
					lazyNodes.add(child);
				}
			}
			return createVNode(LazyNode, { l: child });
		} else if (child.then) return createVNode(Awaited, { p: child });
		else if (child[Symbol.iterator]) return Array.from(child);
		else return child;
	}
	return typeof child.type == 'string' &&
		namespace != SVG_NAMESPACE &&
		isHoistable(child.type, child.props)
		? createVNode(Hoist, { t: child.type, p: child.props }, child.key)
		: child;
}

const still = new WeakSet();

/** Whether anything in here needs code: a component, or data still coming. */
export function needsCode(x) {
	if (!x || typeof x != 'object' || still.has(x)) return typeof x == 'function';
	const top = x;
	if (isLazy(x)) {
		try {
			x = read(x);
		} catch (e) {
			return true;
		}
		if (needsCode(x)) return true;
	} else if (Array.isArray(x)) {
		if (x.some(needsCode)) return true;
	} else if (x.$$typeof === ELEMENT) {
		const { type, props } = x;
		if (typeof type != 'string' && type !== REACT_FRAGMENT) return true;
		if (isHoistable(type, props)) return true;
		for (const k in props) {
			if (k == 'children' ? needsCode(props[k]) : typeof props[k] == 'function')
				return true;
		}
	} else return true;
	still.add(top);
	return false;
}

/** Nodes in the body that belong to something drawn beside <html>. */
export const besideHtml = new WeakSet();

export function ToBody(props) {
	return props.children;
}

/** A promise's value if it has one yet, else the promise joins `pending`. */
function awaited(x, pending) {
	if (!x || !x.then) return x;
	try {
		return readThenable(x);
	} catch (e) {
		if (e === x) pending.push(x);
	}
}

const settledAll = new WeakSet();
const settledOwn = new WeakSet();

/** An element from the server that is attached as a part of its own. */
export const isPart = type =>
	typeof type == 'string' && !/^(html|head|body)$/.test(type);

/**
 * Everything under `root` that is still on its way and has no Suspense
 * boundary of its own, as one promise, or undefined when it is all here.
 */
export function settle(root, own) {
	const settled = own ? settledOwn : settledAll;
	const pending = [];
	const seen = new Set();
	const stack = [root];
	while (stack.length) {
		const x = stack.pop();
		if (!x || typeof x != 'object' || settled.has(x) || seen.has(x)) continue;
		seen.add(x);
		if (Array.isArray(x)) {
			for (const y of x) if (y && typeof y == 'object') stack.push(y);
		} else if (isLazy(x)) {
			try {
				stack.push(read(x));
			} catch (e) {
				if (e && e.then) pending.push(e);
			}
		} else if (x.$$typeof === ELEMENT) {
			stack.push(x.type);
			if (own && isPart(x.type)) {
				const { children, ...rest } = x.props;
				stack.push(rest);
			} else if (resolveType(x.type) !== builtins['react.suspense'])
				stack.push(x.props);
		} else if (x instanceof Map) {
			for (const y of x.values()) stack.push(y);
		} else if (x.then) {
			// A promise passed as a prop is the page's to wait for.
			if (x === root) stack.push(awaited(x, pending));
		} else {
			const proto = Object.getPrototypeOf(x);
			if (!proto || proto === Object.prototype) {
				for (const k in x) {
					// The router's data for a segment: the prefetched copy shows first,
					// so without one the full copy has to be here.
					if (k == 'rsc') stack.push(x.prefetchRsc || awaited(x.rsc, pending));
					else if (!k.startsWith('prefetch')) stack.push(x[k]);
				}
			}
		}
	}
	if (pending.length)
		return Promise.all(pending.map(p => new Promise(r => p.then(r, r))));
	seen.forEach(x => settled.add(x));
}

function isHoistable(type, p) {
	if (type == 'title' || type == 'meta') return !p.itemProp;
	if (type == 'link')
		return (
			p.rel &&
			p.href &&
			!p.itemProp &&
			!p.onLoad &&
			!p.onError &&
			(p.rel != 'stylesheet' || p.precedence)
		);
	if (type == 'style') return p.href && p.precedence;
	return type == 'script' && p.async && p.src && !p.onLoad && !p.onError;
}

const ATTR = {
	httpEquiv: 'http-equiv',
	precedence: 'data-precedence',
	className: 'class'
};
const claimed = new WeakSet();

const attrsOf = p => {
	const out = {};
	for (const k in p) {
		const v = p[k];
		if (
			k != 'children' &&
			v != null &&
			v !== false &&
			typeof v != 'object' &&
			typeof v != 'function'
		)
			out[ATTR[k] || k.toLowerCase()] = v === true ? '' : '' + v;
	}
	return out;
};

/** Finds the tag the server already put in the page, or adds it to the head. */
export function ensure(type, attrs, shared) {
	for (const el of document.querySelectorAll(type)) {
		if (
			(shared || !claimed.has(el)) &&
			el.namespaceURI != SVG_NAMESPACE &&
			(shared ? ['rel', 'href', 'src', 'as'] : Object.keys(attrs)).every(
				k => attrs[k] == null || el.getAttribute(k) == attrs[k]
			)
		)
			return el;
	}
	const el = document.createElement(type);
	for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
	document.head.appendChild(el);
	return el;
}

function Hoist() {}
Hoist.prototype = new BaseComponent();
Hoist.prototype.render = () => null;
Hoist.prototype.componentDidMount = function () {
	const { t, p } = this.props;
	const attrs = attrsOf(p);
	const shared = t == 'script' || t == 'style' || p.rel == 'stylesheet';
	const el = ensure(t, attrs, shared);
	if (t == 'title' || t == 'style') {
		const text = [].concat(p.children).join('');
		if (el.textContent != text) el.textContent = text;
	}
	if (!shared) claimed.add((this.el = el));
};
Hoist.prototype.componentWillUnmount = function () {
	if (this.el) this.el.remove();
	this.el = null;
};
Hoist.prototype.componentDidUpdate = function (prev) {
	const a = attrsOf(this.props.p);
	const b = attrsOf(prev.p);
	if (
		'' + this.props.p.children != '' + prev.p.children ||
		JSON.stringify(a) != JSON.stringify(b)
	) {
		this.componentWillUnmount();
		this.componentDidMount();
	}
};
