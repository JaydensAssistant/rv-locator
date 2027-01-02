/**
 * A visit that opens from the hub shows whole in its first frame.
 *
 * Obsidian puts an empty page up first, with only the title on it, and draws the
 * note a few frames later. Here the hub stays where it is for those frames. The
 * note is laid out over it at its real size, unseen. In the turn that Obsidian
 * has drawn the note, the hub leaves and the note is shown. Nothing waits longer
 * than it did: only the empty page is gone.
 */

const ARRIVING_CLASS = 'rv-note-arriving';
/** A note that is not drawn by then shows as far as it is. */
const LONGEST_MS = 1200;

export interface ArrivalHooks {
	/** The note is about to be seen. Finish everything in it that would change later. */
	dress(note: HTMLElement): void;
	/** The hub's page goes. */
	leave(): void;
	/** The note is the page now, and nothing has been painted yet. The map and the navigation follow. */
	landed(): void;
	/** Obsidian draws the rest of the note now instead of after a pause. */
	hurry?(): void;
	/** Obsidian has nothing left to draw in it. */
	complete?(): boolean;
	/** Nothing on the page can be seen below this, because a map lies over it. */
	floor?(): number;
}

/** The visit's dashboard is drawn, and the page is filled down to the bottom of the screen. */
export function noteIsDrawn(note: HTMLElement, complete: () => boolean = () => false, floor: () => number = () => Number.POSITIVE_INFINITY): boolean {
	const page = note.querySelector<HTMLElement>('.markdown-preview-view');
	if (!page?.querySelector('.rv-dash-name')) return false;
	const sizer = page.querySelector('.markdown-preview-sizer');
	const last = sizer?.lastElementChild;
	if (!last) return false;
	// The end of the note, or more of it than the screen shows.
	return complete()
		|| last.getBoundingClientRect().bottom >= Math.min(page.getBoundingClientRect().bottom, floor());
}

export class NoteArrival {
	private end: (() => void) | null = null;
	/** The note on its way. Empty when none is. */
	path = '';

	/** The hub is still on screen for this note, or for any note. */
	holds(path?: string): boolean {
		return this.end != null && (path == null || path === this.path);
	}

	begin(path: string, tab: HTMLElement, note: HTMLElement, hooks: ArrivalHooks): void {
		this.finish();
		const view = note.ownerDocument.defaultView as (Window & { MutationObserver: typeof MutationObserver }) | null;
		if (!view) {
			hooks.leave();
			hooks.landed();
			return;
		}
		this.path = path;
		note.classList.add(ARRIVING_CLASS);
		// The hub is a picture now. A second tap on it would open another visit over this one.
		const still = (event: Event): void => {
			if (note.contains(event.target as Node | null)) return;
			event.preventDefault();
			event.stopPropagation();
		};
		for (const type of ['click', 'auxclick'] as const) tab.addEventListener(type, still, true);
		let frame = 0;
		const until = Date.now() + LONGEST_MS;
		const look = (): void => {
			if (!note.isConnected || Date.now() >= until || noteIsDrawn(note, hooks.complete, hooks.floor)) this.finish();
		};
		// It hears of the finished note in the same turn. Where the note ends is a layout, so that is asked once a frame, also before the paint.
		const observer = new view.MutationObserver(() => {
			if (!note.querySelector('.rv-dash-name')) return;
			if (!hooks.complete?.()) hooks.hurry?.();
			if (hooks.complete?.()) this.finish();
		});
		const tick = (): void => {
			look();
			if (this.end === end) frame = view.requestAnimationFrame(tick);
		};
		const end = (): void => {
			observer.disconnect();
			view.cancelAnimationFrame(frame);
			view.clearTimeout(timer);
			for (const type of ['click', 'auxclick'] as const) tab.removeEventListener(type, still, true);
			for (const step of [() => { if (note.isConnected) hooks.dress(note); }, hooks.leave, () => { note.classList.remove(ARRIVING_CLASS); }, hooks.landed]) {
				try {
					step();
				} catch (error) {
					console.error('RV Locator: a note could not be finished before it was shown.', error);
				}
			}
		};
		this.end = end;
		observer.observe(note, { childList: true, subtree: true });
		frame = view.requestAnimationFrame(tick);
		// Frames stop while the app is in the background.
		const timer = view.setTimeout(() => { if (this.end === end) this.finish(); }, LONGEST_MS);
	}

	/** Now, drawn or not. */
	finish(): void {
		const { end } = this;
		if (!end) return;
		this.end = null;
		this.path = '';
		end();
	}
}

interface PreviewRenderer {
	rendered?: unknown;
	parsing?: unknown;
	queued?: { cancel?: () => void } | null;
	onRender?: () => void;
}

/** More passes than any note needs. */
const MOST_PASSES = 12;

/**
 * Obsidian draws ten sections of a note at a time and lets the page go on in between. Behind the
 * hub there is nothing to go on with, so its next pass is run at once. Not public API: when it
 * looks different, the note is only as fast as it was.
 */
export function drawRest(renderer: PreviewRenderer | undefined): void {
	for (let pass = 0; pass < MOST_PASSES; pass += 1) {
		const waiting = renderer?.queued;
		if (!renderer || !waiting || renderer.parsing || typeof waiting.cancel !== 'function' || typeof renderer.onRender !== 'function') return;
		waiting.cancel();
		renderer.onRender();
	}
}

/** Nothing is left to draw. Only Obsidian's own null says so. */
export function rendererIsDone(renderer: PreviewRenderer | undefined): boolean {
	return renderer != null && renderer.rendered === null;
}
