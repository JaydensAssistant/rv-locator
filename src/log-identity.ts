import { parseLogBullet } from './schedule';
import { parseFrontmatterDateTime } from './visit-editor';

/**
 * New RV used to end the first Log entry with the name and address. It no
 * longer does. Old entries keep the text in the file, and it is hidden on
 * screen. The parser still reads the long form.
 */

export interface LogNoteFacts {
	met: string;
	address: string;
}

/** `— success`, an optional `with Name`, then exactly a name part and an address part. */
const IDENTITY = /[—–-]\s+success(?:\s+with\s+(?:(?!\s+[—–-]\s).)+)?(\s+—\s+(?:(?!\s+—\s).)+?\s+—\s+(?!covered\s)((?:(?!\s+—\s).)+?))(?:\s+—(?:\s+covered\s.*)?)?\s*$/i;

function plain(value: string): string {
	return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The name and address in one entry, exactly as written, or null. Only when the
 * entry is the visit the note was made with: its minute is Met, or the address
 * is the note's own. Anything else a person typed stays on screen.
 */
export function logIdentityText(entry: string, facts: LogNoteFacts): string | null {
	const match = IDENTITY.exec(entry);
	const text = match?.[1];
	if (!text) return null;
	const address = plain(match[2] ?? '');
	if (address !== '' && address === plain(facts.address)) return text;
	const when = parseLogBullet(entry.trim().startsWith('-') || entry.trim().startsWith('>') ? entry : `- ${entry}`)?.when;
	const met = parseFrontmatterDateTime(facts.met);
	if (!when || !met) return null;
	return Math.floor(when.getTime() / 60_000) === Math.floor(met.getTime() / 60_000) ? text : null;
}
