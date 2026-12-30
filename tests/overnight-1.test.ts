import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, it } from 'node:test';
import { tabElement, tabSwapsFiles } from '../src/hub-cover';
import { trackGripDrag } from '../src/map-shell';
import { mountEmbeddedMap, type MapHost } from '../src/map-view';
import { PhoneChromeWatch, sidebarIsOpen } from '../src/phone-chrome';
import { DEFAULT_SETTINGS } from '../src/types';

const main = readFileSync('src/main.ts', 'utf8');
const css = readFileSync('styles.css', 'utf8');
const tick = (ms = 0): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

function press(window: JSDOM['window'], target: EventTarget, type: string, id: number, x: number, y: number, primary = true): void {
	const event = new window.Event(type, { bubbles: true, cancelable: true });
	Object.assign(event, { pointerId: id, clientX: x, clientY: y, isPrimary: primary, button: 0, pointerType: 'touch' });
	target.dispatchEvent(event);
}

describe('hub blackout', () => {
	it('lets only a tab that shows files swap a hub, never a linked pane or a sidebar', () => {
		for (const type of ['markdown', 'bases', undefined, '']) assert.equal(tabSwapsFiles(type, false), true, String(type));
		for (const type of ['backlink', 'outline', 'outgoing-link', 'localgraph', 'file-properties']) assert.equal(tabSwapsFiles(type, false), false, type);
		assert.equal(tabSwapsFiles('markdown', true), false);
	});

	it('takes the whole tab, so the swap cover counts, and nothing from the next tab', () => {
		const { window } = new JSDOM('<div class="workspace-leaf" id="a"><div class="rv-hub-swap-cover"></div><div class="workspace-leaf-content"></div></div><div class="workspace-leaf" id="b"><div class="workspace-leaf-content"><i></i></div></div>');
		const doc = window.document;
		const tab = tabElement({ view: { containerEl: doc.querySelector('#a .workspace-leaf-content') } });
		assert.equal(tab?.id, 'a');
		assert.equal(tab?.contains(doc.querySelector('.rv-hub-swap-cover')), true);
		assert.equal(tab?.contains(doc.querySelector('i')), false);
		assert.equal(tabElement({}), null);
	});

	it('guards both hooks and brings a hub back when its tab kept it', () => {
		const hook = main.slice(main.indexOf('private installReadingModeOpen'), main.indexOf('private previewStateFor'));
		assert.match(hook, /const swaps = !plugin\.unloaded && !plugin\.leafInSidebar\(this\);/);
		assert.match(hook, /const swaps = !plugin\.unloaded && tabSwapsFiles\(viewState\.type, plugin\.leafInSidebar\(this\)\);/);
		assert.equal(hook.match(/if \(swaps\) plugin\.returnHubIfStayed\(this\);/g)?.length, 3);
	});
});

describe('grip drag', () => {
	const grip = () => {
		const { window } = new JSDOM('<div id="grip"></div><div id="list"></div>');
		const doc = window.document;
		const el = doc.getElementById('grip') as HTMLElement;
		const list = doc.getElementById('list') as HTMLElement;
		const moves: number[] = [];
		let ended = 0;
		el.addEventListener('pointerdown', (event) => {
			trackGripDrag(el, event, (move) => { moves.push(move.clientY); }, () => { ended += 1; });
		});
		return { window, el, list, moves, ended: () => ended };
	};

	it('ends on a lift and on a cancel, and later touches do nothing', () => {
		for (const last of ['pointerup', 'pointercancel']) {
			const { window, el, list, moves, ended } = grip();
			press(window, el, 'pointerdown', 1, 0, 100);
			press(window, el, 'pointermove', 1, 0, 90);
			press(window, el, last, 1, 0, 90);
			press(window, list, 'pointermove', 2, 0, 20);
			assert.deepEqual(moves, [90], last);
			assert.equal(ended(), 1, last);
		}
	});

	it('ignores another finger, and ends when a new first finger lands', () => {
		const { window, el, list, moves, ended } = grip();
		press(window, el, 'pointerdown', 1, 0, 100);
		press(window, list, 'pointermove', 2, 0, 20, false);
		press(window, list, 'pointerup', 2, 0, 20, false);
		assert.deepEqual([moves.length, ended()], [0, 0]);
		press(window, list, 'pointerdown', 3, 0, 20);
		press(window, list, 'pointermove', 3, 0, 10);
		assert.deepEqual([moves.length, ended()], [0, 1]);
	});

	it('never closes the map', () => {
		const drag = main.slice(main.indexOf('private bindShellGrip'), main.indexOf('private syncShellSlots'));
		assert.doesNotMatch(drag, /hideSplitMap|0\.08/);
		const view = readFileSync('src/glancable-view.ts', 'utf8');
		assert.doesNotMatch(view.slice(view.indexOf('private bindHubHandle'), view.indexOf('private flashCard')), /hideSplitMap|0\.08/);
	});
});

