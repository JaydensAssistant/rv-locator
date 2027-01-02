import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, it } from 'node:test';
import { APP_TABS } from '../src/app-bar';
import { contentBottom, measureBottomChrome } from '../src/chrome-inset';
import { revealHubCard } from '../src/hub-layout';
import { applyListPlace, readListPlace } from '../src/list-place';
import { placeShellOver, shellUnderPx, writeShellUnder } from '../src/map-shell';
import { pillIcons, readNavHistory } from '../src/nav-history';
import { NAV_BAND_PX, NavSelector, dispatchNavTab, keyboardInset, navContent, navGeometry, navHighlight, NAV_TABS, watchGlassPress, type NavState, type NavSurface, type NavTabId } from '../src/nav-selector';
import { keepNotePlace } from '../src/reading-anchor';
import { PlusMenuHook } from '../src/plus-menu';
import { resetSettingsTab } from '../src/settings-reset';
import { DEFAULT_SETTINGS, mergeSettings } from '../src/types';

class FakeItem {
	title = '';
	icon = '';
	section = '';
	click: () => void = () => {};
	setTitle(value: string): this { this.title = value; return this; }
	setIcon(value: string): this { this.icon = value; return this; }
	setSection(value: string): this { this.section = value; return this; }
	onClick(value: () => void): this { this.click = value; return this; }
}

class FakeMenu {
	items: FakeItem[] = [];
	addItem(build: (item: FakeItem) => void): this {
		const item = new FakeItem();
		build(item);
		this.items.push(item);
		return this;
	}
}

type Bar = { createNewMenu: (...args: unknown[]) => unknown } & Record<string, unknown>;

function setup(navbar: unknown, options: { ios?: boolean; on?: boolean; chrome?: unknown } = {}) {
	const state = { on: options.on ?? true, created: 0 };
	const hook = new PlusMenuHook({
		ios: () => options.ios ?? true,
		enabled: () => state.on,
		navbar: () => navbar,
		nativeChrome: () => options.chrome,
		createNewRv: () => { state.created += 1; },
	});
	return { hook, state };
}

function inheritedBar(menu: () => unknown = () => new FakeMenu()): Bar {
	class Native {
		createNewMenu(): unknown { return menu(); }
	}
	return new Native() as unknown as Bar;
}

/** A finger down and up on `el`, with the click the browser makes of it. */
function tapOn(window: Window & typeof globalThis, el: Element, slide = 0): boolean {
	const send = (type: string, x: number): void => {
		el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { isPrimary: true, pointerId: 1, button: 0, clientX: x, clientY: 200 }));
	};
	let clicked = false;
	const heard = (): void => { clicked = true; };
	el.addEventListener('click', heard);
	send('pointerdown', 100);
	if (slide) send('pointermove', 100 + slide);
	send('pointerup', 100 + slide);
	if (Math.abs(slide) <= 10) (el as HTMLElement).click();
	el.removeEventListener('click', heard);
	return clicked;
}

