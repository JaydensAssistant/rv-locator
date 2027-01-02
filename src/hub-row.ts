/** The hub every new note stores until a setting points the chip somewhere else. */
export const DEFAULT_RETURN_HUB = 'Return Visits Hub';

/** The base every hub link, chip, and Hub tab opens, until a hub note is chosen in settings. */
export const RETURN_VISITS_BASE = 'Return Visits.base';

function hubFileBase(value: string): string {
	const text = value.trim().replace(/^\[\[|\]\]$/g, '');
	return (text.split('/').pop() ?? text).replace(/\.md$/i, '');
}

/**
 * A link that names the hub note (or the base itself) opens Return Visits.base.
 * Any other chip keeps its stored target.
 */
export function hubNavigationTarget(target: string, configuredHub: string): string {
	const raw = target.trim();
	const file = hubFileBase(raw);
	if (file === RETURN_VISITS_BASE || file.toLowerCase() === RETURN_VISITS_BASE.toLowerCase()) return RETURN_VISITS_BASE;
	const configured = hubFileBase(configuredHub.trim() || DEFAULT_RETURN_HUB);
	if (file === DEFAULT_RETURN_HUB || (configured !== '' && file === configured)) return RETURN_VISITS_BASE;
	return raw;
}

/**
 * What a hub tap opens. The note chosen in settings when it exists, for the Hub
 * tab and for every chip that says Return Visits Hub. A link that names the
 * base itself still opens the base. Otherwise the base when the vault has one.
 * Without it, the hub note the vault does have. Null means neither exists: the caller says so,
 * because opening a missing link would make Obsidian create a file.
 * A household chip keeps Obsidian's own link behavior.
 */
export function hubOpenTarget(target: string, configuredHub: string, exists: (link: string) => boolean, picked = ''): string | null {
	const wanted = hubNavigationTarget(target, configuredHub);
	if (picked && wanted === RETURN_VISITS_BASE && hubFileBase(target).toLowerCase() !== RETURN_VISITS_BASE.toLowerCase()) return picked;
	if (wanted !== RETURN_VISITS_BASE || exists(RETURN_VISITS_BASE)) return wanted;
	const notes = [hubFileBase(target), hubFileBase(configuredHub.trim() || DEFAULT_RETURN_HUB), DEFAULT_RETURN_HUB];
	return notes.find((note) => note !== '' && note !== RETURN_VISITS_BASE && exists(note)) ?? null;
}

/** The chosen hub note after a file or a folder was renamed or moved. Null when it is not affected. */
export function movedHubNote(picked: string, from: string, to: string): string | null {
	if (!picked || !from) return null;
	if (picked === from) return to;
	return picked.startsWith(`${from}/`) ? to + picked.slice(from.length) : null;
}

/**
 * The return-visit chip follows the setting. Any other hub keeps its stored target.
 * A note that still says Return Visits Hub opens the configured note.
 */
export function resolveReturnHub(ref: HubRef, configured: string): HubRef {
	const target = configured.trim() || DEFAULT_RETURN_HUB;
	const base = (ref.target.split('/').pop() ?? ref.target).replace(/\.md$/i, '');
	if (base !== DEFAULT_RETURN_HUB && base !== target && ref.label !== DEFAULT_RETURN_HUB) return ref;
	return { target, label: (target.split('/').pop() ?? target).replace(/\.md$/i, '') };
}

export interface HubRef {
	/** Wikilink target, including a folder when the note stores one. */
	target: string;
	label: string;
}

/** Display name for a Hub value. An alias wins. A path uses the note name. */
export function hubLabel(value: unknown): string {
	const ref = hubRef(value);
	return ref?.label ?? '';
}

export function hubRef(value: unknown): HubRef | null {
	const text = typeof value === 'string' ? value.trim().replace(/^["']|["']$/g, '') : '';
	if (!text) return null;
	const wiki = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$/.exec(text);
	if (!wiki) return { target: text, label: text };
	const target = (wiki[1] ?? '').trim();
	if (!target) return null;
	const alias = wiki[2]?.trim();
	const base = (target.split('/').pop() ?? target).replace(/\.md$/i, '');
	return { target, label: alias || base };
}

/** Every hub on the note, in stored order. Nothing is dropped for width. */
export function hubRefs(value: unknown): HubRef[] {
	const source = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
	const refs: HubRef[] = [];
	for (const item of source) {
		const ref = hubRef(item);
		if (ref) refs.push(ref);
	}
	return refs;
}

export interface HouseholdNote {
	path: string;
	name: string;
	addressKey: string;
}

/**
 * Other names each note should gain on Hub.
 * A single note at an address, and a blank address, stay out of the plan.
 */
export function householdLinkNames(notes: readonly HouseholdNote[]): Map<string, string[]> {
	const groups = new Map<string, HouseholdNote[]>();
	for (const note of notes) {
		const key = note.addressKey.trim();
		if (!key) continue;
		const list = groups.get(key) ?? [];
		list.push(note);
		groups.set(key, list);
	}
	const plan = new Map<string, string[]>();
	for (const group of groups.values()) {
		if (group.length < 2) continue;
		for (const note of group) {
			plan.set(note.path, group.filter((other) => other.path !== note.path).map((other) => other.name));
		}
	}
	return plan;
}

/** Keep every hub already on the note, then add a wikilink for each other person at the same address. */
export function mergeHouseholdHubs(current: unknown, otherNames: readonly string[]): unknown[] {
	const list: unknown[] = [];
	if (Array.isArray(current)) {
		for (const item of current) list.push(item);
	} else if (current != null && current !== '') {
		list.push(current);
	}
	const seen = new Set(list.map((item) => hubLabel(item)));
	for (const name of otherNames) {
		const label = name.trim();
		if (!label || seen.has(label)) continue;
		seen.add(label);
		list.push(`[[${label}]]`);
	}
	return list;
}

/**
 * Move the hub with this label one place toward the start.
 * Returns null when it is already first or missing, so the note is not rewritten.
 */
export function moveHubLeft(items: readonly unknown[], label: string): unknown[] | null {
	const index = items.findIndex((item) => hubLabel(item) === label);
	if (index <= 0) return null;
	const next = [...items];
	const [item] = next.splice(index, 1);
	next.splice(index - 1, 0, item);
	return next;
}
