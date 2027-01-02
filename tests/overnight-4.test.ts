import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { logIdentityText } from '../src/log-identity';
import { nativeRvNote } from '../src/native-note';
import { PlusMenuHook } from '../src/plus-menu';
import { decorateVisitControls } from '../src/visit-controls';

function installDom(): JSDOM {
	const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
	const { window } = dom;
	const host = globalThis as typeof globalThis & Record<string, unknown>;
	host.window = window;
	host.document = window.document;
	host.HTMLElement = window.HTMLElement;
	host.HTMLInputElement = window.HTMLInputElement;
	host.Element = window.Element;
	host.Node = window.Node;
	host.NodeFilter = window.NodeFilter;
	host.Document = window.Document;
	const proto = window.HTMLElement.prototype as HTMLElement & Record<string, (...args: never[]) => unknown>;
	proto.addClass = function addClass(this: HTMLElement, cls: string) {
		this.classList.add(...cls.split(/\s+/).filter(Boolean));
	};
	proto.removeClass = function removeClass(this: HTMLElement, cls: string) {
		this.classList.remove(...cls.split(/\s+/).filter(Boolean));
	};
	proto.empty = function empty(this: HTMLElement) {
		this.replaceChildren();
	};
	proto.setAttr = function setAttr(this: HTMLElement, name: string, value: string) {
		this.setAttribute(name, value);
	};
	proto.createEl = function createEl(this: HTMLElement, tag: string, spec?: string | { cls?: string; text?: string; attr?: Record<string, string> }) {
		const el = this.ownerDocument.createElement(tag);
		if (typeof spec === 'string') el.className = spec;
		else if (spec) {
			if (spec.cls) el.className = spec.cls;
			if (spec.text) el.textContent = spec.text;
			if (spec.attr) {
				for (const [key, value] of Object.entries(spec.attr)) el.setAttribute(key, value);
			}
		}
		this.appendChild(el);
		return el;
	};
	proto.createSpan = function createSpan(this: HTMLElement, spec?: string | { cls?: string; text?: string }) {
		return this.createEl('span', typeof spec === 'string' ? { cls: spec } : spec);
	};
	proto.createDiv = function createDiv(this: HTMLElement, spec?: string | { cls?: string; text?: string }) {
		return this.createEl('div', typeof spec === 'string' ? { cls: spec } : spec);
	};
	return dom;
}

const NOTE = { met: '2026-12-10T11:00:00', address: '8619 W Crystal St, Crystal River, FL 34428' };
const LINE = 'Thu, 11:00am — Dec 10, 2026 — success — Test Person Two — 8619 W Crystal St, Crystal River, FL 34428';

describe('Log entry identity', () => {
	it('finds the name and address on the visit the note was made with', () => {
		const tail = ' — Test Person Two — 8619 W Crystal St, Crystal River, FL 34428';
		assert.equal(logIdentityText(LINE, NOTE), tail);
		assert.equal(logIdentityText(LINE, { met: '', address: NOTE.address }), tail, 'by address');
		assert.equal(logIdentityText(LINE, { met: NOTE.met, address: 'Moved' }), tail, 'by Met');
		assert.equal(logIdentityText(LINE.replace('success', 'success with Sam'), NOTE), tail);
		assert.equal(logIdentityText(`${LINE} — covered Memorial`, NOTE), tail);
	});

	it('leaves everything else alone', () => {
		const other = { met: '2026-12-11T11:00:00', address: 'Elsewhere' };
		assert.equal(logIdentityText(LINE, other), null, 'another visit, another address');
		for (const line of [
			'Thu, 11:00am — Dec 10, 2026 — success',
			'Thu, 11:00am — Dec 10, 2026 — success with Sam',
			'Thu, 11:00am — Dec 10, 2026 — success — left a tract',
			'Thu, 11:00am — Dec 10, 2026 — success — covered Memorial',
			'Thu, 11:00am — Dec 10, 2026 — success with Sam — covered Memorial',
			'Thu, 11:00am — Dec 10, 2026 — not home — Test Person Two — 8619 W Crystal St, Crystal River, FL 34428',
			'address Old St → 8619 W Crystal St, Crystal River, FL 34428',
		]) assert.equal(logIdentityText(line, NOTE), null, line);
	});

	it('is not written into a new note', () => {
		const now = new Date(2026, 11, 10, 11, 0);
		const note = nativeRvNote({ gender: 'Woman', name: 'Ada', address: '10 Test Oak Ln', companion: 'Sam', priority: 3 }, now);
		assert.match(note, /^> >- Thu, 11am — Dec 10, 2026 — success with Sam$/m);
	});

});