describe('plus menu hook', () => {
	it('adds one Return visit item that runs the given create flow', () => {
		const bar = inheritedBar();
		const { hook, state } = setup(bar);
		hook.sync();
		assert.equal(hook.status().state, 'active');
		const menu = bar.createNewMenu() as FakeMenu;
		assert.deepEqual(menu.items.map((item) => [item.title, item.icon]), [['Return visit', 'user-plus']]);
		menu.items[0]?.click();
		assert.equal(state.created, 1);
	});

	it('passes this and the arguments to the original', () => {
		const calls: unknown[] = [];
		const bar: Bar = { createNewMenu(this: unknown, ...args: unknown[]) { calls.push(this, ...args); return new FakeMenu(); } };
		setup(bar).hook.sync();
		bar.createNewMenu('a', 2);
		assert.equal(calls[0], bar);
		assert.deepEqual(calls.slice(1), ['a', 2]);
	});

	it('is unavailable, and touches nothing, when the internals are missing', () => {
		for (const navbar of [undefined, null, {}, { createNewMenu: 'no' }]) {
			const { hook } = setup(navbar);
			hook.sync();
			assert.equal(hook.status().state, 'unavailable');
		}
	});

	it('does not patch off iOS or while the setting is off', () => {
		const bar = inheritedBar();
		const away = setup(bar, { ios: false }).hook;
		away.sync();
		assert.equal(away.status().state, 'not-ios');
		const off = setup(bar, { on: false }).hook;
		off.sync();
		assert.equal(off.status().state, 'off');
		assert.equal(Object.hasOwn(bar, 'createNewMenu'), false);
	});

	it('returns the native menu when addItem throws, and reports the error', () => {
		const broken = { addItem: () => { throw new Error('changed'); } };
		const bar = inheritedBar(() => broken);
		const { hook } = setup(bar);
		hook.sync();
		assert.equal(bar.createNewMenu(), broken);
		assert.equal(hook.status().lastError, 'changed');
	});

	it('returns whatever the original returned when it is not a menu', () => {
		const bar = inheritedBar(() => undefined);
		const { hook } = setup(bar);
		hook.sync();
		assert.equal(bar.createNewMenu(), undefined);
		assert.notEqual(hook.status().lastError, '');
	});

	it('lets an error from Obsidian itself through', () => {
		const bar = inheritedBar(() => { throw new Error('native'); });
		setup(bar).hook.sync();
		assert.throws(() => bar.createNewMenu(), /native/);
	});

	it('adds one item to a reused menu, and patches once across repeated syncs and toggles', () => {
		const menu = new FakeMenu();
		const bar = inheritedBar(() => menu);
		const { hook, state } = setup(bar);
		hook.sync();
		const wrapper = bar.createNewMenu;
		hook.sync();
		assert.equal(bar.createNewMenu, wrapper);
		bar.createNewMenu();
		bar.createNewMenu();
		state.on = false;
		hook.sync();
		state.on = true;
		hook.sync();
		bar.createNewMenu();
		assert.equal(menu.items.length, 1);
		menu.items[0]?.click();
		assert.equal(state.created, 1);
	});

	it('is inert as soon as the setting is off, before the patch is removed', () => {
		const bar = inheritedBar();
		const { hook, state } = setup(bar);
		hook.sync();
		const old = bar.createNewMenu() as FakeMenu;
		state.on = false;
		assert.equal((bar.createNewMenu() as FakeMenu).items.length, 0);
		old.items[0]?.click();
		assert.equal(state.created, 0);
		hook.sync();
		assert.equal(hook.status().state, 'off');
		assert.equal(Object.hasOwn(bar, 'createNewMenu'), false);
	});

	it('restores the original on unload, own or inherited', () => {
		const original = (): FakeMenu => new FakeMenu();
		const own: Bar = { createNewMenu: original };
		const first = setup(own).hook;
		first.sync();
		assert.notEqual(own.createNewMenu, original);
		first.destroy();
		assert.equal(own.createNewMenu, original);

		const inherited = inheritedBar();
		const second = setup(inherited).hook;
		second.sync();
		assert.equal(Object.hasOwn(inherited, 'createNewMenu'), true);
		second.destroy();
		assert.equal(Object.hasOwn(inherited, 'createNewMenu'), false);
		second.sync();
		assert.equal(Object.hasOwn(inherited, 'createNewMenu'), false);
	});

	it('leaves another wrapper in place, goes inert, and wakes without wrapping again', () => {
		const bar = inheritedBar();
		const { hook, state } = setup(bar);
		hook.sync();
		const ours = bar.createNewMenu;
		const theirs = function (this: unknown, ...args: unknown[]): unknown { return ours.apply(this, args); };
		bar.createNewMenu = theirs;
		state.on = false;
		hook.sync();
		state.on = true;
		assert.equal(bar.createNewMenu, theirs);
		assert.equal((bar.createNewMenu() as FakeMenu).items.length, 0);
		hook.sync();
		assert.equal(bar.createNewMenu, theirs);
		assert.equal((bar.createNewMenu() as FakeMenu).items.length, 1);
		hook.destroy();
		assert.equal(bar.createNewMenu, theirs);
		assert.equal((bar.createNewMenu() as FakeMenu).items.length, 0);
	});

	it('refreshes cached menus on install and removal, and survives a refresh that throws', () => {
		let refreshed = 0;
		const bar = inheritedBar();
		bar.refreshBarMenus = () => { refreshed += 1; };
		bar.updateMenus = () => { throw new Error('nope'); };
		const { hook } = setup(bar);
		hook.sync();
		hook.sync();
		assert.equal(refreshed, 1);
		assert.deepEqual(hook.status().refreshers, ['refreshBarMenus', 'updateMenus']);
		assert.equal(hook.status().state, 'active');
		assert.equal(hook.status().lastError, 'updateMenus: nope');
		hook.destroy();
		assert.equal(refreshed, 2);
	});

	it('finds the refresh method where Obsidian 1.16 keeps it', () => {
		let refreshed = 0;
		const chrome = { isShown: () => true, menus: { refreshBarMenus: () => { refreshed += 1; } } };
		const { hook } = setup(inheritedBar(), { chrome });
		hook.sync();
		assert.deepEqual([refreshed, hook.status().refreshers], [1, ['refreshBarMenus']]);
		hook.destroy();
		assert.equal(refreshed, 2);
	});
});

describe('New has exactly one home', () => {
	it('leaves the dock at five, and says when the + menu cannot create', () => {
		assert.deepEqual(NAV_TABS.map((tab) => tab.id), ['hub', 'filter', 'sort', 'campaign', 'map']);
		const bar = inheritedBar();
		const { hook, state } = setup(bar);
		assert.equal(hook.offersCreate(), false);
		hook.sync();
		assert.equal(hook.offersCreate(), true);
		state.on = false;
		hook.sync();
		assert.equal(hook.offersCreate(), false);
		const missing = setup(undefined).hook;
		missing.sync();
		assert.equal(missing.offersCreate(), false);
	});

	it('gives New back to the list when a menu comes out without the item, and takes it again later', () => {
		let menu: unknown = undefined;
		let changes = 0;
		const bar = inheritedBar(() => menu);
		const hook = new PlusMenuHook({ ios: () => true, enabled: () => true, navbar: () => bar, nativeChrome: () => null, createNewRv: () => {}, changed: () => { changes += 1; } });
		hook.sync();
		bar.createNewMenu();
		assert.equal(hook.offersCreate(), false);
		menu = new FakeMenu();
		bar.createNewMenu();
		assert.equal(hook.offersCreate(), true);
		assert.equal(changes, 2);
	});

	it('keeps New on the old bar, which covers the +', () => {
		assert.ok(APP_TABS.some((tab) => tab.id === 'new'));
	});
});

