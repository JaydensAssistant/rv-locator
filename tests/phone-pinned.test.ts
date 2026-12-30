import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { mountEmbeddedMap, type MapHost } from '../src/map-view';
import { NavSelector } from '../src/nav-selector';
import { PaneShiftWatch, shiftOf, writeShift } from '../src/phone-chrome';
import { DEFAULT_SETTINGS } from '../src/types';

const css = readFileSync('styles.css', 'utf8');
const main = readFileSync('src/main.ts', 'utf8');

describe('drawer: ours ride with the page, as the native buttons do', () => {
	it('reads the sideways offset of a transform', () => {
		assert.equal(shiftOf('matrix(1, 0, 0, 1, 17.67, 0)'), 17.67);
		assert.equal(shiftOf('matrix(1, 0, 0, 1, -361, 0)'), -361);
		assert.equal(shiftOf('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 42, 0, 0, 1)'), 42);
		assert.equal(shiftOf('none'), 0);
		assert.equal(shiftOf(''), 0);
	});

	it('follows from the first pixel until the page is home, also after the drawer counts as closed', () => {
		const { window } = new JSDOM('<div id="pane"></div>');
		const pane = window.document.getElementById('pane') as HTMLElement;
		const frames: (() => void)[] = [];
		window.requestAnimationFrame = ((fn: () => void) => frames.push(fn)) as never;
		window.cancelAnimationFrame = (() => { frames.length = 0; }) as never;
		let open = true;
		const seen: number[] = [];
		const watch = new PaneShiftWatch(() => pane, () => open, (x) => { seen.push(x); });
		const at = (x: number): void => { pane.style.transform = x ? `matrix(1, 0, 0, 1, ${x}, 0)` : ''; };
		at(4);
		watch.follow();
		watch.follow();
		assert.equal(frames.length, 1, 'one loop');
		const next = (x: number): void => { at(x); frames.shift()?.(); };
		next(18);
		next(18);
		open = false;
		next(7);
		next(0);
		assert.deepEqual(seen, [4, 18, 7, 0]);
		assert.equal(frames.length, 0, 'stops at rest');
		open = true;
		at(30);
		watch.follow();
		watch.stop();
		assert.equal(seen.at(-1), 0);
		assert.equal(frames.length, 0);
	});

	it('leaves no value at rest', () => {
		const { window } = new JSDOM('<div></div>');
		const el = window.document.querySelector('div') as HTMLElement;
		writeShift(el, 18);
		assert.equal(el.style.getPropertyValue('--rv-pane-x'), '18px');
		writeShift(el, 0);
		assert.equal(el.style.getPropertyValue('--rv-pane-x'), '');
		writeShift(null, 5);
	});

	it('keeps the capsule on screen, and a capsule made during the drag gets the offset', () => {
		const { window } = new JSDOM('<body></body>', { pretendToBeVisual: true });
		const nav = new NavSelector(() => {}, window.document, () => 4);
		const state = { surface: 'hub', path: '', accent: '', offerNew: false } as const;
		nav.setShift(18);
		nav.show(state);
		const root = window.document.querySelector('.rv-nav') as HTMLElement;
		assert.equal(root.style.getPropertyValue('--rv-pane-x'), '18px');
		nav.dismiss();
		assert.equal(nav.isOpen(), false);
		assert.equal(root.classList.contains('is-away'), false);
		nav.destroy();
		window.close();
		assert.doesNotMatch(main, /setAway\(sidebar/);
		assert.match(css, /\.rv-nav > \*,\s*\.rv-bar-shell,\s*\.rv-map-shell \.rv-map\.is-fullscreen \{\s*translate: var\(--rv-pane-x, none\);/);
	});
});

it('keeps the map buttons in one column, split and full, on the native button', () => {
	const px = (rule: RegExp): number => Number(rule.exec(css)?.[1]);
	const split = px(/body\.rv-iphone \.rv-map-bar \{\s*right: calc\(env\(safe-area-inset-right, 0px\) \+ (\d+)px\);/);
	const full = px(/\.rv-map-bar \{\s*position: fixed;[^}]*right: calc\(env\(safe-area-inset-right, 0px\) \+ (\d+)px\);/);
	const splitSize = px(/\n\.rv-map-bar button \{[^}]*?\bwidth: (\d+)px;/);
	const fullSize = px(/\.workspace-leaf-content\[data-type="rv-locator-map"\]\) \.rv-map-bar button \{\s*width: (\d+)px;/);
	assert.equal(split + splitSize / 2, 42);
	assert.equal(full + fullSize / 2, 42);
});

it("fades the capsule on the times of Obsidian's own bar, the same both ways", () => {
	const shown = /button\.rv-nav-selector \{\s*--rv-nav-ease[^}]*\}/.exec(css)?.[0] ?? '';
	const away = /\.rv-nav\.is-away button\.rv-nav-selector \{[^}]*\}/.exec(css)?.[0] ?? '';
	for (const rule of [shown, away]) {
		assert.match(rule, /opacity 200ms ease-in-out,\s*scale 300ms ease-out,\s*filter 300ms ease-out,/);
	}
	assert.match(away, /visibility 0s linear 200ms;/);
});

describe('the card of a full screen pin', () => {
	const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, Element: globalThis.Element };
	afterEach(() => { Object.assign(globalThis, saved); });

	const open = () => {
		const { window } = new JSDOM('<body><div id="map"></div></body>');
		Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element });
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
		const calls: string[] = [];
		const pin = {
			path: 'One.md', name: 'One', lat: 28.54, lon: -81.38, color: '#1f8a4c', urgency: 1, priority: 3, status: 'Active',
			stateIcon: '', snoozed: false, card: { address: '', city: '' },
		};
		const host = {
			settings: { ...DEFAULT_SETTINGS, distanceTest: true },
			mapFocusPath: 'One.md',
			hubMapIsFullscreen: () => true,
			listMapPins: () => [pin],
			currentMapFix: () => null,
			openRoute: async () => {},
			openMapNote: (path: string) => { calls.push(`open ${path}`); },
			// The list's own card: a blank tap finds the pin, a control acts.
			paintGlanceCard: (parent: HTMLElement) => {
				const card = create(parent, 'div', 'rv-locator-card');
				card.addEventListener('click', () => { calls.push('find pin'); });
				create(card, 'div', 'rv-locator-place').addEventListener('click', () => { calls.push('toggle map'); });
				create(card, 'button', 'badge').addEventListener('click', (event) => { event.stopPropagation(); calls.push('badge'); });
				return true;
			},
		} as unknown as MapHost;
		const parent = window.document.getElementById('map') as HTMLElement;
		const map = mountEmbeddedMap(parent, host, 'hub');
		const fire = (el: Element, type: string, detail = 1): void => { el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20, detail })); };
		const button = parent.querySelector('button.rv-map-pin') as HTMLElement;
		fire(button, 'pointerdown');
		fire(button, 'pointerup');
		const card = parent.querySelector('.rv-map-card .rv-locator-card') as HTMLElement;
		assert.ok(card);
		const tap = (el: Element): void => { fire(el, 'pointerdown'); fire(el, 'click'); };
		return { card, calls, fire, tap, done: () => { map.destroy(); } };
	};

	it('ignores the click that ends the tap on the pin', () => {
		const m = open();
		m.fire(m.card, 'click');
		assert.deepEqual(m.calls, []);
		m.done();
	});

	it('opens the visit from a blank spot or the address, once, and leaves a control its own tap', () => {
		const m = open();
		m.tap(m.card);
		m.tap(m.card.querySelector('.rv-locator-place') as Element);
		m.tap(m.card.querySelector('.badge') as Element);
		assert.deepEqual(m.calls, ['open One.md', 'open One.md', 'badge']);
		m.done();
	});

	it('goes to the split in the turn the note is ready, in the same tab', () => {
		const settle = main.slice(main.indexOf('private settleNoteMap'), main.indexOf('private shownNoteLeaf'));
		assert.match(settle, /if \(!ready && attempt < 90\)[\s\S]*if \(this\.hubMapFullscreen\) \{[^}]*this\.setHubMapFullscreen\(false\);\s*this\.syncNoteMap\(\);\s*\}\s*this\.paintEarthStates\(\);/);
		assert.match(main, /if \(this\.hubMapOpen \|\| \(this\.noteMapOpen && this\.hubMapFullscreen\)\) \{\s*this\.keepMapWithNote\(path\);/);
	});

	it('is placed from its real height before the frame is painted', () => {
		const map = readFileSync('src/map-view.ts', 'utf8');
		assert.match(map, /\n\t\tnudge\(\);\n\t\tif \(typeof requestAnimationFrame === 'function'\) requestAnimationFrame\(nudge\);/);
	});
});
