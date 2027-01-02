import { isRvHubNote } from './rv-note-view';

/**
 * A direct `.base` open, or the hub note (`cssclass` `rv-locator-full-base`).
 * An RV dashboard note is not a hub swap.
 */
export function isHubSwapFile(
	extension: string | undefined,
	frontmatter: Record<string, unknown> | null | undefined,
): boolean {
	if ((extension ?? '').toLowerCase() === 'base') return true;
	return isRvHubNote(frontmatter);
}

function isElement(node: unknown): node is HTMLElement {
	if (!node || typeof node !== 'object') return false;
	const el = node as HTMLElement;
	return typeof el.getBoundingClientRect === 'function' && typeof el.querySelector === 'function';
}

/**
 * A box the layout engine actually measured as empty. JSDOM reports 0 for
 * every element, including one that is showing, so a page with no box of its
 * own does not count unless this node stubs its own empty rect.
 */
function measuredEmpty(node: HTMLElement): boolean {
	if (typeof node.getBoundingClientRect !== 'function') return false;
	let rect: { width: number; height: number };
	try { rect = node.getBoundingClientRect(); } catch { return false; }
	if (rect.width > 0 || rect.height > 0) return false;
	const page = node.ownerDocument?.documentElement;
	if (!page || page === node || typeof page.getBoundingClientRect !== 'function') return true;
	let pageRect: { width: number; height: number };
	try { pageRect = page.getBoundingClientRect(); } catch { return true; }
	if (pageRect.width > 0 || pageRect.height > 0) return true;
	return Object.prototype.hasOwnProperty.call(node, 'getBoundingClientRect');
}

function computedDisplayNone(node: HTMLElement): boolean {
	const view = node.ownerDocument?.defaultView;
	if (!view || typeof view.getComputedStyle !== 'function') return false;
	try {
		return view.getComputedStyle(node).display === 'none';
	} catch {
		return false;
	}
}

/**
 * Obsidian's markdown view builds reading mode and live preview together.
 * The mode that is not showing is hidden with `display: none` (`Element.hide`).
 * Its `.bases-embed` stays in the document at 0×0. A view that was removed
 * and never unloaded is detached, also 0×0. Both are the ghost.
 */
export function hostIsHidden(node: HTMLElement): boolean {
	if (!node) return true;
	if (node.isConnected === false) return true;
	let current: HTMLElement | null = node;
	while (current) {
		if (current.style?.display === 'none') return true;
		if (current.classList?.contains('is-hidden')) return true;
		if (typeof current.hasAttribute === 'function' && current.hasAttribute('hidden')) return true;
		const parent: HTMLElement | null = current.parentElement;
		if (!parent || parent === current) break;
		current = parent;
	}
	if (measuredEmpty(node)) return true;
	const mode = node.closest?.('.markdown-source-view, .markdown-reading-view, .markdown-preview-view');
	if (!isElement(mode)) return false;
	return computedDisplayNone(mode);
}

/**
 * The note on screen. A tab that is not the active leaf in its group is hidden,
 * and a `display: none` ancestor is hidden. Work for those waits until they show.
 */
export function noteSurfaceShown(node: HTMLElement): boolean {
	if (!node.isConnected) return false;
	if (hostIsHidden(node)) return false;
	const leaf = node.closest?.('.workspace-leaf');
	if (!isElement(leaf)) return true;
	const tabs = leaf.parentElement;
	if (tabs && (tabs.classList.contains('workspace-tab-container') || tabs.classList.contains('workspace-tabs'))) {
		return leaf.classList.contains('mod-active');
	}
	const view = node.ownerDocument?.defaultView;
	if (view && typeof view.getComputedStyle === 'function') {
		try {
			if (view.getComputedStyle(leaf).display === 'none') return false;
		} catch {
			return false;
		}
	}
	return true;
}

/**
 * Where hub layout classes may stop: at the embed, or at the leaf when the hub is not embedded.
 * No recognized boundary means the classes must not walk upward.
 */
export function hubFillBoundary(root: HTMLElement): HTMLElement | null {
	if (typeof root.closest !== 'function') return null;
	const embed = root.closest('.bases-embed, .block-language-base, .internal-embed, .markdown-embed');
	if (isElement(embed)) return embed;
	const leaf = root.closest('.workspace-leaf-content');
	return isElement(leaf) ? leaf : null;
}

/**
 * The leaf is about to show a note. Strip the fill that forces a hidden
 * markdown mode back on, and hide our list so the note's first frame cannot
 * show hub cards. The nodes stay put until Obsidian detaches the view.
 */
export function concealHubList(root: ParentNode | null | undefined): void {
	if (!root || typeof root.querySelectorAll !== 'function') return;
	root.querySelectorAll('.rv-hub-fill').forEach((node) => {
		if (node instanceof HTMLElement) node.classList.remove('rv-hub-fill');
	});
	const leaf = isElement(root as Element) ? (root as HTMLElement).closest('.workspace-leaf-content') : null;
	leaf?.classList.remove('is-list-top', 'is-note-top');
	root.querySelectorAll('.rv-locator-glancable').forEach((node) => {
		if (node instanceof HTMLElement) node.setAttribute('hidden', '');
	});
}

/** A hub list, as the tab that holds it sees it. */
export interface HubLeaver {
	holds(tab: HTMLElement): boolean;
	/** The view goes away with the open. */
	leave(): void;
	/** The view is about to be set aside, whole. Read everything a hidden list cannot tell. */
	rest(): void;
	/** The view is on screen again. `touched` are the notes that changed meanwhile. */
	back(touched: ReadonlySet<string>): void;
	/** The open is over and the tab may still show the hub. */
	stayed(): void;
}

/** The whole tab. */
export function tabElement(leaf: { view?: unknown } | null | undefined): HTMLElement | null {
	const content = (leaf?.view as { containerEl?: unknown } | undefined)?.containerEl;
	if (!isElement(content)) return null;
	const tab = content.closest('.workspace-leaf');
	return isElement(tab) ? tab : content;
}

/**
 * Only a tab that shows files can swap a hub for a note. Backlinks, Outline,
 * and the other linked panes carry a file in their state too, and loading one
 * is not an open. Neither is anything in a sidebar.
 */
export function tabSwapsFiles(viewType: string | undefined, inSidebar: boolean): boolean {
	if (inSidebar) return false;
	return viewType == null || viewType === '' || viewType === 'markdown' || viewType === 'bases';
}

/** Mark ancestors up to the boundary. A missing boundary marks nothing. */
export function markHubFill(root: HTMLElement, marked: HTMLElement[]): void {
	const stop = hubFillBoundary(root);
	if (!stop) return;
	let node: HTMLElement | null = root.parentElement;
	while (node) {
		if (node !== stop && !stop.contains(node)) break;
		node.classList.add('rv-hub-fill');
		marked.push(node);
		if (node === stop) break;
		node = node.parentElement;
	}
}