describe('navigation tray actions', () => {
	const run = (id: NavTabId, surface: NavSurface, path = ''): string[] => {
		const calls: string[] = [];
		dispatchNavTab(id, { surface, path }, {
			leaveFullMap: () => { calls.push('leave'); },
			openHub: (note) => { calls.push(`hub ${note}`); },
			openHubWith: (control, note) => { calls.push(`${control} ${note}`); },
			toggleMap: (note) => { calls.push(`map ${note}`); },
			openCampaign: () => { calls.push('campaign'); },
		});
		return calls;
	};

	it('acts in place on the hub and goes through the hub from a visit', () => {
		assert.deepEqual(run('hub', 'hub'), ['hub ']);
		assert.deepEqual(run('filter', 'hub'), ['filter ']);
		assert.deepEqual(run('map', 'hub'), ['map ']);
		assert.deepEqual(run('hub', 'visit', 'A.md'), ['hub A.md']);
		assert.deepEqual(run('filter', 'visit', 'A.md'), ['filter A.md']);
		assert.deepEqual(run('sort', 'visit', 'A.md'), ['sort A.md']);
		assert.deepEqual(run('map', 'visit', 'A.md'), ['map A.md']);
	});

	it('leaves a full screen map first, except for the sheets that open over it', () => {
		assert.deepEqual(run('hub', 'map'), ['leave', 'hub ']);
		assert.deepEqual(run('hub', 'map', 'A.md'), ['leave', 'hub A.md']);
		assert.deepEqual(run('sort', 'map'), ['leave', 'sort ']);
		assert.deepEqual(run('map', 'map', 'A.md'), ['leave', 'map A.md']);
		assert.deepEqual(run('campaign', 'map'), ['campaign']);
	});

	it('lights where you are, and what is switched on there', () => {
		assert.deepEqual((['hub', 'map', 'visit'] as const).map((surface) => navHighlight(surface)), [['hub'], ['map'], []]);
		assert.deepEqual(navHighlight('hub', ['map']), ['hub', 'map'], 'both ends of the dock');
		assert.deepEqual(navHighlight('hub', ['filter']), ['hub', 'filter']);
		assert.deepEqual(navHighlight('visit', ['map']), ['map']);
	});
});

describe('navigation geometry', () => {
	it('uses the position checked on a phone', () => {
		assert.deepEqual(navGeometry(430, 3), {
			selector: { right: 88, bottom: 28, width: 140, height: 48 },
			tray: { side: 28, bottom: 88 },
			band: 88,
		});
		assert.equal(NAV_BAND_PX, 88);
	});

	it('fills the room beside the native pill for 2, 3, and 4 buttons', () => {
		const widths = (screen: number): number[] => [2, 3, 4].map((icons) => navGeometry(screen, icons).selector.width);
		assert.deepEqual(widths(430), [192, 140, 88]);
		assert.deepEqual(widths(393), [155, 103, 51]);
		assert.deepEqual(widths(932), [204, 204, 204], 'a phone on its side stops at 204');
		assert.equal(navGeometry(430).selector.width, 88, 'an unknown pill counts as the widest');
	});

	it('never covers the native pill, and goes above the row where nothing fits in it', () => {
		for (let screen = 320; screen <= 460; screen += 1) {
			for (const icons of [2, 3, 4]) {
				const { selector, tray } = navGeometry(screen, icons);
				const pill = 34 + 52 * icons;
				const name = `${icons} buttons at ${screen}`;
				assert.equal(selector.right, 88, name);
				assert.ok(selector.width >= 36, `${name}: ${selector.width}`);
				if (selector.bottom === 28) {
					assert.ok(screen - selector.right - selector.width >= pill + 6, `${name} is clear of the pill`);
					assert.equal(tray.bottom, 88, name);
				} else {
					assert.ok(selector.bottom >= 76 && tray.bottom >= selector.bottom + selector.height, `${name} is above the row`);
				}
			}
		}
		assert.equal(navGeometry(320, 3).selector.width, 36);
		assert.equal(navGeometry(338, 3).selector.width, 48);
		assert.equal(navGeometry(375, 4).selector.width, 39);
		assert.deepEqual([371, 372].map((screen) => navGeometry(screen, 4).selector.bottom), [88, 28]);
	});

	it('drops the chevron under 96px and the label under 78px, and eases the padding from 16 to 10', () => {
		const shows = (width: number): string => {
			const { label, chevron } = navContent(width);
			return `${label ? 'label' : ''}${chevron ? ' chevron' : ''}`;
		};
		assert.deepEqual([96, 95, 78, 77].map(shows), ['label chevron', 'label', 'label', '']);
		assert.deepEqual([192, 140, 96, 78].map((width) => navContent(width).pad), [16, 16, 10.5, 10]);
		assert.equal(navContent(51).pad, 14.5, 'an icon alone is in the middle');
	});

	it('narrows the tray margin only on a small screen, and centers the tray on a wide one', () => {
		assert.equal(navGeometry(320).tray.side, 16);
		assert.equal(navGeometry(390).tray.side, 28);
		assert.equal(navGeometry(932).tray.side, 256);
	});

	it('tells the keyboard from a small change in height', () => {
		assert.deepEqual(keyboardInset(844, 844, { height: 844, offsetTop: 0, scale: 1 }), { open: false, inset: 0 });
		assert.deepEqual(keyboardInset(844, 844, { height: 500, offsetTop: 0, scale: 1 }), { open: true, inset: 344 });
		assert.deepEqual(keyboardInset(844, 500, { height: 500, offsetTop: 0, scale: 1 }), { open: true, inset: 0 });
		assert.equal(keyboardInset(844, 844, { height: 422, offsetTop: 0, scale: 2 }).open, false);
	});
});

describe('native pill detection', () => {
	const leaf = (back: number, forward: number): unknown => ({
		history: { backHistory: Array.from({ length: back }, () => ({})), forwardHistory: Array.from({ length: forward }, () => ({})) },
	});

	it('counts back and forward apart, and takes forward alone as the widest pill', () => {
		assert.deepEqual(readNavHistory(leaf(3, 1)), { back: 3, forward: 1 });
		const icons = (back: number, forward: number): number => pillIcons(readNavHistory(leaf(back, forward)));
		assert.deepEqual([icons(0, 0), icons(5, 0), icons(2, 1), icons(0, 1)], [2, 3, 4, 4]);
	});

	it('takes the widest pill when the internals are missing, changed, or throw', () => {
		const throws = { get history(): unknown { throw new Error('changed'); } };
		for (const bad of [null, undefined, {}, { history: null }, { history: {} }, { history: { backHistory: [] } }, { history: { backHistory: 1, forwardHistory: 0 } }, throws]) {
			assert.equal(readNavHistory(bad), null);
			assert.equal(pillIcons(readNavHistory(bad)), 4);
		}
	});

	it('is checked on every event that can change it', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		for (const name of ['file-open', 'active-leaf-change', 'layout-change']) assert.ok(main.includes(`workspace.on('${name}', refresh)`), name);
	});
});

