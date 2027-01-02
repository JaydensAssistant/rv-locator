import { DOCK_AWAY } from '../src/dock-motion';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { cardLook } from '../src/glancable-view';
import { JSDOM } from 'jsdom';
import { capsuleFade, CapsuleFade, GLYPH_AWAY_BLUR_PX } from '../src/capsule-fade';
import { NavSelector, fadeStripOut, springStripIn, type NavState } from '../src/nav-selector';
import { canLeaveStep } from '../src/onboarding';
import { PRIVACY_FULL, PRIVACY_NOTICE } from '../src/constants';
import { MAP_FLOOR_PX, mapFloorRatio } from '../src/map-shell';
import { RvMapView, spin, wrapBearing } from '../src/map-view';
import { deltaE00, parseHex } from '../src/color-math';
import { sanitizeUrgencyPalette, URGENCY_PALETTES } from '../src/urgency-palette';
import { DEFAULT_SETTINGS, mergeSettings, type RVLocatorSettings } from '../src/types';


const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
const { window } = dom;
const hostGlobals = globalThis as typeof globalThis & Record<string, unknown>;
hostGlobals.window = window;
hostGlobals.document = window.document;
hostGlobals.HTMLElement = window.HTMLElement;
hostGlobals.HTMLInputElement = window.HTMLInputElement;
hostGlobals.HTMLTextAreaElement = window.HTMLTextAreaElement;
hostGlobals.HTMLButtonElement = window.HTMLButtonElement;
hostGlobals.HTMLAnchorElement = window.HTMLAnchorElement;
hostGlobals.Element = window.Element;
hostGlobals.SVGElement = window.SVGElement;
hostGlobals.Node = window.Node;
hostGlobals.NodeFilter = window.NodeFilter;
hostGlobals.Document = window.Document;
hostGlobals.requestAnimationFrame = window.requestAnimationFrame.bind(window);
hostGlobals.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);

const proto = window.HTMLElement.prototype as HTMLElement & Record<string, (...args: never[]) => unknown>;
proto.addClass = function addClass(this: HTMLElement, cls: string) {
	this.classList.add(...cls.split(/\s+/).filter(Boolean));
};
proto.removeClass = function removeClass(this: HTMLElement, cls: string) {
	this.classList.remove(...cls.split(/\s+/).filter(Boolean));
};
proto.hasClass = function hasClass(this: HTMLElement, cls: string) {
	return this.classList.contains(cls);
};
proto.toggleClass = function toggleClass(this: HTMLElement, cls: string, force?: boolean) {
	this.classList.toggle(cls, force);
};
proto.empty = function empty(this: HTMLElement) {
	this.replaceChildren();
};
proto.setText = function setText(this: HTMLElement, text: string) {
	this.textContent = text;
};
proto.setAttr = function setAttr(this: HTMLElement, name: string, value: string) {
	this.setAttribute(name, value);
};
proto.createEl = function createEl(this: HTMLElement, tag: string, spec?: string | { cls?: string; text?: string; href?: string; attr?: Record<string, string> }) {
	const el = this.ownerDocument.createElement(tag);
	if (typeof spec === 'string') el.className = spec;
	else if (spec) {
		if (spec.cls) el.className = spec.cls;
		if (spec.text) el.textContent = spec.text;
		if (spec.href) el.setAttribute('href', spec.href);
		if (spec.attr) {
			for (const [key, value] of Object.entries(spec.attr)) el.setAttribute(key, value);
		}
	}
	this.appendChild(el);
	return el;
};
proto.createSpan = function createSpan(this: HTMLElement, spec?: string | { cls?: string; text?: string; attr?: Record<string, string> }) {
	return this.createEl('span', typeof spec === 'string' ? { cls: spec } : spec);
};
proto.createDiv = function createDiv(this: HTMLElement, spec?: string | { cls?: string; text?: string }) {
	return this.createEl('div', typeof spec === 'string' ? { cls: spec } : spec);
};

const source = (path: string): string => readFileSync(path, 'utf8');

