/**
 * Which way the person faces, or moves, in degrees clockwise from north.
 *
 * On foot or standing still the compass comes first: it says which way the phone is
 * held. In a car it says that too, which is of no use there, and the metal around it
 * throws it off. So from riding speed on, the GPS course alone counts. With neither
 * there is no heading, and the map shows a dot.
 */

import { haversineMeters } from './distance';

export type HeadingSource = 'compass' | 'gps';

/** iOS sends many of these a second. One that is older than this has stopped. */
export const COMPASS_FRESH_MS = 3_000;
/** The GPS speaks about once a second while moving. */
export const COURSE_FRESH_MS = 10_000;
/** Slower than this, a course is drift. About a slow step. */
const WALKING_MPS = 0.4;
/** Riding starts here, 11 km/h. Nobody walks this fast. */
export const RIDE_FROM_MPS = 3;
/** And it is not over above this, so a slow corner does not hand the beam back. */
export const RIDE_UNTIL_MPS = 1.5;
/** One reading can be a jump of the GPS. */
const RIDE_READINGS = 2;
/** A stop sign or a light. The car still points the way it came, and the compass in it is still wrong. */
export const RIDE_HOLD_MS = 12_000;
/** Time in which the beam covers most of the way to a new heading. The GPS speaks once a second, so its steps are spread more. */
const SETTLE_MS: Record<HeadingSource, number> = { compass: 140, gps: 320 };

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
export function easeHeading(from: number, to: number, elapsedMs: number, source: HeadingSource = 'compass'): number {
	const left = headingStep(from, to);
	if (Math.abs(left) < 0.2) return wrapHeading(to) ?? to;
	return wrapHeading(from + left * (1 - Math.exp(-Math.max(0, elapsedMs) / SETTLE_MS[source]))) ?? to;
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

export interface Place { lat: number; lon: number; at: number }
export interface Travel { course: number | null; speed: number | null }

/** Closer together than this, the direction from one fix to the next is noise. */
const LEG_M = 12;
const LEG_MS = { least: 500, most: 15_000 } as const;

/** Course and speed of a fix. What the device leaves out comes from the fix before it. */
export function readTravel(coords: { heading?: number | null; speed?: number | null }, here: Place, before: Place | null): Travel {
	const told = typeof coords.speed === 'number' && coords.speed >= 0 ? coords.speed : null;
	const course = readCourse(coords);
	if (told !== null && (course !== null || told < RIDE_FROM_MPS)) return { course, speed: told };
	const ms = before ? here.at - before.at : 0;
	if (!before || ms < LEG_MS.least || ms > LEG_MS.most) return { course, speed: told };
	const meters = haversineMeters(before, here);
	const speed = told ?? (meters < LEG_M ? 0 : meters / (ms / 1000));
	return { course: course ?? (meters >= LEG_M && speed >= RIDE_FROM_MPS ? bearingTo(before, here) : null), speed };
}

function bearingTo(from: Place, to: Place): number | null {
	const rad = Math.PI / 180;
	const turn = (to.lon - from.lon) * rad;
	const y = Math.sin(turn) * Math.cos(to.lat * rad);
	const x = Math.cos(from.lat * rad) * Math.sin(to.lat * rad) - Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(turn);
	return wrapHeading(Math.atan2(y, x) / rad);
}

interface Reading { value: number; at: number }

/** The last word of each source, and which one counts. */
export class HeadingSources {
	private compass: Reading | null = null;
	private course: Reading | null = null;
	private fast = 0;
	private riding = false;
	/** When a ride fell under riding speed. Null while it has not. */
	private slowSince: number | null = null;

	/** A null leaves the last reading, which then goes stale by itself. */
	hearCompass(value: number | null, now: number): void {
		if (value !== null) this.compass = { value, at: now };
	}

	/** A null is an answer here: no longer moving. */
	hearCourse(value: number | null, now: number, speed: number | null = null): void {
		const pace = speed ?? 0;
		this.fast = value !== null && pace >= RIDE_FROM_MPS ? this.fast + 1 : 0;
		if (this.fast >= RIDE_READINGS) this.riding = true;
		if (this.riding) {
			if (pace >= RIDE_UNTIL_MPS) this.slowSince = null;
			else this.slowSince ??= now;
			if (this.rides(now)) {
				// Creeping or stopped, the course drifts. The last good one holds.
				if (value !== null && this.slowSince === null) this.course = { value, at: now };
				else if (this.course) this.course = { ...this.course, at: now };
				return;
			}
		}
		this.course = value === null ? null : { value, at: now };
	}

	read(now: number): { source: HeadingSource; value: number } | null {
		const course = this.course && now - this.course.at < COURSE_FRESH_MS ? this.course : null;
		if (course && this.rides(now)) return { source: 'gps', value: course.value };
		if (this.compass && now - this.compass.at < COMPASS_FRESH_MS) return { source: 'compass', value: this.compass.value };
		return course ? { source: 'gps', value: course.value } : null;
	}

	private rides(now: number): boolean {
		if (this.riding && this.slowSince !== null && now - this.slowSince >= RIDE_HOLD_MS) {
			this.riding = false;
			this.slowSince = null;
		}
		return this.riding;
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
