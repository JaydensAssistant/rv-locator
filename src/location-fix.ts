import type { LatLon } from './types';

/** How long a GPS fix is reused. Base, map, and Nearby share this one window. */
export const LOCATION_FIX_WINDOW_MS = 5 * 60 * 1000;

interface CachedFix {
	fix: LatLon;
	at: number;
}

let cached: CachedFix | null = null;
let inflight: Promise<LatLon | null> | null = null;

export function readLocationFix(now = Date.now()): LatLon | null {
	if (!cached) return null;
	if (now - cached.at >= LOCATION_FIX_WINDOW_MS) return null;
	return cached.fix;
}

export function rememberLocationFix(fix: LatLon, now = Date.now()): void {
	if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return;
	if (Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) return;
	cached = { fix: { lat: fix.lat, lon: fix.lon }, at: now };
}

/** Milliseconds until the shared fix expires. 0 when there is nothing to reuse. */
export function locationFixRemainingMs(now = Date.now()): number {
	if (!cached) return 0;
	return Math.max(0, LOCATION_FIX_WINDOW_MS - (now - cached.at));
}

/**
 * One geolocation request for every consumer. A fix inside the window is
 * returned without calling the device. Overlapping asks share the same call.
 */
export function requestLocationFix(
	geo: Geolocation,
	now = Date.now(),
): Promise<LatLon | null> {
	const fresh = readLocationFix(now);
	if (fresh) return Promise.resolve(fresh);
	if (inflight) return inflight;
	const pending = new Promise<LatLon | null>((resolve) => {
		geo.getCurrentPosition(
			(position) => {
				const fix = { lat: position.coords.latitude, lon: position.coords.longitude };
				if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon) || Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) {
					resolve(null);
					return;
				}
				rememberLocationFix(fix, now);
				resolve(fix);
			},
			() => { resolve(null); },
			{ enableHighAccuracy: true, maximumAge: LOCATION_FIX_WINDOW_MS, timeout: 20_000 },
		);
	});
	inflight = pending;
	void pending.finally(() => {
		if (inflight === pending) inflight = null;
	});
	return pending;
}

/** Test isolation. Production code does not call this. */
export function clearLocationFixForTests(): void {
	cached = null;
	inflight = null;
}
