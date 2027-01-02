/**
 * Keeps the hub's own view while a note is open in its tab.
 *
 * Obsidian loads the next note into the view that is already there, which
 * empties the hub, and a return then builds it again from nothing. Here the
 * note gets a view of its own. The hub's view leaves the page whole and comes
 * back whole, in the same turn as the return.
 *
 * `WorkspaceLeaf.setViewState` reads everything this needs before its first
 * await: the type of the view that is open, the maker of the next one, and then
 * `leaf.open`. For that one turn those three answer for the keeper. They are not
 * public API, so each shape is checked first. A leaf that looks different opens
 * its files the way Obsidian does.
 *
 * One hub is kept, never more.
 */
import type { HubLeaver } from './hub-surface';

export interface KeptView {
	containerEl: HTMLElement;
	file?: { path: string } | null;
	/** Obsidian leaves the tab's page when an open file is deleted, unless this is set. */
	allowNoFile?: boolean;
	getViewType(): string;
	getState?(): Record<string, unknown>;
	onResize?(): void;
	close(): Promise<void> | void;
}

export interface KeeperLeaf {
	view: KeptView | null;
	containerEl: HTMLElement;
	/** True while another open is still running. Obsidian then ignores this one. */
	working?: boolean;
	open(view: KeptView | null): Promise<unknown>;
	getHistoryState(): unknown;
}

export interface ViewMakers {
	getViewCreatorByType(type: string): ((leaf: unknown) => unknown) | undefined;
}

export interface KeeperHost {
	makers(): ViewMakers | null;
	/** Our lists in this tab. */
	hubs(leaf: KeeperLeaf): HubLeaver[];
	/** The hub's file is the open file again, and nothing has been painted yet. */
	landing(leaf: KeeperLeaf): void;
	/** Every tab that still exists. */
	leaves(): readonly KeeperLeaf[];
	/** The hub stays on screen until this note is drawn, and then `leave` takes it off. False when the note shows at once. */
	hold?(leaf: KeeperLeaf, note: KeptView, leave: () => void): boolean;
	/** A note on its way is shown now. */
	release?(): void;
}

interface Kept {
	leaf: KeeperLeaf;
	view: KeptView;
	hubs: HubLeaver[];
	/** A node that leaves the page forgets how far it was scrolled. */
	scrolls: { el: Element; top: number; left: number }[];
	touched: Set<string>;
	allowNoFile: boolean | undefined;
	size: string;
}

/** No view has this type, so Obsidian makes or takes another view instead of filling this one. */
const OTHER_VIEW = 'rv-kept-hub';

function isFn(value: unknown): boolean {
	return typeof value === 'function';
}

/** Answer for a member until the returned call puts back what was there. */
function stand<T extends object>(target: T, key: keyof T, value: unknown): () => void {
	const before = Object.getOwnPropertyDescriptor(target, key);
	Object.defineProperty(target, key, { configurable: true, enumerable: true, writable: true, value });
	return () => {
		if (before) Object.defineProperty(target, key, before);
		else delete target[key];
	};
}

function readScrolls(root: HTMLElement): Kept['scrolls'] {
	const found: Kept['scrolls'] = [];
	for (const el of Array.from(root.querySelectorAll('*'))) {
		if (el.scrollTop || el.scrollLeft) found.push({ el, top: el.scrollTop, left: el.scrollLeft });
	}
	return found;
}

/**
 * Obsidian empties the tab before it puts the next page in. A hub that was taken out and put
 * back would be laid out again for nothing, so it is left alone. Null where that cannot be done.
 */
function keepInTab(tab: HTMLElement, page: HTMLElement): (() => void) | null {
	const box = tab as HTMLElement & { setChildrenInPlace?: (nodes: Node[]) => void };
	const fill = box.setChildrenInPlace;
	if (typeof fill !== 'function') return null;
	return stand(box, 'setChildrenInPlace', (nodes: Node[]) => { fill.call(box, [...nodes, page]); });
}

function sizeOf(leaf: KeeperLeaf): string {
	return `${leaf.containerEl.clientWidth}x${leaf.containerEl.clientHeight}`;
}

function closeQuietly(view: KeptView): Promise<void> {
	return (async () => { await view.close(); })().catch((error: unknown) => {
		console.error('RV Locator: a view did not close.', error);
	});
}

export class HubKeeper {
	private kept: Kept | null = null;

	constructor(private readonly host: KeeperHost) {}

	get size(): number {
		return this.kept ? 1 : 0;
	}

	/** Part of the hub that waits. */
	holds(node: Node): boolean {
		return this.kept?.view.containerEl.contains(node) === true;
	}

	/** The hub in this tab can step aside for a file. */
	canRest(leaf: KeeperLeaf): boolean {
		return this.sound(leaf) && this.host.hubs(leaf).length > 0;
	}

	/** This tab's hub is waiting, and it is the file being opened. */
	canReturn(leaf: KeeperLeaf, path: string, type: string): boolean {
		const { kept } = this;
		return kept != null && this.waits(leaf, path) && this.sound(leaf)
			&& kept.view.containerEl.ownerDocument === leaf.containerEl.ownerDocument
			&& kept.view.getViewType() === type;
	}

	/** This tab's hub is waiting for this file. */
	waits(leaf: KeeperLeaf, path: string): boolean {
		return this.kept?.leaf === leaf && this.kept.view.file?.path === path;
	}

	/** The hub opens in the mode it was left in, so nothing in it is drawn again. */
	asLeft<T extends { state?: Record<string, unknown> }>(viewState: T): T {
		const { mode, source } = this.kept?.view.getState?.() ?? {};
		return mode == null ? viewState : { ...viewState, state: { ...viewState.state, mode, source } };
	}

