import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { Compass, compassOf } from '../src/heading';
import { RvMapView } from '../src/map-view';
import { DEFAULT_SETTINGS, type RVLocatorSettings } from '../src/types';

type Reply = 'granted' | 'denied';
type Spec = string | { cls?: string; text?: string; href?: string; attr?: Record<string, string> };

const settle = async (): Promise<void> => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };
const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** Obsidian's own additions to an element, as far as a map uses them. */
function dress(win: JSDOM['window']): void {
	Object.assign(win.Element.prototype, {
		addClass(this: Element, cls: string) { this.classList.add(...cls.split(/\s+/)); },
		removeClass(this: Element, cls: string) { this.classList.remove(...cls.split(/\s+/)); },
		hasClass(this: Element, cls: string) { return this.classList.contains(cls); },
		toggleClass(this: Element, cls: string, on?: boolean) { this.classList.toggle(cls, on); },
		empty(this: Element) { this.replaceChildren(); },
		setText(this: Element, text: string) { this.textContent = text; },
		setAttr(this: Element, name: string, value: string) { this.setAttribute(name, value); },
		createEl(this: Element, tag: string, spec: Spec = {}) {
			const el = this.ownerDocument.createElement(tag);
			const { cls, text, href, attr } = typeof spec === 'string' ? { cls: spec } as Exclude<Spec, string> : spec;
			if (cls) el.className = cls;
			if (text) el.textContent = text;
			for (const [name, value] of Object.entries({ ...attr, ...(href ? { href } : {}) })) el.setAttribute(name, value);
			this.appendChild(el);
			return el;
		},
		createDiv(this: HTMLElement, spec?: Spec) { return this.createEl('div', spec as never); },
		createSpan(this: HTMLElement, spec?: Spec) { return this.createEl('span', spec as never); },
	});
}

/**
 * One launch of Obsidian on an iPhone. As in WebKit: a question only inside a touch, one
 * answer for as long as the app lives, and a rejection while there is neither.
 */
function launch(reply: Reply, settings: Partial<RVLocatorSettings> = {}) {
	const { window: win } = new JSDOM('<body></body>', { pretendToBeVisual: true });
	dress(win);
	const names = ['window', 'document', 'HTMLElement', 'HTMLButtonElement', 'Element', 'SVGElement', 'Node'] as const;
	for (const name of names) (globalThis as Record<string, unknown>)[name] = name === 'window' ? win : win[name];
	const ios = { prompts: 0, calls: 0, touching: false, answer: null as Reply | null };
	(win as unknown as { DeviceOrientationEvent: unknown }).DeviceOrientationEvent = { requestPermission: () => {
		ios.calls += 1;
		if (ios.answer === null) {
			if (!ios.touching) return Promise.reject(new Error('requires a user gesture to prompt'));
			ios.prompts += 1;
			ios.answer = reply;
		}
		return Promise.resolve(ios.answer);
	} };
	const root = win.document.createElement('div');
	win.document.body.appendChild(root);
	const map = Object.create(RvMapView.prototype) as RvMapView & { applyUserFix(fix: { lat: number; lon: number }): void };
	(map as unknown as { contentEl: HTMLElement }).contentEl = root;
	map.bindHost({
		settings: { ...DEFAULT_SETTINGS, ...settings }, mapFocusPath: null, listMapPins: () => [],
		openMapNote: () => {}, openRoute: async () => {}, currentMapFix: () => null, notifyPin: () => {}, hideSplitMap: () => {},
	} as never, 'hub');
	return {
		ios, map, root,
		page: win as unknown as Window,
		open: () => { void map.onOpen(); map.applyUserFix({ lat: 28.8, lon: -82.3 }); },
		find: (name: string) => root.querySelector<HTMLElement>(name)!,
		/** The event reaches the page while iOS counts it as the person's own. */
		touch: (el: Element, type: string) => {
			ios.touching = true;
			el.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true }));
			ios.touching = false;
		},
		/** Standing still at home: the phone faces a way, and the GPS has no course. */
		async cone(facing: number): Promise<string | null> {
			await settle();
			for (let i = 0; i < 12; i += 1) {
				win.dispatchEvent(Object.assign(new win.Event('deviceorientation'), { webkitCompassHeading: facing, webkitCompassAccuracy: 10 }));
				await wait(20);
			}
			assert.ok(root.querySelector('.rv-map-user'), 'the dot is there either way');
			return root.querySelector<SVGElement>('.rv-map-heading')?.style.transform ?? null;
		},
	};
}

