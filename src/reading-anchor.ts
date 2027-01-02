const SPACER = 'rv-reading-anchor';

/**
 * Everything that can scroll a note. `.view-content` does while a stacked map
 * is open. The preview or the editor inside it does the rest of the time. The
 * mode that is not on screen has no box, so it is left out.
 */
function noteScrollers(content: HTMLElement): HTMLElement[] {
	const view = content.querySelector(':scope > .view-content');
	if (!(view instanceof HTMLElement)) return [];
	const inner = view.querySelectorAll<HTMLElement>(':scope > .markdown-reading-view > .markdown-preview-view, :scope > .markdown-source-view > .cm-editor > .cm-scroller');
	return [view, ...Array.from(inner).filter((el) => el.clientHeight > 0)];
}

function canScroll(el: HTMLElement): boolean {
	if (el.scrollHeight <= el.clientHeight + 1) return false;
	const overflow = el.ownerDocument.defaultView?.getComputedStyle(el).overflowY ?? '';
	return overflow === 'auto' || overflow === 'scroll';
}

/** The element that scrolls the note right now. Null when the note fits its pane. */
export function noteReadingScroller(content: HTMLElement): HTMLElement | null {
	return noteScrollers(content).reverse().find(canScroll) ?? null;
}

/** The first block at the top of a reading view. The editor reuses its line elements, so it has none. */
function topBlock(scroller: HTMLElement, edge: number): { el: HTMLElement; offset: number } | null {
	for (const el of Array.from(scroller.querySelectorAll<HTMLElement>('.markdown-preview-sizer > div'))) {
		const rect = el.getBoundingClientRect();
		if (rect.height > 0 && rect.bottom > edge + 1) return { el, offset: rect.top - edge };
	}
	return null;
}

/**
 * Remember what is at the top of a note before its map opens or closes. The
 * scroll moves to another element then, so the offset is carried over to the
 * one that scrolls now. Calling the result puts the same line back. It does
 * not focus or scroll a notes box.
 */
export function keepNotePlace(content: HTMLElement): (() => void) | null {
	const before = noteScrollers(content);
	const pane = before[0];
	if (!pane) return null;
	const top = before.reduce((sum, el) => sum + el.scrollTop, 0);
	const mark = top > 0 ? topBlock(pane, pane.getBoundingClientRect().top) : null;
	return () => {
		const target = noteReadingScroller(content);
		for (const el of noteScrollers(content)) {
			if (el === target) continue;
			el.querySelector(`:scope > .${SPACER}`)?.remove();
			if (el.scrollTop !== 0) el.scrollTop = 0;
		}
		if (!target) return;
		if (target.classList.contains('cm-scroller')) {
			// Its children sit in a row, so there is no room for a spacer. The end of the note clamps.
			if (target.scrollTop !== top) target.scrollTop = top;
			return;
		}
		applyReadingPlace(target, top);
		if (!mark?.el.isConnected) return;
		const rect = mark.el.getBoundingClientRect();
		const drift = rect.top - pane.getBoundingClientRect().top - mark.offset;
		if (rect.height > 0 && Math.abs(drift) > 1) applyReadingPlace(target, Math.max(0, target.scrollTop + drift));
	};
}

/**
 * Scroll to `top`. When the grown viewport would clamp it, a spacer keeps the
 * old offset legal.
 */
export function applyReadingPlace(scroller: HTMLElement, top: number): void {
	const existing = scroller.querySelector(':scope > .rv-reading-anchor');
	const extra = existing instanceof HTMLElement ? spacerPx(existing) : 0;
	const natural = Math.max(0, scroller.scrollHeight - extra - scroller.clientHeight);
	if (top > natural + 0.5) {
		const spacer = existing instanceof HTMLElement ? existing : scroller.ownerDocument.createElement('div');
		spacer.className = SPACER;
		spacer.setAttribute('aria-hidden', 'true');
		const height = `${Math.ceil(top - natural)}px`;
		if (spacer.style.height !== height) spacer.style.height = height;
		if (!spacer.isConnected) scroller.appendChild(spacer);
	} else if (existing instanceof HTMLElement) {
		existing.remove();
	}
	if (scroller.scrollTop !== top) scroller.scrollTop = top;
}

function spacerPx(el: HTMLElement): number {
	if (el.offsetHeight > 0) return el.offsetHeight;
	const parsed = parseFloat(el.style.height);
	return Number.isFinite(parsed) ? parsed : 0;
}
