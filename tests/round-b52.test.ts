import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, it } from 'node:test';
import { hubLandingReady, landingScrollFor } from '../src/hub-layout';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
const { window } = dom;
const hostGlobals = globalThis as typeof globalThis & Record<string, unknown>;
hostGlobals.window = window;
hostGlobals.document = window.document;
hostGlobals.HTMLElement = window.HTMLElement;
hostGlobals.Element = window.Element;
hostGlobals.MutationObserver = window.MutationObserver;

function noteHeader(doc: Document, folder: string, title: string): HTMLElement {
	const header = doc.createElement('div');
	header.className = 'view-header';
	const container = doc.createElement('div');
	container.className = 'view-header-title-container';
	const parent = doc.createElement('div');
	parent.className = 'view-header-title-parent';
	if (folder) {
		const crumb = doc.createElement('span');
		crumb.className = 'view-header-breadcrumb';
		crumb.textContent = folder;
		parent.append(crumb);
	}
	container.append(parent);
	const name = doc.createElement('div');
	name.className = 'view-header-title';
	name.textContent = title;
	container.append(name);
	const actions = doc.createElement('div');
	actions.className = 'view-actions';
	for (const label of ['Bookmark', 'Edit', 'More options']) {
		const button = doc.createElement('button');
		button.className = 'clickable-icon view-action';
		button.setAttribute('aria-label', label);
		button.textContent = label;
		actions.append(button);
	}
	header.append(container, actions);
	return header;
}

function actionLabels(header: HTMLElement): string[] {
	return Array.from(header.querySelectorAll('.view-action')).map((node) => node.getAttribute('aria-label') ?? '');
}

const css = readFileSync('styles.css', 'utf8');
const glance = readFileSync('src/glancable-view.ts', 'utf8');

interface Rect {
	top: number;
	height: number;
}

function rectOf(box: Rect): DOMRect {
	return {
		top: box.top,
		bottom: box.top + box.height,
		left: 0,
		right: 392,
		width: 392,
		height: box.height,
		x: 0,
		y: box.top,
		toJSON: () => ({}),
	} as DOMRect;
}

function mountList(name: string, viewTop: number, viewHeight: number, scrollHeight: number, cards: { path: string; offset: number; height: number }[]) {
	const scroll = window.document.createElement('div');
	scroll.className = 'rv-locator-scroll';
	let scrollTop = 0;
	const nodes = cards.map((card) => {
		const node = window.document.createElement('div');
		node.className = 'rv-locator-card';
		node.setAttribute('data-rv-path', card.path);
		node.dataset.offset = String(card.offset);
		node.dataset.cardHeight = String(card.height);
		scroll.append(node);
		node.getBoundingClientRect = () => rectOf({ top: viewTop + card.offset - scrollTop, height: card.height });
		return node;
	});
	scroll.getBoundingClientRect = () => rectOf({ top: viewTop, height: viewHeight });
	Object.defineProperty(scroll, 'clientHeight', { configurable: true, get: () => viewHeight });
	Object.defineProperty(scroll, 'scrollHeight', { configurable: true, get: () => scrollHeight });
	Object.defineProperty(scroll, 'scrollTop', {
		configurable: true,
		get: () => scrollTop,
		set: (value: number) => {
			scrollTop = value;
		},
	});
	scroll.dataset.list = name;
	return { scroll, nodes };
}

describe('RV-B52 hub landing', () => {
	const cards = [
		{ path: 'People/Top.md', offset: 0, height: 96 },
		{ path: 'People/Mid.md', offset: 480, height: 96 },
		{ path: 'People/Bottom.md', offset: 960, height: 96 },
	];

	it('matches the cover card and keeps a last card fully on screen', () => {
		const viewTop = 48;
		const viewHeight = 758;
		const { scroll, nodes } = mountList('live', viewTop, viewHeight, 1100, cards);
		const mid = landingScrollFor(scroll, nodes[1]!, 334);
		scroll.scrollTop = mid;
		assert.ok(Math.abs(nodes[1]!.getBoundingClientRect().top - 334) <= 2);
		assert.equal(hubLandingReady(scroll, nodes[1]!), true);

		scroll.scrollTop = 0;
		const bottom = landingScrollFor(scroll, nodes[2]!, 900);
		scroll.scrollTop = bottom;
		const box = scroll.getBoundingClientRect();
		const landed = nodes[2]!.getBoundingClientRect();
		assert.ok(landed.top >= box.top - 2);
		assert.ok(landed.bottom <= box.bottom + 2);

		scroll.scrollTop = 40;
		const top = landingScrollFor(scroll, nodes[0]!, 48);
		assert.equal(top, 0);
	});

	it('only consumes a laid-out card', () => {
		const land = glance.slice(glance.indexOf('private landArrival'), glance.indexOf('protected paint'));
		const early = land.indexOf('clientHeight <= 1');
		const take = land.indexOf('this.plugin.takeHubArrival()');
		assert.ok(early >= 0 && early < take);
		assert.doesNotMatch(css, /rv-card-land|rv-land-fade/, 'the card a return lands on does not flash');
	});
});
