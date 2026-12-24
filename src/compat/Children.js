import { cloneElement } from 'preact';
import { VNODE_MARKER } from '../core/constants';
import { ELEMENT, isLazy, read, readThenable, toVNode } from '../core/react-nodes';

const isElement = x => !!x && x.$$typeof === ELEMENT;
const escape = key =>
	'$' + ('' + key).replace(/[=:]/g, c => (c == '=' ? '=0' : '=2'));
const slashes = key => ('' + key).replace(/\/+/g, '$&/');
const keyOf = (x, i) =>
	x && typeof x == 'object' && x.key != null ? escape(x.key) : i.toString(36);

/** Calls `fn` with each child and its key, as React names them. */
function walk(x, name, fn) {
	const type = typeof x;
	if (type == 'function' || type == 'symbol') return;
	if (x == null || type != 'object' || isElement(x)) {
		return fn(x == null || type == 'boolean' ? null : x, name || '.' + keyOf(x, 0));
	}
	// What a server component passes on can still be on its way: wait for it.
	if (isLazy(x)) return walk(read(x), name, fn);
	if (x[Symbol.iterator]) {
		let i = 0;
		for (const y of x) walk(y, (name ? name + ':' : '.') + keyOf(y, i++), fn);
	} else if (x.then) walk(readThenable(x), name, fn);
	else {
		throw Error(
			`Objects are not valid as a React child (found: object with keys {${Object.keys(x).join(', ')}}).`
		);
	}
}

function mapInto(out, children, prefix, fn) {
	walk(children, '', (child, name) => {
		const x = fn(child);
		if (Array.isArray(x)) mapInto(out, x, slashes(name) + '/', y => y);
		else if (isElement(x)) {
			const own =
				x.key != null && (!child || child.key !== x.key) ? slashes(x.key) + '/' : '';
			out.push(
				cloneElement(x.constructor === VNODE_MARKER ? x : toVNode(x), {
					key: prefix + own + name
				})
			);
		} else if (x != null && typeof x != 'boolean') out.push(x);
	});
	return out;
}

const map = (children, fn, context) => {
	if (children == null) return children;
	let i = 0;
	return mapInto([], children, '', x => fn.call(context, x, i++));
};

export const Children = {
	map,
	forEach(children, fn, context) {
		map(children, (x, i) => void fn.call(context, x, i));
	},
	count(children) {
		let n = 0;
		map(children, () => void n++);
		return n;
	},
	only(children) {
		if (!isElement(children)) {
			throw Error('React.Children.only expected to receive a single React element child.');
		}
		return children;
	},
	toArray: children => map(children, x => x) || []
};