	/** A note changed. The hub reads it when it comes back. */
	touch(path: string): void {
		this.kept?.touched.add(path);
	}

	/** An open is about to start. If it never does, `stayed` brings the list back. */
	ready(leaf: KeeperLeaf): void {
		for (const hub of this.host.hubs(leaf)) hub.rest();
	}

	/**
	 * Run Obsidian's open so that the note gets a new view and the hub's view is set aside.
	 * With `whole` the hub is on screen until the note is drawn.
	 */
	rest<T>(leaf: KeeperLeaf, open: () => T, whole = false): T {
		const { view } = leaf;
		if (!view || !this.canRest(leaf)) return open();
		const hubs = this.host.hubs(leaf);
		for (const hub of hubs) hub.rest();
		const result = this.steer(leaf, view, null, open, (next, proceed) => {
			this.drop();
			this.kept = { leaf, view, hubs, scrolls: readScrolls(view.containerEl), touched: new Set(), allowNoFile: view.allowNoFile, size: sizeOf(leaf) };
			view.allowNoFile = true;
			const stays = whole && next != null && this.host.hold != null ? keepInTab(leaf.containerEl, view.containerEl) : null;
			if (!stays) view.containerEl.remove();
			// Obsidian closes the view it finds here. It finds none.
			leaf.view = null;
			const opening = proceed(next);
			if (stays && next) {
				// The new page is in the tab by now. Obsidian waits only for what it loads.
				stays();
				const { kept } = this;
				const leave = (): void => {
					if (this.kept === kept && kept) for (const spot of kept.scrolls) Object.assign(spot, { top: spot.el.scrollTop, left: spot.el.scrollLeft });
					view.containerEl.remove();
				};
				if (next.containerEl.parentElement !== leaf.containerEl || !this.host.hold?.(leaf, next, leave)) leave();
			}
			return opening;
		});
		// Obsidian is filling the hub's view after all, so the list is on its way out.
		if (this.kept?.view !== view) for (const hub of hubs) hub.leave();
		return result;
	}

	/** Run Obsidian's open so that the hub's own view is the one that opens. */
	back<T>(leaf: KeeperLeaf, open: () => T): T {
		this.host.release?.();
		const { kept } = this;
		const note = leaf.view;
		if (!kept || !note || kept.leaf !== leaf) return open();
		return this.steer(leaf, note, kept.view, open, async (next, proceed) => {
			if (next !== kept.view) return proceed(next);
			this.kept = null;
			const { view } = kept;
			if (kept.allowNoFile === undefined) delete view.allowNoFile;
			else view.allowNoFile = kept.allowNoFile;
			if (note.containerEl.parentElement === leaf.containerEl) note.containerEl.replaceWith(view.containerEl);
			else leaf.containerEl.append(view.containerEl);
			leaf.view = view;
			for (const { el, top, left } of kept.scrolls) {
				el.scrollTop = top;
				el.scrollLeft = left;
			}
			try {
				// Obsidian tells only the views on the page that the window has another size.
				if (sizeOf(leaf) !== kept.size) view.onResize?.();
				this.host.landing(leaf);
				for (const hub of kept.hubs) hub.back(kept.touched);
			} catch (error) {
				console.error('RV Locator: the hub came back but could not refresh.', error);
			}
			await closeQuietly(note);
			return view;
		});
	}

	/** This tab shows the same hub built anew, so the one that waited is not needed. */
	replaced(leaf: KeeperLeaf, path: string): void {
		if (this.waits(leaf, path)) this.drop();
	}

	/** A tab that was closed, or a hub file that was deleted, takes its view along. */
	sweep(): void {
		const { kept } = this;
		if (kept && (!kept.view.file || !this.host.leaves().includes(kept.leaf))) this.drop();
	}

	/** Close the hub that waits. The plugin unload ends here too. */
	drop(): void {
		this.host.release?.();
		const { kept } = this;
		this.kept = null;
		if (kept) void closeQuietly(kept.view);
	}

	private sound(leaf: KeeperLeaf): boolean {
		return !leaf.working && leaf.view != null && isFn(leaf.open) && isFn(leaf.getHistoryState)
			&& isFn(leaf.view.getViewType) && isFn(leaf.view.close) && leaf.view.containerEl?.parentElement === leaf.containerEl
			&& isFn(this.host.makers()?.getViewCreatorByType);
	}

	/**
	 * `shown` reads as another type, `maker` (when given) is what the next view is
	 * made from, and `opened` runs in place of `leaf.open`. All of it is undone
	 * before the first await, whether or not Obsidian got that far.
	 */
	private steer<T>(
		leaf: KeeperLeaf,
		shown: KeptView,
		maker: KeptView | null,
		open: () => T,
		opened: (next: KeptView | null, proceed: (next: KeptView | null) => Promise<unknown>) => Promise<unknown>,
	): T {
		const makers = this.host.makers();
		// The entry for the back button is read after the type, so it is taken now.
		const page = leaf.getHistoryState();
		const undo = [
			stand(shown, 'getViewType', () => OTHER_VIEW),
			stand(leaf, 'getHistoryState', () => page),
		];
		if (makers && maker) undo.push(stand(makers, 'getViewCreatorByType', () => () => maker));
		const settle = (): void => { for (const step of undo.splice(0)) step(); };
		undo.push(stand(leaf, 'open', (next: KeptView | null) => {
			settle();
			return opened(next, (view) => leaf.open(view));
		}));
		try {
			return open();
		} finally {
			settle();
		}
	}
}