describe('Log entry on screen', () => {
	const paint = (items: string[], passes = 1, facts: typeof NOTE | null = NOTE) => {
		installDom();
		const root = document.createElement('div');
		root.innerHTML = `<div class="callout rv-locator-attempt-log" data-callout="note"><div class="callout-title"><div class="callout-title-inner">Log</div></div><div class="callout-content"><ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul></div></div>`;
		document.body.appendChild(root);
		for (let n = 0; n < passes; n += 1) decorateVisitControls(root, () => null, () => {}, undefined, facts);
		return Array.from(root.querySelectorAll('li'));
	};
	const shown = (item: Element): string => {
		const copy = item.cloneNode(true) as Element;
		copy.querySelectorAll('.rv-log-identity, button').forEach((node) => node.remove());
		return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
	};

	it('hides the name and address, colors only the word, and does not nest on a second pass', () => {
		const [item] = paint([LINE.replace('success', 'success with Sam')], 3);
		assert.ok(item);
		assert.equal(shown(item), 'Thu, 11:00am — Dec 10, 2026 — success with Sam');
		assert.equal(item.querySelectorAll('.rv-log-identity').length, 1);
		assert.equal(item.querySelector('.rv-log-identity')?.hasAttribute('hidden'), true);
		assert.deepEqual(Array.from(item.querySelectorAll('.rv-log-outcome')).map((el) => [el.textContent, el.className]), [['success', 'rv-log-outcome is-home']]);
	});

	it('keeps the campaign chip beside a hidden identity', () => {
		const [item] = paint([`${LINE} — covered Memorial`], 2);
		assert.ok(item);
		assert.match(shown(item), /success — Memorial$/);
	});

	it('marks not home without the red of urgency, and leaves typed words showing', () => {
		const [miss, typed] = paint(['Wed, 5:05pm — Aug 12, 2026 — not home', 'Fri, 9am — Dec 11, 2026 — success — nice — talk'], 2);
		assert.ok(miss && typed);
		assert.equal(miss.querySelector('.rv-log-outcome')?.className, 'rv-log-outcome is-miss');
		assert.equal(shown(typed), 'Fri, 9am — Dec 11, 2026 — success — nice — talk');
	});

	it('hides on a later pass, once the note is known', () => {
		const [item] = paint([LINE], 1, null);
		assert.ok(item);
		assert.equal(item.querySelector('.rv-log-identity'), null);
		decorateVisitControls(item.closest('.callout')?.parentElement as HTMLElement, () => null, () => {}, undefined, NOTE);
		assert.equal(shown(item), 'Thu, 11:00am — Dec 10, 2026 — success');
	});

	it('has no bar beside the bullet', () => {
		const css = readFileSync('styles.css', 'utf8');
		assert.doesNotMatch(css, /\.rv-visit-line::before/);
		assert.match(css, /\.callout\.rv-locator-attempt-log li::before \{\s*content: '•'/);
	});
});

describe('plus menu order', () => {
	class FakeItem {
		title = '';
		section = '';
		run: () => void = () => {};
		setTitle(v: string): this { this.title = v; return this; }
		setIcon(): this { return this; }
		setSection(v: string): this { this.section = v; return this; }
		onClick(v: () => void): this { this.run = v; return this; }
	}
	const separator = { separator: true };
	/**
	 * Menu from Obsidian 1.16.2. `sort` puts listed groups first, then unlisted
	 * ones as they come, and items without a group last. `showAtPosition` sorts,
	 * then either draws the page or sends the list to the app, which answers a tap
	 * with a number in that list.
	 */
	class FakeMenu {
		items: unknown[] = [];
		sent: string[] | null = null;
		constructor(public useNativeMenu: boolean, public sections: unknown = []) {}
		addItem(fill: (item: FakeItem) => void): this {
			const item = new FakeItem();
			this.items.push(item);
			fill(item);
			return this;
		}
		add(title: string, section = ''): this { return this.addItem((item) => { item.setTitle(title).setSection(section); }); }
		sort(): void {
			const order = this.sections as string[];
			const real = this.items.filter((item): item is FakeItem => item instanceof FakeItem);
			for (const { section } of real) if (section && !order.includes(section)) order.push(section);
			const groups = (order.includes('') ? order : [...order, '']).map((name) => real.filter((item) => item.section === name));
			this.items = groups.filter((group) => group.length).flatMap((group, at) => (at ? [separator, ...group] : group));
		}
		showAtPosition(): this {
			this.sort();
			this.sent = this.useNativeMenu ? this.titles() : null;
			return this;
		}
		tap(title: string): void { (this.items[this.sent?.indexOf(title) ?? -1] as FakeItem).run(); }
		titles(): string[] { return this.items.map((item) => (item instanceof FakeItem ? item.title : '-')); }
		/** Top to bottom. The iPhone app puts the first item nearest the +, which is under the menu. */
		drawn(): string[] { return this.sent ? [...this.sent].reverse() : this.titles(); }
	}
	let created = 0;
	const wrap = (menu: FakeMenu, nativeChrome: unknown = { isShown: () => true }): FakeMenu => {
		created = 0;
		const bar = { createNewMenu: () => menu };
		new PlusMenuHook({ ios: () => true, enabled: () => true, navbar: () => bar, nativeChrome: () => nativeChrome, createNewRv: () => { created += 1; } }).sync();
		bar.createNewMenu();
		bar.createNewMenu();
		return menu;
	};
	const plus = (native: boolean, sections?: unknown): FakeMenu => new FakeMenu(native, sections).add('Note').add('Base').add('Canvas').add('Capture');

	it('RV-B159: is on top of the menu the iPhone app draws, which starts at the +', () => {
		const menu = wrap(plus(true)).showAtPosition();
		assert.deepEqual(menu.sent, ['Note', 'Base', 'Canvas', 'Capture', 'Return visit']);
		assert.deepEqual(menu.drawn(), ['Return visit', 'Capture', 'Canvas', 'Base', 'Note']);
		menu.showAtPosition();
		assert.equal(menu.drawn()[0], 'Return visit');
		assert.equal(menu.titles().filter((title) => title === 'Return visit').length, 1);
	});

	it('is on top of a menu drawn in the page', () => {
		for (const chrome of [null, {}, { isShown: () => false }, { isShown: () => { throw new Error('changed'); } }]) {
			assert.deepEqual(wrap(plus(true), chrome).titles(), ['Return visit', 'Note', 'Base', 'Canvas', 'Capture']);
		}
		assert.deepEqual(wrap(plus(false)).showAtPosition().drawn(), ['Return visit', 'Note', 'Base', 'Canvas', 'Capture']);
	});

	it('is on top with groups, whichever comes last, and adds no group or line of its own', () => {
		for (const sections of [[], ['open', 'action', ''], ['', 'open', 'action']]) {
			const menu = wrap(new FakeMenu(true, [...sections]).add('Canvas', 'action').add('Note', 'open').add('Paste')).showAtPosition();
			assert.equal(menu.drawn()[0], 'Return visit');
			assert.equal(menu.sent?.filter((title) => title === '-').length, 2);
			assert.equal((menu.sections as string[]).length, sections.length || 2);
		}
		const page = wrap(new FakeMenu(false, ['open', 'action', '']).add('Canvas', 'action').add('Note', 'open').add('Paste')).showAtPosition();
		assert.deepEqual(page.drawn(), ['Return visit', 'Note', '-', 'Canvas', '-', 'Paste']);
	});

	it('stays on top when another plugin adds items before the menu opens', () => {
		for (const native of [true, false]) {
			const menu = wrap(plus(native)).add('Late').add('Late group', 'late');
			menu.items.unshift(Object.assign(new FakeItem(), { title: 'Pushed in front' }));
			menu.showAtPosition();
			assert.equal(menu.drawn()[0], 'Return visit');
			for (const title of ['Pushed in front', 'Late', 'Late group', 'Note']) assert.ok(menu.titles().includes(title));
		}
	});

	it('opens what was tapped, and moves nothing once the app has the list', async () => {
		const menu = wrap(plus(true));
		let other = 0;
		menu.addItem((item) => { item.setTitle('Other').onClick(() => { other += 1; }); }).showAtPosition();
		menu.add('Too late');
		await Promise.resolve();
		menu.tap('Other');
		assert.deepEqual([other, created], [1, 0]);
		menu.tap('Return visit');
		assert.deepEqual([other, created], [1, 1]);
	});

	it('works with no usable section list, no other items, or a list it does not know', () => {
		for (const sections of [undefined, {}, [{}]]) {
			assert.deepEqual(wrap(new FakeMenu(false, sections).add('Note')).titles(), ['Return visit', 'Note']);
			assert.deepEqual(wrap(new FakeMenu(true, sections).add('Note')).titles(), ['Note', 'Return visit']);
		}
		assert.deepEqual(wrap(new FakeMenu(true)).showAtPosition().sent, ['Return visit']);
		const strange = { useNativeMenu: true, items: new Map(), sort: () => 'sorted', addItem(fill: (item: FakeItem) => void) { fill(new FakeItem()); } };
		assert.equal((wrap(strange as never) as unknown as typeof strange).sort(), 'sorted');
	});

	it('does not lose the item when sorting fails', () => {
		const menu = plus(true);
		menu.sort = () => { throw new Error('sort'); };
		wrap(menu);
		assert.throws(() => menu.showAtPosition(), /sort/);
		assert.equal(menu.titles().at(-1), 'Return visit');
	});
});

describe('small visible fixes', () => {
	const css = readFileSync('styles.css', 'utf8');
	it('puts the credit under the capsule and hides it only with the tray open', () => {
		assert.match(css, /:is\(\.rv-map-credit, \.rv-map-scale\) \{\s*bottom: 8\.4px;/);
		assert.match(css, /body\.rv-phone-nav\.rv-nav-open :is\(\.rv-map-credit, \.rv-map-scale\) \{\s*visibility: hidden;/);
	});

	it('starts the iPhone list below the round button, inside the scroller', () => {
		assert.match(css, /body\.rv-iphone \.rv-locator-view:not\(\.is-map-fullscreen\) \.rv-locator-scroll \{\s*padding-top: 50px;/);
	});
});
