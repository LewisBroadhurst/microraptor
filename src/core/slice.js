import options from './options';
import { again } from './component';
import { commitRoot } from './diff/index';

// Attaching to the server's page happens in parts. An element that came from
// the server's data is a safe place to stop: its extent on the page is known,
// and no component holds a ref inside it. So each one becomes a part of its
// own, with its own refs and effects:
//   - nothing in it needs code: it is left alone until something changes it
//   - on screen: attached first, as soon as its own code is here
//   - the rest: attached when the browser is idle
// Input attaches what it lands on at once. A press on a button whose code is
// still downloading is kept, and made when the button can answer.
// A component that changes waits for the parts inside it: they have to be
// attached to what the server drew before they can be told what is new.
// A long part gives way to the browser every few milliseconds.
const SLICE = SLICE_MS;
const INPUT = 'pointerdown mousedown touchstart pointerover click keydown beforeinput input change submit focusin'.split(' ');

const parts = new Set();
let half, // the part that is partly attached
	running,
	deadline = Infinity,
	posted,
	resting,
	press,
	urgent = -1e9, // when the reader last did something
	channel;
const held = new Set();

/** Whether the current slice is used up. */
export const spent = () => performance.now() > deadline;

/** Whether a part is being attached, and so can be put off as a whole. */
export const attaching = () => running;

/** Leaves the rest of the running part for a later slice. */
export const park = (fn, args) => running.steps.push(fn, args);

/** Makes a part of what `draw` attaches inside `dom`. */
export function part(vnode, dom, draw, needsCode, settle) {
	const p = (vnode._part = { vnode, dom, draw, settle });
	if (needsCode) {
		p.near = !running || (!STRESS && running.near && onScreen(dom));
		parts.add(p);
		schedule();
	}
}

function onScreen(dom) {
	const { top, bottom, width, height } = dom.getBoundingClientRect();
	return bottom > 0 && top < innerHeight && !!(width || height);
}

/** Drops a part whose element is going away. */
export function drop(p) {
	parts.delete(p);
	if (half == p) freed();
}

/** Attaches a part that is about to be changed. False if its code isn't here. */
export function claim(p) {
	finish();
	if (p.done) return true;
	attach(p, Infinity);
	if (p.done) return true;
	drop(p);
	return false;
}

const inside = (p, c) => {
	for (let v = p.vnode; v; v = v._parent) if (v._component == c) return true;
};

/** Whether `c` can change now. If not, it is drawn once the parts in it are. */
export function clear(c) {
	const now = performance.now() - urgent < 100;
	for (let found = true, wait; found; ) {
		found = wait = false;
		for (const p of parts) {
			if (!inside(p, c)) continue;
			if (now && !p.waiting) {
				attach(p, Infinity);
				found = true;
			} else p.near = wait = true;
		}
		if (!found && wait) {
			held.add(c);
			schedule();
			return false;
		}
	}
	return true;
}

/** For `flushSync`: what is drawn next can't wait. */
export const hurry = () => (urgent = performance.now());

function freed() {
	half = null;
	options._busy = false;
	if (held.size && !next(true)) {
		const now = [...held];
		held.clear();
		now.forEach(again);
	}
	const wake = options._wake;
	options._wake = null;
	if (wake) wake();
}

const log = (p, how, from) =>
	(window.__parts ||= []).push([
		Math.round(from),
		'+' + Math.round(performance.now() - from),
		how,
		p.near ? 'near' : 'rest',
		(p.dom.localName || 'document') + '.' + ('' + p.dom.className).slice(0, 50)
	]);

function attach(p, until) {
	const from = LOG_PARTS && performance.now();
	// Once started, a part goes through to the end: all its own code comes first.
	const wait = !p.steps && p.settle();
	if (wait) {
		p.waiting = true;
		wait.then(() => {
			p.waiting = false;
			schedule();
		});
		return;
	}
	running = half = p;
	deadline = until;
	options._busy = true;
	try {
		if (!p.steps) {
			p.steps = [];
			p.queue = [];
			p.refs = [];
			p.draw(p);
		} else p.steps.shift()(...p.steps.shift());
		while (p.steps.length && !spent()) p.steps.shift()(...p.steps.shift());
	} catch (e) {
		parts.delete(p);
		p.done = true;
		running = null;
		deadline = Infinity;
		freed();
		throw e;
	}
	running = null;
	deadline = Infinity;
	if (LOG_PARTS) log(p, p.steps.length ? 'pauses' : 'done', from);
	if (p.steps.length) return;
	parts.delete(p);
	p.done = true;
	half = null;
	options._busy = false;
	commitRoot(p.queue.flat(Infinity), p.vnode, p.refs);
	p.queue = p.refs = p.draw = null;
	freed();
}

/** Finishes the part that is partly attached. */
export function finish() {
	if (half && !running) attach(half, Infinity);
}

function holding(target) {
	for (const p of parts) if (p.dom.contains(target)) return p;
}

function onInput(event) {
	hurry();
	if (running) return;
	finish();
	const { target, type } = event;
	const all = type == 'keydown' && target == document.body;
	// A part can hold others, so look again after each.
	for (let found = true; found; ) {
		found = false;
		for (const p of parts) {
			if (!p.waiting && (all || p.dom.contains(target))) {
				attach(p, Infinity);
				found = true;
			}
		}
	}
	const button =
		type == 'click' && target.closest && target.closest('button,[role=button]');
	if (button && !(button.form && button.type == 'submit') && holding(button)) {
		event.preventDefault();
		event.stopImmediatePropagation();
		press = button;
	}
}

function replay() {
	if (press && !holding(press)) {
		const button = press;
		press = null;
		if (button.isConnected) button.click();
	}
}

const next = near => {
	if (half) return half;
	for (const p of parts) if (!p.waiting && (p.near || !near)) return p;
};

function work(until, near) {
	if (running) return;
	let p;
	while ((p = next(near))) {
		attach(p, until);
		replay();
		if (performance.now() > until) break;
	}
	schedule();
}

const rest = STRESS
	? fn => setTimeout(fn, Math.max(0, 400 - performance.now()))
	: typeof requestIdleCallback == 'function'
		? requestIdleCallback
		: fn => setTimeout(fn, 30);

function schedule() {
	if (running) return;
	if (!parts.size && !half) {
		if (channel) {
			INPUT.forEach(e => removeEventListener(e, onInput, true));
			channel.port1.close();
			channel = null;
		}
		return;
	}
	if (!channel) {
		channel = new MessageChannel();
		channel.port1.onmessage = () => {
			posted = false;
			work(performance.now() + SLICE, true);
		};
		INPUT.forEach(e => addEventListener(e, onInput, true));
	}
	if (next(true)) {
		if (!posted) channel.port2.postMessage(0);
		posted = true;
	} else if (!resting && next()) {
		resting = true;
		rest(() => {
			resting = false;
			work(performance.now() + SLICE);
		});
	}
}

if (LOG_PARTS)
	window.__state = () => ({
		half: half && half.dom.className,
		posted,
		resting,
		parts: [...parts].map(p => `${p.near ? 'near' : 'rest'} ${p.waiting ? 'waiting' : ''} ${p.dom.localName}.${('' + p.dom.className).slice(0, 40)} ${p.dom.isConnected}`),
		held: [...held].map(c => `${c.constructor.name || c.constructor.displayName} ${!!c._parentDom} parts in it ${[...parts].filter(p => inside(p, c)).length}`)
	});