describe('map fingers and repaints', () => {
	const open = () => {
		const { window } = new JSDOM('<body><div id="map"></div><div id="else"></div></body>', { pretendToBeVisual: true });
		const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, Element: globalThis.Element };
		Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element });
		const node = window.HTMLElement.prototype as unknown as Record<string, unknown>;
		const proto = window.Element.prototype as unknown as Record<string, unknown>;
		const create = (parent: Element, tag: string, options?: { cls?: string; text?: string; attr?: Record<string, string> } | string): HTMLElement => {
			const el = window.document.createElement(tag);
			const opt = typeof options === 'string' ? { cls: options } : options ?? {};
			if (opt.cls) el.className = opt.cls;
			if (opt.text) el.textContent = opt.text;
			for (const [key, value] of Object.entries(opt.attr ?? {})) el.setAttribute(key, value);
			parent.appendChild(el);
			return el;
		};
		proto.empty = function (this: Element) { this.replaceChildren(); };
		proto.addClass = function (this: Element, ...names: string[]) { this.classList.add(...names); };
		proto.removeClass = function (this: Element, ...names: string[]) { this.classList.remove(...names); };
		proto.toggleClass = function (this: Element, name: string, on: boolean) { this.classList.toggle(name, on); };
		proto.setAttr = function (this: Element, name: string, value: string) { this.setAttribute(name, value); };
		proto.createDiv = function (this: Element, options?: never) { return create(this, 'div', options); };
		proto.createSpan = function (this: Element, options?: never) { return create(this, 'span', options); };
		proto.createEl = function (this: Element, tag: string, options?: never) { return create(this, tag, options); };
		void node;
		let canvas: { releaseTouches?(): void } | null = null;
		const host = {
			settings: { ...DEFAULT_SETTINGS, distanceTest: true },
			mapFocusPath: null,
			listMapPins: () => [],
			currentMapFix: () => null,
			openMapNote: () => {},
			openRoute: async () => {},
			attachMap: (next: { releaseTouches?(): void }) => { canvas = next; return () => {}; },
		} as unknown as MapHost;
		const parent = window.document.getElementById('map') as HTMLElement;
		const map = mountEmbeddedMap(parent, host, 'split');
		const stage = parent.querySelector('.rv-map-stage') as HTMLElement;
		const label = (): string => `${parent.querySelector('.rv-map-scale-label')?.textContent} ${(parent.querySelector('.rv-map-scale-bar') as HTMLElement).style.width}`;
		return { window, stage, label, other: window.document.getElementById('else') as HTMLElement, release: () => canvas?.releaseTouches?.(), done: () => { map.destroy(); Object.assign(globalThis, saved); } };
	};
	const drag = async (m: ReturnType<typeof open>, id: number): Promise<void> => {
		press(m.window, m.stage, 'pointerdown', id, 100, 100);
		press(m.window, m.stage, 'pointermove', id, 150, 100);
		press(m.window, m.stage, 'pointermove', id, 260, 100);
		await tick(40);
		press(m.window, m.stage, 'pointerup', id, 260, 100);
	};

	it('pans with one finger after a touch whose end was never heard', async () => {
		const m = open();
		const before = m.label();
		press(m.window, m.stage, 'pointerdown', 1, 60, 60);
		await drag(m, 2);
		assert.equal(m.label(), before);
		m.done();
	});

	it('forgets a finger that lifts or cancels elsewhere, or when a drawer opens', async () => {
		const m = open();
		const before = m.label();
		for (const end of [() => press(m.window, m.other, 'pointerup', 1, 0, 0), () => press(m.window, m.other, 'pointercancel', 1, 0, 0), () => m.release()]) {
			press(m.window, m.stage, 'pointerdown', 1, 60, 60);
			end();
			// Not a first finger, so only the clearing above can have emptied the list.
			press(m.window, m.stage, 'pointerdown', 2, 100, 100, false);
			press(m.window, m.stage, 'pointermove', 2, 260, 100, false);
			await tick(40);
			assert.equal(m.label(), before);
			press(m.window, m.stage, 'pointerup', 2, 260, 100, false);
		}
		m.done();
	});

	it('still pinches, once per frame', async () => {
		const m = open();
		const before = m.label();
		press(m.window, m.stage, 'pointerdown', 1, 100, 100);
		press(m.window, m.stage, 'pointerdown', 2, 140, 100, false);
		press(m.window, m.stage, 'pointermove', 2, 200, 100, false);
		press(m.window, m.stage, 'pointermove', 2, 300, 100, false);
		assert.equal(m.label(), before, 'waits for the frame');
		await tick(40);
		assert.notEqual(m.label(), before);
		m.done();
	});

	it('repaints the shell only for a new size', () => {
		const place = main.slice(main.indexOf('private placeShellNow'), main.indexOf('private watchShellSpacer'));
		assert.match(place, /const box = `\$\{shell\.style\.width\}\|\$\{shell\.style\.height\}\|\$\{under\}`;/);
		// Behind a drawer only the sideways place is written, so the size and the picture hold.
		assert.match(place, /if \(this\.sidebarOpen\(\)\) \{[^}]*shell\.style\.left = `\$\{spot\.left\}px`;\s*return;\s*\}/);
	});

	it('asks for a failed tile again', async () => {
		const m = open();
		const img = m.stage.querySelector('img') as HTMLImageElement;
		const src = img.src;
		const real = m.window.setTimeout;
		const waits: number[] = [];
		let due = (): void => {};
		m.window.setTimeout = ((fn: () => void, ms: number) => { waits.push(ms); due = fn; return waits.length; }) as never;
		for (let n = 0; n < 4; n += 1) {
			img.dispatchEvent(new m.window.Event('error'));
			due();
			due = () => {};
		}
		m.window.setTimeout = real;
		assert.deepEqual(waits, [2_000, 6_000, 15_000]);
		assert.equal(img.src, src);
		assert.equal(img.dataset.rvFailed, '1');
		m.done();
	});
});