describe('A theme or card layout picked in Settings shows at once', () => {
	it('a card drawn under other settings is out of date', () => {
		const base = mergeSettings({});
		const changes: Array<Partial<RVLocatorSettings>> = [
			{ urgencyPalette: 'aurora' },
			{ urgencyPalette: 'custom', urgencyCustomColors: ['#111111', '#222222', '#333333', '#444444'] },
			{ compactMode: !base.compactMode },
			{ glancablePaddingY: base.glancablePaddingY + 2 },
			{ distanceUnit: base.distanceUnit === 'miles' ? 'kilometers' : 'miles' },
			{ splitCityLine: !base.splitCityLine },
			{ showCardReturnStatus: !base.showCardReturnStatus },
		];
		for (const change of changes) {
			assert.notEqual(cardLook({ ...base, ...change }), cardLook(base), JSON.stringify(change));
			assert.equal(cardLook({ ...base, ...change, ...base }), cardLook(base), 'and back again');
		}
		// Side by side keeps the cards: their circles are sized again instead.
		assert.equal(cardLook({ ...base, glancableFitCount: 2 }), cardLook(base));
	});

	it('circles are sized and centered again, pins are drawn again, and the page takes the color', () => {
		const view = source('src/glancable-view.ts');
		assert.match(view, /if \(before !== String\(fitted\)\) for \(const card of this\.glanceCards\(\)\) this\.sizeCardBadges\(card\)/);
		assert.match(view, /for \(const actions of rails\) clearActionRail\(actions\)/);
		const main = source('src/main.ts');
		const save = main.slice(main.indexOf('async saveSettings()'), main.indexOf('async saveSettings()') + 1400);
		assert.match(save, /for \(const canvas of this\.mapCanvases\) canvas\.reloadPins\?\.\(\)/);
		assert.match(source('src/settings-tab.ts'), /urgencyCustomColors = custom;\s+this\.paintAccent\(\)/);
	});
});

describe('Six themes', () => {
	it('a theme that is gone becomes its nearest kept one', () => {
		const old = { purple: 'cotton-candy', green: 'pastel', blue: 'aurora', pink: 'cotton-candy', 'peach-blossom': 'sunset', 'lavender-bloom': 'cotton-candy', ocean: 'aurora', ember: 'sunset', accent: 'cotton-candy' };
		for (const [id, now] of Object.entries(old)) {
			assert.equal(sanitizeUrgencyPalette(id), now, id);
			assert.equal(mergeSettings({ urgencyPalette: id as never }).urgencyPalette, now);
		}
		assert.deepEqual(URGENCY_PALETTES.map((item) => item.label), ['Traffic light', 'Pastel traffic light', 'Color-blind safe', 'Sunset', 'Cotton Candy', 'Aurora']);
	});

	it('every step in a theme, and Aurora beside Cotton Candy, is a clear difference', () => {
		const rgb = (hex: string) => { const color = parseHex(hex); assert.ok(color); return color; };
		for (const { id, colors } of URGENCY_PALETTES) {
			for (let at = 1; at < 4; at += 1) assert.ok(deltaE00(rgb(colors[at - 1]!), rgb(colors[at]!)) >= 12, `${id} ${at}`);
		}
		const [candy, aurora] = ['cotton-candy', 'aurora'].map((id) => URGENCY_PALETTES.find((item) => item.id === id)!.colors);
		candy!.forEach((hex, at) => assert.ok(deltaE00(rgb(hex), rgb(aurora![at]!)) >= 15, `band ${at}`));
	});

	it('a custom set keeps the colors a person saved', () => {
		const saved = mergeSettings({ urgencyPalette: 'custom', urgencyCustomColors: ['#1f8a4c', '#d6a100', '#e06a00', '#d63c3c'] });
		assert.deepEqual(saved.urgencyCustomColors, ['#1f8a4c', '#d6a100', '#e06a00', '#d63c3c']);
	});
});

