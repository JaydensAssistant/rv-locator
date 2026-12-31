import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { describe, it } from 'node:test';
import { MarkdownView, TFile } from 'obsidian';
import { NearbyGlancableView } from '../src/glancable-view';
import RVLocatorPlugin from '../src/main';
import { createMapShell, ensureMapSpacer, noteNeedsMapSlot, pickNoteMapHost, sizeMapSpacer, trackGripDrag, visibleMapSpacer } from '../src/map-shell';

const NOTE = 'Return Visits/Test.md';
const PANE = 800;

function page(): JSDOM['window'] {
	const { window } = new JSDOM('<body></body>', { pretendToBeVisual: true });
	const all = globalThis as typeof globalThis & Record<string, unknown>;
	for (const key of ['HTMLElement', 'Element', 'Document']) all[key] = (window as unknown as Record<string, unknown>)[key];
	all.document = window.document;
	all.window = window;
	return window as unknown as JSDOM['window'];
}

/** A tab holding a note. A hidden tab has no box, and a slot is as tall as its style says. */
function tab(doc: Document, shown: boolean): HTMLElement {
	const leaf = doc.createElement('div');
	leaf.className = `workspace-leaf${shown ? ' mod-active' : ''}`;
	const content = doc.createElement('div');
	content.className = 'workspace-leaf-content';
	leaf.append(content);
	doc.body.append(leaf);
	const box = (top: number, height: number): DOMRect => ({ x: 0, y: top, left: 0, top, width: shown ? 390 : 0, height: shown ? height : 0, right: 390, bottom: top + height, toJSON() { return {}; } });
	content.getBoundingClientRect = () => box(0, PANE);
	const append = content.appendChild.bind(content);
	content.appendChild = <T extends Node>(node: T): T => {
		const el = node as unknown as HTMLElement;
		if (el.classList.contains('rv-map-spacer')) {
			el.getBoundingClientRect = () => { const h = Number.parseFloat(el.style.height) || 0; return box(PANE - h, h); };
		}
		return append(node);
	};
	return content;
}

interface Rig {
	settings: { mapSplitRatio: number };
	placeShellNow(): void;
	bindShellGrip(grip: HTMLElement): void;
	saves: number;
}

function rig(tabs: () => HTMLElement[], ratio = 0.4): { plugin: Rig; grip: HTMLElement; shell: HTMLElement } {
	const shell = createMapShell(document.body);
	const file = Object.assign(new TFile(), { path: NOTE });
	const plugin = Object.create(RVLocatorPlugin.prototype) as Rig & Record<string, unknown>;
	Object.assign(plugin, {
		app: { workspace: {
			getLeavesOfType: () => tabs().map((containerEl) => ({ view: Object.assign(Object.create(MarkdownView.prototype) as object, { containerEl, file }) })),
			getActiveViewOfType: () => null,
		} },
		settings: { mapSplitRatio: ratio }, saves: 0, mapFocusPath: NOTE,
		noteMapOpen: true, hubMapOpen: false, hubMapFullscreen: false, unloaded: false, reseating: false, shellRaf: 1, lastShellBox: '',
		mapSplitWatchers: new Set(), mapShell: { ...shell, handle: { invalidateSize() {}, destroy() {}, applyRenderedOrder() {} } },
		syncNoteHubBar() {}, syncNoteMapStatus() {}, persist() { (plugin as Rig).saves += 1; return Promise.resolve(); },
	});
	plugin.bindShellGrip(shell.grip);
	return { plugin, grip: shell.grip, shell: shell.root };
}

function press(target: EventTarget, type: string, y: number): void {
	const event = new window.Event(type, { bubbles: true, cancelable: true });
	target.dispatchEvent(Object.assign(event, { pointerId: 1, clientX: 100, clientY: y, isPrimary: true, button: 0 }));
}

function drag(grip: HTMLElement, by: number): void {
	press(grip, 'pointerdown', 400);
	press(document, 'pointermove', 400 + by);
	press(document, 'pointerup', 400 + by);
}

const tall = (shell: HTMLElement): number => Number.parseFloat(shell.style.height);

