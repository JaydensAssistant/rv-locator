/**
 * Obsidian opens a drawer, or the properties, on a sideways drag anywhere on
 * the page. It leaves a touch alone when something under the finger has
 * `data-ignore-swipe`, whatever that thing then does with the drag.
 */

/** Rows of ours that scroll sideways when they are too long for their place. */
export const SIDE_SCROLLERS = [
	'.rv-strip-scroll',
	'.rv-locator-sort-scroll',
	'.rv-locator-vanilla .rv-locator-scroll',
	'.rv-locator-availability',
	'.rv-locator-attempt-log > .callout-content',
	'.rv-qf-taken-scroll',
	'.rv-study-ticks',
	'.rv-glancable-host .bases-toolbar',
	'.rv-address-line input',
].join(', ');

/**
 * Marks such a row as the finger lands on it, also at either end, where the row
 * itself has nowhere to go. A row that fits is not marked, so a drag that starts
 * on it still opens the drawer.
 */
export function guardSideScrollers(doc: Document): () => void {
	const view = doc.defaultView;
	if (!view) return () => {};
	const touch = (event: Event): void => {
		const target = event.target as Element | null;
		const row = typeof target?.closest === 'function' ? target.closest<HTMLElement>(SIDE_SCROLLERS) : null;
		if (!row) return;
		if (row.scrollWidth > row.clientWidth + 1) row.dataset.ignoreSwipe = 'true';
		else delete row.dataset.ignoreSwipe;
	};
	// On the window, ahead of Obsidian's own listener.
	view.addEventListener('touchstart', touch, { capture: true, passive: true });
	return () => { view.removeEventListener('touchstart', touch, { capture: true }); };
}
