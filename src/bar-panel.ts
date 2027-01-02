export type BarPanelKind = 'search' | 'sort' | 'filter';

interface OpenPanel {
	kind: BarPanelKind;
	owner: object;
	close: () => void;
}

/**
 * The one panel in the strip: search, sort, filter, or nothing. The strip, the hub view,
 * and the tray each used to remember this for themselves and could disagree.
 */
export class BarPanel {
	private panel: OpenPanel | null = null;

	get kind(): BarPanelKind | null {
		return this.panel?.kind ?? null;
	}

	/** Whatever else is open closes first. */
	open(kind: BarPanelKind, owner: object, close: () => void): void {
		const before = this.panel;
		this.panel = { kind, owner, close };
		if (before && (before.kind !== kind || before.owner !== owner)) before.close();
	}

	close(): void {
		const before = this.panel;
		this.panel = null;
		before?.close();
	}

	/** The panel closed by itself. A panel opened since then stays. */
	closed(kind: BarPanelKind, owner: object): void {
		if (this.panel?.kind === kind && this.panel.owner === owner) this.panel = null;
	}

	heldByOther(kind: BarPanelKind, owner: object): boolean {
		return this.panel?.kind === kind && this.panel.owner !== owner;
	}

	heldBy(owner: object): boolean {
		return this.panel?.owner === owner;
	}
}