describe('open sidebar', () => {
	it('reads the class, and does not trust it after a cancelled swipe', () => {
		const { window } = new JSDOM('<div class="workspace is-right-sidedock-open"></div>');
		const el = window.document.querySelector('.workspace') as HTMLElement;
		assert.equal(sidebarIsOpen(el, { right: { collapsed: false } }), true);
		assert.equal(sidebarIsOpen(el, { right: { collapsed: true } }), false);
		assert.equal(sidebarIsOpen(el, { right: null }), true);
		el.className = 'workspace';
		assert.equal(sidebarIsOpen(el, { right: { collapsed: false } }), false);
	});

	it('reports open, then closed when a cancel leaves the class on', async () => {
		const { window } = new JSDOM('<div class="workspace"></div>');
		const el = window.document.querySelector('.workspace') as HTMLElement;
		const right = { collapsed: true };
		const seen: boolean[] = [];
		const watch = new PhoneChromeWatch(window.document, el, () => ({ right }), (next) => { seen.push(next.sidebar); });
		watch.start();
		right.collapsed = false;
		el.classList.add('is-right-sidedock-open');
		await tick(10);
		right.collapsed = true;
		await tick(260);
		assert.deepEqual(seen, [true, false]);
		watch.stop();
	});

	it('lets touches through everything that floats, and hides none of it', () => {
		assert.match(css, /body\.rv-sidebar-open :is\(\.rv-nav, \.rv-bar-shell, \.rv-map-shell\),\s*body\.rv-sidebar-open :is\(\.rv-nav, \.rv-bar-shell, \.rv-map-shell\) \* \{\s*pointer-events: none !important;/);
		assert.doesNotMatch(css, /rv-sidebar-open[^{]*\{[^}]*(visibility|opacity|display)/);
	});
});

it('leaves no blank page under a hub', () => {
	assert.match(css, /\.markdown-source-view\.rv-locator-full-base \.cm-content \{\s*min-height: 0 !important;\s*padding-bottom: 0 !important;/);
});
