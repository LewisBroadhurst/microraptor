'use client';
import { Children, cloneElement, createContext, createElement, isValidElement, useContext, useEffect, useInsertionEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// As Base UI does: an element from a server component can arrive wrapped, and toArray unwraps it.
export function Render({ render, children }) {
  const element = isValidElement(render) ? render : Children.toArray(render)[0];
  return cloneElement(element, { 'data-slot': 'button' }, children);
}

// As React Aria does: a list is drawn into objects of its own, with only what React itself calls.
class Item {
  nodeType = 8; list = []; parentNode = null; style = {};
  constructor(owner) { this.ownerDocument = owner ?? this; }
  get firstChild() { return this.list[0] ?? null; }
  get lastChild() { return this.list.at(-1) ?? null; }
  get nextSibling() { return this.parentNode?.list[this.parentNode.list.indexOf(this) + 1] ?? null; }
  appendChild(x) { this.insertBefore(x, null); }
  insertBefore(x, before) { x.parentNode?.removeChild(x); this.list.splice(before ? this.list.indexOf(before) : this.list.length, 0, x); x.parentNode = this; this.ownerDocument.moves++; }
  removeChild(x) { this.list.splice(this.list.indexOf(x), 1); x.parentNode = null; }
  addEventListener() {} removeEventListener() {} setAttribute() {} removeAttribute() {} hasAttribute() {}
}
class Collection extends Item { nodeType = 11; moves = 0; createElement() { return new Item(this); } }

const ORDERS = ['abc', 'cab', 'b', 'xbyc', ''];
export function List() {
  const [target] = useState(() => new Collection());
  const [step, next] = useReducer((n) => n + 1, 0);
  const [seen, setSeen] = useState([]);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  useEffect(() => { const now = `${target.list.map((x) => x.name + x.list.length).join('')}:${target.moves ? 'moved' : 'still'}`; target.moves = 0; setSeen((s) => [...s, now]); }, [target, step, ready]);
  const items = [...(ORDERS[step] ?? '')].map((name) => <item key={name} ref={(x) => { if (x) x.name = name; }}>{name === 'b' && <item />}</item>);
  return <><button id="order" onClick={next}>Order</button><p id="orders">{seen.join(' ')}</p>{ready && createPortal(items, target)}</>;
}

const e = createElement;
const lazy = (value) => ({ $$typeof: Symbol.for('react.lazy'), _init: (x) => x, _payload: value });
const GIVEN = {
  none: undefined, null: null, false: false, text: 'a', zero: 0, one: e('a'), two: [e('a'), e('b')], empty: [],
  holes: [e('a'), null, false, undefined, 't', 0, true], keyed: [e('a', { key: 'x:=1/2' }), [e('b', { key: 'y' }), e('c')]],
  nested: [[['q']], [e('i')]], set: new Set([e('a'), 'z']), lazy: lazy(e('a', { key: 'k' }, 'hi')), lazyList: lazy([e('a'), e('b')]),
  ready: Object.assign(Promise.resolve(), { status: 'fulfilled', value: e('u') }), function: () => 1, object: { a: 1 },
};
const CALLS = {
  toArray: (c) => Children.toArray(c), count: (c) => Children.count(c), only: (c) => Children.only(c),
  map: (c) => Children.map(c, (x, i) => e('li', { key: i % 2 ? `k/${i}` : undefined }, x, i)),
  mapToLists: (c) => Children.map(c, (x) => [x, e('b', { key: 'z' }), null]),
  mapSame: (c) => Children.map(c, (x) => x),
  forEach: (c) => { const got = []; got.push(Children.forEach(c, function (x, i) { got.push([x, i, this.me]); }, { me: 1 })); return got; },
};
const show = (x) => JSON.stringify(x, (_, v) => (v === undefined ? 'undefined' : v?.$$typeof ? { type: v.type, key: v.key ?? null, children: v.props.children } : v));
export function Kids() {
  const [out, setOut] = useState('');
  useEffect(() => {
    setOut(Object.entries(CALLS).flatMap(([call, f]) => Object.entries(GIVEN).map(([given, c]) => {
      try { return `${call} ${given} ${show(f(c))}`; } catch { return `${call} ${given} throws`; }
    })).join('\n'));
  }, []);
  return <pre id="kids">{out}</pre>;
}

// As React Aria does: the parent hides its panel in an effect, and the panel gets its props through a context.
const Panel = createContext({});
export function Fold({ children }) {
  const panel = useRef(null);
  const [step, next] = useReducer((n) => n + 1, 0);
  const seen = useRef([]);
  useLayoutEffect(() => {
    seen.current.push(`parent ${step}: ${panel.current.title}`);
    if (step === 1) panel.current.setAttribute('hidden', 'until-found');
  }, [step]);
  useInsertionEffect(() => { seen.current.push(`first ${step}`); return () => seen.current.push(`undo ${step}`); }, [step]);
  return (
    <Panel.Provider value={{ ref: panel, hidden: step === 0 ? true : undefined, title: `step ${step}`, seen, step }}>
      <button id="fold" onClick={() => { next(); }}>Fold</button>
      {children}
    </Panel.Provider>
  );
}
export function FoldPanel() {
  const { seen, step, ...props } = useContext(Panel);
  useLayoutEffect(() => { seen.current.push(`panel ${step}`); }, [seen, step]);
  return <div id="panel" {...props} ref={(x) => { props.ref.current = x; if (x) x.seen = seen.current; }}>Inside</div>;
}
