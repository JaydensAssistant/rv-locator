export const PLUGIN_ID = 'rv-locator';

/** Existing ids stay the Active layouts so a saved Base keeps filtering Priority > 0. */
export const VANILLA_VIEW_TYPE = 'rv-locator-nearby-vanilla';
export const VANILLA_ALL_VIEW_TYPE = 'rv-locator-nearby-vanilla-all';
export const VANILLA_INACTIVE_VIEW_TYPE = 'rv-locator-nearby-vanilla-inactive';
export const GLANCABLE_VIEW_TYPE = 'rv-locator-nearby-glancable';
export const GLANCABLE_ALL_VIEW_TYPE = 'rv-locator-nearby-glancable-all';
export const GLANCABLE_INACTIVE_VIEW_TYPE = 'rv-locator-nearby-glancable-inactive';

/** Virtual column id. This is never written to note frontmatter. */
export const DISTANCE_COLUMN_ID = 'rv-locator.distance';

/** Virtual sort ids. Scores stay in the view and are never written to notes. */
export const URGENCY_COLUMN_ID = 'rv-locator.urgency';

/**
 * Global Geoapify host. It is the default because it is closer for most
 * vaults. `api-eu.geoapify.com` stays available when the region setting is EU.
 */
export const GEOCODE_ENDPOINT = 'https://api.geoapify.com/v1/geocode/search';
export const GEOCODE_ENDPOINT_EU = 'https://api-eu.geoapify.com/v1/geocode/search';

export type GeoapifyRegion = 'global' | 'eu';

export function geocodeEndpoint(region: GeoapifyRegion | undefined): string {
	return region === 'eu' ? GEOCODE_ENDPOINT_EU : GEOCODE_ENDPOINT;
}

/** Type-ahead. The full search endpoint stays for saving a chosen address. */
export function autocompleteEndpoint(region: GeoapifyRegion | undefined): string {
	return geocodeEndpoint(region).replace('/v1/geocode/search', '/v1/geocode/autocomplete');
}

/** About 1.3 requests/second, under Geoapify's free-tier burst of ~5/second. */
export const REQUEST_GAP_MS = 750;

export const GEO_WATCH_INTERVAL_MS = 20_000;
export const CACHE_LIMIT = 2000;

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
export const GEOAPIFY_ATTRIBUTION = 'Powered by Geoapify';
/** Under the key field, in the setup guide and in Settings, and in the address picker. */
export const PRIVACY_NOTICE = 'Addresses you type and your phone’s position go to Geoapify for suggestions. The map area you view goes to OpenStreetMap. Names, notes, and visits are never sent.';
/** Settings, Advanced, About. README, Privacy says the same. */
export const PRIVACY_FULL: ReadonlyArray<readonly [who: string, what: string]> = [
	['Geoapify', 'gets the addresses you type or look up, your home county names, and your API key. It can also get your phone’s position, so that nearby addresses come first. Your home counties are used instead when they are found.'],
	['OpenStreetMap', 'gets requests for the map area on your screen.'],
	['Your maps app', 'gets an address when you open it there.'],
	['Names, notes, and visits', 'are never sent. Your key and the addresses you look up are saved in this vault, and sync with it if you sync plugin settings.'],
];
export const NON_AFFILIATION_NOTICE = 'This plugin is not created, endorsed by, or managed in affiliation with the organization of Jehovah\'s Witnesses or any of their legal entities.';

export const HOVER_SOURCE = 'rv-locator';