describe('map grip after the app comes back', () => {
	it('resizes the map after Obsidian builds the same note again', () => {
		page();
		let shown = tab(document, true);
		const { plugin, grip, shell } = rig(() => [shown]);
		plugin.placeShellNow();
		assert.ok(shown.querySelector('.rv-map-spacer'));
		const before = tall(shell);
		drag(grip, -80);
		assert.equal(tall(shell) - before, 80);

		shown.closest('.workspace-leaf')?.remove();
		shown = tab(document, true);
		const rebuilt = tall(shell);
		drag(grip, 60);
		assert.equal(tall(shell) - rebuilt, -60);
		assert.equal(plugin.saves, 2);
	});

	it('follows the tab on screen when a hidden tab holds the same note', () => {
		page();
		const hidden = tab(document, false);
		const shown = tab(document, true);
		const { plugin, grip, shell } = rig(() => [hidden, shown]);
		plugin.placeShellNow();
		assert.equal(hidden.querySelector('.rv-map-spacer'), null);
		assert.equal(visibleMapSpacer(document)?.parentElement, shown);
		const before = tall(shell);
		drag(grip, -40);
		assert.equal(tall(shell) - before, 40);
	});

	it('leaves the saved size alone when there is nothing to resize', () => {
		page();
		const { plugin, grip } = rig(() => []);
		drag(grip, 60);
		assert.equal(plugin.settings.mapSplitRatio, 0.4);
		assert.equal(plugin.saves, 0);
	});

	it('ends a drag when the app goes to the background', () => {
		page();
		const el = document.createElement('div');
		document.body.append(el);
		let moves = 0;
		let ended = 0;
		el.addEventListener('pointerdown', (event) => { trackGripDrag(el, event, () => { moves += 1; }, () => { ended += 1; }); });
		press(el, 'pointerdown', 100);
		document.dispatchEvent(new window.Event('visibilitychange'));
		assert.equal(ended, 0);
		Object.defineProperty(document, 'hidden', { configurable: true, value: true });
		document.dispatchEvent(new window.Event('visibilitychange'));
		press(document, 'pointermove', 60);
		press(document, 'pointerup', 60);
		assert.deepEqual([moves, ended], [0, 1]);
	});

	it('drops the sideways minimum when a turned phone comes back upright', () => {
		page();
		const slot = ensureMapSpacer(tab(document, true));
		sizeMapSpacer(slot, 448, true);
		assert.equal(slot.style.getPropertyValue('min-width'), '451px');
		sizeMapSpacer(slot, 300, false);
		assert.equal(slot.style.getPropertyValue('min-width'), '');
		sizeMapSpacer(slot, 448, true);
		assert.equal(slot.style.getPropertyValue('min-height'), '');
	});

	it('keeps a map beside a note when a hub in another tab hears the drag', () => {
		page();
		const shell = createMapShell(document.body);
		const root = document.createElement('div');
		Object.assign(root, { toggleClass: (name: string, on: boolean) => root.classList.toggle(name, on) });
		document.body.append(root);
		root.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 390, height: PANE, right: 390, bottom: PANE, toJSON() { return {}; } });
		const plugin = { hubMapOpen: false, hubMapIsFullscreen: () => false, sharedMapBand: () => 300, mapShellRoot: () => shell.root };
		const hub = Object.assign(Object.create(NearbyGlancableView.prototype) as { syncHubMap(): void }, {
			root, plugin, hubMapEl: shell.map, hubMapHandle: null, hubMapApi: null, stageEl: null, stackedLayout: true, searchOpen: false, sizeEmbedFrame() {},
		});
		shell.root.classList.add('is-side');
		hub.syncHubMap();
		assert.equal(shell.root.classList.contains('is-side'), true);
		plugin.hubMapOpen = true;
		root.style.display = 'none';
		hub.syncHubMap();
		assert.equal(shell.root.classList.contains('is-side'), true);
		root.style.display = '';
		hub.syncHubMap();
		assert.equal(shell.root.classList.contains('is-side'), false);
	});

	it('stays with the tab that has the map, and asks for a slot only on a page that is showing', () => {
		page();
		const [a, b, hidden] = [tab(document, true), tab(document, true), tab(document, false)];
		assert.equal(noteNeedsMapSlot(b), true);
		assert.equal(noteNeedsMapSlot(hidden), false);
		ensureMapSpacer(b);
		sizeMapSpacer(b.querySelector('.rv-map-spacer') as HTMLElement, 300, false);
		assert.equal(noteNeedsMapSlot(b), false);
		assert.equal(pickNoteMapHost([hidden, a, b], (host) => host === a), b);
		assert.equal(pickNoteMapHost([hidden, a], () => false), a);
		assert.equal(pickNoteMapHost([], () => true), null);
	});
});
