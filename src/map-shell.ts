/** One map, owned by the plugin, outside every view. Views only leave a spacer. */

export const MAP_SHELL_CLASS = 'rv-map-shell';
export const MAP_SPACER_CLASS = 'rv-map-spacer';

const GRIP_PX = 3;
/** Five 40px buttons with their usual gaps. Less map than this above the phone navigation packs them closer. */
export const TIGHT_MAP_PX = 252;
/** Five buttons packed closer. A map under the page is never less than this above the phone navigation. */
export const MAP_FLOOR_PX = 210;
const MIN_BOX = 2;

export interface MapShell {
	root: HTMLElement;
	map: HTMLElement;
	grip: HTMLElement;
}

function ownerDoc(node: unknown): Document | null {
	if (node == null || typeof node !== 'object') return null;
	const doc = (node as { ownerDocument?: unknown }).ownerDocument;
	if (doc == null || typeof (doc as Document).createElement !== 'function') return null;
	return doc as Document;
}

/** The shell is a child of the workspace container, never of a leaf or a view. */
export function createMapShell(container: HTMLElement): MapShell {
	const host = ownerDoc(container) ? container : (typeof document !== 'undefined' ? document.body : null);
	const doc = ownerDoc(host);
	if (!host || !doc) {
		const fallback = typeof document !== 'undefined' ? document : null;
		const root = fallback ? fallback.createElement('div') : ({} as HTMLElement);
		const grip = fallback ? fallback.createElement('div') : ({} as HTMLElement);
		const map = fallback ? fallback.createElement('div') : ({} as HTMLElement);
		if (fallback) {
			root.className = MAP_SHELL_CLASS;
			grip.className = 'rv-hub-map-handle';
			map.className = 'rv-hub-map';
			root.append(grip, map);
		}
		return { root, map, grip };
	}
	const found = host.querySelector(`:scope > .${MAP_SHELL_CLASS}`);
	if (found instanceof HTMLElement) {
		const map = found.querySelector(':scope > .rv-hub-map');
		const grip = found.querySelector(':scope > .rv-hub-map-handle');
		if (map instanceof HTMLElement && grip instanceof HTMLElement) {
			armMapSwipeGuard([found, map, grip]);
			return { root: found, map, grip };
		}
	}
	const root = doc.createElement('div');
	root.className = MAP_SHELL_CLASS;
	const grip = doc.createElement('div');
	grip.className = 'rv-hub-map-handle';
	grip.setAttribute('role', 'separator');
	grip.setAttribute('aria-orientation', 'horizontal');
	grip.setAttribute('aria-label', 'Resize map');
	const map = doc.createElement('div');
	map.className = 'rv-hub-map';
	root.append(grip, map);
	host.appendChild(root);
	armMapSwipeGuard([root, map, grip]);
	return { root, map, grip };
}

/** Phone sidebars ignore a one-finger drag that starts on the map. */
export function armMapSwipeGuard(nodes: readonly (HTMLElement | null | undefined)[]): void {
	for (const node of nodes) {
		if (!node || typeof node.setAttribute !== 'function') continue;
		node.dataset.ignoreSwipe = 'true';
	}
}

/**
 * One grip drag, for the pointer that started it. A lift and a cancel both end
 * it at the last size. Without the cancel, the next touch anywhere kept
 * resizing the map.
 */
export function trackGripDrag(grip: HTMLElement, start: PointerEvent, move: (event: PointerEvent) => void, done: () => void): () => void {
	const doc = grip.ownerDocument;
	const mine = (event: PointerEvent): boolean => event.pointerId === start.pointerId;
	const onMove = (event: PointerEvent): void => { if (mine(event)) move(event); };
	/** The app went to the background. iOS may never say the finger left. */
	const onHide = (): void => { if (doc.hidden) stop(); };
	const stop = (): void => {
		doc.removeEventListener('visibilitychange', onHide);
		doc.removeEventListener('pointermove', onMove);
		doc.removeEventListener('pointerup', onEnd, true);
		doc.removeEventListener('pointercancel', onEnd, true);
		doc.removeEventListener('pointerdown', onDown, true);
		done();
	};
	const onEnd = (event: PointerEvent): void => { if (mine(event)) stop(); };
	/** A new first finger means the old one is gone, even if nothing said so. */
	const onDown = (event: PointerEvent): void => { if (event !== start && event.isPrimary) stop(); };
	doc.addEventListener('pointermove', onMove);
	doc.addEventListener('pointerup', onEnd, true);
	doc.addEventListener('pointercancel', onEnd, true);
	doc.addEventListener('pointerdown', onDown, true);
	doc.addEventListener('visibilitychange', onHide);
	return stop;
}

