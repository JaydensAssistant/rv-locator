/**
 * Which way the person faces, or moves, in degrees clockwise from north.
 *
 * The compass comes first: it works standing still. The GPS course fills in
 * while moving. With neither there is no heading, and the map shows a dot.
 */

export type HeadingSource = 'compass' | 'gps';

/** iOS sends many of these a second. One that is older than this has stopped. */
export const COMPASS_FRESH_MS = 3_000;
/** The GPS speaks about once a second while moving. */
export const COURSE_FRESH_MS = 10_000;
/** Slower than this, a course is drift. About a slow step. */
const WALKING_MPS = 0.4;
/** Time in which the arrow covers most of the way to a new heading. */
const SETTLE_MS = 140;

/** 0 up to 360. Null for anything that is not an angle. */
export function wrapHeading(degrees: unknown): number | null {
	if (typeof degrees !== 'number' || !Number.isFinite(degrees)) return null;
	const turned = ((degrees % 360) + 360) % 360;
	return turned === 360 ? 0 : turned;
}

/** From one heading to another, the short way: -180 up to 180. */
export function headingStep(from: number, to: number): number {
	return (((to - from) % 360) + 540) % 360 - 180;
}

/** Where the arrow points on a screen whose map has this bearing at the top. */
export function arrowAngle(heading: number, bearing: number): number {
	return wrapHeading(heading - bearing) ?? 0;
}

/** One frame closer to `to`, over north when that is shorter. */
export function easeHeading(from: number, to: number, elapsedMs: number): number {
	const left = headingStep(from, to);
	if (Math.abs(left) < 0.2) return wrapHeading(to) ?? to;
	return wrapHeading(from + left * (1 - Math.exp(-Math.max(0, elapsedMs) / SETTLE_MS))) ?? to;
}

/**
 * iOS gives the heading itself. Elsewhere `alpha` counts the other way, and
 * means north only on an absolute event. Both are for an upright screen.
 */
export function readCompass(event: unknown, screenAngle = 0): number | null {
	const { webkitCompassHeading, webkitCompassAccuracy, absolute, alpha } = (event ?? {}) as Record<string, unknown>;
	const turn = Number.isFinite(screenAngle) ? screenAngle : 0;
	if (typeof webkitCompassHeading === 'number') {
		// A negative accuracy is a compass that does not know.
		if (webkitCompassHeading < 0 || (typeof webkitCompassAccuracy === 'number' && webkitCompassAccuracy < 0)) return null;
		return wrapHeading(webkitCompassHeading + turn);
	}
	return absolute === true && typeof alpha === 'number' ? wrapHeading(360 - alpha + turn) : null;
}

/** Null standing still: the device says null, NaN, or -1. */
export function readCourse(coords: { heading?: number | null; speed?: number | null } | null | undefined): number | null {
	const { heading, speed } = coords ?? {};
	if (typeof heading !== 'number' || heading < 0) return null;
	if (typeof speed === 'number' && speed < WALKING_MPS) return null;
	return wrapHeading(heading);
}

interface Reading { value: number; at: number }

/** The last word of each source, and which one counts. */
export class HeadingSources {
	private compass: Reading | null = null;
	private course: Reading | null = null;

	/** A null leaves the last reading, which then goes stale by itself. */
	hearCompass(value: number | null, now: number): void {
		if (value !== null) this.compass = { value, at: now };
	}

	/** A null is an answer here: no longer moving. */
	hearCourse(value: number | null, now: number): void {
		this.course = value === null ? null : { value, at: now };
	}

	read(now: number): { source: HeadingSource; value: number } | null {
		if (this.compass && now - this.compass.at < COMPASS_FRESH_MS) return { source: 'compass', value: this.compass.value };
		if (this.course && now - this.course.at < COURSE_FRESH_MS) return { source: 'gps', value: this.course.value };
		return null;
	}
}

interface AskableOrientation { requestPermission?: () => Promise<string> }

const EVENTS = ['deviceorientation', 'deviceorientationabsolute'] as const;

/**
 * The compass of one window. Nothing listens and nothing is asked until `ask`,
 * which only a tap calls. After that, maps that open later listen at once.
 */
export class Compass {
	private allowed = false;
	private asking = false;
	private listening = false;
	private readonly heard = new Set<(heading: number) => void>();

	constructor(private readonly win: Window) {}

	/** Call inside a tap. A refusal is quiet: the GPS or the dot remains. */
	ask(): void {
		if (this.allowed || this.asking) return;
		const kind = (this.win as Window & { DeviceOrientationEvent?: AskableOrientation }).DeviceOrientationEvent;
		if (!kind) return;
		if (typeof kind.requestPermission !== 'function') {
			this.allow();
			return;
		}
		this.asking = true;
		const done = (answer?: string): void => {
			this.asking = false;
			if (answer === 'granted') this.allow();
		};
		try {
			kind.requestPermission().then(done, () => { done(); });
		} catch {
			done();
		}
	}

	/** Hear it while a map is open. The sensor rests when nobody does. */
	listen(heard: (heading: number) => void): () => void {
		this.heard.add(heard);
		this.sync();
		return () => {
			this.heard.delete(heard);
			this.sync();
		};
	}

	private allow(): void {
		this.allowed = true;
		this.sync();
	}

	private sync(): void {
		const on = this.allowed && this.heard.size > 0;
		if (on === this.listening) return;
		this.listening = on;
		for (const name of EVENTS) {
			if (on) this.win.addEventListener(name, this.turned as EventListener);
			else this.win.removeEventListener(name, this.turned as EventListener);
		}
	}

	private readonly turned = (event: Event): void => {
		const value = readCompass(event, this.win.screen?.orientation?.angle ?? 0);
		if (value === null) return;
		for (const heard of [...this.heard]) heard(value);
	};
}

const compasses = new WeakMap<Window, Compass>();

export function compassOf(win: Window): Compass {
	let found = compasses.get(win);
	if (!found) {
		found = new Compass(win);
		compasses.set(win, found);
	}
	return found;
}
