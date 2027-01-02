import { domInstanceOf } from './dom';

export const NOTES_MIN_LINES = 1;
export const NOTES_MAX_LINES = 5;

const NOTES_SELECTOR = '.rv-dashboard textarea, textarea.rv-native-notes-area';

export interface NotesMeasure {
	/** `scrollHeight` with the box at its smallest, padding included. */
	scrollHeight: number;
	lineHeight: number;
	paddingY: number;
	borderY: number;
	borderBox: boolean;
}

/**
 * Height for a visit notes box: one line when empty, growing with the text
 * up to five lines. Past five lines the box scrolls instead of growing.
 */
export function notesBoxHeight(measure: NotesMeasure): { height: number; scroll: boolean } {
	const line = measure.lineHeight > 0 ? measure.lineHeight : 20;
	const content = Math.max(0, measure.scrollHeight - measure.paddingY);
	const min = line * NOTES_MIN_LINES;
	const max = line * NOTES_MAX_LINES;
	const inner = Math.min(max, Math.max(min, content));
	const scroll = content > max + 1;
	const height = measure.borderBox ? inner + measure.paddingY + measure.borderY : inner;
	return { height: Math.ceil(height), scroll };
}

export function isNotesBox(target: EventTarget | null): target is HTMLTextAreaElement {
	return domInstanceOf(target, HTMLTextAreaElement) && (
		target.classList.contains('rv-native-notes-area') || target.closest('.rv-dashboard') != null
	);
}

interface BoxStyle {
	lineHeight: number;
	paddingY: number;
	borderY: number;
	borderBox: boolean;
}

/** Every notes box on a page is styled alike, so one is read for all of them in the same turn. */
let turnStyles: Map<string, BoxStyle> | null = null;

function boxStyle(area: HTMLTextAreaElement): BoxStyle {
	if (!turnStyles) {
		turnStyles = new Map();
		queueMicrotask(() => { turnStyles = null; });
	}
	const key = `${area.className} ${area.closest('.cm-scroller') ? 'editor' : 'reading'}`;
	const known = turnStyles.get(key);
	if (known) return known;
	const style = getComputedStyle(area);
	const fontSize = parseFloat(style.fontSize) || 16;
	const read: BoxStyle = {
		lineHeight: parseFloat(style.lineHeight) || fontSize * 1.45,
		paddingY: (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0),
		borderY: (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0),
		borderBox: style.boxSizing === 'border-box',
	};
	turnStyles.set(key, read);
	return read;
}

function setBox(area: HTMLTextAreaElement, style: BoxStyle, scrollHeight: number): void {
	const fit = notesBoxHeight({ scrollHeight, ...style });
	const height = `${fit.height}px`;
	const overflowY = fit.scroll ? 'auto' : 'hidden';
	if (area.style.height !== height || area.style.overflowY !== overflowY) area.setCssStyles({ height, overflowY });
}

/** Fit notes boxes to their text, with one layout for all of them. The scroll position of the note is kept. */
function fitBoxes(areas: readonly HTMLTextAreaElement[]): void {
	const jobs: { area: HTMLTextAreaElement; style: BoxStyle }[] = [];
	for (const area of areas) {
		if (!area.isConnected) continue;
		const style = boxStyle(area);
		// An empty box is one line. Nothing has to be measured.
		if (area.value.length === 0) setBox(area, style, style.lineHeight + style.paddingY);
		else jobs.push({ area, style });
	}
	if (jobs.length === 0) return;
	const scrolls = new Map<Element, number>();
	for (const { area } of jobs) {
		const scroller = area.closest('.markdown-preview-view, .cm-scroller');
		if (scroller && !scrolls.has(scroller)) scrolls.set(scroller, scroller.scrollTop);
	}
	for (const { area } of jobs) area.setCssStyles({ height: '0px', overflowY: 'hidden' });
	const heights = jobs.map(({ area }) => area.scrollHeight);
	jobs.forEach(({ area, style }, index) => { setBox(area, style, heights[index] ?? 0); });
	for (const [scroller, top] of scrolls) if (scroller.scrollTop !== top) scroller.scrollTop = top;
}

/** Fit one notes box to its text. */
export function fitNotesBox(area: HTMLTextAreaElement): void {
	fitBoxes([area]);
}

/** Grow or shrink every visit notes box under these roots. */
export function fitNotesBoxes(...roots: ParentNode[]): void {
	const areas = new Set<HTMLTextAreaElement>();
	for (const root of roots) {
		root.querySelectorAll(NOTES_SELECTOR).forEach((area) => {
			if (domInstanceOf(area, HTMLTextAreaElement)) areas.add(area);
		});
		if (domInstanceOf(root, HTMLTextAreaElement) && root.matches(NOTES_SELECTOR)) areas.add(root);
	}
	fitBoxes([...areas]);
}
