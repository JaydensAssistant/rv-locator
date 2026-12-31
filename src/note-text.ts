/**
 * The words of the return visit notes, for the hub search. A note is read once,
 * when search first opens, and again only after it changes. A keystroke looks
 * at this copy and never at the vault.
 */
import { hubTermKind, matchesHubSearch, type HubSearchFields } from './glance-search';
import { isControlText } from './note-marks';

export interface NoteWords {
	/** What a person wrote, on one line. */
	text: string;
	/** The same length as `text`, so a place in one is the same place in the other. */
	folded: string;
}

export interface SnippetPart {
	text: string;
	hit: boolean;
}

/** Lowercase, plain letters and plain quotes. Every character stays in its place. */
export function foldText(text: string): string {
	let out = '';
	for (const unit of text.split('')) {
		const plain = unit.normalize('NFD').charAt(0).toLowerCase();
		if (unit === '\u2019' || unit === '\u2018') out += "'";
		else if (unit === '\u201c' || unit === '\u201d') out += '"';
		else out += plain.length === 1 ? plain : unit;
	}
	return out;
}

const PLUGIN_BLOCK = /\[!hubnav\]|\]\s*[+-]?\s*Return Suggestions|\bAttempt Log\b/i;
const PLUGIN_HEADING = /^(?:recent notes|older visits|earlier visits|notes):?$|—\s+\p{L}{3,}\.?\s+\d{1,2},?\s+\d{4}/iu;

/** Leaves out the buttons, fields, tables of attempts, and headings the plugin writes. */
export function writtenText(body: string): string {
	const kept: string[] = [];
	let quote: string[] = [];
	let fence = '';
	const endQuote = (): void => {
		if (quote.length > 0 && !isControlText(quote.join('\n')) && !PLUGIN_BLOCK.test(quote.join('\n'))) {
			for (const line of quote) kept.push(line.replace(/^(?:\s*>)+\s?/, '').replace(/^\[![^\]]*\][+-]?\s*/, ''));
		}
		quote = [];
	};
	for (const line of body.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').split(/\r?\n/)) {
		const bare = line.replace(/^(?:\s*>)+\s?/, '').trim();
		const mark = /^(`{3,}|~{3,})/.exec(bare)?.[1];
		if (fence) {
			if (mark && mark.startsWith(fence)) fence = '';
			continue;
		}
		if (mark) {
			fence = mark;
			continue;
		}
		if (/^\s*>/.test(line)) {
			quote.push(line);
			continue;
		}
		endQuote();
		if (!bare || isControlText(bare) || /^(?:-{3,}|\*{3,}|_{3,})$/.test(bare)) continue;
		const heading = /^#{1,6}\s+(.*)$/.exec(bare)?.[1];
		if (heading != null && PLUGIN_HEADING.test(heading.trim())) continue;
		kept.push(heading ?? bare);
	}
	endQuote();
	return kept.map(plainLine).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function plainLine(line: string): string {
	return line
		.replace(/%%.*?%%|<!--.*?-->|<[^>]+>/g, ' ')
		.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/, '')
		.replace(/\*\*|__|~~|==|`/g, '')
		.trim();
}

/** Visit notes are saved as properties and shown in the note, so they count as its text. */
export function noteWords(body: string, frontmatter: Record<string, unknown> | null): NoteWords {
	const parts: string[] = [];
	for (const [key, value] of Object.entries(frontmatter ?? {})) {
		if (/notes/i.test(key) && typeof value === 'string') parts.push(value.replace(/\s+/g, ' ').trim());
	}
	parts.push(writtenText(body));
	const text = parts.filter(Boolean).join(' · ');
	return { text, folded: foldText(text) };
}

type Load = (path: string) => Promise<{ body: string; frontmatter: Record<string, unknown> | null } | null>;

const READS_AT_ONCE = 24;

export class NoteTextIndex {
	private words = new Map<string, NoteWords>();
	private asked = new Map<string, number>();
	private stamp = 0;

	constructor(private readonly load: Load) {}

	get(path: string): NoteWords | null {
		return this.words.get(path) ?? null;
	}

