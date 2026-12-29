/** RV-B112. When the device may be asked for a position, and what a refusal does. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { LivePosition, type GeoState } from '../src/live-position';
import { clearLocationFixForTests, LOCATION_FIX_WINDOW_MS, LOCATION_RETRY_MS, locationFailure, requestLocationFix } from '../src/location-fix';

function source(file: string): string {
	return readFileSync(file, 'utf8');
}

type GeoAnswer = 'allow' | 'deny' | 'fail';

/** A device that counts asks. The answer can change between asks. */
function fakeGeo(answers: { now: GeoAnswer }) {
	const geo = {
		calls: 0,
		getCurrentPosition(success: PositionCallback, error: PositionErrorCallback) {
			geo.calls += 1;
			if (answers.now === 'allow') success({ coords: { latitude: 40, longitude: -74 } } as GeolocationPosition);
			else error({ code: answers.now === 'deny' ? 1 : 3 } as GeolocationPositionError);
		},
		watchPosition() { return 0; },
		clearWatch() {},
	};
	return geo;
}

const asGeo = (geo: ReturnType<typeof fakeGeo>): Geolocation => geo as unknown as Geolocation;
const settle = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });

/** A window whose timers run only when the test says so. */
function fakeWindow(geo: ReturnType<typeof fakeGeo> | null) {
	const timers = new Map<number, { run: () => void; delay: number }>();
	let next = 1;
	return {
		timers,
		win: {
			navigator: { geolocation: geo },
			setTimeout(run: () => void, delay: number) { timers.set(next, { run, delay }); next += 1; return next - 1; },
			clearTimeout(id: number) { timers.delete(id); },
		} as unknown as Window,
		async fire() {
			const [entry] = timers;
			if (!entry) return;
			timers.delete(entry[0]);
			entry[1].run();
			await settle();
		},
	};
}

describe('RV-B112 location only while a distance view is open', () => {
	it('asks once, reuses the fix for five minutes, then asks again', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'allow' });
		const start = Date.now();
		assert.deepEqual(await requestLocationFix(asGeo(geo), start), { lat: 40, lon: -74 });
		assert.deepEqual(await requestLocationFix(asGeo(geo), start + LOCATION_FIX_WINDOW_MS - 1), { lat: 40, lon: -74 });
		assert.equal(geo.calls, 1);
		await requestLocationFix(asGeo(geo), start + LOCATION_FIX_WINDOW_MS);
		assert.equal(geo.calls, 2);
	});

	it('does not prompt again after Don\'t Allow until the person taps locate', async () => {
		clearLocationFixForTests();
		const answers: { now: GeoAnswer } = { now: 'deny' };
		const geo = fakeGeo(answers);
		const start = Date.now();
		assert.equal(await requestLocationFix(asGeo(geo), start), null);
		assert.equal(locationFailure(), 'denied');
		assert.equal(await requestLocationFix(asGeo(geo), start + 60 * 60 * 1000), null);
		assert.equal(geo.calls, 1);
		answers.now = 'allow';
		assert.deepEqual(await requestLocationFix(asGeo(geo), start + 1000, true), { lat: 40, lon: -74 });
		assert.equal(geo.calls, 2);
		assert.equal(locationFailure(), null);
	});

	it('tries again soon when the device had no position', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'fail' });
		const start = Date.now();
		await requestLocationFix(asGeo(geo), start);
		assert.equal(locationFailure(), 'unavailable');
		await requestLocationFix(asGeo(geo), start + LOCATION_RETRY_MS - 1);
		assert.equal(geo.calls, 1);
		await requestLocationFix(asGeo(geo), start + LOCATION_RETRY_MS);
		assert.equal(geo.calls, 2);
	});

	it('tells the view it was denied and sets no timer that would ask again', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'deny' });
		const { win, timers } = fakeWindow(geo);
		const seen: GeoState[] = [];
		const first = new LivePosition(win, (state) => { seen.push(state); });
		first.start();
		await settle();
		assert.deepEqual(seen, [{ status: 'denied', fix: null }]);
		assert.equal(timers.size, 0);
		first.stop();
		const second = new LivePosition(win, (state) => { seen.push(state); });
		second.start();
		await settle();
		assert.equal(seen[1]?.status, 'denied');
		assert.equal(geo.calls, 1);
	});

	it('does not ask while the view is behind another tab, and asks when it is back', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'fail' });
		const clock = fakeWindow(geo);
		let shown = true;
		const live = new LivePosition(clock.win, () => {}, () => shown);
		live.start();
		await settle();
		assert.equal(geo.calls, 1);
		clearLocationFixForTests();
		shown = false;
		await clock.fire();
		await clock.fire();
		assert.equal(geo.calls, 1);
		shown = true;
		await clock.fire();
		assert.equal(geo.calls, 2);
		live.stop();
		assert.equal(clock.timers.size, 0);
	});

	it('reports a device with no location service', () => {
		clearLocationFixForTests();
		const seen: GeoState[] = [];
		new LivePosition(fakeWindow(null).win, (state) => { seen.push(state); }).start();
		assert.deepEqual(seen, [{ status: 'unsupported', fix: null }]);
	});

	it('keeps every device call in one file', () => {
		for (const name of readdirSync('src')) {
			if (name === 'location-fix.ts') continue;
			assert.doesNotMatch(source(`src/${name}`), /getCurrentPosition|watchPosition/, name);
		}
	});
});