describe('navigation capsule and tray', () => {
	const phone = (row = '') => {
		const { window } = new JSDOM(`<body class="is-phone rv-iphone rv-phone-nav">${row}<textarea></textarea></body>`, { pretendToBeVisual: true });
		Object.defineProperty(window, 'innerWidth', { value: 430, configurable: true });
		Object.defineProperty(window, 'innerHeight', { value: 932, configurable: true, writable: true });
		return window;
	};
	const place = (el: Element | null, left: number, top: number, right: number, bottom: number): void => {
		assert.ok(el);
		el.getBoundingClientRect = () => ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) });
	};
	const visit: NavState = { surface: 'visit', path: 'A.md', accent: '#d63c3c' };
	const hub: NavState = { surface: 'hub', path: '', accent: '#1f8a4c' };

	/** What Jayden's phone reported: a hidden five button row whose + ends at x=260 and starts at y=842. */
	const misleading = '<div class="mobile-navbar"><button id="back"></button><button id="forward"></button><button id="add"><svg class="svg-icon lucide-plus"></svg></button><button id="tabs"></button><button id="menu"></button></div>';
	const placeMisleading = (document: Document): void => {
		place(document.querySelector('.mobile-navbar'), 0, 842, 430, 932);
		['back', 'forward', 'add', 'tabs', 'menu'].forEach((id, index) => {
			const right = 260 + (index - 2) * 86;
			place(document.getElementById(id), right - 90, 842, right, 890);
		});
	};

	it('stays beside the real + when the hidden page row says the + ends at x=260', () => {
		const seen: string[] = [];
		for (const row of [misleading, '']) {
			const window = phone(row);
			const { document } = window;
			if (row) placeMisleading(document);
			const nav = new NavSelector(() => {}, document, () => 3);
			nav.show(visit);
			const selector = document.querySelector<HTMLElement>('.rv-nav-selector');
			const tray = document.querySelector<HTMLElement>('.rv-nav-tray');
			assert.ok(selector && tray);
			assert.equal(selector.style.right, '88px');
			assert.equal(selector.style.bottom, '28px');
			assert.equal(selector.style.width, '140px');
			assert.equal(selector.style.height, '48px');
			assert.equal(tray.style.bottom, '88px');
			assert.equal(document.body.style.getPropertyValue('--rv-nav-band'), '88px');
			document.getElementById('back')?.remove();
			nav.show({ ...visit, path: 'B.md' });
			assert.equal(selector.style.right, '88px', 'the page row does not move it');
			assert.equal(selector.style.width, '140px');
			seen.push(selector.style.cssText);
			nav.destroy();
			window.close();
		}
		assert.equal(seen[0], seen[1]);
	});

	it('keeps toasts and the map card off the native row, not off the hidden page row', () => {
		const { document } = phone(misleading);
		placeMisleading(document);
		assert.equal(contentBottom(932, measureBottomChrome(document)), 856);
		document.body.classList.remove('rv-phone-nav');
		assert.equal(contentBottom(932, measureBottomChrome(document)), 842, 'every other device measures the row');
	});

	it('names the surface, toggles the tray, and runs the slot with the screen it was opened on', () => {
		const window = phone();
		const { document } = window;
		const picks: string[] = [];
		const nav = new NavSelector((id, state) => { picks.push(`${id} ${state.surface} ${state.path}`); }, document);
		nav.show(visit);
		nav.show(visit);
		assert.equal(document.querySelectorAll('.rv-nav').length, 1);
		const selector = document.querySelector<HTMLElement>('.rv-nav-selector');
		assert.ok(selector);
		assert.equal(document.querySelector('.rv-nav-label')?.textContent, 'Visit');
		assert.equal(selector.getAttribute('aria-haspopup'), 'menu');
		assert.equal(selector.getAttribute('aria-expanded'), 'false');
		assert.equal(selector.style.width, '88px', 'an unknown pill counts as the widest');
		assert.equal(document.querySelectorAll('.rv-nav-slot.is-on').length, 0);
		selector.click();
		assert.equal(selector.getAttribute('aria-expanded'), 'true');
		assert.equal(document.body.classList.contains('rv-nav-open'), true);
		selector.click();
		assert.equal(nav.isOpen(), false);
		selector.click();
		document.querySelector<HTMLElement>('[data-rv-tab="sort"]')?.click();
		assert.deepEqual(picks, ['sort visit A.md']);
		assert.equal(nav.isOpen(), false);
		nav.show(hub);
		assert.equal(document.querySelector('.rv-nav-slot.is-on')?.getAttribute('data-rv-tab'), 'hub');
		nav.destroy();
		assert.equal(document.querySelector('.rv-nav'), null);
		assert.equal(document.body.style.getPropertyValue('--rv-nav-band'), '');
		window.close();
	});

	it('moves with motion only when the pill changes on a settled screen', async () => {
		const window = phone();
		const { document } = window;
		let icons = 2;
		let reduced = false;
		window.matchMedia = ((query: string) => ({ matches: reduced && query.includes('reduced-motion') })) as unknown as typeof window.matchMedia;
		const nav = new NavSelector(() => {}, document, () => icons);
		assert.equal(nav.shownWidth(), null);
		nav.show(visit);
		const selector = document.querySelector<HTMLElement>('.rv-nav-selector');
		assert.ok(selector);
		const seen = (): string => {
			const { classList, style } = selector;
			const motion = classList.contains('is-shrinking') ? ' shrinking' : classList.contains('is-growing') ? ' growing' : '';
			assert.equal(style.right, '88px');
			return `${style.width}${motion}`;
		};
		const change = (next: number): string => {
			icons = next;
			nav.refresh();
			return seen();
		};
		assert.equal(seen(), '192px');
		assert.equal(change(3), '140px', 'a first correction is part of appearing');
		await new Promise((resolve) => { setTimeout(resolve, 450); });
		assert.equal(change(4), '88px shrinking');
		assert.equal(change(4), '88px shrinking', 'a repeat leaves it running');
		assert.deepEqual([selector.classList.contains('is-short'), selector.classList.contains('is-round')], [true, false]);
		assert.equal(change(2), '192px growing');
		assert.equal(nav.shownWidth(), 192);
		Object.defineProperty(window, 'innerWidth', { value: 393, configurable: true });
		assert.equal(change(4), '51px', 'a new screen size');
		assert.equal(selector.classList.contains('is-round'), true);
		reduced = true;
		assert.equal(change(3), '103px', 'Reduce Motion');
		reduced = false;
		icons = 2;
		window.dispatchEvent(new window.Event('resize'));
		await new Promise((resolve) => { setTimeout(resolve, 60); });
		assert.equal(seen(), '155px growing', 'a late history is caught on the next frame');
		nav.destroy();
		assert.equal(nav.shownWidth(), null);
		window.close();
	});

	it('closes on an outside tap, Escape, a new screen, and the keyboard', () => {
		const window = phone();
		const { document } = window;
		const nav = new NavSelector(() => { assert.fail('nothing was picked'); }, document);
		nav.show(visit);
		const selector = document.querySelector<HTMLElement>('.rv-nav-selector');
		assert.ok(selector);
		const open = (): void => {
			selector.click();
			assert.equal(nav.isOpen(), true);
		};
		open();
		assert.equal(document.querySelector('.rv-nav-scrim'), null, 'nothing lies over the page');
		assert.equal(tapOn(window as never, document.body, 40), false);
		assert.equal(nav.isOpen(), true, 'a drag goes to the list and closes nothing');
		assert.equal(tapOn(window as never, document.body, 8), false, 'what is under the tap does not hear it');
		assert.equal(nav.isOpen(), false);
		assert.equal(tapOn(window as never, document.body), true, 'the next tap is the page\'s own');
		open();
		document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		assert.equal(nav.isOpen(), false);
		assert.equal(document.activeElement, selector);
		open();
		nav.show(visit);
		assert.equal(nav.isOpen(), true, 'a repaint of the same screen keeps it');
		nav.show({ ...visit, path: 'B.md' });
		assert.equal(nav.isOpen(), false);
		document.querySelector('textarea')?.focus();
		Object.defineProperty(window, 'innerHeight', { value: 560, configurable: true });
		selector.click();
		assert.equal(document.querySelector('.rv-nav')?.classList.contains('is-typing'), true);
		nav.show(null);
		assert.equal(document.querySelector('.rv-nav'), null);
		assert.equal(document.body.classList.contains('rv-nav-open'), false);
		window.close();
	});

	it('says in the dock which sort and filters are in force, and keeps the names for a screen reader', () => {
		const window = phone();
		const { document } = window;
		const nav = new NavSelector(() => {}, document);
		nav.show(hub);
		const words = (): string[] => [...document.querySelectorAll('.rv-nav-slot')].map((slot) => slot.textContent ?? '');
		const slots = [...document.querySelectorAll('.rv-nav-slot')];
		assert.deepEqual(words(), ['Hub', 'Filter', 'Sort', 'Campaign', 'Map']);
		nav.show({ ...hub, echo: { filter: { label: 'Archive' }, sort: { label: 'Urgency', arrow: 'arrow-up', spoken: 'Urgency, most urgent first' } } });
		assert.deepEqual(words(), ['Hub', 'Archive', 'Urgency', 'Campaign', 'Map']);
		assert.equal(slots[2]?.getAttribute('aria-label'), 'Sort, Urgency, most urgent first');
		assert.equal(document.querySelectorAll('.rv-nav-slot .rv-dock-arrow').length, 1);
		nav.show(hub);
		assert.deepEqual(words(), ['Hub', 'Filter', 'Sort', 'Campaign', 'Map']);
		assert.deepEqual([...document.querySelectorAll('.rv-nav-slot')], slots, 'the same five buttons');
		assert.equal(document.querySelector('.rv-dock-arrow'), null);
		nav.destroy();
		window.close();
	});

	it('marks a pressed glass button and lets go after the tap', async () => {
		const window = phone('<div class="rv-map-bar"><button><svg></svg></button></div>');
		const { document } = window;
		const stop = watchGlassPress(document);
		const button = document.querySelector('.rv-map-bar button');
		document.querySelector('svg')?.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
		assert.equal(button?.classList.contains('is-pressed'), true);
		document.dispatchEvent(new window.Event('pointerup', { bubbles: true }));
		assert.equal(button?.classList.contains('is-pressed'), true, 'a quick tap is still seen');
		await new Promise((resolve) => { setTimeout(resolve, 200); });
		assert.equal(button?.classList.contains('is-pressed'), false);
		stop();
		window.close();
	});
});

