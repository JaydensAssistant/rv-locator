import { setIcon } from 'obsidian';
import { SORT_PRESETS, presetOf, sortArrow, sortPresetChipLabel, type SortPreset } from './active-layout';
import { appendAppSlot } from './app-bar';
import { horizontalScrollDelta } from './sort-pills';
import { FILTERS, filterChanged, filterValue, type FilterId, type FilterValues } from './status';
import type { NearbySortPreference } from './types';

/**
 * What fills the strip in the dock's place: the sorts, or the filters. On the
 * iPhone both use the dock's own shell and slots (styles.css), so a button here
 * is exactly where a dock button was. The buttons are made once and updated in
 * place, so a tap keeps its press and the row keeps its scroll.
 */

export type StripKind = 'sort' | 'filter';

const SORT_ICONS: Record<SortPreset['id'], string> = {
	urgency: 'siren',
	distance: 'ruler',
	priority: 'gauge',
	spoke: 'message-circle',
	attempted: 'clock',
	met: 'door-open',
};

export function sortPresetIcon(id: SortPreset['id']): string {
	return SORT_ICONS[id];
}

/** The arrow sits beside the word without moving it. Null takes it away. */
export function paintArrow(label: HTMLElement, arrow: 'arrow-up' | 'arrow-down' | null): void {
	const found = label.querySelector<HTMLElement>(':scope > .rv-dock-arrow');
	if (found?.dataset.rvArrow === arrow) return;
	found?.remove();
	if (!arrow) return;
	const mark = label.ownerDocument.createElement('span');
	mark.className = 'rv-dock-arrow';
	mark.dataset.rvArrow = arrow;
	mark.setAttribute('aria-hidden', 'true');
	setIcon(mark, arrow);
	label.appendChild(mark);
}

function setWord(button: HTMLElement, word: string): void {
	const label = button.querySelector<HTMLElement>('.rv-app-label');
	if (!label) return;
	const text = label.firstChild;
	if (text?.nodeType === 3) {
		if (text.nodeValue !== word) text.nodeValue = word;
	} else label.prepend(word);
}

function slot(host: HTMLElement, word: string, icon: string, tap: () => void): HTMLButtonElement {
	const button = appendAppSlot(host, word, icon);
	button.addEventListener('click', (event) => {
		event.preventDefault();
		tap();
	});
	return button;
}

/** True when the strip was empty or held the other kind. */
function takeOver(host: HTMLElement, kind: StripKind): boolean {
	if (host.dataset.rvStrip === kind && host.childElementCount > 0) return false;
	host.dataset.rvStrip = kind;
	host.replaceChildren();
	return true;
}

export interface SortStripHost {
	pick(preset: SortPreset): void;
	close(): void;
}

/** Close stays. The six sorts scroll beside it, four at a time. */
export function paintSortStrip(host: HTMLElement, sort: NearbySortPreference, on: SortStripHost): HTMLElement {
	const fresh = takeOver(host, 'sort');
	if (fresh) {
		slot(host, 'Close', 'x', () => { on.close(); });
		const view = host.ownerDocument.createElement('div');
		view.className = 'rv-strip-view';
		const row = host.ownerDocument.createElement('div');
		row.className = 'rv-strip-scroll rv-app-bar';
		for (const preset of SORT_PRESETS) {
			slot(row, preset.short, SORT_ICONS[preset.id], () => { on.pick(preset); }).dataset.rvSort = preset.id;
		}
		view.appendChild(row);
		for (const [side, icon] of [['left', 'chevron-left'], ['right', 'chevron-right']] as const) {
			const cue = host.ownerDocument.createElement('span');
			cue.className = `rv-strip-cue is-${side}`;
			cue.setAttribute('aria-hidden', 'true');
			setIcon(cue, icon);
			view.appendChild(cue);
		}
		host.appendChild(view);
		row.addEventListener('scroll', () => { markMore(view, row); }, { passive: true });
		row.addEventListener('wheel', (event) => {
			if (row.scrollWidth <= row.clientWidth) return;
			const delta = horizontalScrollDelta(event.deltaX, event.deltaY, event.shiftKey);
			if (!delta) return;
			event.preventDefault();
			row.scrollLeft += delta;
		}, { passive: false });
	}
	const row = host.querySelector<HTMLElement>('.rv-strip-scroll') ?? host;
	const current = presetOf(sort);
	let chosen: HTMLElement | null = null;
	for (const preset of SORT_PRESETS) {
		const button = row.querySelector<HTMLElement>(`[data-rv-sort="${preset.id}"]`);
		const label = button?.querySelector<HTMLElement>('.rv-app-label');
		if (!button || !label) continue;
		const active = preset.id === current?.id;
		if (active) chosen = button;
		button.classList.toggle('is-on', active);
		button.setAttribute('aria-pressed', active ? 'true' : 'false');
		button.setAttribute('aria-label', active ? sortPresetChipLabel(preset, sort.direction) : preset.short);
		paintArrow(label, active ? sortArrow(preset, sort.direction) : null);
	}
	// Before the first frame, so the strip opens where it stays.
	if (fresh && chosen) row.scrollLeft = scrollToShow(row.scrollLeft, row.clientWidth, chosen.offsetLeft - row.offsetLeft, chosen.offsetWidth);
	if (row.parentElement) markMore(row.parentElement, row);
	return row;
}

