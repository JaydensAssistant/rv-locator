import { RESTROOM_MAN, RESTROOM_WOMAN } from './person-meta';

/** Study, Active, or Inactive. Stored on the note as `Status`. */
export type RvStatus = 'Study' | 'Active' | 'Inactive';

export type ReturnScope = 'active' | 'rvs' | 'studies' | 'archive';

export type GenderFilter = 'all' | 'men' | 'women';

/** Glancable list cycle, to the left of Active. Three clicks return to all. */
export type CampaignListFilter = 'all' | 'uncovered' | 'covered';

export type RvGender = 'Man' | 'Woman';

export const RETURN_SCOPE_ORDER: readonly ReturnScope[] = ['active', 'rvs', 'studies', 'archive'];

export const GENDER_FILTER_ORDER: readonly GenderFilter[] = ['all', 'men', 'women'];

export const RETURN_SCOPE_LABEL: Record<ReturnScope, string> = {
	active: 'Active',
	rvs: 'RV',
	studies: 'Study',
	archive: 'Archive',
};

export const GENDER_FILTER_LABEL: Record<GenderFilter, string> = {
	all: 'All',
	men: 'Men',
	women: 'Women',
};

export function sanitizeReturnScope(value: unknown): ReturnScope {
	return value === 'rvs' || value === 'studies' || value === 'archive' || value === 'active' ? value : 'active';
}

export function sanitizeGenderFilter(value: unknown): GenderFilter {
	return value === 'men' || value === 'women' || value === 'all' ? value : 'all';
}

export function nextReturnScope(current: ReturnScope): ReturnScope {
	const index = RETURN_SCOPE_ORDER.indexOf(current);
	return RETURN_SCOPE_ORDER[(index + 1) % RETURN_SCOPE_ORDER.length] ?? 'active';
}

export function nextGenderFilter(current: GenderFilter): GenderFilter {
	const index = GENDER_FILTER_ORDER.indexOf(current);
	return GENDER_FILTER_ORDER[(index + 1) % GENDER_FILTER_ORDER.length] ?? 'all';
}

export const CAMPAIGN_LIST_ORDER: readonly CampaignListFilter[] = ['all', 'uncovered', 'covered'];

export const CAMPAIGN_LIST_LABEL: Record<CampaignListFilter, string> = {
	all: 'All',
	uncovered: 'Uncovered',
	covered: 'Covered',
};

export function sanitizeCampaignListFilter(value: unknown): CampaignListFilter {
	return value === 'uncovered' || value === 'covered' || value === 'all' ? value : 'all';
}

export function nextCampaignListFilter(current: CampaignListFilter): CampaignListFilter {
	const index = CAMPAIGN_LIST_ORDER.indexOf(current);
	return CAMPAIGN_LIST_ORDER[(index + 1) % CAMPAIGN_LIST_ORDER.length] ?? 'all';
}

/** Glancable snooze cycle. Default shows snoozed and awake cards together. */
export type SnoozeListFilter = 'all' | 'snoozed' | 'awake';

export const SNOOZE_FILTER_ORDER: readonly SnoozeListFilter[] = ['all', 'awake', 'snoozed'];

export const SNOOZE_FILTER_LABEL: Record<SnoozeListFilter, string> = {
	all: 'All',
	awake: 'Awake',
	snoozed: 'Snoozed',
};

export function sanitizeSnoozeListFilter(value: unknown): SnoozeListFilter {
	return value === 'snoozed' || value === 'awake' || value === 'all' ? value : 'all';
}

export function nextSnoozeListFilter(current: SnoozeListFilter): SnoozeListFilter {
	const index = SNOOZE_FILTER_ORDER.indexOf(current);
	return SNOOZE_FILTER_ORDER[(index + 1) % SNOOZE_FILTER_ORDER.length] ?? 'all';
}

/** The four filters as they are now. */
export interface FilterValues {
	status: ReturnScope;
	campaign: CampaignListFilter;
	snooze: SnoozeListFilter;
	gender: GenderFilter;
}

export type FilterId = keyof FilterValues;

/** Tray order. The name and its icon are on the button until its filter is changed, so that icon is never one of the values' own. Campaign is last: it often has nothing to do. */
export const FILTERS: readonly { id: FilterId; name: string; icon: string }[] = [
	{ id: 'status', name: 'Status', icon: 'layers' },
	{ id: 'snooze', name: 'Snooze', icon: 'alarm-clock' },
	{ id: 'gender', name: 'Gender', icon: 'user' },
	{ id: 'campaign', name: 'Campaign', icon: 'flag' },
];

/** The icons cards, notes, and buttons already use for these. A default shows its category's own. */
const FILTER_VALUE_ICONS: {
	status: Partial<Record<ReturnScope, string>>;
	campaign: Partial<Record<CampaignListFilter, string>>;
	snooze: Partial<Record<SnoozeListFilter, string>>;
	gender: Partial<Record<GenderFilter, string>>;
} = {
	status: { rvs: 'user-round-check', studies: 'book-user', archive: 'archive' },
	campaign: { uncovered: 'book-alert', covered: 'book-check' },
	snooze: { awake: 'sun', snoozed: 'moon' },
	gender: { men: RESTROOM_MAN, women: RESTROOM_WOMAN },
};

