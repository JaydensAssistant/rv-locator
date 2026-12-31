import { hostIsHidden } from './hub-surface';

/** Fixed holder that keeps a map on screen while its view is swapped. */
export const MAP_PARK_CLASS = 'rv-map-park';

export interface MapStay {
	hubMapOpen: boolean;
	noteMapOpen: boolean;
}

/**
 * Settled flags after a leaf change. An open map stays open across a hub and
 * a note. Any other destination, or a map that is already off, leaves it off.
 */
export function mapStayForOpen(current: MapStay, destination: 'hub' | 'note' | 'other'): MapStay {
	const on = current.hubMapOpen || current.noteMapOpen;
	if (!on || destination === 'other') return { hubMapOpen: false, noteMapOpen: false };
	if (destination === 'hub') return { hubMapOpen: true, noteMapOpen: false };
	return { hubMapOpen: false, noteMapOpen: true };
}

/**
 * The hub stage the user is looking at. A hidden markdown mode also has cards,
 * and handing the map to that stage leaves the visible band as an empty spacer.
 */
export function shownHubStage(doc: Document): HTMLElement | null {
	const cards = doc.querySelectorAll('.rv-locator-card');
	let spacerStage: HTMLElement | null = null;
	let fallback: HTMLElement | null = null;
	for (let index = 0; index < cards.length; index += 1) {
		const card = cards[index];
		if (!(card instanceof HTMLElement)) continue;
		const stage = card.closest('.rv-locator-stage');
		if (!(stage instanceof HTMLElement) || hostIsHidden(stage)) continue;
		if (!fallback) fallback = stage;
		if (stage.querySelector(':scope > .rv-map-spacer')) spacerStage = stage;
	}
	if (spacerStage) return spacerStage;
	if (fallback) return fallback;
	const spacers = doc.querySelectorAll('.rv-map-spacer');
	for (let index = 0; index < spacers.length; index += 1) {
		const spacer = spacers[index];
		if (!(spacer instanceof HTMLElement)) continue;
		if (hostIsHidden(spacer)) continue;
		const stage = spacer.closest('.rv-locator-stage');
		if (stage instanceof HTMLElement) return stage;
	}
	return null;
}

function isMapGrip(node: Element | null): node is HTMLElement {
	return node instanceof HTMLElement && (
		node.classList.contains('rv-map-grip')
		|| node.classList.contains('rv-hub-map-handle')
		|| node.classList.contains('rv-note-map-handle')
	);
}

/**
 * Keep the divider on screen while the map moves. The same node is pinned,
 * then seated in the next stage. It is not removed and not recreated.
 */
export function liftMapGrip(grip: HTMLElement): void {
	if (!isMapGrip(grip)) return;
	const doc = grip.ownerDocument;
	if (grip.classList.contains('is-pinned') && grip.parentElement === doc.body) return;
	const rect = grip.getBoundingClientRect();
	grip.classList.add('rv-map-grip', 'is-pinned');
	grip.style.position = 'fixed';
	grip.style.left = `${rect.left}px`;
	grip.style.top = `${rect.top}px`;
	grip.style.width = `${Math.max(rect.width, 1)}px`;
	grip.style.height = '3px';
	grip.style.zIndex = '81';
	grip.style.margin = '0';
	doc.body.appendChild(grip);
}

/** Put the one grip into this stage. A pinned grip is reused. */
export function seatMapGrip(stage: HTMLElement, before: Element | null): HTMLElement {
	const doc = stage.ownerDocument;
	const pinned = doc.querySelector('body > .rv-map-grip.is-pinned, .rv-map-grip.is-pinned');
	let grip = pinned instanceof HTMLElement ? pinned : null;
	if (!grip) {
		const local = stage.querySelector(':scope > .rv-map-grip, :scope > .rv-hub-map-handle, :scope > .rv-note-map-handle');
		if (local instanceof HTMLElement) grip = local;
	}
	if (!grip) {
		grip = doc.createElement('div');
		grip.setAttribute('role', 'separator');
		grip.setAttribute('aria-orientation', 'horizontal');
		grip.setAttribute('aria-label', 'Resize map');
	}
	// A collapsed stage has no box for an in-flow grip. Leave the pinned
	// divider on screen until the band has a height, or that frame has neither.
	const band = before instanceof HTMLElement ? before.querySelector('.rv-map-stage') : null;
	if (band instanceof HTMLElement && grip.classList.contains('is-pinned') && band.getBoundingClientRect().height < 2) {
		return grip;
	}
	const hub = stage.closest('.rv-locator-view, .rv-locator-stage, .rv-locator-glancable');
	grip.classList.remove('is-pinned', 'rv-map-grip');
	grip.style.position = '';
	grip.style.left = '';
	grip.style.top = '';
	grip.style.width = '';
	grip.style.height = '';
	grip.style.zIndex = '';
	grip.style.margin = '';
	grip.className = hub ? 'rv-hub-map-handle' : 'rv-note-map-handle';
	if (before && before.parentElement === stage) stage.insertBefore(grip, before);
	else if (grip.parentElement !== stage) stage.appendChild(grip);
	return grip;
}

