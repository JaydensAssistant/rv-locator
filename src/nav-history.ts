/**
 * How many buttons Obsidian's own iPhone pill holds.
 *
 * The app draws the pill outside the page, so the page cannot measure it. Its
 * back and forward buttons follow the tab's history, and `leaf.history` is not
 * public API. The shape is checked on every read. A read that fails counts as
 * the widest pill, so the capsule is narrow and stays clear.
 */

export interface NavHistory { back: number; forward: number }

/** The two buttons that are always there. */
const BASE_ICONS = 2;
export const MAX_ICONS = 4;

export function readNavHistory(leaf: unknown): NavHistory | null {
	try {
		const history = (leaf as { history?: unknown } | null | undefined)?.history;
		if (history == null || typeof history !== 'object') return null;
		const { backHistory, forwardHistory } = history as { backHistory?: unknown; forwardHistory?: unknown };
		if (!Array.isArray(backHistory) || !Array.isArray(forwardHistory)) return null;
		return { back: backHistory.length, forward: forwardHistory.length };
	} catch {
		return null;
	}
}

/**
 * Whether the pill keeps a place for back when only forward is there has not
 * been checked on a phone. Until it is, forward counts as both.
 */
export function pillIcons(history: NavHistory | null): number {
	if (!history || history.forward > 0) return MAX_ICONS;
	return BASE_ICONS + (history.back > 0 ? 1 : 0);
}