/** The smallest share of the pane a map may take. A short pane keeps its largest share for the map instead. */
export function mapFloorRatio(panePx: number, side: boolean, most: number): number {
	return side || !(panePx > 0) ? 0 : Math.min(MAP_FLOOR_PX / panePx, most);
}

/** The one pixel band. Both custom properties stay equal. */
export function shellBandPx(shell: HTMLElement): number {
	const raw = shell.style.getPropertyValue('--rv-map-size').trim() || shell.style.getPropertyValue('--rv-note-map').trim();
	const parsed = Number.parseFloat(raw);
	return Number.isFinite(parsed) && parsed >= MIN_BOX ? parsed : 0;
}

/**
 * Write the band from the pane and the saved ratio.
 * A later call keeps that pixel value. Drag passes `force` to replace it.
 * A pane of 0 does not invent a height, and nothing here reads the map's box.
 * `least` is the smallest band that is written.
 */
export function writeShellBand(shell: HTMLElement, panePx: number, ratio: number, force = false, least = 0): number {
	const current = shellBandPx(shell);
	if (!force && current >= MIN_BOX) return current;
	const computed = panePx > 0 && Number.isFinite(ratio) ? Math.max(Math.round(panePx * ratio), Math.round(least)) : 0;
	const next = computed >= MIN_BOX ? computed : current;
	if (next < MIN_BOX) return current;
	const value = `${next}px`;
	shell.style.setProperty('--rv-map-size', value);
	shell.style.setProperty('--rv-note-map', value);
	return next;
}

export function copyShellBand(host: HTMLElement, bandPx: number): void {
	if (bandPx < MIN_BOX) return;
	const value = `${bandPx}px`;
	if (host.style.getPropertyValue('--rv-map-size') !== value) host.style.setProperty('--rv-map-size', value);
	if (host.style.getPropertyValue('--rv-note-map') !== value) host.style.setProperty('--rv-note-map', value);
}

/** The slot a view reserves. The shell is not a child of this node. */
export function ensureMapSpacer(host: HTMLElement): HTMLElement {
	const doc = ownerDoc(host);
	if (!host || !doc || typeof host.querySelector !== 'function') {
		const spacer = (typeof document !== 'undefined' ? document : doc)?.createElement('div');
		if (spacer) spacer.className = MAP_SPACER_CLASS;
		return spacer ?? ({} as HTMLElement);
	}
	const sitting = host.querySelector(':scope > .rv-map-spacer');
	if (sitting instanceof HTMLElement) return sitting;
	const spacer = doc.createElement('div');
	spacer.className = MAP_SPACER_CLASS;
	spacer.setAttribute('aria-hidden', 'true');
	host.appendChild(spacer);
	return spacer;
}

function hasBox(node: HTMLElement): boolean {
	const rect = node.getBoundingClientRect();
	return rect.width >= MIN_BOX && rect.height >= MIN_BOX;
}

/** Of the tabs that hold this note: the one the map is already beside, then the one on screen. */
export function pickNoteMapHost(hosts: readonly HTMLElement[], shown: (host: HTMLElement) => boolean): HTMLElement | null {
	if (hosts.length < 2) return hosts[0] ?? null;
	return hosts.find((host) => host.querySelector(':scope > .rv-map-spacer') != null && hasBox(host))
		?? hosts.find(shown)
		?? hosts.find(hasBox)
		?? hosts[0]
		?? null;
}