/**
 * Write the pixel lock from the band on screen. Call this before the view
 * that owns the map is replaced. A later measure of 0 keeps this height.
 */
export function holdMapHeight(map: HTMLElement): void {
	const stage = map.querySelector('.rv-map-stage');
	const laid = stage instanceof HTMLElement && typeof stage.getBoundingClientRect === 'function'
		? stage.getBoundingClientRect().height
		: 0;
	lockHandedMapBand(map, laid);
}

/**
 * The next view has no pixel band yet. Keep the locked stage height on that
 * view until its own pane lays out. A band that is already pixels stays.
 */
export function pinHeldMapBand(host: HTMLElement, map: HTMLElement): void {
	const stage = map.querySelector('.rv-map-stage');
	if (!(stage instanceof HTMLElement)) return;
	const px = stage.style.getPropertyValue('height').trim();
	if (!/^\d+(\.\d+)?px$/.test(px)) return;
	const current = host.style.getPropertyValue('--rv-map-size').trim();
	if (/px$/.test(current)) return;
	host.style.setProperty('--rv-map-size', px);
	host.style.setProperty('--rv-note-map', px);
}

/** The hub's own grip. A handed map keeps the grip it already had. */
export function ensureHubMapHandle(stage: HTMLElement): HTMLElement {
	const map = stage.querySelector(':scope > .rv-hub-map, :scope > .rv-note-map');
	return seatMapGrip(stage, map);
}

/**
 * Keep the band that was on screen. A percent height on the live stage
 * collapses, and the band is then only the theme background.
 */
export function lockHandedMapBand(map: HTMLElement, heightPx: number): void {
	const stage = map.querySelector('.rv-map-stage');
	if (!(stage instanceof HTMLElement)) return;
	const measured = Math.round(heightPx);
	const existing = Number.parseFloat(stage.style.getPropertyValue('height'));
	// A reflow reports 0 for a few frames before the next view has a height.
	// That is hub → note, base → note, and hub → base. The previous pixel
	// lock, or a 120px floor, has to be in place in that same turn.
	// Waiting for a later frame is the paint that samples 0.
	const height = measured >= 2 ? measured : (Number.isFinite(existing) && existing >= 2 ? Math.round(existing) : 120);
	const px = `${height}px`;
	stage.style.setProperty('display', 'block', 'important');
	stage.style.setProperty('height', px, 'important');
	stage.style.setProperty('min-height', px, 'important');
	map.style.setProperty('display', 'flex', 'important');
	map.style.setProperty('flex-direction', 'column', 'important');
	map.style.setProperty('min-height', px, 'important');
	map.style.setProperty('flex', `0 0 ${px}`, 'important');
}

/** True when an ancestor would hide the map: opacity 0 or display none. */
export function mapAncestorHidden(node: HTMLElement): boolean {
	if (node.style?.display === 'none' || node.style?.opacity === '0') return true;
	if (node.classList?.contains('is-hidden') === true) return true;
	if (typeof node.hasAttribute === 'function' && node.hasAttribute('hidden')) return true;
	const view = node.ownerDocument?.defaultView;
	if (view && typeof view.getComputedStyle === 'function') {
		try {
			const own = view.getComputedStyle(node);
			if (own.display === 'none' || own.opacity === '0') return true;
		} catch {
			// A node mid-move has nothing to measure.
		}
	}
	let current: HTMLElement | null = node.parentElement;
	while (current && current !== node.ownerDocument.body && current !== node.ownerDocument.documentElement) {
		if (current.style?.display === 'none' || current.style?.opacity === '0') return true;
		if (current.classList?.contains('is-hidden') === true) return true;
		if (typeof current.hasAttribute === 'function' && current.hasAttribute('hidden')) return true;
		if (view && typeof view.getComputedStyle === 'function') {
			try {
				const style = view.getComputedStyle(current);
				if (style.display === 'none' || style.opacity === '0') return true;
			} catch {
				// A node mid-move has nothing to measure.
			}
		}
		current = current.parentElement;
	}
	return false;
}

/** The one stage. A second stage means the handoff built a new map. */
export function soleMapStage(doc: Document): HTMLElement | null {
	const stages = doc.querySelectorAll('.rv-map-stage');
	let found: HTMLElement | null = null;
	for (let index = 0; index < stages.length; index += 1) {
		const stage = stages[index];
		if (!(stage instanceof HTMLElement)) continue;
		if (found) return found;
		found = stage;
	}
	return found;
}

