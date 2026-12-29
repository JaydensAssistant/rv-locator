import { RETURN_VISITS_BASE } from './hub-row';

const OWN_VIEW = /^[\t ]*(?:-[\t ]*)?type:[\t ]*["']?rv-locator-nearby-/m;

/** True when a .base file has at least one RV Locator view. */
export function baseHasRvView(text: string): boolean {
	return OWN_VIEW.test(text);
}

/**
 * Which .base files belong to the plugin, read from their text. An Inbox or
 * Books base gets no bar. Until a file is read, only the standard name counts.
 */
export class RvBaseIndex {
	private readonly known = new Map<string, boolean>();

	has(path: string): boolean {
		return this.known.get(path) ?? path.split('/').pop() === RETURN_VISITS_BASE;
	}

	/** Returns true when the answer for this file changed. */
	note(path: string, text: string): boolean {
		const before = this.has(path);
		this.known.set(path, baseHasRvView(text));
		return this.has(path) !== before;
	}

	forget(path: string): void {
		this.known.delete(path);
	}
}
