import { countyNameKey, normalizeCounty } from './home-base';
import type { SuggestSection } from './suggest-sections';
import { US_COUNTIES } from './us-counties';

const LISTED_COUNTY_KEYS = new Set<string>();
const EXACT_COUNTY = new Map<string, string>();
const COUNTIES_BY_NAME = new Map<string, string[]>();
let countyIndexReady = false;

function ensureCountyIndex(): void {
	if (countyIndexReady) return;
	countyIndexReady = true;
	for (const entry of US_COUNTIES) {
		const full = entry.trim();
		EXACT_COUNTY.set(full.toLowerCase(), full);
		LISTED_COUNTY_KEYS.add(normalizeCounty(full));
		const head = normalizeCounty((full.split(',')[0] ?? full).trim());
		if (head) LISTED_COUNTY_KEYS.add(head);
		const key = countyNameKey(full);
		const list = COUNTIES_BY_NAME.get(key);
		if (list) list.push(full);
		else COUNTIES_BY_NAME.set(key, [full]);
	}
}

/**
 * Bundled "Name, ST" when the text names exactly one county.
 * "Citrus" and "Citrus County, FL" both become "Citrus County, FL".
 * "Marion" matches several states, so it stays unresolved.
 */
export function canonicalUsCounty(value: string): string | null {
	ensureCountyIndex();
	const trimmed = value.replace(/\s+/g, ' ').trim();
	if (!trimmed) return null;
	const exact = EXACT_COUNTY.get(trimmed.toLowerCase());
	if (exact) return exact;
	const matches = COUNTIES_BY_NAME.get(countyNameKey(trimmed)) ?? [];
	return matches.length === 1 ? matches[0] ?? null : null;
}

/** Dedupe key. A unique county uses its canonical spelling. An ambiguous name uses the county name. */
export function countyStorageKey(value: string): string {
	const canonical = canonicalUsCounty(value);
	if (canonical) return canonical.toLowerCase();
	return countyNameKey(value);
}

/** True for a bundled county, with or without the ", ST" suffix. */
export function isListedUsCounty(name: string): boolean {
	ensureCountyIndex();
	const key = normalizeCounty(name);
	if (!key) return false;
	if (LISTED_COUNTY_KEYS.has(key)) return true;
	const head = normalizeCounty((name.split(',')[0] ?? name).trim());
	return head.length > 0 && LISTED_COUNTY_KEYS.has(head);
}

const STATE_BY_CODE: Record<string, string> = {
	AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
	DC: 'District of Columbia', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', IA: 'Iowa', ID: 'Idaho',
	IL: 'Illinois', IN: 'Indiana', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', MA: 'Massachusetts', MD: 'Maryland',
	ME: 'Maine', MI: 'Michigan', MN: 'Minnesota', MO: 'Missouri', MS: 'Mississippi', MT: 'Montana', NC: 'North Carolina',
	ND: 'North Dakota', NE: 'Nebraska', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NV: 'Nevada',
	NY: 'New York', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
	SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VA: 'Virginia', VT: 'Vermont',
	WA: 'Washington', WI: 'Wisconsin', WV: 'West Virginia', WY: 'Wyoming',
};

interface StateCounties {
	name: string;
	/** Lower case, and the two letters. */
	key: string;
	code: string;
	counties: { value: string; label: string; named: number; spellings: readonly string[] }[];
}

/** "St. Johns County" is found as "st johns county". */
function searchText(value: string): string {
	return value.toLowerCase().replace(/[.’']/g, '').replace(/[,\s]+/g, ' ').trim();
}

let stateIndex: StateCounties[] | null = null;

function countyStates(): StateCounties[] {
	if (stateIndex) return stateIndex;
	const byCode = new Map<string, StateCounties>();
	for (const value of US_COUNTIES) {
		const cut = value.lastIndexOf(',');
		const label = value.slice(0, cut).trim();
		const code = value.slice(cut + 1).trim();
		const name = STATE_BY_CODE[code] ?? code;
		const state = byCode.get(code) ?? { name, key: searchText(name), code: code.toLowerCase(), counties: [] };
		const full = searchText(label);
		// The part before "County", so the letters "cou" do not find every county there is.
		const stem = full.replace(/ (?:county|parish|borough|census area|municipality|city and borough|city|planning region)$/, '');
		const tails = ['', ` ${state.code}`, ` ${state.key}`];
		const heads = stem === full ? [full] : [full, stem];
		state.counties.push({ value, label, named: stem.length, spellings: heads.flatMap((head) => tails.map((tail) => head + tail)) });
		byCode.set(code, state);
	}
	// Alaska's are numbered: District 2 comes before District 10.
	const order = new Intl.Collator('en', { sensitivity: 'base', numeric: true }).compare;
	stateIndex = [...byCode.values()].sort((a, b) => order(a.name, b.name));
	for (const state of stateIndex) state.counties.sort((a, b) => order(a.label, b.label));
	return stateIndex;
}

/** Where `query` starts a word of `text`, or -1. */
function wordStart(text: string, query: string): number {
	return ` ${text}`.indexOf(` ${query}`);
}

/** 0 when the state starts with the query or is its two letters, 1 when a later word does, 2 when neither. */
function stateRank(state: StateCounties, query: string): number {
	if (query.length < 2) return 2;
	const found = state.code === query ? 0 : wordStart(state.key, query);
	return found < 0 ? 2 : Math.min(found, 1);
}

/**
 * The home county list. Counties already picked come first, in the order they were picked and with
 * their state. Under them is every state in alphabetical order with its other counties.
 *
 * A search keeps what starts a word: a county name, or a state name or its two letters, which
 * bring the whole state. States that match come before states that only hold a match. Only when
 * nothing starts that way do letters inside a name count.
 */
export function countySections(saved: readonly string[], search = ''): SuggestSection[] {
	const query = searchText(search);
	const picked = saved.map((value) => ({ value, county: canonicalUsCounty(value) }));
	const lifted = new Set(picked.map((pick) => pick.county).filter((county) => county != null));
	const find = (hit: (spelling: string, named: number) => boolean): SuggestSection[] => {
		const values = new Set<string>();
		const bands = countyStates().map((state) => {
			const rank = query ? stateRank(state, query) : 0;
			const all = rank < 2 ? state.counties : state.counties.filter((county) => county.spellings.some((spelling) => hit(spelling, county.named)));
			for (const county of all) values.add(county.value);
			return {
				rank,
				label: state.name.toUpperCase(),
				rows: all.filter((county) => !lifted.has(county.value)).map((county) => ({ value: county.value, text: county.label })),
			};
		});
		const top = picked
			.filter(({ value, county }) => !query || (county ? values.has(county) : searchText(value).includes(query)))
			.map(({ value, county }) => ({
				value,
				text: county ?? value.trim(),
				checked: true,
				...(isListedUsCounty(value) ? {} : { note: 'Not a listed county' }),
			}));
		return [{ label: 'SELECTED', rows: top }, ...bands.sort((a, b) => a.rank - b.rank).map(({ label, rows }) => ({ label, rows }))]
			.filter((section) => section.rows.length > 0);
	};
	const starts = find((spelling, named) => {
		const start = wordStart(spelling, query);
		return start >= 0 && start < named;
	});
	return starts.length > 0 || !query ? starts : find((spelling, named) => {
		const start = spelling.indexOf(query);
		return start >= 0 && start < named;
	});
}
