import { EMPTY_ARR } from './constants';

export const isArray = Array.isArray;
export const slice = EMPTY_ARR.slice;
export const assign = Object.assign;

/**
 * Remove a child node from its parent if attached.
 * @param {import('./internal').PreactElement | null} node The node to remove
 */
/**
 * A page has one each of these. As in React they are never taken off it: a new
 * tree that draws them again gets the ones that are there.
 */
export const isOnly = type => /^(html|head|body)$/.test(type);

export function removeNode(node) {
	if (node && node.parentNode && !isOnly(node.localName)) node.remove();
}
