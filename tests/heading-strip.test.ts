import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import {
	COMPASS_FRESH_MS, COMPASS_RECHECK_MS, COURSE_FRESH_MS, travelCourse, Compass, HeadingSources, arrowAngle, easeHeading, headingStep, readCompass, readCourse, wrapHeading,
} from '../src/heading';
import { SIDE_SCROLLERS, guardSideScrollers } from '../src/swipe-guard';
import { cycleFilter, filterValuesOf, type StripSource } from '../src/strip-fill';

const css = readFileSync('styles.css', 'utf8');
const main = readFileSync('src/main.ts', 'utf8');
const between = (text: string, from: string, to: string): string => {
	const start = text.indexOf(from);
	assert.ok(start >= 0, from);
	return text.slice(start, text.indexOf(to, start + from.length));
};

describe('Heading on the map', () => {
	it('takes the turn of the map off the heading', () => {
		assert.equal(arrowAngle(90, 0), 90);
		assert.equal(arrowAngle(90, 90), 0, 'facing what is at the top');
		assert.equal(arrowAngle(10, 350), 20);
		assert.equal(arrowAngle(350, 10), 340);
		assert.equal(arrowAngle(0, -45), 45);
	});

	it('goes the short way over north, and arrives', () => {
		assert.equal(headingStep(350, 10), 20);
		assert.equal(headingStep(10, 350), -20);
		const over = easeHeading(350, 10, 50);
		assert.ok(over > 350 || over < 10, String(over));
		const back = easeHeading(10, 350, 50);
		assert.ok(back > 350 || back < 10, String(back));
		let at = 350;
		let frames = 0;
		while (at !== 10 && frames < 200) {
			at = easeHeading(at, 10, 16);
			frames += 1;
		}
		assert.equal(at, 10);
		assert.ok(frames > 5 && frames < 60, String(frames));
	});

	it('has no course for null, NaN, -1, or someone standing still', () => {
		assert.equal(readCourse({ heading: null, speed: null }), null);
		assert.equal(readCourse({ heading: Number.NaN, speed: 1 }), null);
		assert.equal(readCourse({ heading: -1, speed: 1 }), null);
		assert.equal(readCourse({ heading: 90, speed: 0 }), null);
		assert.equal(readCourse(null), null);
		assert.equal(readCourse({ heading: 90, speed: 1.4 }), 90);
		assert.equal(readCourse({ heading: 360 }), 0);
		assert.equal(wrapHeading(undefined), null);
		assert.equal(wrapHeading(-90), 270);
	});

	it('reads the iPhone compass, and alpha only when it means north', () => {
		assert.equal(readCompass({ webkitCompassHeading: 120, webkitCompassAccuracy: 10, alpha: 5 }), 120);
		assert.equal(readCompass({ webkitCompassHeading: 120, webkitCompassAccuracy: -1 }), null);
		assert.equal(readCompass({ webkitCompassHeading: -1 }), null);
		assert.equal(readCompass({ alpha: 90, absolute: false }), null);
		assert.equal(readCompass({ alpha: 90, absolute: true }), 270);
		assert.equal(readCompass({ webkitCompassHeading: 350 }, 90), 80);
		assert.equal(readCompass(null), null);
	});

	it('believes the compass first, then the GPS, then nobody', () => {
		const heard = new HeadingSources();
		assert.equal(heard.read(0), null);
		heard.hearCourse(200, 0);
		assert.deepEqual(heard.read(1), { source: 'gps', value: 200 });
		heard.hearCompass(40, 10);
		assert.deepEqual(heard.read(11), { source: 'compass', value: 40 });
		heard.hearCompass(null, 20);
		assert.equal(heard.read(10 + COMPASS_FRESH_MS)?.source, 'gps', 'a compass gone quiet gives way');
		heard.hearCourse(null, 4_000);
		assert.equal(heard.read(4_001), null, 'stopped, so the dot alone');
		heard.hearCourse(90, 5_000);
		assert.equal(heard.read(5_000 + COURSE_FRESH_MS), null);
	});

	it('asks only inside a tap, and stays quiet when refused', async () => {
		const page = new JSDOM('').window as unknown as Window & { DeviceOrientationEvent?: unknown };
		let asked = 0;
		let answer = 'denied';
		page.DeviceOrientationEvent = { requestPermission: () => { asked += 1; return Promise.resolve(answer); } };
		const turn = (value: number): void => {
			const event = new (page as unknown as { Event: typeof Event }).Event('deviceorientation');
			page.dispatchEvent(Object.assign(event, { webkitCompassHeading: value }));
		};
		const compass = new Compass(page);
		const got: number[] = [];
		const stop = compass.listen((value) => { got.push(value); });
		assert.equal(asked, 0, 'opening a map asks for nothing');
		compass.ask();
		compass.ask();
		assert.equal(asked, 1);
		await new Promise((done) => setTimeout(done, 0));
		turn(10);
		assert.deepEqual(got, []);
		answer = 'granted';
		compass.ask();
		await new Promise((done) => setTimeout(done, 0));
		turn(20);
		assert.deepEqual(got, [20]);
		stop();
		turn(30);
		assert.deepEqual(got, [20], 'the sensor rests with no map open');
	});

	it('does nothing without a compass, and does not trip over one that throws', () => {
		const page = new JSDOM('').window as unknown as Window & { DeviceOrientationEvent?: unknown };
		page.DeviceOrientationEvent = undefined;
		new Compass(page).ask();
		page.DeviceOrientationEvent = { requestPermission: () => { throw new Error('not in a tap'); } };
		new Compass(page).ask();
	});

	it('asks from the My location button before anything else, and nowhere else', () => {
		const map = readFileSync('src/map-view.ts', 'utf8');
		assert.match(map, /private locateMe\(\): void \{[^}]*compassOf\(view\)\.ask\(\);/);
		assert.equal(map.match(/\.ask\(\)/g)?.length, 1);
		assert.doesNotMatch(main, /compassOf|requestPermission/);
	});

	it('is a 22px dot centered on the place, with a 68 degree beam to 32px', () => {
		const dot = between(css, '.rv-map-user {', '}');
		assert.match(dot, /box-sizing: border-box;\s*width: 22px;\s*height: 22px;\s*border: 2\.5px solid #fff;/);
		assert.match(dot, /transform: translate\(-50%, -50%\);/);
		assert.match(readFileSync('src/map-view.ts', 'utf8'), /const BEAM = \{ from: 10\.8, whole: 14\.7, tip: 32, half: 34 \}/);
	});

	it('listens again after a plugin reload, without a prompt and outside the tap', (t) => {
		t.mock.timers.enable({ apis: ['setTimeout'] });
		const page = new JSDOM('').window as unknown as Window & { DeviceOrientationEvent?: unknown };
		page.setTimeout = ((run: () => void, ms: number) => setTimeout(run, ms)) as unknown as typeof page.setTimeout;
		page.clearTimeout = ((id: number) => { clearTimeout(id); }) as typeof page.clearTimeout;
		let asked = 0;
		let answer: string | null = null;
		page.DeviceOrientationEvent = { requestPermission: () => {
			asked += 1;
			return answer ? Promise.resolve(answer) : Promise.reject(new Error('requires a user gesture to prompt'));
		} };
		const got: number[] = [];
		const turn = (value: number): void => {
			const event = new (page as unknown as { Event: typeof Event }).Event('deviceorientation');
			page.dispatchEvent(Object.assign(event, { webkitCompassHeading: value }));
		};
		const settle = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) await Promise.resolve(); };
		assert.ok(COMPASS_RECHECK_MS > 1_000, 'iOS passes a tap on to timers for one second');
		return (async () => {
			const compass = new Compass(page);
			const stop = compass.listen((value) => { got.push(value); });
			t.mock.timers.tick(COMPASS_RECHECK_MS - 1);
			assert.equal(asked, 0, 'not while it still counts as the tap');
			t.mock.timers.tick(1);
			assert.equal(asked, 1);
			await settle();
			turn(10);
			assert.deepEqual(got, [], 'never allowed: quiet');
			stop();
			answer = 'granted';
			const shut = compass.listen(() => {});
			shut();
			t.mock.timers.tick(COMPASS_RECHECK_MS);
			assert.equal(asked, 1, 'a map closed again looks for nothing');
			compass.listen((value) => { got.push(value); });
			t.mock.timers.tick(COMPASS_RECHECK_MS);
			await settle();
			turn(20);
			assert.deepEqual(got, [20]);
		})();
	});

	it('listens at once where there is nothing to ask', () => {
		const page = new JSDOM('').window as unknown as Window & { DeviceOrientationEvent?: unknown };
		page.DeviceOrientationEvent = {};
		const got: number[] = [];
		new Compass(page).listen((value) => { got.push(value); });
		const event = new (page as unknown as { Event: typeof Event }).Event('deviceorientationabsolute');
		page.dispatchEvent(Object.assign(event, { absolute: true, alpha: 90 }));
		assert.deepEqual(got, [270]);
	});

	describe('in a moving car', () => {
		const road = { lat: 28.8, lon: -82.3, at: 0 };
		/** About 12 m/s, due east. */
		const mile = (at: number): typeof road => ({ ...road, lon: road.lon + at * 0.000125 / 1_000, at });

		it('follows the phone, whatever the road does', () => {
			const heard = new HeadingSources();
			for (let at = 0; at <= 20_000; at += 1_000) {
				const facing = (at / 1_000) * 30 % 360;
				heard.hearCourse(travelCourse({ heading: 200, speed: 30 }, mile(at), null), at);
				heard.hearCompass(facing, at);
				assert.deepEqual(heard.read(at + 1), { source: 'compass', value: facing });
			}
		});

		it('takes the GPS only once the compass is quiet, and gives back at the first word', () => {
			const heard = new HeadingSources();
			heard.hearCompass(40, 0);
			for (let at = 0; at <= 30_000; at += 1_000) heard.hearCourse(200, at);
			assert.deepEqual(heard.read(30_001), { source: 'gps', value: 200 });
			heard.hearCompass(75, 30_002);
			assert.deepEqual(heard.read(30_002), { source: 'compass', value: 75 });
			assert.equal(heard.read(30_001 + COMPASS_FRESH_MS)?.source, 'compass');
			assert.equal(heard.read(30_002 + COMPASS_FRESH_MS)?.source, 'gps');
		});

		it('holds nothing over once the car stops', () => {
			const heard = new HeadingSources();
			for (let at = 0; at <= 10_000; at += 1_000) heard.hearCourse(200, at);
			heard.hearCourse(null, 11_000);
			assert.equal(heard.read(11_001), null, 'no compass: the dot');
			heard.hearCompass(40, 11_002);
			assert.deepEqual(heard.read(11_002), { source: 'compass', value: 40 });
		});

		it('works out a course the device leaves out, and not from noise', () => {
			const made = travelCourse({ heading: null, speed: null }, mile(4_000), road);
			assert.ok(made !== null && Math.abs(made - 90) < 0.1, String(made));
			assert.ok(Math.abs(travelCourse({ heading: -1, speed: 12 }, mile(4_000), road)! - 90) < 0.1);
			assert.equal(travelCourse({ heading: 12, speed: 9 }, mile(4_000), road), 12);
			assert.equal(travelCourse({ heading: null, speed: 0 }, mile(4_000), road), null);
			assert.equal(travelCourse({ heading: null, speed: null }, { ...road, lon: -82.30005, at: 1_000 }, road), null);
			assert.equal(travelCourse({ heading: null, speed: null }, mile(20_000), road), null, 'too long ago');
			assert.equal(travelCourse({ heading: null, speed: null }, mile(4_000), null), null);
		});
	});
});

