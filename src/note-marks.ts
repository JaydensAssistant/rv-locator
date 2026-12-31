/**
 * The two marks a return visit note carries so the plugin knows where to draw:
 * `rv-buttons` for the row of buttons, and `rv-notes:sVisit1Notes` for a visit's
 * notes box, which names the property that holds the text.
 *
 * Notes from before 1.4.0 spell the same two places the way another plugin did.
 * They are never rewritten for it, so both spellings are read everywhere. This
 * file is the only one that knows the old ones.
 */

const KEY = 'sVisit\\d+Notes';
const FIELD = `(?:rv-notes:|INPUT\\[textArea:)(${KEY})(?:\\]|(?![\\w]))`;

/** Where the buttons go in a new note. */
export const BUTTONS_MARK = '`rv-buttons`';

/** The line under a visit's heading that its notes box replaces. */
export function notesMark(property: string): string {
	return `\`rv-notes:${property}\``;
}

/** The notes property named anywhere in this text, or null. */
export function notesKeyIn(text: string): string | null {
	return new RegExp(FIELD).exec(text)?.[1] ?? null;
}

/** The notes property, when this text is that mark and nothing else. */
export function notesKeyOf(text: string): string | null {
	return new RegExp(`^['"\`]?${FIELD}['"\`]?$`).exec(text)?.[1] ?? null;
}

/** Every notes property the text names, in order. */
export function notesKeysIn(text: string): string[] {
	return Array.from(text.matchAll(new RegExp(FIELD, 'g')), (match) => match[1] ?? '').filter(Boolean);
}

/** The highest numbered notes property written in the note, or null. */
export function highestNotesKey(body: string): string | null {
	const numbers = notesKeysIn(body).map((key) => Number(/\d+/.exec(key)?.[0]));
	return numbers.length > 0 ? `sVisit${Math.max(...numbers)}Notes` : null;
}

/** The button ids a mark asks for. `all` stands for every button. Null when the text is not a button mark. */
export function buttonIdsOf(text: string, all: readonly string[]): string[] | null {
	const mark = text.trim();
	if (mark === 'rv-buttons') return [...all];
	const listed = /^BUTTON\[([^\]]*)\]$/.exec(mark)?.[1];
	return listed == null ? null : listed.split(',').map((id) => id.trim());
}

const OLD_BUTTON_ROW = /^(>[\t ]*)`(BUTTON\[[^\]]*\])`[\t ]*$/;

/** An old button row with Home and Not home that is missing one of `all`. Returns the quote mark before it. */
export function shortButtonRow(line: string, all: readonly string[]): string | null {
	const match = OLD_BUTTON_ROW.exec(line);
	const ids = match ? buttonIdsOf(match[2] ?? '', all) : null;
	if (!ids?.includes('rv-log-home') || !ids.includes('rv-log-miss')) return null;
	return all.every((id) => ids.includes(id)) ? null : match?.[1] ?? '';
}

/** A line that only holds a control: a mark, or one of the old fields. A person did not write it. */
export function isControlText(text: string): boolean {
	return /`(?:rv-buttons`|rv-notes:|(?:INPUT|VIEW|BUTTON)\[)/.test(text);
}

/** The hidden blocks above the dashboard in an old note, one per button. */
export const OLD_BUTTON_FENCE = /^```meta-bind-button[\t ]*$/;
export const OLD_BUTTON_CODE = 'code.language-meta-bind-button';

/** Tells the plugin those fields came from that a box is taken, when it is still switched on. */
export const TAKEN_CLASS = 'mb-none';
/** A field it has let go of, and one it is showing. */
export const OLD_FIELD_LEFT = '.mb-unloaded';
export const OLD_FIELD = '.mb-input';