/** A note page that is on screen and has no slot for the open map. */
export function noteNeedsMapSlot(content: HTMLElement): boolean {
	return content.isConnected && hasBox(content) && content.querySelector(':scope > .rv-map-spacer') == null;
}

/** Reserve the grip plus the band. Side-by-side reserves width. */
export function sizeMapSpacer(spacer: HTMLElement, bandPx: number, side: boolean, fullscreen = false): void {
	// The slot says which way the map sits. The map takes its direction from the slot it covers.
	if (spacer.dataset) spacer.dataset.rvSlot = fullscreen ? 'full' : side ? 'side' : 'under';
	// A turned phone switches direction. The other direction's minimum must not stay behind.
	if (side || fullscreen) spacer.style?.removeProperty?.('min-height');
	if (!side || fullscreen) spacer.style?.removeProperty?.('min-width');
	if (fullscreen) {
		spacer.style.flex = '1 1 auto';
		spacer.style.width = '100%';
		spacer.style.maxWidth = 'none';
		spacer.style.height = '100%';
		spacer.style.maxHeight = 'none';
		return;
	}
	if (bandPx < MIN_BOX || typeof spacer.style?.setProperty !== 'function') return;
	copyShellBand(spacer, bandPx);
	const span = `${bandPx + GRIP_PX}px`;
	if (side) {
		spacer.style.setProperty('flex', `0 0 ${span}`, 'important');
		spacer.style.setProperty('width', span, 'important');
		spacer.style.setProperty('max-width', span, 'important');
		spacer.style.setProperty('min-width', span, 'important');
		spacer.style.setProperty('height', '100%', 'important');
		spacer.style.setProperty('max-height', 'none', 'important');
	} else {
		spacer.style.setProperty('flex', `0 0 ${span}`, 'important');
		spacer.style.setProperty('width', '100%', 'important');
		spacer.style.setProperty('max-width', 'none', 'important');
		spacer.style.setProperty('height', span, 'important');
		spacer.style.setProperty('max-height', span, 'important');
		spacer.style.setProperty('min-height', span, 'important');
		spacer.style.setProperty('align-self', 'stretch', 'important');
	}
}

/** Give the shell a band before its spacer has a box. Never replace a size already set. */
export function holdShellSize(shell: HTMLElement, bandPx: number, side: boolean): void {
	if (bandPx < MIN_BOX) return;
	const span = bandPx + GRIP_PX;
	if (side) {
		const width = Number.parseFloat(shell.style.width);
		if (!(width >= MIN_BOX)) shell.style.width = `${span}px`;
		return;
	}
	const height = Number.parseFloat(shell.style.height);
	if (!(height >= MIN_BOX)) shell.style.height = `${span}px`;
}

export function markShellSide(shell: HTMLElement, side: boolean): void {
	shell.classList.toggle('is-side', side);
	const grip = shell.querySelector(':scope > .rv-hub-map-handle');
	if (grip instanceof HTMLElement) grip.setAttribute('aria-orientation', side ? 'vertical' : 'horizontal');
}

/**
 * Take the direction from the slot under the map, so the grip can never sit on
 * the top edge of a map that is beside the page.
 */
export function matchShellToSlot(shell: HTMLElement, spacer: HTMLElement | null): void {
	const slot = spacer?.dataset?.rvSlot;
	if (slot !== 'side' && slot !== 'under') return;
	const side = slot === 'side';
	if (shell.classList.contains('is-side') !== side) markShellSide(shell, side);
}

function boxHidden(node: HTMLElement): boolean {
	let current: HTMLElement | null = node;
	while (current) {
		if (current.style?.display === 'none') return true;
		if (current.classList?.contains('is-hidden') === true) return true;
		if (typeof current.hasAttribute === 'function' && current.hasAttribute('hidden')) return true;
		const parent: HTMLElement | null = current.parentElement;
		if (!parent || parent === current) break;
		current = parent;
	}
	return false;
}

