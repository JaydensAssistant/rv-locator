import {
	LOCATION_FIX_WINDOW_MS,
	LOCATION_RETRY_MS,
	locationFailure,
	locationFixRemainingMs,
	readLocationFix,
	requestLocationFix,
} from './location-fix';
import type { LatLon } from './types';

export type GeoStatus = 'pending' | 'ready' | 'denied' | 'unavailable' | 'unsupported';

export interface GeoState {
	status: GeoStatus;
	fix: LatLon | null;
}

/** How soon a view that is behind another tab looks again. It does not ask the device. */
const HIDDEN_CHECK_MS = 15 * 1000;

/**
 * Live device position for an open Bases view or map.
 * Distance derived from this state is kept in memory only.
 * The device is asked only while `isShown` says the view is on screen.
 */
export class LivePosition {
	private timer: number | null = null;
	private state: GeoState = { status: 'pending', fix: null };
	private started = false;

	constructor(
		private win: Window,
		private onChange: (state: GeoState) => void,
		private isShown: () => boolean = () => true,
	) {}

	start(): void {
		if (this.started) return;
		this.started = true;
		const geo = this.win.navigator?.geolocation;
		if (!geo) {
			this.publish({ status: 'unsupported', fix: null });
			return;
		}
		const fresh = readLocationFix();
		if (fresh) {
			this.publish({ status: 'ready', fix: fresh });
			this.scheduleRefresh(geo);
			return;
		}
		this.ask(geo);
	}

	stop(): void {
		this.started = false;
		this.clearTimer();
	}

	private publish(state: GeoState): void {
		this.state = state;
		this.onChange(state);
	}

	/** One shared request. A second start inside the window does not ask again. */
	private ask(geo: Geolocation): void {
		void requestLocationFix(geo).then((fix) => {
			if (!this.started) return;
			if (fix) this.publish({ status: 'ready', fix });
			else if (this.state.status !== 'ready') this.publish({ status: locationFailure() ?? 'unavailable', fix: null });
			this.scheduleRefresh(geo);
		});
	}

	private scheduleRefresh(geo: Geolocation): void {
		// A refusal holds for the session. Only the locate button asks again.
		if (locationFailure() === 'denied') return;
		const remain = locationFixRemainingMs();
		const retry = locationFailure() ? LOCATION_RETRY_MS : LOCATION_FIX_WINDOW_MS;
		this.wait(geo, remain > 0 ? remain : retry);
	}

	private wait(geo: Geolocation, delay: number): void {
		this.clearTimer();
		this.timer = this.win.setTimeout(() => {
			this.timer = null;
			if (!this.started) return;
			if (this.isShown()) this.ask(geo);
			else this.wait(geo, HIDDEN_CHECK_MS);
		}, delay);
	}

	private clearTimer(): void {
		if (this.timer == null) return;
		this.win.clearTimeout(this.timer);
		this.timer = null;
	}
}