/** The map element that owns the stage. */
export function liveMapWithStage(doc: Document): HTMLElement | null {
	const stage = soleMapStage(doc);
	if (!stage) return null;
	const map = stage.closest('.rv-hub-map, .rv-note-map');
	return map instanceof HTMLElement && !map.classList.contains('rv-map-spacer') ? map : null;
}

/**
 * One connected stage, with a real height, and no ancestor hiding it.
 * The stage is not a child of the body and not inside a park.
 */
export function mapFrameOk(doc: Document): boolean {
	const stages = doc.querySelectorAll('.rv-map-stage');
	if (stages.length !== 1) return false;
	const stage = stages[0];
	if (!(stage instanceof HTMLElement) || !stage.isConnected) return false;
	const map = stage.closest('.rv-hub-map, .rv-note-map');
	if (!(map instanceof HTMLElement)) return false;
	if (map.parentElement === doc.body || stage.parentElement === doc.body) return false;
	if (map.closest('.rv-map-park')) return false;
	const styled = Number.parseFloat(stage.style.getPropertyValue('height'));
	const height = styled > 0 ? styled : stage.getBoundingClientRect().height;
	if (!(height > 0)) return false;
	return !mapAncestorHidden(stage);
}

/**
 * Move the one map into `host` in this turn. The height lock is written
 * first. The node is appended, never removed, and never parked on the body.
 * A hidden host is skipped for the workspace leaf, which survives the view swap.
 */
export function relayMap(map: HTMLElement, host: HTMLElement | null, className?: 'rv-hub-map' | 'rv-note-map'): void {
	holdMapHeight(map);
	if (className) {
		map.classList.remove('rv-hub-map', 'rv-note-map', 'rv-map-spacer');
		map.classList.add(className);
	}
	const doc = map.ownerDocument;
	const leafOf = (node: HTMLElement | null): HTMLElement | null => {
		const leaf = node?.closest('.workspace-leaf');
		return leaf instanceof HTMLElement && leaf.isConnected && leaf !== doc.body ? leaf : null;
	};
	let target = host && host.isConnected && host !== doc.body && !mapAncestorHidden(host) ? host : null;
	if (!target) target = leafOf(host) ?? leafOf(map);
	if (!target) return;
	if (map.parentElement !== target) target.appendChild(map);
	if (mapAncestorHidden(map)) {
		const leaf = leafOf(map);
		if (leaf && map.parentElement !== leaf) leaf.appendChild(map);
	}
	const stage = map.querySelector('.rv-map-stage');
	if (stage instanceof HTMLElement && map.parentElement instanceof HTMLElement) seatMapGrip(map.parentElement, map);
}

/** Lift a map out of the view that is about to be replaced. The node stays connected. */
export function parkMapNode(el: HTMLElement): HTMLElement {
	const doc = el.ownerDocument;
	const rect = el.getBoundingClientRect();
	const holder = doc.createElement('div');
	holder.className = MAP_PARK_CLASS;
	holder.style.position = 'fixed';
	holder.style.left = `${rect.left}px`;
	holder.style.top = `${rect.top}px`;
	holder.style.width = `${Math.max(rect.width, 1)}px`;
	holder.style.height = `${Math.max(rect.height, 1)}px`;
	holder.style.zIndex = '80';
	doc.body.appendChild(holder);
	const grip = el.previousElementSibling;
	if (isMapGrip(grip)) liftMapGrip(grip);
	holder.appendChild(el);
	return holder;
}

/**
 * Take the parked map and keep it in the document. The caller moves it into
 * the next stage. The node stays in the sized park until that move. Parking
 * it on the body first is the frame where the stage is 0px and the grip is gone.
 */
export function claimParkedMap(doc: Document, className: 'rv-hub-map' | 'rv-note-map'): HTMLElement | null {
	const el = doc.querySelector(`.${MAP_PARK_CLASS} .rv-hub-map, .${MAP_PARK_CLASS} .rv-note-map`);
	if (!(el instanceof HTMLElement)) return null;
	el.classList.remove('rv-hub-map', 'rv-note-map');
	el.classList.add(className);
	return el;
}

/** Drop a park once its map has moved into the next stage. */
export function retireEmptyMapPark(doc: Document): void {
	const holders = doc.querySelectorAll(`.${MAP_PARK_CLASS}`);
	for (let index = 0; index < holders.length; index += 1) {
		const holder = holders[index];
		if (holder && !holder.querySelector('.rv-hub-map, .rv-note-map')) holder.remove();
	}
}

/** Reuse the same map node in the next stage. */
export function moveMapToStage(map: HTMLElement, stage: HTMLElement, className: 'rv-hub-map' | 'rv-note-map'): void {
	map.classList.remove('rv-hub-map', 'rv-note-map');
	map.classList.add(className);
	stage.appendChild(map);
}