describe('A sideways row keeps its own drag', () => {
	it('is marked only while it has more than fits', () => {
		const { window } = new JSDOM('<div class="rv-strip-scroll"><button></button></div><p></p>');
		const row = window.document.querySelector<HTMLElement>('.rv-strip-scroll')!;
		let wide = 500;
		Object.defineProperty(row, 'clientWidth', { get: () => 300 });
		Object.defineProperty(row, 'scrollWidth', { get: () => wide });
		const stop = guardSideScrollers(window.document);
		const touch = (at: Element): void => { at.dispatchEvent(new window.Event('touchstart', { bubbles: true })); };
		touch(row.firstElementChild!);
		assert.equal(row.dataset.ignoreSwipe, 'true');
		wide = 300;
		touch(row);
		assert.equal(row.dataset.ignoreSwipe, undefined);
		touch(window.document.querySelector('p')!);
		stop();
		wide = 500;
		touch(row);
		assert.equal(row.dataset.ignoreSwipe, undefined);
	});

	it('covers the dock strips and the whole bar under them', () => {
		assert.ok(SIDE_SCROLLERS.includes('.rv-strip-scroll'));
		assert.match(readFileSync('src/bar-shell.ts', 'utf8'), /dataset\.ignoreSwipe = 'true'/);
	});
});

