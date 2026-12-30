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

	it('is written by neither creator', () => {
		const now = new Date(2026, 11, 10, 11, 0);
		const note = nativeRvNote({ gender: 'Woman', name: 'Ada', address: '10 Test Oak Ln', companion: 'Sam', priority: 3 }, now);
		assert.match(note, /^> >- Thu, 11am — Dec 10, 2026 — success with Sam$/m);
		assert.doesNotMatch(readFileSync('extras/templater-metabind/New RV.md', 'utf8'), /identitySuffix/);
		assert.match(readFileSync('extras/templater-metabind/newRv.js', 'utf8'), /identitySuffix: "",/);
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
	interface Item { title: string }
	const build = (sections?: unknown, early = false) => {
		const native: Item = { title: 'New note' };
		const menu = {
			items: [native] as Item[],
			sections,
			addItem(fill: (item: object) => void) {
				const item = { title: '', setTitle(v: string) { this.title = v; }, setIcon() {}, setSection() {}, onClick() {} };
				if (early) this.items.unshift(item); else this.items.push(item);
				fill(item);
			},
		};
		const bar = { createNewMenu: () => menu };
		new PlusMenuHook({ ios: () => true, enabled: () => true, navbar: () => bar, createNewRv: () => {} }).sync();
		bar.createNewMenu();
		bar.createNewMenu();
		return menu;
	};

	it('puts Return visit first once, in both lists', () => {
		const menu = build(['', 'action']);
		assert.deepEqual(menu.items.map((item) => item.title), ['Return visit', 'New note']);
		assert.deepEqual(menu.sections, ['rv-locator', '', 'action']);
		assert.deepEqual(build(['rv-locator']).sections, ['rv-locator']);
		assert.deepEqual(build(undefined).items.map((item) => item.title), ['Return visit', 'New note']);
	});

	it('leaves the menu as it is when a list looks different', () => {
		assert.deepEqual(build({}).items.map((item) => item.title), ['New note', 'Return visit']);
		assert.deepEqual(build([{}]).items.map((item) => item.title), ['New note', 'Return visit']);
	});
});

describe('small visible fixes', () => {
	const css = readFileSync('styles.css', 'utf8');
	it('puts the credit under the capsule and hides it only with the tray open', () => {
		assert.match(css, /:is\(\.rv-map-credit, \.rv-map-scale\) \{\s*bottom: 13px;/);
		assert.match(css, /body\.rv-phone-nav\.rv-nav-open :is\(\.rv-map-credit, \.rv-map-scale\) \{\s*visibility: hidden;/);
	});

	it('starts the iPhone list below the round button, inside the scroller', () => {
		assert.match(css, /body\.rv-iphone \.rv-locator-view:not\(\.is-map-fullscreen\) \.rv-locator-scroll \{\s*padding-top: 50px;/);
	});
});
