import { haversineMeters } from './distance';
import { locationFailure, readLocationFix, reviveLocationWatch, watchLocation } from './location-fix';
import type { LatLon } from './types';

export type GeoStatus = 'pending' | 'ready' | 'denied' | 'unavailable' | 'unsupported';

export interface GeoState {
	status: GeoStatus;
	fix: LatLon | null;
}

/** How often a view checks that it is still on screen and still being told where it is. */
export const POSITION_CHECK_MS = 5 * 1000;
/** A smaller step than this is GPS drift. Distance is shown to 0.1 mile, which is 160 m. */
const STEP_METERS = 10;

/**
 * Live device position for an open Bases view or map.
 * Distance derived from this state is kept in memory only.
 * The device is watched only while `isShown` says the view is on screen.
 */
export class LivePosition {
	private timer: number | null = null;
	private state: GeoState = { status: 'pending', fix: null };
	private told = false;
	private started = false;
	private unwatch: (() => void) | null = null;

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
		// The last known place shows at once. The watch corrects it as soon as the device answers.
		if (readLocationFix() || locationFailure() === 'denied') this.hear();
		this.win.document?.addEventListener('visibilitychange', this.woke);
		// A view is built before it has a size, so the first look does not ask whether it is shown.
		this.unwatch = watchLocation(geo, this.hear);
		this.arm();
	}

	stop(): void {
		this.started = false;
		this.release();
		this.win.document?.removeEventListener('visibilitychange', this.woke);
		this.disarm();
	}

	private arm(): void {
		this.disarm();
		this.timer = this.win.setTimeout(() => { this.timer = null; this.check(false); }, POSITION_CHECK_MS);
	}

	private disarm(): void {
		if (this.timer != null) this.win.clearTimeout(this.timer);
		this.timer = null;
	}

	/** The phone was unlocked, or Obsidian came back. A watch from before may be dead. */
	private readonly woke = (): void => { this.check(true); };

	private check(woke: boolean): void {
		if (!this.started) return;
		const geo = this.win.navigator.geolocation;
		if (this.isShown()) {
			const had = this.unwatch != null;
			this.unwatch ??= watchLocation(geo, this.hear);
			reviveLocationWatch(geo, woke && had);
		} else {
			this.release();
		}
		this.arm();
	}

	private release(): void {
		this.unwatch?.();
		this.unwatch = null;
	}

	private readonly hear = (): void => {
		if (!this.started) return;
		const failure = locationFailure();
		// One missed reading keeps the last place. One that is minutes old is not where the person is.
		const fix = failure === 'denied' ? null : readLocationFix();
		if (!fix) {
			if (failure) this.publish({ status: failure, fix: null });
			return;
		}
		this.publish({ status: 'ready', fix });
	};

	private publish(state: GeoState): void {
		const before = this.state;
		const still = state.fix && before.fix ? haversineMeters(before.fix, state.fix) < STEP_METERS : state.fix === before.fix;
		if (this.told && before.status === state.status && still) return;
		this.told = true;
		this.state = state;
		this.onChange(state);
	}
}
