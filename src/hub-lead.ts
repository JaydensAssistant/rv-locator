/**
 * What a hub note has above its list, such as a row of links to other hubs.
 *
 * On a phone the note itself does not scroll, the list does, so that row stayed
 * pinned. A copy of it goes at the top of the list and leaves with the cards.
 * The originals belong to Obsidian, which draws them again when it likes, so
 * they stay where they are, out of sight, and get every tap made on the copy.
 */

export const LEAD_CLASS = 'rv-hub-lead';
const SOURCE_CLASS = 'rv-hub-lead-source';
/** Not content: Obsidian's own spacer, title, and properties. */
const FURNITURE = '.markdown-preview-pusher, .mod-header, .mod-frontmatter, .mod-footer, .metadata-container, .inline-title';
/** A copy of one of these would not work or would lose what is typed. */
const LIVE = '.bases-embed, .bases-view, .markdown-embed, iframe, canvas, video, audio, input, textarea, select, [contenteditable="true"]';

/** The blocks above the embed, in order. Empty when one of them cannot be copied. */
export function hubLeadSources(embed: HTMLElement): HTMLElement[] {
	if (!embed.closest('.rv-locator-full-base')) return [];
	const editor = embed.closest('.cm-content');
	const page = editor ?? embed.closest('.markdown-preview-section, .markdown-preview-sizer');
	if (!page) return [];
	const found: HTMLElement[] = [];
	for (const block of Array.from(page.children) as HTMLElement[]) {
		if (block.contains(embed)) return found.some((node) => node.matches(LIVE) || node.querySelector(LIVE)) ? [] : found;
		if (block.matches(FURNITURE)) continue;
		// In the editor a line of text stays where it can be typed in. Only drawn blocks move.
		if (editor ? !block.matches('.cm-embed-block, .cm-callout') : !block.childElementCount && !block.textContent?.trim()) continue;
		found.push(block);
	}
	return [];
}

export class HubLead {
	private el: HTMLElement | null = null;
	private sources: HTMLElement[] = [];
	private seen = '';
	private watch: MutationObserver | null = null;
	private watched: Element | null = null;

	constructor(private readonly changed: () => void) {}

	/** Match the note. True while a copy is at the top of the list. */
	sync(embed: HTMLElement, list: HTMLElement): boolean {
		this.observe(embed);
		const next = hubLeadSources(embed);
		for (const old of this.sources) if (!next.includes(old)) old.classList.remove(SOURCE_CLASS);
		this.sources = next;
		if (next.length === 0) {
			this.el?.remove();
			this.el = null;
			this.seen = '';
			return false;
		}
		for (const node of next) if (!node.classList.contains(SOURCE_CLASS)) node.classList.add(SOURCE_CLASS);
		const look = next.map((node) => node.outerHTML).join('');
		this.el ??= this.make(list.ownerDocument);
		if (look !== this.seen) {
			this.seen = look;
			this.el.replaceChildren(...next.map((node) => {
				const copy = node.cloneNode(true) as HTMLElement;
				copy.classList.remove(SOURCE_CLASS);
				copy.removeAttribute('id');
				copy.querySelectorAll('[id]').forEach((child) => { child.removeAttribute('id'); });
				return copy;
			}));
		}
		if (list.firstChild !== this.el) list.prepend(this.el);
		return true;
	}

	/** The copy that is at the top of this list now. */
	head(list: HTMLElement): HTMLElement | null {
		return this.el?.parentElement === list ? this.el : null;
	}

	release(): void {
		this.watch?.disconnect();
		this.watch = null;
		this.watched = null;
		for (const node of this.sources) node.classList.remove(SOURCE_CLASS);
		this.sources = [];
		this.el?.remove();
		this.el = null;
		this.seen = '';
	}

	private make(doc: Document): HTMLElement {
		const el = doc.createElement('div');
		el.className = LEAD_CLASS;
		for (const type of ['click', 'auxclick'] as const) el.addEventListener(type, (event) => { this.pass(event); }, true);
		return el;
	}

	/** The same tap, on the original. */
	private pass(event: MouseEvent): void {
		event.preventDefault();
		event.stopPropagation();
		const steps: number[] = [];
		// No `instanceof`: a pop-out window has its own Element.
		let node = event.target as Element | null;
		while (node && node !== this.el) {
			const { parentElement }: Element = node;
			if (!parentElement) return;
			steps.unshift(Array.from(parentElement.children).indexOf(node));
			node = parentElement;
		}
		const [first, ...rest] = steps;
		let original: Element | undefined = this.sources[first ?? -1];
		for (const step of rest) original = original?.children[step];
		if (!original) return;
		const { altKey, button, ctrlKey, detail, metaKey, shiftKey } = event;
		const Click = original.ownerDocument.defaultView?.MouseEvent ?? MouseEvent;
		original.dispatchEvent(new Click(event.type, { bubbles: true, cancelable: true, altKey, button, ctrlKey, detail, metaKey, shiftKey }));
	}

	/** Obsidian draws a block again after an edit, and late on a cold start. */
	private observe(embed: HTMLElement): void {
		const page = embed.closest('.cm-content, .markdown-preview-section, .markdown-preview-sizer');
		if (page === this.watched) return;
		this.watch?.disconnect();
		this.watched = page;
		const View = page?.ownerDocument.defaultView as (Window & { MutationObserver?: typeof MutationObserver }) | null | undefined;
		if (!page || !View?.MutationObserver) return;
		this.watch = new View.MutationObserver((records) => {
			if (records.some((record) => !embed.contains(record.target))) this.changed();
		});
		this.watch.observe(page, { childList: true, subtree: true });
	}
}

/**
 * How an embedded list sits in its note. `margin` is true when the note already
 * keeps the cards off the edge of the screen. `clear` is true when something in
 * the note is above the list, so Obsidian's round button is not over the cards.
 */
export function embedSeat(box: { left: number; right: number; top: number }, page: { left: number; right: number; top: number; scrollTop: number }, clearPx: number): { margin: boolean; clear: boolean } {
	return {
		margin: box.left - page.left >= 8 && page.right - box.right >= 8,
		clear: box.top + page.scrollTop - page.top >= clearPx,
	};
}