	/** Reads the notes it has not read yet. True when it read any. */
	async warm(paths: readonly string[]): Promise<boolean> {
		const missing = [...new Set(paths)].filter((path) => !this.words.has(path) && !this.asked.has(path));
		for (let from = 0; from < missing.length; from += READS_AT_ONCE) {
			await Promise.all(missing.slice(from, from + READS_AT_ONCE).map((path) => this.read(path)));
		}
		return missing.length > 0;
	}

	/** The note changed. The old words stay until the new ones are here. */
	changed(path: string): Promise<void> {
		return this.words.has(path) || this.asked.has(path) ? this.read(path) : Promise.resolve();
	}

	forget(path: string): void {
		this.words.delete(path);
		this.asked.delete(path);
	}

	private async read(path: string): Promise<void> {
		const mine = ++this.stamp;
		this.asked.set(path, mine);
		const note = await this.load(path).catch(() => null);
		// A newer read, or a deleted note, has the last word.
		if (this.asked.get(path) !== mine) return;
		this.asked.delete(path);
		// A note that cannot be read holds nothing, so typing does not ask for it again.
		this.words.set(path, note ? noteWords(note.body, note.frontmatter) : { text: '', folded: '' });
	}
}

export type SearchHit = 'title' | 'body' | null;

function wordsOf(raw: string): string[] {
	return foldText(raw).trim().split(/\s+/).filter(Boolean);
}

/**
 * The name and the property words come first, exactly as before. After that, a
 * note counts when it holds the phrase, or every word of it. A property word
 * such as `woman` or `study` filters by that property and is not looked for in
 * the text, unless the whole phrase is there.
 */
export function searchHit(fields: HubSearchFields, words: NoteWords | null, raw: string): SearchHit {
	if (matchesHubSearch(fields, raw)) return 'title';
	const terms = wordsOf(raw);
	if (!words || terms.join('').length < 2) return null;
	if (terms.length > 1 && words.folded.includes(terms.join(' '))) return 'body';
	const inText = terms.every((term) => {
		if (matchesHubSearch(fields, term)) return true;
		return hubTermKind(term) === 'name' && words.folded.includes(term);
	});
	return inText ? 'body' : null;
}

/**
 * A name or a word from a note finds archived visits too. A search made only of
 * property words, such as `woman study`, is a way to thin out the list, and the
 * list does not have them. Asking for `inactive` does.
 */
export function searchReachesArchive(raw: string): boolean {
	return wordsOf(raw).some((term) => term === 'inactive' || hubTermKind(term) === 'name');
}

const LEAD = 24;
const LENGTH = 96;

/** The words around the first match, cut at whole words, with every match in it marked. */
export function searchSnippet(words: NoteWords, raw: string): SnippetPart[] {
	const terms = wordsOf(raw);
	const phrase = terms.join(' ');
	const whole = words.folded.indexOf(phrase);
	const needles = whole >= 0 ? [phrase] : terms.filter((term) => hubTermKind(term) === 'name' && words.folded.includes(term));
	const first = Math.min(...needles.map((needle) => words.folded.indexOf(needle)).filter((at) => at >= 0));
	if (!phrase || !Number.isFinite(first)) return [];
	const { text, folded } = words;
	let from = Math.max(0, first - LEAD);
	if (from > 0) {
		const space = text.indexOf(' ', from);
		from = space >= 0 && space < first ? space + 1 : first;
	}
	let to = Math.min(text.length, Math.max(from + LENGTH, first + (needles[0]?.length ?? 0)));
	if (to < text.length) {
		const space = text.lastIndexOf(' ', to);
		if (space > first + (needles[0]?.length ?? 0)) to = space;
	}
	const parts: SnippetPart[] = [];
	const push = (value: string, hit: boolean): void => { if (value) parts.push({ text: value, hit }); };
	push(from > 0 ? '…' : '', false);
	let at = from;
	while (at < to) {
		let next = to;
		let size = 0;
		for (const needle of needles) {
			const found = folded.indexOf(needle, at);
			if (found >= 0 && found + needle.length <= to && (found < next || (found === next && needle.length > size))) {
				next = found;
				size = needle.length;
			}
		}
		push(text.slice(at, next), false);
		if (size === 0) break;
		push(text.slice(next, next + size), true);
		at = next + size;
	}
	push(to < text.length ? '…' : '', false);
	return parts;
}
