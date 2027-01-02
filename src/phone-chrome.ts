/**
 * What Obsidian's phone chrome is doing now, read from the classes it sets.
 *
 * The class names are not public API. When one is renamed, its flag stays
 * false and our controls stay on screen, as they did before this file.
 */

import { HIDDEN_NAV_CLASS } from './native-bars';

export interface PhoneChromeState {
	/** A side drawer is open, or being dragged open. */
	sidebar: boolean;
	/** Obsidian's bars are away: a scroll, or a full screen map. */
	hiddenNav: boolean;
	/** The editing toolbar of a hardware keyboard has the bottom of the screen. */
	toolbar: boolean;
}

export interface SideSplit { collapsed?: boolean }

const SIDES = ['left', 'right'] as const;
/** Checked while a drawer is open: a cancelled swipe closes it but leaves its class on. */
const RECHECK_MS = 200;

/** The class goes on at the first movement. `collapsed` catches a swipe that was cancelled. */
export function sidebarIsOpen(workspace: HTMLElement | null, splits: { left?: SideSplit | null; right?: SideSplit | null }): boolean {
	if (!workspace) return false;
	return SIDES.some((side) => workspace.classList.contains(`is-${side}-sidedock-open`) && splits[side]?.collapsed !== true);
}

export class PhoneChromeWatch {
	private state: PhoneChromeState = { sidebar: false, hiddenNav: false, toolbar: false };
	private observer: MutationObserver | null = null;
	private timer = 0;

	constructor(
		private readonly doc: Document,
		private readonly workspace: HTMLElement,
		private readonly splits: () => { left?: SideSplit | null; right?: SideSplit | null },
		private readonly changed: (next: PhoneChromeState, before: PhoneChromeState) => void,
	) {}

	start(): void {
		const view = this.doc.defaultView as (Window & { MutationObserver?: typeof MutationObserver }) | null;
		if (this.observer || !view?.MutationObserver) return;
		this.observer = new view.MutationObserver(() => this.check());
		for (const el of [this.workspace, this.doc.body]) this.observer.observe(el, { attributes: true, attributeFilter: ['class'] });
		this.check();
	}

	stop(): void {
		this.observer?.disconnect();
		this.observer = null;
		this.doc.defaultView?.clearInterval(this.timer);
		this.timer = 0;
	}

	current(): PhoneChromeState {
		return this.state;
	}

	check(): void {
		const before = this.state;
		const page = this.doc.body.classList;
		const next: PhoneChromeState = {
			sidebar: sidebarIsOpen(this.workspace, this.splits()),
			hiddenNav: page.contains(HIDDEN_NAV_CLASS),
			toolbar: page.contains('mod-toolbar-open'),
		};
		const view = this.doc.defaultView;
		if (next.sidebar && !this.timer && view) this.timer = view.setInterval(() => this.check(), RECHECK_MS);
		if (!next.sidebar && this.timer) {
			view?.clearInterval(this.timer);
			this.timer = 0;
		}
		if (next.sidebar === before.sidebar && next.hiddenNav === before.hiddenNav && next.toolbar === before.toolbar) return;
		this.state = next;
		this.changed(next, before);
	}
}

/** Sideways offset of a computed `transform`, in px. */
export function shiftOf(transform: string): number {
	const found = /^matrix(3d)?\(([^)]+)\)$/.exec(transform.trim());
	const x = Number(found?.[2]?.split(',')[found[1] ? 12 : 4]);
	return Number.isFinite(x) ? x : 0;
}

/**
 * How far a drawer has pushed the page aside, frame by frame. Obsidian's own
 * buttons ride with the page. Ours live outside it, so they are told where it
 * is. The page is still sliding home after the drawer counts as closed.
 */
export class PaneShiftWatch {
	private frame = 0;
	private x = 0;

	constructor(
		private readonly pane: () => HTMLElement | null,
		private readonly drawer: () => boolean,
		private readonly moved: (x: number) => void,
	) {}

	follow(): void {
		if (!this.frame) this.tick();
	}

	stop(): void {
		if (this.frame) this.pane()?.ownerDocument.defaultView?.cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.set(0);
	}

	private tick(): void {
		this.frame = 0;
		const pane = this.pane();
		const view = pane?.ownerDocument.defaultView;
		this.set(pane && view ? shiftOf(view.getComputedStyle(pane).transform) : 0);
		if (view && (this.x !== 0 || this.drawer())) this.frame = view.requestAnimationFrame(() => { this.tick(); });
	}

	private set(x: number): void {
		if (x === this.x) return;
		this.x = x;
		this.moved(x);
	}
}

const SHIFT_VAR = '--rv-pane-x';

/** At rest there is no value, so nothing becomes a containing block. */
export function writeShift(el: HTMLElement | null | undefined, x: number): void {
	if (x === 0) el?.style.removeProperty(SHIFT_VAR);
	else el?.style.setProperty(SHIFT_VAR, `${x}px`);
}
