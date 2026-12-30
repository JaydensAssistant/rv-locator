/** The top visible card of the hub list, kept across a map that opens or closes. */

export interface ListPlace {
	/** Empty when no card is on screen. Then only `top` counts. */
	path: string;
	/** The card's top edge, down from the top of the list. */
	offset: number;
	top: number;
}

function cards(scroll: HTMLElement): HTMLElement[] {
	return Array.from(scroll.querySelectorAll<HTMLElement>('.rv-locator-card[data-rv-path]'));
}

/** Null while the list has no box, such as under a full screen map. */
export function readListPlace(scroll: HTMLElement): ListPlace | null {
	if (scroll.clientHeight < 2) return null;
	const edge = scroll.getBoundingClientRect().top;
	const top = scroll.scrollTop;
	for (const card of cards(scroll)) {
		const rect = card.getBoundingClientRect();
		if (rect.height > 0 && rect.bottom > edge + 1) return { path: card.dataset.rvPath ?? '', offset: rect.top - edge, top };
	}
	return { path: '', offset: 0, top };
}

/** The same card goes back to the same place. Near the end of the list the browser stops short. */
export function applyListPlace(scroll: HTMLElement, place: ListPlace): void {
	if (scroll.clientHeight < 2) return;
	const card = place.path ? cards(scroll).find((item) => item.dataset.rvPath === place.path) : undefined;
	const rect = card?.getBoundingClientRect();
	const next = rect && rect.height > 0
		? scroll.scrollTop + rect.top - scroll.getBoundingClientRect().top - place.offset
		: place.top;
	if (Math.abs(next - scroll.scrollTop) > 0.5) scroll.scrollTop = next;
}
