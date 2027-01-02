import { readTravel, type Place, type Travel } from './heading';
import type { LatLon } from './types';

/** How long a GPS fix is reused. Base, map, and Nearby share this one window. */
export const LOCATION_FIX_WINDOW_MS = 5 * 60 * 1000;

/** A device that could not answer is asked again after this. A refusal is not. */
export const LOCATION_RETRY_MS = 30 * 1000;

export type LocationFailure = 'denied' | 'unavailable';

interface CachedFix {
	fix: LatLon;
	at: number;
}

let cached: CachedFix | null = null;
let failed: { kind: LocationFailure; at: number } | null = null;
let inflight: Promise<LatLon | null> | null = null;
let watch: { geo: Geolocation; id: number; startedAt: number } | null = null;
const watchers = new Set<() => void>();
const courseWatchers = new Set<(travel: Travel) => void>();

/** A shown view with no word from the watch for this long starts it again. iOS can drop one without an error. */
export const LOCATION_WATCH_STALE_MS = 30 * 1000;

function usable(fix: LatLon): boolean {
	return Number.isFinite(fix.lat) && Number.isFinite(fix.lon) && Math.abs(fix.lat) <= 90 && Math.abs(fix.lon) <= 180;
}

export function readLocationFix(now = Date.now()): LatLon | null {
	if (!cached) return null;
	if (now - cached.at >= LOCATION_FIX_WINDOW_MS) return null;
	return cached.fix;
}

export function rememberLocationFix(fix: LatLon, now = Date.now()): void {
	if (!usable(fix)) return;
	cached = { fix: { lat: fix.lat, lon: fix.lon }, at: now };
	failed = null;
}

/** Why the last ask gave no position. Null after a fix, or before the first ask. */
export function locationFailure(): LocationFailure | null {
	return failed?.kind ?? null;
}

/** Milliseconds until the shared fix expires. 0 when there is nothing to reuse. */
export function locationFixRemainingMs(now = Date.now()): number {
	if (!cached) return 0;
	return Math.max(0, LOCATION_FIX_WINDOW_MS - (now - cached.at));
}

/**
 * One geolocation request for every consumer. A fix inside the window is
 * returned without calling the device. Overlapping asks share the same call.
 *
 * "Don't Allow" holds for the rest of the session, so opening the base again
 * does not bring the prompt back. `again` is a person tapping the locate
 * button: that skips both the held fix and the held refusal.
 */
export function requestLocationFix(
	geo: Geolocation,
	now?: number,
	again = false,
): Promise<LatLon | null> {
	const asked = now ?? Date.now();
	if (!again) {
		const fresh = readLocationFix(asked);
		if (fresh) return Promise.resolve(fresh);
		if (failed?.kind === 'denied') return Promise.resolve(null);
		if (failed && asked - failed.at < LOCATION_RETRY_MS) return Promise.resolve(null);
	}
	if (inflight) return inflight;
	const pending = new Promise<LatLon | null>((resolve) => {
		const fail = (kind: LocationFailure): void => {
			failed = { kind, at: now ?? Date.now() };
			resolve(null);
		};
		geo.getCurrentPosition(
			(position) => {
				const fix = { lat: position.coords.latitude, lon: position.coords.longitude };
				if (!usable(fix)) {
					fail('unavailable');
					return;
				}
				// The window starts when the fix arrives. A prompt can sit open for a while.
				rememberLocationFix(fix, now ?? Date.now());
				resolve(fix);
			},
			(error) => { fail(error?.code === 1 ? 'denied' : 'unavailable'); },
			{ enableHighAccuracy: true, maximumAge: again ? 0 : LOCATION_FIX_WINDOW_MS, timeout: 20_000 },
		);
	});
	inflight = pending;
	void pending.finally(() => {
		if (inflight === pending) inflight = null;
	});
	return pending;
}

function tellWatchers(): void {
	for (const heard of [...watchers]) heard();
}

function startWatch(geo: Geolocation, now: number): void {
	stopWatch();
	const mine = { geo, id: -1, startedAt: now };
	watch = mine;
	let before: Place | null = null;
	const id = geo.watchPosition(
		(position) => {
			if (watch !== mine) return;
			const fix = { lat: position.coords.latitude, lon: position.coords.longitude };
			if (!usable(fix)) return;
			rememberLocationFix(fix);
			const here: Place = { ...fix, at: position.timestamp > 0 ? position.timestamp : Date.now() };
			const travel = readTravel(position.coords, here, before);
			before = here;
			for (const heard of [...courseWatchers]) heard(travel);
			tellWatchers();
		},
		(error) => {
			if (watch !== mine) return;
			failed = { kind: error?.code === 1 ? 'denied' : 'unavailable', at: Date.now() };
			if (failed.kind === 'denied') stopWatch();
			tellWatchers();
		},
		{ enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
	);
	mine.id = id;
	// A refusal can arrive before the id does.
	if (watch !== mine) geo.clearWatch(id);
}

function stopWatch(): void {
	const old = watch;
	watch = null;
	if (old && old.id !== -1) old.geo.clearWatch(old.id);
}

/**
 * One device watch for every list and map on screen. `heard` runs on each new
 * position and each failure. The watch ends with its last listener.
 */
export function watchLocation(geo: Geolocation, heard: () => void): () => void {
	watchers.add(heard);
	if (failed?.kind !== 'denied' && watch?.geo !== geo) startWatch(geo, Date.now());
	return () => {
		if (!watchers.delete(heard)) return;
		if (watchers.size === 0) stopWatch();
	};
}

/** The direction and the speed of travel with each position of the watch above. No direction standing still. Starts no watch of its own. */
export function watchCourse(heard: (travel: Travel) => void): () => void {
	courseWatchers.add(heard);
	return () => { courseWatchers.delete(heard); };
}

/** Start a watch that has gone quiet again. A refusal is left alone. */
export function reviveLocationWatch(geo: Geolocation, force = false, now = Date.now()): void {
	if (watchers.size === 0 || failed?.kind === 'denied') return;
	const heardAt = Math.max(watch?.startedAt ?? 0, cached?.at ?? 0);
	if (!watch || force || now - heardAt >= LOCATION_WATCH_STALE_MS) startWatch(geo, now);
}

/** Test isolation. Production code does not call this. */
export function clearLocationFixForTests(): void {
	cached = null;
	failed = null;
	inflight = null;
	watch = null;
	watchers.clear();
	courseWatchers.clear();
}