export function filterIcon(id: FilterId, values: FilterValues): string {
	const icons: Partial<Record<string, string>> = FILTER_VALUE_ICONS[id];
	return icons[values[id]] ?? FILTERS.find((filter) => filter.id === id)?.icon ?? '';
}

/** The value in one word, also for a default. */
export function filterValue(id: FilterId, values: FilterValues): string {
	if (id === 'status') return RETURN_SCOPE_LABEL[values.status];
	if (id === 'campaign') return CAMPAIGN_LIST_LABEL[values.campaign];
	if (id === 'snooze') return SNOOZE_FILTER_LABEL[values.snooze];
	return GENDER_FILTER_LABEL[values.gender];
}

export function filterChanged(id: FilterId, values: FilterValues): boolean {
	return values[id] !== (id === 'status' ? 'active' : 'all');
}

/**
 * What the dock's Filter button says: the first changed filter in tray order,
 * and how many more are changed. Read aloud, "+1" is "and 1 more".
 */
export function filterEcho(values: FilterValues): { label: string; spoken: string } | null {
	const [first, ...more] = FILTERS.filter((filter) => filterChanged(filter.id, values));
	if (!first) return null;
	const value = filterValue(first.id, values);
	if (more.length === 0) return { label: value, spoken: value };
	return { label: `${value} +${more.length}`, spoken: `${value} and ${more.length} more` };
}

/** True when Status, Campaign, Snooze, or Gender is not the default list. */
export function filtersDifferFromDefault(
	scope: ReturnScope,
	gender: GenderFilter,
	campaign: CampaignListFilter,
	snooze: SnoozeListFilter = 'all',
): boolean {
	return filterEcho({ status: scope, campaign, snooze, gender }) !== null;
}

export function sanitizeStatus(value: unknown): RvStatus | null {
	if (typeof value !== 'string') return null;
	const text = value.trim().toLowerCase();
	if (text === 'study') return 'Study';
	if (text === 'active') return 'Active';
	if (text === 'inactive') return 'Inactive';
	return null;
}

export function sanitizeGender(value: unknown): RvGender | null {
	if (typeof value !== 'string') return null;
	const text = value.trim().toLowerCase();
	if (text === 'man' || text === 'men' || text === 'male') return 'Man';
	if (text === 'woman' || text === 'women' || text === 'female') return 'Woman';
	return null;
}

/**
 * Priority 0 is Inactive. An explicit Inactive stays Inactive.
 * Study stays Study while priority is above 0. Anything else is Active.
 */
export function resolveStatus(status: unknown, priority: number | null): RvStatus {
	if (priority === 0) return 'Inactive';
	const named = sanitizeStatus(status);
	if (named === 'Inactive') return 'Inactive';
	if (named === 'Study') return 'Study';
	return 'Active';
}

export function statusIcon(status: RvStatus): 'user-round-check' | 'user-round-x' | 'book-user' {
	if (status === 'Inactive') return 'user-round-x';
	if (status === 'Study') return 'book-user';
	return 'user-round-check';
}

export interface StatusPriority {
	status: RvStatus;
	priority: number;
}

/**
 * Inactive forces priority 0. Priority 0 forces Inactive.
 * Inactive to Active sets priority 1. A priority above 0 on an Inactive note
 * makes it Active. Study on an inactive note starts at priority 1.
 */
export function applyStatusPriority(current: StatusPriority, next: { status?: RvStatus; priority?: number }): StatusPriority {
	const status = next.status ?? current.status;
	const priority = next.priority ?? current.priority;
	if (next.status === 'Inactive' || next.priority === 0) return { status: 'Inactive', priority: 0 };
	if (next.status === 'Active' && current.status === 'Inactive') {
		return { status: 'Active', priority: next.priority != null && next.priority > 0 ? next.priority : 1 };
	}
	if (next.status === 'Study' && (current.status === 'Inactive' || priority <= 0)) return { status: 'Study', priority: 1 };
	if (next.priority != null && next.priority > 0 && current.status === 'Inactive' && next.status == null) {
		return { status: 'Active', priority: next.priority };
	}
	if (status === 'Inactive' || priority <= 0) return { status: 'Inactive', priority: 0 };
	return { status, priority };
}

/** Status written the first time a note is seen without one. */
export function statusForNewNote(priority: number | null): RvStatus {
	return priority === 0 ? 'Inactive' : 'Active';
}

export function matchesReturnScope(scope: ReturnScope, status: unknown, priority: number | null): boolean {
	const resolved = resolveStatus(status, priority);
	if (scope === 'archive') return resolved === 'Inactive';
	if (scope === 'studies') return resolved === 'Study';
	if (scope === 'rvs') return resolved === 'Active';
	return resolved === 'Active' || resolved === 'Study';
}

/** A note with no gender shows only while Gender is not set. */
export function matchesGenderFilter(filter: GenderFilter, gender: unknown): boolean {
	if (filter === 'all') return true;
	const named = sanitizeGender(gender);
	if (filter === 'men') return named === 'Man';
	return named === 'Woman';
}
