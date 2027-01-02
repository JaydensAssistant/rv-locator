/** What was picked in the strip. A new sort only moves cards. A filter changes which ones there are. */
export type ListChange = 'sort' | 'filter';

/** Frames stop in a hidden window, and the work still has to be done. */
const LATEST_MS = 100;

/** Run once the browser has painted what is on the page now. */
export function afterNextPaint(view: Window, run: () => void): void {
	let over = false;
	const once = (): void => {
		if (over) return;
		over = true;
		view.clearTimeout(latest);
		run();
	};
	const latest = view.setTimeout(once, LATEST_MS);
	// A frame callback runs before the paint, and a timer set in it after.
	view.requestAnimationFrame?.(() => { view.setTimeout(once, 0); });
}
