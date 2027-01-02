import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import {
	COMPASS_FRESH_MS, COURSE_FRESH_MS, RIDE_HOLD_MS, readTravel, Compass, HeadingSources, arrowAngle, easeHeading, headingStep, readCompass, readCourse, wrapHeading,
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

	describe('on a ride', () => {
		const ride = (): HeadingSources => {
			const heard = new HeadingSources();
			heard.hearCompass(40, 0);
			heard.hearCourse(200, 0, 12);
			heard.hearCourse(200, 1_000, 12);
			heard.hearCompass(40, 1_000);
			return heard;
		};

		it('follows the GPS although the compass is fresh, and turns with the road', () => {
			const heard = ride();
			assert.deepEqual(heard.read(1_001), { source: 'gps', value: 200 });
			heard.hearCourse(290, 2_000, 9);
			heard.hearCompass(41, 2_000);
			assert.deepEqual(heard.read(2_001), { source: 'gps', value: 290 });
		});

		it('does not take one jump of the GPS, or a walk, for a ride', () => {
			const heard = new HeadingSources();
			heard.hearCompass(40, 0);
			heard.hearCourse(200, 0, 8);
			assert.equal(heard.read(1)?.source, 'compass');
			for (let at = 1; at < 6; at += 1) {
				heard.hearCompass(40, at * 1_000);
				heard.hearCourse(200, at * 1_000, 1.8);
				assert.equal(heard.read(at * 1_000)?.source, 'compass');
			}
		});

		it('keeps the GPS through a slow corner, and the last course at a light', () => {
			const heard = ride();
			heard.hearCourse(210, 2_000, 2);
			heard.hearCompass(40, 2_000);
			assert.deepEqual(heard.read(2_001), { source: 'gps', value: 210 });
			for (let at = 3_000; at < 3_000 + RIDE_HOLD_MS; at += 1_000) {
				heard.hearCourse(null, at, 0);
				heard.hearCompass(40, at);
				assert.deepEqual(heard.read(at), { source: 'gps', value: 210 });
			}
			heard.hearCourse(220, 14_500, 7);
			assert.deepEqual(heard.read(14_501), { source: 'gps', value: 220 }, 'off again before the hold was over');
		});

		it('hands back to the compass once it has been slow long enough, also when the GPS went quiet', () => {
			const heard = ride();
			heard.hearCourse(null, 2_000, 0);
			heard.hearCompass(40, 2_000 + RIDE_HOLD_MS);
			assert.deepEqual(heard.read(2_000 + RIDE_HOLD_MS), { source: 'compass', value: 40 });
			const tunnel = ride();
			tunnel.hearCompass(40, 1_000 + COURSE_FRESH_MS);
			assert.equal(tunnel.read(1_000 + COURSE_FRESH_MS)?.source, 'compass');
		});

		it('works out what the device leaves out from the fix before', () => {
			const from = { lat: 28.8, lon: -82.3, at: 0 };
			const east = { lat: 28.8, lon: -82.2995, at: 4_000 };
			const made = readTravel({ heading: null, speed: null }, east, from);
			assert.ok(made.speed! > 11 && made.speed! < 13, String(made.speed));
			assert.ok(Math.abs(made.course! - 90) < 0.1);
			assert.deepEqual(readTravel({ heading: 12, speed: 9 }, east, from), { course: 12, speed: 9 });
			assert.deepEqual(readTravel({ heading: null, speed: 0 }, east, from), { course: null, speed: 0 });
			assert.deepEqual(readTravel({ heading: null, speed: null }, { ...from, lon: -82.30005, at: 1_000 }, from), { course: null, speed: 0 }, 'noise');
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
