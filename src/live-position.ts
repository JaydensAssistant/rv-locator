import {
	LOCATION_FIX_WINDOW_MS,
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

/**
 * Live device position for an open Bases view.
 * Distance derived from this state is kept in memory only.
 */
export class LivePosition {
	private intervalId: number | null = null;
	private state: GeoState = { status: 'pending', fix: null };
	private started = false;

	constructor(
		private win: Window,
		private onChange: (state: GeoState) => void,
	) {}

	start(): void {
		if (this.started) return;
		this.started = true;
		const geo = this.win.navigator?.geolocation;
		if (!geo) {
			this.state = { status: 'unsupported', fix: null };
			this.onChange(this.state);
			return;
		}
		const fresh = readLocationFix();
		if (fresh) {
			this.state = { status: 'ready', fix: fresh };
			this.onChange(this.state);
			this.scheduleRefresh(geo);
			return;
		}
		this.ask(geo);
	}

	stop(): void {
		if (!this.started && this.intervalId == null) return;
		this.started = false;
		if (this.intervalId != null) {
			this.win.clearTimeout(this.intervalId);
			this.intervalId = null;
		}
	}

	/** One shared request. A second start inside the window does not ask again. */
	private ask(geo: Geolocation): void {
		void requestLocationFix(geo).then((fix) => {
			if (!this.started) return;
			if (fix) {
				this.state = { status: 'ready', fix };
				this.onChange(this.state);
			} else if (this.state.status !== 'ready') {
				this.state = { status: 'unavailable', fix: null };
				this.onChange(this.state);
			}
			this.scheduleRefresh(geo);
		});
	}

	private scheduleRefresh(geo: Geolocation): void {
		if (this.intervalId != null) this.win.clearTimeout(this.intervalId);
		const remain = locationFixRemainingMs();
		const delay = remain > 0 ? remain : LOCATION_FIX_WINDOW_MS;
		this.intervalId = this.win.setTimeout(() => {
			this.intervalId = null;
			if (!this.started) return;
			this.ask(geo);
		}, delay);
	}

}