describe('iPhone navigation settings', () => {
	it('is always on, and drops the old switches', () => {
		const merged = mergeSettings({ iphoneNav: false, plusMenuReturnVisit: false, navProbeCapsule: false } as never);
		for (const key of ['iphoneNav', 'plusMenuReturnVisit', 'navProbeCapsule']) assert.equal(key in merged, false);
	});
});

describe('the iPhone navigation leaves the native row alone', () => {
	it('is limited to iPhone, and never hides the native row or its +', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		const css = readFileSync('styles.css', 'utf8');
		assert.match(main, /Platform\.isIosApp && Platform\.isPhone/);
		assert.match(main, /'rv-hide-mobile-nav', on && !this\.phoneNavOn\(\) &&/);
		assert.match(css, /body\.rv-phone-nav \.rv-bar-shell:not\(\.is-sort-open, \.is-search-open\) \{\s*display: none;/);
		assert.match(css, /prefers-reduced-motion: reduce/);
	});
});

describe('iPhone glass', () => {
	const css = readFileSync('styles.css', 'utf8');

	const rule = (selector: string): string => {
		const start = css.indexOf(`${selector} {`);
		assert.ok(start >= 0, selector);
		return css.slice(start, css.indexOf('}', start));
	};
	const fill = (body: string, token: string, blur: number, saturate: number): void => {
		assert.match(body, new RegExp(`background: var\\(--rv-glass-${token}\\);`));
		for (const name of ['\\t-webkit-backdrop-filter', '\\tbackdrop-filter']) assert.match(body, new RegExp(`${name}: blur\\(${blur}px\\) saturate\\(${saturate}%\\);`));
	};

	it('gives the capsule, tray, strip, and every map button the same glass: E in dark mode, A in light mode', () => {
		assert.match(css, /--rv-glass-a: rgba\(38, 38, 38, 0\.74\);\s*--rv-glass-e: rgba\(60, 60, 60, 0\.49\);\s*--rv-glass-nav: var\(--rv-glass-e\);/);
		const shared = /([^}]*)\{(\s*background: var\(--rv-glass-nav\);[^}]*)\}/.exec(css);
		for (const part of ['.rv-map-bar button', 'button.rv-nav-selector', '.rv-nav-tray', '.rv-bar-shell']) assert.ok(shared?.[1]?.includes(part), part);
		fill(shared?.[2] ?? '', 'nav', 17, 180);
		assert.match(css, /body\.theme-light\.rv-iphone \{\s*--rv-glass-nav: var\(--rv-glass-a\);/);
		const light = /(body\.theme-light\.rv-iphone \.rv-map-bar button,[^{]*)\{([^}]*)\}/.exec(css);
		for (const part of ['.rv-map-bar button', '.rv-nav-selector', '.rv-nav-tray', '.rv-bar-shell']) assert.ok(light?.[1]?.includes(part), part);
		assert.match(light?.[2] ?? '', /\tbackdrop-filter: blur\(20px\) saturate\(140%\);/);
		for (const file of ['styles.css', 'src/map-view.ts']) assert.doesNotMatch(readFileSync(file, 'utf8'), /rv-glass-[bc]\b|button\.rv-glass-/, file);
		const solid = css.slice(css.lastIndexOf('@media (prefers-reduced-transparency: reduce)'));
		for (const token of ['a', 'e']) assert.match(solid, new RegExp(`--rv-glass-${token}: rgb\\(50, 50, 53\\);`));
	});

	it('keeps the map stack 12px from the screen edge, split and full screen', () => {
		assert.match(css, /--rv-map-stack-gap: 12px;/);
		const rights = [...css.matchAll(/body\.rv-iphone[^{}]*\.rv-map-bar \{([^}]*)\}/g)].map((hit) => /right: ([^;]*);/.exec(hit[1] ?? '')?.[1]).filter(Boolean);
		assert.deepEqual(rights, Array(2).fill('calc(env(safe-area-inset-right, 0px) + var(--rv-map-stack-gap))'));
	});

	it('has a rim on every glass control, brightest on top for the map buttons', () => {
		const rim = /([^}]*)\{\s*content: '';[^}]*linear-gradient\(to bottom, rgba\(255, 255, 255, 0\.35\)/.exec(css)?.[1] ?? '';
		for (const part of ['.rv-map-bar button::before', 'button.rv-nav-selector::before', '.rv-nav-tray::before', '.rv-bar-shell::before']) assert.ok(rim.includes(part), part);
	});

	it('gives the capsule, tray, and strip a native rim: the same top and bottom, faint at the sides', () => {
		const hit = /([^}]*)\{\s*background: linear-gradient\(to bottom,\s*(rgba\(255, 255, 255, 0\.31\)[^;]*)\);/.exec(css);
		for (const part of ['button.rv-nav-selector::before', '.rv-nav-tray::before', '.rv-bar-shell::before']) assert.ok(hit?.[1]?.includes(part), part);
		assert.ok(!hit?.[1]?.includes('.rv-map-bar'), 'the map buttons keep their own rim');
		const light = [...(hit?.[2] ?? '').matchAll(/255, ([\d.]+)\)/g)].map((stop) => Number(stop[1]));
		assert.deepEqual(light, [0.31, 0.14, 0.13, 0.05, 0.02, 0.02, 0.05, 0.13, 0.14, 0.31]);
	});

	it('sets the capsule icon, label, and chevron sizes', () => {
		assert.match(css, /\.rv-nav-icon svg \{\s*width: 22px;\s*height: 22px;/);
		assert.match(css, /\.rv-nav-chevron svg \{\s*width: 10px;\s*height: 10px;/);
		assert.match(css, /\.rv-nav-chevron \{[^}]*right: var\(--rv-nav-pad, 10px\);\s*color: rgba\(255, 255, 255, 0\.6\);/);
		assert.match(css, /button\.rv-nav-selector \{[^}]*justify-content: flex-start;\s*gap: 6px;[^}]*font-size: 15px;\s*font-weight: 500;/);
	});

	it('times the width apart from the press', () => {
		const rule = (cls: string): string => new RegExp(`button\\.rv-nav-selector\\.${cls} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
		assert.match(rule('is-shrinking'), /--rv-nav-move: 180ms;\s*--rv-nav-fade: 100ms;/);
		assert.doesNotMatch(rule('is-shrinking'), /wait/);
		assert.match(rule('is-growing'), /--rv-nav-move: 300ms;\s*--rv-nav-wait: 60ms;\s*--rv-nav-fade: 100ms;\s*--rv-nav-fade-wait: 260ms;/);
		assert.match(css, /transition-duration: 160ms, 160ms, var\(--rv-nav-move\), var\(--rv-nav-move\);/);
	});

	it('grows under a finger, and holds still with Reduce Motion', () => {
		const pressed = /body\.rv-iphone \.rv-map-bar button:is\(:active, \.is-pressed\),[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
		assert.match(pressed, /transform: scale\(1\.1\);\s*transition-duration: 160ms;/);
		assert.match(css, /body\.rv-iphone \.rv-nav button\.rv-nav-selector:is\(:active, \.is-pressed\) \{\s*transform: scale\(1\.06\);/);
		assert.match(css, /button\.rv-nav-slot:is\(:active, \.is-pressed\),[^{]*\{[^}]*transform: scale\(1\.04\);\s*transition-duration: 160ms;/);
		assert.equal(css.match(/transition: transform 350ms var\(--rv-glass-spring\)/g)?.length, 3);
		const still = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
		assert.match(still, /\.rv-map-bar button:is\(:active, \.is-pressed\),\s*body\.rv-iphone \.rv-nav button:is\(\.rv-nav-selector, \.rv-nav-files, \.rv-nav-slot\):is\(:active, \.is-pressed\) \{\s*transform: none;/);
	});
});

describe('the map behind the iPhone navigation', () => {
	const box = (el: Element, read: () => { top: number; height: number }): void => {
		el.getBoundingClientRect = () => {
			const { top, height } = read();
			return { left: 0, right: 430, width: 430, x: 0, y: top, top, height, bottom: top + height, toJSON: () => ({}) };
		};
	};
	const heights = (el: Element, client: () => number, scroll: () => number): void => {
		Object.defineProperty(el, 'clientHeight', { configurable: true, get: client });
		Object.defineProperty(el, 'scrollHeight', { configurable: true, get: scroll });
	};
	/** The browser clamps a scroll. jsdom does not. */
	const clampScroll = (el: Element): void => {
		let top = 0;
		Object.defineProperty(el, 'scrollTop', {
			configurable: true,
			get: () => top,
			set: (value: number) => { top = Math.max(0, Math.min(value, el.scrollHeight - el.clientHeight)); },
		});
	};
	const withDom = (html: string, run: (document: Document) => void): void => {
		const { window } = new JSDOM(`<body>${html}</body>`);
		const scope = globalThis as Record<string, unknown>;
		const before = scope.HTMLElement;
		scope.HTMLElement = window.HTMLElement;
		try {
			run(window.document);
		} finally {
			scope.HTMLElement = before;
			window.close();
		}
	};

	it('runs a split map to the bottom of the screen and starts it at the same place', () => {
		withDom('<div class="rv-map-shell"><div class="rv-map-stage"></div></div><div class="rv-map-spacer"></div>', (document) => {
			const shell = document.querySelector<HTMLElement>('.rv-map-shell');
			const spacer = document.querySelector<HTMLElement>('.rv-map-spacer');
			assert.ok(shell && spacer);
			box(spacer, () => ({ top: 500, height: 344 }));
			assert.equal(placeShellOver(shell, spacer, 0, 932), true);
			assert.equal(shell.style.top, '500px');
			assert.equal(shell.style.height, '432px');
			writeShellUnder(shell, NAV_BAND_PX);
			assert.equal(shellUnderPx(document.querySelector('.rv-map-stage')), 88);
			writeShellUnder(shell, 0);
			assert.equal(shellUnderPx(document.querySelector('.rv-map-stage')), 0);
			placeShellOver(shell, spacer);
			assert.equal(shell.style.height, '344px', 'other devices keep the box of the spacer');
			box(spacer, () => ({ top: 500, height: 0 }));
			assert.equal(placeShellOver(shell, spacer, 0, 932), false, 'a spacer without a box still places nothing');
		});
	});

	it('keeps the credit clear of the row, contains a drag, and is wired only for the iPhone navigation', () => {
		const css = readFileSync('styles.css', 'utf8');
		const main = readFileSync('src/main.ts', 'utf8');
		assert.match(css, /body\.rv-phone-nav :is\(\.rv-map-shell,[^{]*:is\(\.rv-map-credit, \.rv-map-scale\) \{\s*bottom: 8\.4px;/);
		assert.match(css, /body\.rv-phone-nav\.rv-map-open :is\(\.rv-locator-scroll, \.workspace-leaf-content\.is-note-map > \.view-content\) \{\s*overscroll-behavior: contain;/);
		assert.match(main, /const under = this\.phoneNavOn\(\) && !this\.hubMapFullscreen \? NAV_BAND_PX : 0;/);
	});

	it('shows a card by scrolling the list only, so the page behind an open map stays still', () => {
		withDom('<div class="rv-locator-scroll"><div class="rv-locator-card"></div></div>', (document) => {
			const scroll = document.querySelector<HTMLElement>('.rv-locator-scroll');
			const card = document.querySelector<HTMLElement>('.rv-locator-card');
			assert.ok(scroll && card);
			heights(scroll, () => 400, () => 4000);
			box(scroll, () => ({ top: 50, height: 400 }));
			box(card, () => ({ top: 1050 - scroll.scrollTop, height: 100 }));
			let page = 0;
			card.scrollIntoView = () => { page += 1; };
			document.body.className = 'rv-phone-nav rv-map-open';
			revealHubCard(scroll, card);
			assert.equal(page, 0);
			assert.ok(scroll.scrollTop > 0);
			document.body.className = '';
			revealHubCard(scroll, card);
			assert.equal(page, 1, 'other screens are unchanged');
		});
	});

	it('puts the top visible hub card back after the list changes', () => {
		withDom('<div class="rv-locator-scroll"></div>', (document) => {
			const scroll = document.querySelector<HTMLElement>('.rv-locator-scroll');
			assert.ok(scroll);
			let client = 800;
			let pitch = 108;
			box(scroll, () => ({ top: 50, height: client }));
			heights(scroll, () => client, () => 40 * pitch);
			clampScroll(scroll);
			for (let index = 0; index < 40; index += 1) {
				const card = document.createElement('div');
				card.className = 'rv-locator-card';
				card.dataset.rvPath = `${index}.md`;
				scroll.appendChild(card);
				box(card, () => ({ top: 50 + index * pitch - scroll.scrollTop, height: 100 }));
			}
			scroll.scrollTop = 1100;
			const place = readListPlace(scroll);
			assert.deepEqual(place, { path: '10.md', offset: -20, top: 1100 });
			assert.ok(place);
			client = 420;
			pitch = 128;
			scroll.scrollTop = 0;
			applyListPlace(scroll, place);
			assert.equal(scroll.scrollTop, 1300);
			assert.equal(readListPlace(scroll)?.path, '10.md');
			client = 0;
			assert.equal(readListPlace(scroll), null, 'a list under a full screen map has no place to read');
		});
	});

	it('carries a note from the preview to the pane and back, as the map opens and closes', () => {
		withDom(`<div class="workspace-leaf-content"><div class="view-content"><div class="markdown-reading-view"><div class="markdown-preview-view"><div class="markdown-preview-sizer">${'<div></div>'.repeat(30)}</div></div></div></div></div>`, (document) => {
			const content = document.querySelector<HTMLElement>('.workspace-leaf-content');
			const pane = document.querySelector<HTMLElement>('.view-content');
			const preview = document.querySelector<HTMLElement>('.markdown-preview-view');
			assert.ok(content && pane && preview);
			const blocks = Array.from(document.querySelectorAll('.markdown-preview-sizer > div'));
			let open = false;
			const layout = (next: boolean): void => {
				open = next;
				pane.style.overflowY = open ? 'auto' : 'hidden';
				preview.style.overflowY = open ? 'visible' : 'auto';
			};
			heights(pane, () => (open ? 400 : 800), () => (open ? 3000 : 800));
			heights(preview, () => (open ? 3000 : 800), () => 3000);
			clampScroll(pane);
			clampScroll(preview);
			box(pane, () => ({ top: 60, height: pane.clientHeight }));
			blocks.forEach((block, index) => { box(block, () => ({ top: 60 + index * 100 - pane.scrollTop - preview.scrollTop, height: 100 })); });
			layout(false);
			preview.scrollTop = 1240;
			const opened = keepNotePlace(content);
			layout(true);
			opened?.();
			opened?.();
			assert.deepEqual([pane.scrollTop, preview.scrollTop], [1240, 0]);
			pane.scrollTop = 1630;
			const closed = keepNotePlace(content);
			layout(false);
			closed?.();
			closed?.();
			assert.deepEqual([pane.scrollTop, preview.scrollTop], [0, 1630]);
			assert.equal(document.querySelector('.rv-reading-anchor'), null);
		});
	});
});

describe('return visit entry points and phone map buttons', () => {
	it('keeps the command id and adds the ribbon button on desktop only', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		assert.match(main, /id: 'new-rv',\s*name: 'New return visit',\s*icon: 'user-plus'/);
		assert.match(main, /if \(Platform\.isDesktop\) \{\s*this\.addRibbonIcon\('user-plus', 'New return visit'/);
	});

	it('scopes every glass map rule to iPhone', () => {
		const css = readFileSync('styles.css', 'utf8');
		const main = readFileSync('src/main.ts', 'utf8');
		assert.match(main, /toggleClass\('rv-iphone', on && Platform\.isIosApp && Platform\.isPhone\)/);
		assert.match(css, /body\.rv-iphone \.rv-map-bar button,[^{]*\{[^}]*backdrop-filter: blur\(17px\) saturate\(180%\)/);
		assert.doesNotMatch(css, /body\.is-phone \.rv-map-bar/);
		assert.match(css, /body\.is-phone:not\(\.rv-iphone\) \.rv-map-bar button,[^{]*\{[^}]*backdrop-filter: none !important;/);
	});

	it('fixes the stack to the screen on a full height map and leaves a split map alone', () => {
		const css = readFileSync('styles.css', 'utf8');
		const selector = /^(body\.rv-iphone .*\.rv-map-bar) \{\s*position: fixed;/m.exec(css)?.[1];
		assert.ok(selector);
		const fixed = (leaf: string, view: string, map: string): boolean => {
			const { document } = new JSDOM('<body class="is-phone rv-iphone"></body>').window;
			let parent: HTMLElement = document.body;
			for (const cls of [`workspace-leaf-content ${leaf}`, view, map, 'rv-map-stage', 'rv-map-bar']) {
				const el = document.createElement('div');
				el.className = cls;
				parent.appendChild(el);
				parent = el;
			}
			return parent.matches(selector);
		};
		assert.equal(fixed('', 'rv-locator-view is-hub-map is-stacked', 'rv-hub-map rv-map'), false);
		assert.equal(fixed('is-note-map', '', 'rv-note-map rv-map'), false);
		assert.equal(fixed('', 'rv-locator-view is-hub-map is-stacked is-map-fullscreen', 'rv-hub-map rv-map is-fullscreen'), true);
		assert.equal(fixed('is-note-map', '', 'rv-note-map rv-map is-fullscreen'), true);
		assert.equal(fixed('is-note-map is-note-map-side', '', 'rv-note-map rv-map'), true);
	});
});