describe('Filters and sorts over a note', () => {
	it('opens no hub, and the strip is the one the hub has', () => {
		const open = between(main, '	private openNoteStrip(', '\n	}\n');
		assert.match(open, /fillStrip\(bar, kind, this,/);
		assert.doesNotMatch(open, /openNoteHub|openHub/);
		assert.match(readFileSync('src/nearby-view.ts', 'utf8'), /fillStrip\(bar, kind, this\.plugin,/);
	});

	it('moves one filter at a time, and leaves the campaign alone with none on', () => {
		const calls: string[] = [];
		const set = (name: string) => (value: string): Promise<void> => { calls.push(`${name} ${value}`); return Promise.resolve(); };
		let campaign = false;
		const source = {
			settings: { returnScope: 'active', snoozeListFilter: 'all', genderFilter: 'all', campaignListFilter: 'all' },
			campaignOn: () => campaign,
			setNearbySort: () => {},
			setReturnScope: set('status'),
			setSnoozeListFilter: set('snooze'),
			setGenderFilter: set('gender'),
			setCampaignListFilter: set('campaign'),
			resetHubFilters: () => {},
		} as unknown as StripSource;
		assert.equal(cycleFilter(source, 'status'), true);
		assert.equal(cycleFilter(source, 'snooze'), true);
		assert.equal(cycleFilter(source, 'gender'), true);
		assert.equal(cycleFilter(source, 'campaign'), false);
		campaign = true;
		assert.equal(cycleFilter(source, 'campaign'), true);
		assert.deepEqual(calls.map((call) => call.split(' ')[0]), ['status', 'snooze', 'gender', 'campaign']);
		assert.deepEqual(filterValuesOf(source), { status: 'active', campaign: 'all', snooze: 'all', gender: 'all' });
	});

	it('finishes a return once the list is on the page again, and not after another note opened', () => {
		const view = readFileSync('src/glancable-view.ts', 'utf8');
		const back = between(view, '	private backOnSurface(', '\n	}\n');
		assert.match(back, /if \(!this\.root\.isConnected && this\.awaitPage\(touched\)\) return;\s*this\.resting = false;/);
		const wait = between(view, '	private awaitPage(', '\n	}\n');
		assert.match(wait, /if \(turn !== this\.pageTurn\) return;[\s\S]*this\.backOnSurface\(touched\);/);
		assert.match(wait, /this\.pageFrames >= PAGE_WAIT_FRAMES/);
		assert.match(between(view, '	private restSurface(', '\n	}\n'), /this\.pageTurn \+= 1;\s*this\.pageFrames = 0;\s*if \(this\.resting\) return;/);
	});

	it('keeps what was picked over a note for the next hub only', () => {
		const start = between(main, '	startHubFilters(): void {', '\n	}\n');
		assert.match(start, /if \(this\.filtersPicked\) \{\s*this\.filtersPicked = false;\s*this\.filtersKeptFor = this\.hubWorkEpoch;/);
		assert.match(start, /this\.filtersKeptFor !== this\.hubWorkEpoch\) this\.resetHubFilters\(\);/);
	});
});

describe('One top edge on the phone', () => {
	it('is drawn by one rule for every page of ours', () => {
		assert.match(css, /html body\.is-phone \.workspace-leaf > \.workspace-leaf-content\.is-rv-app > \.view-content \{\s*-webkit-mask-image: [^;]*0\.25\) 0%, #000 var\(--rv-top-fade\)\) !important;/);
		assert.equal(css.match(/--rv-top-fade: /g)?.length, 2, 'with the round buttons and without');
		assert.doesNotMatch(css, /is-rv-app::before/, 'no band over it');
		assert.match(css, /\.is-list-top \.cm-content > \.cm-line:has\(> br:only-child\) \+ \.bases-embed \{\s*margin-top: calc\(-1 \*/, 'the editor starts the list where reading view does');
		assert.doesNotMatch(css, /is-hidden-nav[^{]*rv-locator-scroll/, 'the same with the bars away');
	});
});