/** The spacer that currently owns the map slot. */
export function visibleMapSpacer(doc: Document): HTMLElement | null {
	if (doc == null || typeof doc.querySelectorAll !== 'function') return null;
	const nodes = doc.querySelectorAll('.rv-map-spacer');
	for (let index = 0; index < nodes.length; index += 1) {
		const node = nodes[index];
		if (!(node instanceof HTMLElement) || !node.isConnected || boxHidden(node)) continue;
		const rect = node.getBoundingClientRect();
		if (rect.width < MIN_BOX || rect.height < MIN_BOX) continue;
		return node;
	}
	return null;
}

/**
 * Move the shell onto the spacer's box. A spacer without a box leaves the
 * shell where it was. The shell's parent does not change. `floor` is the
 * bottom of a bar at the top of the pane. The map starts below it. `reach` is
 * how far down the map runs when the row under the spacer is empty.
 */
export function placeShellOver(shell: HTMLElement, spacer: HTMLElement | null, floor = 0, reach = 0): boolean {
	if (!(spacer instanceof HTMLElement) || !spacer.isConnected) return false;
	const rect = spacer.getBoundingClientRect();
	const top = Math.max(rect.top, floor);
	const own = rect.top + rect.height;
	if (rect.width < MIN_BOX || own - top < MIN_BOX) return false;
	const height = Math.max(own, reach) - top;
	shell.style.left = `${rect.left}px`;
	shell.style.top = `${top}px`;
	shell.style.width = `${rect.width}px`;
	shell.style.height = `${height}px`;
	shell.style.minHeight = `${height}px`;
	shell.style.maxHeight = `${height}px`;
	return true;
}

/**
 * How much of the screen the split map takes from its top edge down. The app
 * cuts the page to the height above the keyboard. The keyboard may cover the map
 * first, so only what it takes beyond this is cut, and the split keeps its place.
 * 0 when no map is under the page.
 */
export function writeMapRoom(doc: Document, px: number): void {
	// On the one element that reads it.
	const style = (doc.querySelector<HTMLElement>('.app-container') ?? doc.body)?.style;
	if (!style) return;
	const value = px > 0 ? `${Math.round(px)}px` : '';
	if (style.getPropertyValue('--rv-map-room') === value) return;
	if (value) style.setProperty('--rv-map-room', value);
	else style.removeProperty('--rv-map-room');
}

/** From the slot's own set height, never from where it is: the page may be cut while this runs. */
export function mapRoomPx(spacer: HTMLElement | null, under: number, screen: number): number {
	const slot = spacer?.dataset?.rvSlot;
	if (slot === 'full') return screen;
	const height = slot === 'under' ? Number.parseFloat(spacer?.style.height ?? '') : 0;
	return height > 0 ? height + under : 0;
}

const UNDER_VAR = '--rv-map-under';

/** The part of the map, from its bottom edge, that sits behind the iPhone navigation. */
export function writeShellUnder(shell: HTMLElement, px: number): void {
	const value = px > 0 ? `${px}px` : '';
	if (shell.style.getPropertyValue(UNDER_VAR) === value) return;
	if (value) shell.style.setProperty(UNDER_VAR, value);
	else shell.style.removeProperty(UNDER_VAR);
}

export function shellUnderPx(node: Element | null): number {
	const shell = typeof node?.closest === 'function' ? node.closest<HTMLElement>(`.${MAP_SHELL_CLASS}`) : null;
	const parsed = Number.parseFloat(shell?.style.getPropertyValue(UNDER_VAR) ?? '');
	return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function hideMapShell(shell: HTMLElement | null): void {
	if (!shell) return;
	shell.style.display = 'none';
}

export function showMapShell(shell: HTMLElement): void {
	shell.style.removeProperty('display');
}

export function destroyMapShell(shell: HTMLElement | null): void {
	shell?.remove();
}

export function removeMapSpacers(doc: Document): void {
	const nodes = doc.querySelectorAll('.rv-map-spacer');
	for (let index = nodes.length - 1; index >= 0; index -= 1) nodes[index]?.remove();
}
