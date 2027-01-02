/**
 * Which way the person faces, or moves, in degrees clockwise from north.
 *
 * The compass comes first, at any speed: the beam shows the way the phone is turned,
 * also for a passenger in a moving car. The GPS course only fills in while there is no
 * compass to hear. With neither there is no heading, and the map shows a dot.
 */

import { haversineMeters } from './distance';

export type HeadingSource = 'compass' | 'gps';

/** iOS sends many of these a second. One that is older than this has stopped. */
export const COMPASS_FRESH_MS = 3_000;
/** The GPS speaks about once a second while moving. */
export const COURSE_FRESH_MS = 10_000;
/** Slower than this, a course is drift. About a slow step. */
const WALKING_MPS = 0.4;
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

/** Closer together than this, the direction from one fix to the next is noise. */
const LEG_M = 12;
const LEG_MS = { least: 500, most: 15_000 } as const;
/** And slower than this, 11 km/h, so is a longer one. */
const LEG_MPS = 3;

/** The course of a fix. Some devices leave it out while moving fast. Then it comes from the fix before. */
export function travelCourse(coords: { heading?: number | null; speed?: number | null }, here: Place, before: Place | null): number | null {
	const told = readCourse(coords);
	if (told !== null || !before) return told;
	const ms = here.at - before.at;
	if (ms < LEG_MS.least || ms > LEG_MS.most) return null;
	const meters = haversineMeters(before, here);
	const speed = typeof coords.speed === 'number' && coords.speed >= 0 ? coords.speed : meters / (ms / 1000);
	return meters >= LEG_M && speed >= LEG_MPS ? bearingTo(before, here) : null;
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

	/** A null leaves the last reading, which then goes stale by itself. */
	hearCompass(value: number | null, now: number): void {
		if (value !== null) this.compass = { value, at: now };
	}

	/** A null is an answer here: no longer moving. */
	hearCourse(value: number | null, now: number): void {
		this.course = value === null ? null : { value, at: now };
	}

	/** A fresh compass always wins. How fast the GPS says we go has no say in it. */
	read(now: number): { source: HeadingSource; value: number } | null {
		if (this.compass && now - this.compass.at < COMPASS_FRESH_MS) return { source: 'compass', value: this.compass.value };
		if (this.course && now - this.course.at < COURSE_FRESH_MS) return { source: 'gps', value: this.course.value };
		return null;
	}
}

interface AskableOrientation { requestPermission?: () => Promise<string> }

/**
 * iOS still counts a timer that a tap started as part of that tap, for one second.
 * After that, asking can only repeat the answer it already has. It cannot prompt, and
 * with no answer yet it rejects and leaves the question open for the next tap.
 */
export const COMPASS_RECHECK_MS = 1_500;

const EVENTS = ['deviceorientation', 'deviceorientationabsolute'] as const;

/** The ends of a touch that iOS lets ask. A drag ends in a touchend and has no click. */
const ASKING_TOUCHES = ['touchend', 'click'] as const;
/** Closing the map, or reading where it came from, is not using it. */
const NOT_MAP_USE = '.rv-map-hide, .rv-map-credit';

/**
 * The compass of one window. iOS forgets its answer when the app is closed, and gives a
 * new one only inside a touch. So every touch that opens or uses a map calls `ask`, and
 * the first one settles it. After a yes, maps that open later listen at once. A reload of
 * the plugin forgets that yes, but iOS does not, so an opening map looks for it without a prompt.
 */
export class Compass {
	private allowed = false;
	private asking = false;
	/** They said no. iOS keeps that until the app is closed, so nobody asks again. */
	private refused = false;
	private listening = false;
	private recheck = 0;
	private readonly heard = new Set<(heading: number) => void>();

	constructor(private readonly win: Window) {}

	/** Call inside a touch, before anything waits for a frame. A refusal is quiet: the GPS or the dot remains. */
	ask(): void {
		if (this.allowed || this.asking || this.refused) return;
		const kind = this.kind();
		if (!kind) return;
		if (typeof kind.requestPermission !== 'function') {
			this.allow();
			return;
		}
		this.asking = true;
		// Without an answer iOS did not take this for a touch. The next one asks again.
		const done = (answer?: string): void => {
			this.asking = false;
			this.hearAnswer(answer);
		};
		try {
			kind.requestPermission().then(done, () => { done(); });
		} catch {
			done();
		}
	}

	/** The first touch on this map asks. Until then a map that opened by itself has asked nothing. */
	askOnTouch(map: HTMLElement): void {
		const touched = (event: Event): void => {
			const target = event.target as Element | null;
			if (!target?.closest?.(NOT_MAP_USE)) this.ask();
		};
		// On the way down, as pins and cards keep their taps to themselves.
		for (const name of ASKING_TOUCHES) map.addEventListener(name, touched, { capture: true, passive: true });
	}

	/** Hear it while a map is open. The sensor rests when nobody does. */
	listen(heard: (heading: number) => void): () => void {
		this.heard.add(heard);
		this.resume();
		this.sync();
		return () => {
			this.heard.delete(heard);
			this.sync();
		};
	}

	private kind(): AskableOrientation | undefined {
		return (this.win as Window & { DeviceOrientationEvent?: AskableOrientation }).DeviceOrientationEvent;
	}

	/** Pick up a yes from before. Where nothing has to be asked, that is always one. */
	private resume(): void {
		if (this.allowed || this.refused || this.recheck) return;
		const kind = this.kind();
		if (!kind) return;
		if (typeof kind.requestPermission !== 'function') {
			this.allowed = true;
			return;
		}
		this.recheck = this.win.setTimeout(() => {
			this.recheck = 0;
			if (this.allowed || this.asking || this.refused || this.heard.size === 0) return;
			try {
				kind.requestPermission?.().then((answer) => { this.hearAnswer(answer); }, () => {});
			} catch {
				// No answer yet. The next touch on the map asks.
			}
		}, COMPASS_RECHECK_MS);
	}

	private hearAnswer(answer?: string): void {
		if (answer === 'granted') this.allow();
		else if (answer === 'denied') this.refused = true;
	}

	private allow(): void {
		this.allowed = true;
		this.sync();
	}

	private sync(): void {
		if (this.heard.size === 0 && this.recheck) {
			this.win.clearTimeout(this.recheck);
			this.recheck = 0;
		}
		const on = this.allowed && this.heard.size > 0;
		if (on === this.listening) return;
		this.listening = on;
		for (const name of EVENTS) {
			if (on) this.win.addEventListener(name, this.turned);
			else this.win.removeEventListener(name, this.turned);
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