/** The least scroll that shows the whole slot. */
export function scrollToShow(at: number, room: number, left: number, width: number): number {
	if (left < at) return Math.max(0, left);
	return left + width > at + room ? left + width - room : at;
}

function markMore(view: HTMLElement, row: HTMLElement): void {
	view.classList.toggle('has-left', row.scrollLeft > 1);
	view.classList.toggle('has-right', row.scrollLeft < row.scrollWidth - row.clientWidth - 1);
}

export interface FilterStripHost {
	cycle(id: FilterId): void;
	/** A filter that can do nothing now, such as Campaign with no campaign on. */
	idle(id: FilterId): boolean;
	reset(): void;
	close(): void;
}

export function paintFilterStrip(host: HTMLElement, values: FilterValues, on: FilterStripHost): void {
	if (takeOver(host, 'filter')) {
		const close = slot(host, 'Close', 'x', () => { on.close(); });
		bindHold(close, () => close.classList.contains('can-reset'), () => { on.reset(); });
		for (const filter of FILTERS) slot(host, filter.name, filter.icon, () => { on.cycle(filter.id); }).dataset.rvFilter = filter.id;
	}
	let changed = false;
	for (const { id, name } of FILTERS) {
		const button = host.querySelector<HTMLElement>(`[data-rv-filter="${id}"]`);
		if (!button) continue;
		const lit = filterChanged(id, values);
		changed ||= lit;
		setWord(button, lit ? filterValue(id, values) : name);
		button.classList.toggle('is-on', lit);
		button.classList.toggle('is-idle', on.idle(id));
		button.setAttribute('aria-label', `${name}, ${filterValue(id, values)}`);
	}
	const close = host.querySelector<HTMLElement>(':scope > .rv-app-slot');
	close?.classList.toggle('can-reset', changed);
	close?.setAttribute('aria-label', changed ? 'Close. Hold to reset the filters' : 'Close');
}

export const HOLD_MS = 600;
/** A tap is over by now, so only a hold ever shows the word Reset. */
export const HOLD_SHOWS_MS = 180;
const HOLD_SLOP_PX = 10;

/**
 * Hold Close to reset. The button says Reset and fills while it is held, so a
 * hold explains itself before it does anything. A finger that slides off does
 * nothing. One that lets go early closes, as a tap does.
 */
export function bindHold(button: HTMLElement, ready: () => boolean, fire: () => void): void {
	const view = button.ownerDocument.defaultView;
	if (!view) return;
	let at: { id: number; x: number; y: number } | null = null;
	let show = 0;
	let end = 0;
	/** This press is used up. The click it ends in is not a tap on Close. */
	let spent = false;
	const rest = (): void => {
		view.clearTimeout(show);
		view.clearTimeout(end);
		at = null;
		if (!button.classList.contains('is-holding')) return;
		button.classList.remove('is-holding');
		setWord(button, 'Close');
		swapIcon(button, 'x');
	};
	button.addEventListener('pointerdown', (event) => {
		rest();
		spent = false;
		if (!event.isPrimary || event.button > 0 || !ready()) return;
		at = { id: event.pointerId, x: event.clientX, y: event.clientY };
		show = view.setTimeout(() => {
			button.classList.add('is-holding');
			setWord(button, 'Reset');
			swapIcon(button, 'rotate-ccw');
		}, HOLD_SHOWS_MS);
		end = view.setTimeout(() => {
			spent = true;
			fire();
		}, HOLD_MS);
	});
	button.addEventListener('pointermove', (event) => {
		if (!at || event.pointerId !== at.id || Math.hypot(event.clientX - at.x, event.clientY - at.y) <= HOLD_SLOP_PX) return;
		spent = true;
		rest();
	});
	// The word stays up after the reset until the finger leaves. Let go before that, and it was a slow tap on Close.
	for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) button.addEventListener(type, rest);
	button.addEventListener('contextmenu', (event) => { event.preventDefault(); });
	button.addEventListener('click', (event) => {
		if (!spent) return;
		spent = false;
		event.preventDefault();
		event.stopImmediatePropagation();
	}, true);
}

function swapIcon(button: HTMLElement, icon: string): void {
	// `setIcon` empties what it draws in, and the word is in the button.
	const draft = button.ownerDocument.createElement('span');
	setIcon(draft, icon);
	const drawn = draft.querySelector('svg');
	if (!drawn) return;
	button.querySelector(':scope > svg')?.remove();
	button.prepend(drawn);
}
