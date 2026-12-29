import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, it } from 'node:test';
import { NavProbe } from '../src/nav-probe';
import { PlusMenuHook, plusMenuStatusText } from '../src/plus-menu';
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

function setup(navbar: unknown, options: { ios?: boolean; on?: boolean } = {}) {
	const state = { on: options.on ?? true, created: 0 };
	const hook = new PlusMenuHook({
		ios: () => options.ios ?? true,
		enabled: () => state.on,
		navbar: () => navbar,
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

describe('plus menu hook', () => {
	it('adds one Return visit item that runs the given create flow', () => {
		const bar = inheritedBar();
		const { hook, state } = setup(bar);
		hook.sync();
		assert.equal(hook.status().state, 'active');
		const menu = bar.createNewMenu() as FakeMenu;
		assert.deepEqual(menu.items.map((item) => [item.title, item.icon, item.section]), [['Return visit', 'user-plus', 'rv-locator']]);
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
		assert.match(plusMenuStatusText(hook.status()), /Last error: changed/);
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
});

describe('navigation probe capsule', () => {
	it('mounts once on a phone, counts taps, and leaves nothing behind', () => {
		const { document } = new JSDOM('<body class="is-phone is-mobile"></body>', { pretendToBeVisual: true }).window;
		const state = { phone: true, on: false };
		const probe = new NavProbe({ phone: () => state.phone, enabled: () => state.on, platform: () => 'ios', version: () => '1.2.3' }, document);
		const count = (): number => document.querySelectorAll('.rv-nav-probe').length;
		probe.sync();
		assert.equal(count(), 0);
		state.on = true;
		probe.sync();
		probe.sync();
		assert.equal(count(), 1);
		const capsule = document.querySelector<HTMLElement>('.rv-nav-probe-capsule');
		capsule?.click();
		capsule?.click();
		assert.equal(document.querySelector('.rv-nav-probe-count')?.textContent, '2');
		assert.equal(capsule?.getAttribute('aria-label'), 'Probe 2');
		const text = document.querySelector('.rv-nav-probe-readout')?.textContent ?? '';
		for (const part of ['ios api 1.2.3', 'inner ', 'visual ', 'env T', 'native-header-inset', 'mobile-toolbar-height', 'body is-phone is-mobile']) {
			assert.ok(text.includes(part), part);
		}
		state.on = false;
		probe.sync();
		assert.equal(count(), 0);
		state.on = true;
		state.phone = false;
		probe.sync();
		assert.equal(count(), 0);
	});
});

describe('navigation probe settings', () => {
	it('defaults both switches off and keeps only a saved true', () => {
		for (const saved of [{}, { navProbeCapsule: 'yes', navProbePlusMenu: 1 }]) {
			const merged = mergeSettings(saved as Parameters<typeof mergeSettings>[0]);
			assert.equal(merged.navProbeCapsule, false);
			assert.equal(merged.navProbePlusMenu, false);
		}
		const on = mergeSettings({ navProbeCapsule: true, navProbePlusMenu: true });
		assert.equal(on.navProbeCapsule, true);
		assert.equal(on.navProbePlusMenu, true);
	});

	it('turns both off when the Advanced tab is reset, and only then', () => {
		const on = { ...DEFAULT_SETTINGS, navProbeCapsule: true, navProbePlusMenu: true };
		assert.equal(resetSettingsTab(on, 'nearby').navProbeCapsule, true);
		const reset = resetSettingsTab(on, 'advanced');
		assert.equal(reset.navProbeCapsule, false);
		assert.equal(reset.navProbePlusMenu, false);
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
		assert.match(css, /body\.rv-iphone \.rv-map-bar button \{[^}]*blur\(24px\) saturate\(160%\)/);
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