describe('A full screen card is over every pin', () => {
	it('sits in its own layer, and a tap on it never reaches a pin', () => {
		const css = source('styles.css');
		const z = (name: string): number => Number(new RegExp(`\\n\\.${name} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1]);
		assert.ok(z('rv-map-cards') > z('rv-map-pins'));
		assert.ok(z('rv-map-cards') > 2, 'the pins of a note map are at 2');
		const bar = [...css.matchAll(/\n\.rv-map-bar \{[^}]*z-index: (\d+)/g)].map((found) => Number(found[1]));
		assert.ok(z('rv-map-cards') < Math.max(...bar));
		const map = source('src/map-view.ts');
		const hit = map.slice(map.indexOf('private pinHitAt('), map.indexOf('private pinTapZooms('));
		assert.match(hit, /if \(target instanceof Element && target\.closest\('\.rv-map-card'\)\) return null;/);
		assert.match(hit, /if \(node\.closest\('\.rv-map-card'\)\) return null;/);
	});
});

interface Harness {
	map: RvMapView & { zoom: number; paint(): void; bearing: number; viewW: number; viewH: number; centerLat: number; centerLon: number };
	stage: HTMLElement;
	root: HTMLElement;
	opened: string[];
	send(type: string, id: number, x: number, y: number, target?: EventTarget, extra?: Record<string, unknown>): void;
}

/** A map with no frames: each paint is at once, and a turn lands on its goal. */
function openMap(points: Array<[number, number]> = [[28.54, -81.38]]): Harness {
	const win = window;
	Object.defineProperty(win, 'requestAnimationFrame', { value: undefined, configurable: true });
	const root = win.document.createElement('div');
	win.document.body.appendChild(root);
	const opened: string[] = [];
	const map = Object.create(RvMapView.prototype) as Harness['map'];
	(map as unknown as { contentEl: HTMLElement }).contentEl = root;
	const card = { address: '', city: '', study: false, spoke: '', attempted: '', studied: '', met: '', metWith: '', visits: '', studyRatio: '', literature: '', media: '', lessons: [] };
	map.bindHost({
		settings: { ...DEFAULT_SETTINGS, distanceTest: true }, mapFocusPath: null,
		listMapPins: () => points.map(([lat, lon], rank) => ({ path: `RVs/${rank}.md`, name: `Pin ${rank}`, lat, lon, priority: 4, urgency: 1, days: 1, color: '#d63c3c', glyph: '!', fresh: false, stateIcon: null, shadeIcon: null, markText: null, rank, card })),
		openMapNote: (path: string) => { opened.push(path); }, openRoute: async () => {}, currentMapFix: () => null, notifyPin: () => {},
	} as never, 'hub');
	void map.onOpen();
	map.zoom = 15;
	map.paint();
	const stage = root.querySelector<HTMLElement>('.rv-map-stage')!;
	return {
		map, stage, root, opened,
		send: (type, id, x, y, target = stage, extra = {}) => {
			const event = new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...extra });
			Object.defineProperties(event, { pointerId: { value: id }, isPrimary: { value: id === 1 }, pointerType: { value: 'touch' } });
			target.dispatchEvent(event);
		},
	};
}

/** Two fingers on a circle, turned from 0 by `degrees` in small steps. */
function turnFingers(at: Harness, degrees: number, radius = 100, mid = [320, 240]): void {
	const spot = (angle: number, side: 1 | -1): [number, number] => [mid[0]! + side * radius * Math.cos(angle * Math.PI / 180), mid[1]! + side * radius * Math.sin(angle * Math.PI / 180)];
	at.send('pointerdown', 1, ...spot(0, 1));
	at.send('pointerdown', 2, ...spot(0, -1));
	const steps = Math.ceil(Math.abs(degrees));
	for (let step = 1; step <= steps; step += 1) {
		at.send('pointermove', 1, ...spot(degrees * step / steps, 1));
		at.send('pointermove', 2, ...spot(degrees * step / steps, -1));
	}
	at.send('pointerup', 1, ...spot(degrees, 1));
	at.send('pointerup', 2, ...spot(degrees, -1));
}

describe('A map that turns', () => {
	it('wraps the bearing and turns a step there and back', () => {
		assert.equal(wrapBearing(370), 10);
		assert.equal(wrapBearing(-190), 170);
		assert.equal(Object.is(wrapBearing(360), 0), true);
		const there = spin(3, 4, 50);
		const back = spin(there.x, there.y, -50);
		assert.ok(Math.hypot(back.x - 3, back.y - 4) < 1e-9);
	});

	it('stays locked for a small twist, turns with a larger one, and snaps to north from close by', () => {
		const at = openMap();
		turnFingers(at, 14);
		assert.equal(at.map.bearing, 0, '24px around at 100px is still a pinch');
		turnFingers(at, 60);
		assert.ok(at.map.bearing < -40 && at.map.bearing > -48, `clockwise fingers turn the map clockwise: ${at.map.bearing}`);
		const needle = at.root.querySelector<SVGElement>('.rv-map-compass svg')!;
		assert.match(needle.style.transform, new RegExp(`rotate\\(${-at.map.bearing}deg\\)`));
		const near = openMap();
		turnFingers(near, 20);
		assert.equal(near.map.bearing, 0, 'within 7 degrees');
		void at.map.onClose();
	});

	it('keeps the ground between the fingers between them', () => {
		const at = openMap();
		const ground = (x: number, y: number): { x: number; y: number } => (at.map as unknown as { groundAt(x: number, y: number): { x: number; y: number } }).groundAt(x, y);
		const before = ground(200, 150);
		turnFingers(at, 70, 80, [200, 150]);
		const after = ground(200, 150);
		assert.ok(Math.hypot(after.x - before.x, after.y - before.y) * 256 * 2 ** at.map.zoom < 0.5);
	});

	it('the compass points north, Show all keeps the direction, and a new map starts north up', () => {
		const at = openMap();
		turnFingers(at, 90);
		assert.notEqual(at.map.bearing, 0);
		at.root.querySelector<HTMLElement>('.rv-map-compass')!.click();
		assert.equal(at.map.bearing, 0);
		turnFingers(at, 90);
		const turned = at.map.bearing;
		at.root.querySelector<HTMLElement>('[aria-label="Show all"]')!.click();
		assert.notEqual(turned, 0);
		assert.equal(at.map.bearing, turned);
		assert.equal(openMap().map.bearing, 0);
		assert.deepEqual([...at.root.querySelectorAll('.rv-map-bar button')].map((button) => button.getAttribute('aria-label')), ['Full screen', 'Point north', 'My location', 'Show all', 'Hide map']);
		assert.doesNotMatch(source('src/types.ts'), /bearing/i, 'nothing is saved');
	});

	it('pins stay upright and are the same elements after a turn', () => {
		const at = openMap([[28.54, -81.38], [28.542, -81.376]]);
		const pins = [...at.root.querySelectorAll('.rv-map-pin')];
		assert.equal(pins.length, 2);
		turnFingers(at, 60);
		assert.deepEqual([...at.root.querySelectorAll('.rv-map-pin')], pins);
		assert.equal(at.root.querySelector('.rv-map-ground .rv-map-pin'), null, 'nothing that turns holds a pin');
	});

	it('two fingers that land on pins turn the map and open nothing', () => {
		const at = openMap([[28.54, -81.38], [28.542, -81.376]]);
		const [one, two] = [...at.root.querySelectorAll<HTMLElement>('.rv-map-pin')];
		at.send('pointerdown', 1, 420, 240, one!);
		at.send('pointerdown', 2, 220, 240, two!);
		for (let step = 1; step <= 60; step += 1) {
			const angle = step * Math.PI / 180;
			at.send('pointermove', 1, 320 + 100 * Math.cos(angle), 240 + 100 * Math.sin(angle), one!);
			at.send('pointermove', 2, 320 - 100 * Math.cos(angle), 240 - 100 * Math.sin(angle), two!);
		}
		at.send('pointerup', 2, 270, 153, two!);
		at.send('pointerup', 1, 370, 327, one!);
		assert.ok(at.map.bearing < -40);
		assert.deepEqual(at.opened, []);
	});

	it('Shift turns with a drag and with the arrow keys', () => {
		const at = openMap();
		at.send('pointerdown', 1, 420, 240, at.stage, { shiftKey: true });
		for (let step = 1; step <= 30; step += 1) at.send('pointermove', 1, 320 + 100 * Math.cos(step * Math.PI / 180), 240 + 100 * Math.sin(step * Math.PI / 180));
		at.send('pointerup', 1, 406, 290);
		assert.ok(Math.abs(at.map.bearing + 30) < 0.5, String(at.map.bearing));
		const view = at.stage.ownerDocument.defaultView!;
		at.stage.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
		assert.ok(Math.abs(at.map.bearing + 15) < 0.5);
	});
});

describe('The grip', () => {
	it('never leaves less than five buttons need, and a short pane keeps its largest share', () => {
		assert.equal(Math.round(mapFloorRatio(930, false, 0.72) * 930), MAP_FLOOR_PX);
		assert.equal(mapFloorRatio(200, false, 0.72), 0.72);
		assert.equal(mapFloorRatio(930, true, 0.72), 0);
		// 8px, five 40px buttons, four 8px gaps, and 12px left.
		assert.equal(MAP_FLOOR_PX, 8 + 5 * 40 + 4 * 8 + 12);
		assert.doesNotMatch(source('styles.css') + source('src/main.ts') + source('src/map-shell.ts'), /is-tight/, 'the buttons never pack closer');
	});

	it('writes sizes that no card inherits', () => {
		const css = source('styles.css');
		for (const name of ['--rv-map-size', '--rv-note-map', '--rv-map-room']) assert.match(css, new RegExp(`@property ${name} \\{[^}]*inherits: false`));
		const view = source('src/glancable-view.ts');
		assert.match(view, /if \(open && box === measured\) return;/);
	});
});

describe('the button for the files', () => {
	const phone = (): JSDOM['window'] => new JSDOM('<!DOCTYPE html><html><body class="is-phone rv-iphone"></body></html>', { pretendToBeVisual: true }).window;
	const state = (surface: NavState['surface']): NavState => ({ surface, path: 'A.md', file: null } as unknown as NavState);

	it('is there on a visit note, a hub, and a base, not over a full screen map, and opens the files', () => {
		const { document } = phone();
		let opened = 0;
		const nav = new NavSelector(() => {}, document as unknown as Document, () => 3, () => {}, () => false, () => { opened += 1; });
		nav.show(state('visit'));
		const root = document.querySelector('.rv-nav');
		const button = document.querySelector('.rv-nav-files') as unknown as HTMLElement;
		assert.equal(root?.classList.contains('has-files'), true);
		assert.equal(button.getAttribute('aria-label'), 'File navigation');
		button.click();
		assert.equal(opened, 1);
		nav.show(state('hub'));
		assert.equal(root?.classList.contains('has-files'), true);
		nav.show(state('map'));
		assert.equal(root?.classList.contains('has-files'), false);
		nav.show(state('visit'));
		assert.equal(root?.classList.contains('has-files'), true);
		assert.equal(document.querySelectorAll('.rv-nav-files').length, 1);
		nav.destroy();
	});

	it('sits across from Obsidian’s button: 44px, 20px from the side, its top on the safe area', () => {
		const css = readFileSync('styles.css', 'utf8');
		const rule = /\.rv-nav\.has-files button\.rv-nav-files \{([^}]*)\}/.exec(css)?.[1] ?? '';
		assert.match(rule, /top: max\(env\(safe-area-inset-top, 0px\), 8px\);/);
		assert.match(rule, /left: calc\(env\(safe-area-inset-left, 0px\) \+ 20px\);/);
		assert.match(rule, /width: 44px;/);
	});
});

describe('the blur of a fade', () => {
	const blur = (frame: Keyframe | undefined): number => Number(/blur\((.*)px\)/.exec(String(frame?.filter))?.[1]);

	it('is zero at rest, full when gone, and runs on the times of the fade', () => {
		for (const cue of ['alone', 'ahead'] as const) {
			const out = capsuleFade(true, { opacity: 1, scale: 1 }, cue);
			const back = capsuleFade(false, { opacity: 0, scale: 1.1 }, cue);
			assert.ok(out && back);
			assert.deepEqual([blur(out.glyphs[0]), blur(out.glyphs.at(-1))], [0, GLYPH_AWAY_BLUR_PX]);
			assert.deepEqual([blur(back.glyphs[0]), blur(back.glyphs.at(-1))], [GLYPH_AWAY_BLUR_PX, 0]);
			for (const plan of [out, back]) assert.deepEqual(plan.glyphs.map((one) => [one.offset, one.easing]), plan.keyframes.map((one) => [one.offset, one.easing]));
		}
	});

	it('turns around from the blur that is on screen', () => {
		assert.equal(blur(capsuleFade(false, { opacity: 0.25, scale: 1.07 }, 'alone')?.glyphs[0]), 3);
	});

	it('moves every part on one clock, and leaves nothing behind', async () => {
		const { document } = new JSDOM('<body><div><button id="a"><i></i><b></b></button><button id="b"><svg></svg></button></div></body>').window;
		const made: Array<{ on: string; currentTime: number; cancelled: boolean }> = [];
		const ends: Array<() => void> = [];
		(document.defaultView as unknown as { Element: { prototype: { animate: unknown } } }).Element.prototype.animate = function animate(this: Element) {
			const one = { on: this.tagName.toLowerCase() + this.id, currentTime: 0, cancelled: false, startTime: 0, ready: Promise.resolve(), finished: new Promise<void>((resolve) => { ends.push(resolve); }), cancel(): void { this.cancelled = true; } };
			made.push(one);
			return one;
		};
		const at = (selector: string): HTMLElement => document.querySelector(selector) as unknown as HTMLElement;
		const fade = new CapsuleFade(at('div'), at('#a'), [at('#b')]);
		void fade.run(true, { opacity: 1, scale: 1 }, 'ahead');
		assert.deepEqual(made.map((one) => one.on), ['buttona', 'i', 'b', 'buttonb', 'svg']);
		void fade.run(false, { opacity: 0.5, scale: 1.05 }, 'ahead');
		assert.deepEqual(made.map((one) => one.cancelled), [...Array<boolean>(5).fill(true), ...Array<boolean>(5).fill(false)]);
		ends.forEach((end) => { end(); });
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.ok(made.every((one) => one.cancelled));
	});
});

describe('the sort strip leaves as the tray does', () => {
	const strip = (reduced: boolean): { doc: Document; bar: HTMLElement; end: () => void } => {
		const { window: view } = new JSDOM('<body><div class="rv-bar-shell is-sort-open"><div class="rv-bar-sort"><button>Close</button></div></div></body>');
		const ends: (() => void)[] = [];
		view.matchMedia = (() => ({ matches: reduced })) as unknown as typeof view.matchMedia;
		const proto = view.HTMLElement.prototype as unknown as { animate: unknown; getBoundingClientRect: unknown };
		proto.animate = () => ({ finished: new Promise<void>((resolve) => { ends.push(resolve); }) });
		proto.getBoundingClientRect = () => ({ height: 62 });
		const doc = view.document as unknown as Document;
		return { doc, bar: doc.querySelector('.rv-bar-shell') as HTMLElement, end: () => { for (const end of ends) end(); } };
	};

	it('fades a picture that takes no touch, then drops it', async () => {
		const { doc, bar, end } = strip(false);
		fadeStripOut(bar);
		fadeStripOut(bar);
		const pictures = doc.querySelectorAll<HTMLElement>('.rv-bar-leaving');
		assert.equal(pictures.length, 1);
		assert.equal(pictures[0]?.inert, true);
		assert.equal(doc.querySelector('.rv-bar-shell'), bar, 'the real one is still the first');
		end();
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(doc.querySelector('.rv-bar-leaving'), null);
	});

	it('only fades with Reduce Motion, as the tray does', () => {
		const { doc, bar } = strip(true);
		const frames: Keyframe[][] = [];
		(doc.defaultView as unknown as { HTMLElement: { prototype: { animate: unknown } } }).HTMLElement.prototype.animate = (next: Keyframe[]) => { frames.push(next); return { finished: new Promise(() => {}) }; };
		springStripIn(bar);
		fadeStripOut(bar);
		assert.equal(frames.length, 2);
		assert.ok(frames.flat().every((frame) => frame.transform === undefined || frame.transform === 'none'));
	});

	it('springs in the place of the tray too, and turns around only for the same strip', () => {
		const { doc, bar } = strip(false);
		const frames: Keyframe[][] = [];
		(doc.defaultView as unknown as { HTMLElement: { prototype: { animate: unknown } } }).HTMLElement.prototype.animate = (next: Keyframe[]) => { frames.push(next); return { finished: new Promise(() => {}) }; };
		springStripIn(bar, 'sort');
		assert.deepEqual(frames, [[{ transform: DOCK_AWAY }, { transform: 'none' }], [{ opacity: '0' }, { opacity: 1 }]]);
		fadeStripOut(bar);
		frames.length = 0;
		const sorts = doc.querySelector<HTMLElement>('.rv-bar-leaving')!;
		sorts.style.opacity = '0.4';
		springStripIn(bar, 'filter');
		assert.equal(frames[1]?.[0]?.opacity, '0', 'the filters are not the sorts');
		assert.ok(sorts.isConnected, 'and the sorts go on leaving');
		springStripIn(bar, 'sort');
		assert.equal(frames[3]?.[0]?.opacity, '0.4');
		assert.equal(sorts.isConnected, false);
	});
});

describe('setup guide and what is sent', () => {
	it('needs one home county to go on from the area step', () => {
		assert.equal(canLeaveStep('area', []), false);
		assert.equal(canLeaveStep('area', ['  ']), false);
		assert.equal(canLeaveStep('area', ['Citrus, FL']), true);
		assert.equal(canLeaveStep('key', []), true);
		assert.doesNotMatch(readFileSync('src/onboarding.ts', 'utf8'), /optional/i);
	});

	it('names the position, both services, and what is never sent', () => {
		assert.match(PRIVACY_NOTICE, /phone’s position go to Geoapify/);
		assert.match(PRIVACY_NOTICE, /OpenStreetMap/);
		const readme = readFileSync('README.md', 'utf8').replaceAll('**', '');
		for (const [who, what] of PRIVACY_FULL) assert.ok(readme.includes(`${who} ${what}`), who);
	});
});
