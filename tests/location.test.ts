/** RV-B112. When the device may be asked for a position, and what a refusal does. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { LivePosition, type GeoState } from '../src/live-position';
import { clearLocationFixForTests, LOCATION_FIX_WINDOW_MS, LOCATION_RETRY_MS, LOCATION_WATCH_STALE_MS, locationFailure, requestLocationFix, reviveLocationWatch, watchLocation } from '../src/location-fix';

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
		watches: 0,
		live: new Map<number, () => void>(),
		at: { latitude: 40, longitude: -74 },
		watchPosition(success: PositionCallback, error: PositionErrorCallback) {
			geo.watches += 1;
			const id = geo.watches;
			const tell = (): void => {
				if (answers.now === 'allow') success({ coords: geo.at } as GeolocationPosition);
				else error({ code: answers.now === 'deny' ? 1 : 3 } as GeolocationPositionError);
			};
			geo.live.set(id, tell);
			setImmediate(() => { geo.live.get(id)?.(); });
			return id;
		},
		clearWatch(id: number) { geo.live.delete(id); },
		move(latitude: number, longitude: number) { geo.at = { latitude, longitude }; for (const tell of [...geo.live.values()]) tell(); },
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

	it('tells the view it was denied, and never asks the device again', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'deny' });
		const clock = fakeWindow(geo);
		const seen: GeoState[] = [];
		const first = new LivePosition(clock.win, (state) => { seen.push(state); });
		first.start();
		await settle();
		assert.deepEqual(seen, [{ status: 'denied', fix: null }]);
		await clock.fire();
		await clock.fire();
		first.stop();
		assert.equal(clock.timers.size, 0);
		const second = new LivePosition(clock.win, (state) => { seen.push(state); });
		second.start();
		await settle();
		assert.equal(seen[1]?.status, 'denied');
		assert.equal(geo.watches, 1);
		second.stop();
	});

	it('follows every move, and says nothing for GPS drift', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'allow' });
		const clock = fakeWindow(geo);
		const seen: GeoState[] = [];
		const live = new LivePosition(clock.win, (state) => { seen.push(state); });
		live.start();
		await settle();
		geo.move(40.00002, -74);
		geo.move(40.013, -74);
		geo.move(40.043, -74);
		assert.deepEqual(seen.map((state) => state.fix?.lat), [40, 40.013, 40.043]);
		assert.equal(geo.calls, 0, 'one watch, no polling');
		live.stop();
		assert.equal(geo.live.size, 0);
	});

	it('shares one watch between the list and the map, and ends it with the last of them', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'allow' });
		const clock = fakeWindow(geo);
		const list = new LivePosition(clock.win, () => {});
		const map = new LivePosition(clock.win, () => {});
		list.start();
		map.start();
		await settle();
		assert.equal(geo.watches, 1);
		list.stop();
		assert.equal(geo.live.size, 1);
		map.stop();
		assert.equal(geo.live.size, 0);
	});

	it('stops while the view is behind another tab, and starts again when it is back', async () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'allow' });
		const clock = fakeWindow(geo);
		let shown = true;
		const live = new LivePosition(clock.win, () => {}, () => shown);
		live.start();
		await settle();
		shown = false;
		await clock.fire();
		assert.equal(geo.live.size, 0);
		shown = true;
		await clock.fire();
		assert.equal(geo.live.size, 1);
		assert.equal(geo.watches, 2);
		live.stop();
		assert.equal(clock.timers.size, 0);
	});

	it('starts a watch that went quiet again', () => {
		clearLocationFixForTests();
		const geo = fakeGeo({ now: 'allow' });
		const stop = watchLocation(asGeo(geo), () => {});
		reviveLocationWatch(asGeo(geo));
		assert.equal(geo.watches, 1);
		reviveLocationWatch(asGeo(geo), false, Date.now() + LOCATION_WATCH_STALE_MS + 1);
		assert.equal(geo.watches, 2);
		reviveLocationWatch(asGeo(geo), true);
		assert.equal(geo.watches, 3, 'the phone was unlocked');
		assert.equal(geo.live.size, 1);
		stop();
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