describe('The heading after Obsidian was closed', () => {
	it('a map that opens by itself asks nothing, and its first touch brings the cone', async () => {
		const at = launch('granted');
		at.open();
		assert.equal(at.ios.calls, 0);
		assert.equal(await at.cone(40), null, 'the plain dot of the report');
		at.touch(at.find('.rv-map-stage'), 'touchend');
		assert.equal(at.ios.prompts, 1);
		assert.equal(await at.cone(40), 'rotate(40.0deg)');
		at.touch(at.find('.rv-map-stage'), 'click');
		at.touch(at.find('.rv-map-fullscreen'), 'click');
		assert.equal(at.ios.calls, 1, 'once');
		void at.map.onClose();
	});

	for (const button of ['Full screen', 'Point north', 'My location', 'Show all']) {
		it(`${button} asks too`, () => {
			const at = launch('granted');
			at.open();
			at.touch(at.find(`[aria-label="${button}"]`), 'click');
			assert.equal(at.ios.prompts, 1);
			void at.map.onClose();
		});
	}

	it('closing the map, or its credit, does not', () => {
		const at = launch('granted');
		at.open();
		at.touch(at.find('.rv-map-hide'), 'click');
		at.touch(at.find('.rv-map-credit'), 'touchend');
		assert.equal(at.ios.calls, 0);
		void at.map.onClose();
	});

	it('the tap that opens the map is enough: the cone is there from the start', async () => {
		const at = launch('granted');
		at.ios.touching = true;
		compassOf(at.page).ask();
		at.ios.touching = false;
		at.open();
		assert.equal(await at.cone(75), 'rotate(75.0deg)');
		void at.map.onClose();
	});

	it('a no is quiet, keeps the dot, and is not asked again', async () => {
		const at = launch('denied');
		at.open();
		at.touch(at.find('.rv-map-stage'), 'touchend');
		assert.equal(await at.cone(40), null);
		at.touch(at.find('.rv-map-stage'), 'click');
		at.touch(at.find('[aria-label="My location"]'), 'click');
		await settle();
		assert.equal(at.ios.calls, 1);
		void at.map.onClose();
	});

	it('a touch that iOS does not count leaves the question for the next one', async () => {
		const at = launch('granted');
		at.open();
		at.find('.rv-map-stage').dispatchEvent(new at.page.document.defaultView!.Event('touchend', { bubbles: true }));
		await settle();
		assert.deepEqual([at.ios.calls, at.ios.prompts], [1, 0]);
		at.touch(at.find('.rv-map-stage'), 'click');
		assert.equal(at.ios.prompts, 1);
		assert.equal(await at.cone(10), 'rotate(10.0deg)');
		void at.map.onClose();
	});

	it('looking for an earlier yes without a touch neither prompts nor uses up the question', async () => {
		const at = launch('granted');
		at.open();
		await wait(1_600);
		assert.deepEqual([at.ios.calls, at.ios.prompts, at.ios.answer], [1, 0, null]);
		at.touch(at.find('.rv-map-stage'), 'touchend');
		assert.equal(at.ios.prompts, 1);
		assert.equal(await at.cone(200), 'rotate(200.0deg)');
		// The plugin is loaded again in the same app. iOS still has the yes.
		const got: number[] = [];
		const stop = new Compass(at.page).listen((value) => { got.push(value); });
		await wait(1_600);
		await at.cone(90);
		assert.equal(at.ios.prompts, 1);
		assert.ok(got.includes(90));
		stop();
		void at.map.onClose();
	});

	it('the test position of a computer asks for no sensor', () => {
		const at = launch('granted', { distanceTest: true });
		at.open();
		at.touch(at.find('.rv-map-stage'), 'click');
		at.touch(at.find('[aria-label="My location"]'), 'click');
		assert.equal(at.ios.calls, 0);
		void at.map.onClose();
	});

	it('every tap that opens a map asks, and the tray asks before it waits for a frame', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		const body = (head: string): string => main.slice(main.indexOf(head), main.indexOf('\n\t}\n', main.indexOf(head)));
		const tray = body('	private onNavTab(');
		assert.ok(tray.indexOf('this.askCompass()') > 0 && tray.indexOf('this.askCompass()') < tray.indexOf('afterNextPaint('));
		for (const head of ['	async openMapSoon(', '	toggleCardEarth(', '	keepMapWithNote(', '	highlightMapPin(']) assert.match(body(head), /this\.askCompass\(\)/, head);
		// These run with no tap.
		for (const head of ['	private reopenHubMap(', '	carryMapToOpenedFile(', '	private settleNoteMap(', '	ensureMapShell(', '	private resumeMapShell(']) assert.doesNotMatch(body(head), /askCompass/, head);
	});
});
