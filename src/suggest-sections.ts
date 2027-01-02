/** Rows and headings of a long banded list are drawn at fixed heights, so an undrawn one still has its place. */
export const SECTION_ROW_PX = 40;
export const SECTION_HEAD_PX = 24;
/** Rows this far above and below the view are drawn before they are scrolled to. */
const FILL_AHEAD_PX = 1600;
/** A finger that lands while the list still moves stops the list. It is not a choice. */
const SCROLL_SETTLE_MS = 120;

export interface SuggestSectionRow {
	value: string;
	text: string;
	/** Drawn at the end of a row that is not a real choice, in red with an x. */
	note?: string;
	checked?: boolean;
}

export interface SuggestSection {
	label: string;
	rows: readonly SuggestSectionRow[];
}

export interface SectionList {
	/** Lay out new sections from the top. Returns how many rows there are. */
	draw: (sections: readonly SuggestSection[]) => number;
	/** Draw the rows near the view. */
	fill: () => void;
	/** The tallest height up to `room` that cuts no row. */
	wholeRows: (room: number) => number;
	/** Move the highlight by one row, scrolling to it. */
	move: (by: number) => void;
	highlighted: () => string | null;
}

interface SectionBox {
	section: SuggestSection;
	top: number;
	height: number;
	first: number;
	rows: HTMLElement;
	filled: boolean;
}

/**
 * A banded list of any length. Every section has a box of its exact height from the start,
 * and its rows are added when it comes near the view. The panel has one listener for them all.
 */
export function mountSectionList(panel: HTMLElement, onPick: (value: string) => void): SectionList {
	const doc = panel.ownerDocument;
	let boxes: SectionBox[] = [];
	let count = 0;
	let at = -1;
	let scrolledAt = -Infinity;
	let stoppedScroll = false;
	panel.classList.add('is-sections');
	panel.style.setProperty('--rv-section-row', `${SECTION_ROW_PX}px`);
	panel.style.setProperty('--rv-section-head', `${SECTION_HEAD_PX}px`);

	const span = (cls: string, text: string): HTMLElement => {
		const el = doc.createElement('span');
		el.className = cls;
		el.textContent = text;
		return el;
	};
	const paintRow = (row: SuggestSectionRow): HTMLElement => {
		const el = doc.createElement('button');
		el.type = 'button';
		el.tabIndex = -1;
		el.className = 'rv-suggest-option';
		el.dataset.value = row.value;
		if (!row.checked) {
			el.textContent = row.text;
			return el;
		}
		el.classList.add('is-checked');
		el.append(span('rv-section-text', row.text));
		if (row.note) {
			el.classList.add('is-invalid');
			el.append(span('rv-section-note', row.note));
		}
		const mark = span('rv-suggest-check', row.note ? '×' : '✓');
		mark.setAttribute('aria-hidden', 'true');
		el.append(mark);
		el.setAttribute('aria-label', [`Remove ${row.text}`, row.note].filter(Boolean).join(', '));
		return el;
	};
	const fillBox = (box: SectionBox): void => {
		if (box.filled) return;
		box.filled = true;
		box.rows.append(...box.section.rows.map(paintRow));
	};
	const fill = (): void => {
		const from = panel.scrollTop - FILL_AHEAD_PX;
		const to = panel.scrollTop + panel.clientHeight + FILL_AHEAD_PX;
		for (const box of boxes) {
			if (box.top > to) break;
			if (box.top + box.height >= from) fillBox(box);
		}
	};
	const rowAt = (index: number): { box: SectionBox; el: Element | undefined; top: number } | null => {
		const box = boxes.find((item) => index >= item.first && index < item.first + item.section.rows.length);
		if (!box) return null;
		fillBox(box);
		return { box, el: box.rows.children[index - box.first], top: box.top + SECTION_HEAD_PX + (index - box.first) * SECTION_ROW_PX };
	};

	panel.addEventListener('scroll', () => {
		scrolledAt = performance.now();
		fill();
	}, { passive: true });
	// The field keeps its focus, so the phone keyboard does not drop and move the row under the finger.
	const keepFocus = (event: Event): void => {
		if (event.target !== panel) event.preventDefault();
	};
	panel.addEventListener('mousedown', keepFocus);
	panel.addEventListener('pointerdown', (event) => {
		stoppedScroll = performance.now() - scrolledAt < SCROLL_SETTLE_MS;
		keepFocus(event);
	});
	panel.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (stoppedScroll) {
			stoppedScroll = false;
			return;
		}
		// Settings can be a window of their own, where `instanceof Element` is false for a real one.
		const row = (event.target as Element | null)?.closest<HTMLElement>('.rv-suggest-option');
		const value = row?.dataset.value;
		if (value) onPick(value);
	});

	return {
		draw: (sections) => {
			boxes = [];
			count = 0;
			at = -1;
			let top = 0;
			const shell = doc.createDocumentFragment();
			for (const section of sections) {
				if (section.rows.length === 0) continue;
				const height = SECTION_HEAD_PX + section.rows.length * SECTION_ROW_PX;
				const el = doc.createElement('div');
				el.className = 'rv-suggest-section';
				el.style.height = `${height}px`;
				el.setAttribute('role', 'group');
				el.setAttribute('aria-label', section.label);
				const head = doc.createElement('div');
				head.className = 'rv-suggest-band';
				head.textContent = section.label;
				const rows = doc.createElement('div');
				rows.className = 'rv-section-rows';
				el.append(head, rows);
				shell.appendChild(el);
				boxes.push({ section, top, height, first: count, rows, filled: false });
				top += height;
				count += section.rows.length;
			}
			panel.replaceChildren(shell);
			panel.scrollTop = 0;
			return count;
		},
		fill,
		wholeRows: (room) => {
			let used = 0;
			for (const box of boxes) {
				if (box.top + box.height <= room) {
					used = box.top + box.height;
					continue;
				}
				const rows = Math.floor((room - box.top - SECTION_HEAD_PX) / SECTION_ROW_PX);
				if (rows > 0) used = box.top + SECTION_HEAD_PX + rows * SECTION_ROW_PX;
				break;
			}
			return used;
		},
		move: (by) => {
			if (count === 0) return;
			rowAt(at)?.el?.classList.remove('is-highlighted');
			at = Math.max(0, Math.min(count - 1, at + by));
			const next = rowAt(at);
			if (!next) return;
			next.el?.classList.add('is-highlighted');
			if (next.top < panel.scrollTop) panel.scrollTop = at === next.box.first ? next.box.top : next.top;
			else if (next.top + SECTION_ROW_PX > panel.scrollTop + panel.clientHeight) panel.scrollTop = next.top + SECTION_ROW_PX - panel.clientHeight;
			fill();
		},
		highlighted: () => {
			const box = boxes.find((item) => at >= item.first && at < item.first + item.section.rows.length);
			return box?.section.rows[at - box.first]?.value ?? null;
		},
	};
}
