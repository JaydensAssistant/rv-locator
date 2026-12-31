import { hubListIncludesActive } from './active-layout';
import { readProperty } from './frontmatter';
import { RV_DASHBOARD_CLASS, RV_HUB_CLASS, cssClassList, isRvDashboardNote } from './rv-note-view';

/** Any of these on a note means somebody was visited, even with no address yet. */
const VISIT_FIELDS = ['Last Spoke', 'Last Attempted', 'Met', 'Visits'] as const;

function filled(value: unknown): boolean {
	if (Array.isArray(value)) return value.some(filled);
	if (typeof value === 'string') return value.trim() !== '';
	return value != null && value !== false;
}

function typeNames(value: unknown): string[] {
	const list = Array.isArray(value) ? value : [value];
	return list.flatMap((item) => typeof item === 'string' ? [item.trim().toLowerCase().replace(/[\s_]+/g, '-')] : []);
}

/** A hub page. It can link to the return visits hub, and it is never a visit. */
export function isHubPage(read: (name: string) => unknown): boolean {
	return typeNames(read('type')).includes('hub')
		|| [...cssClassList(read('cssclasses')), ...cssClassList(read('cssclass'))].includes(RV_HUB_CLASS);
}

/**
 * Whether a note that links to the hub is itself a return visit. The link alone
 * is not enough: other hub pages and ordinary notes link there too. A visit says
 * so by its type or dashboard class, or has an address or a visit on record.
 */
export function isReturnVisitNote(read: (name: string) => unknown, addressProperty: string): boolean {
	if (isHubPage(read)) return false;
	if (typeNames(read('type')).some((name) => name === 'return-visit' || name === 'rv')) return true;
	if ([...cssClassList(read('cssclasses')), ...cssClassList(read('cssclass'))].includes(RV_DASHBOARD_CLASS)) return true;
	return filled(read(addressProperty.trim() || 'Address')) || VISIT_FIELDS.some((name) => filled(read(name)));
}

function texts(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(texts);
	return typeof value === 'string' ? [value] : [];
}

/**
 * Whether the plugin may change this note on its own. The two ways a note is
 * already known as a return visit: it carries the dashboard, or it links to the
 * hub and passes {@link isReturnVisitNote}, which is what the list shows. An
 * address, a visit count, or a Log callout alone is somebody's ordinary note.
 */
export function isReturnVisitRecord(frontmatter: Record<string, unknown> | null | undefined, addressProperty: string): boolean {
	if (!frontmatter) return false;
	const read = (name: string): unknown => readProperty(frontmatter, name);
	if (!isReturnVisitNote(read, addressProperty)) return false;
	return isRvDashboardNote(frontmatter) || hubListIncludesActive(texts(read('Hub')));
}
