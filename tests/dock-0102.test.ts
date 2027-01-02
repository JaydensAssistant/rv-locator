import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { SORT_PRESETS } from '../src/active-layout';
import { HOLD_MS, HOLD_SHOWS_MS, paintFilterStrip, paintSortStrip } from '../src/dock-strip';
import { FIT_EDGE_PX, FIT_MAX_ZOOM, FIT_PIN, fitDrawn, fitPoints, type FitRoom } from '../src/map-fit';
import type { FilterValues } from '../src/status';

const css = readFileSync('styles.css', 'utf8');
const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
const host = (): HTMLElement => new JSDOM('<body><div class="rv-bar-sort"></div></body>', { pretendToBeVisual: true }).window.document.querySelector('.rv-bar-sort') as unknown as HTMLElement;

describe('one slot for the tray and both strips', () => {
	it('lights 95% of the slot, in its middle, and leaves the whole slot to the finger', () => {
		assert.match(css, /button\.rv-nav-slot::before,\s*body\.rv-phone-nav\.is-phone \.rv-bar-sort button\.rv-app-slot::before \{[^}]*inset: 2\.5%;[^}]*pointer-events: none;/);
		assert.doesNotMatch(css, /button\.rv-nav-slot\.is-on \{[^}]*background/);
	});

	it('shows four of the six sorts beside Close, each as wide as a dock slot', () => {
		assert.match(css, /\.rv-strip-view \{\s*flex: 4 1 0;/);
		assert.match(css, /\.rv-strip-scroll > button\.rv-app-slot \{\s*flex: 0 0 25%;/);
	});

	it('puts an arrow on the sort in force only', () => {
		const bar = host();
		const near = SORT_PRESETS[1]!;
		paintSortStrip(bar, { property: near.property, direction: 'DESC' }, { pick: () => {}, close: () => {} });
		assert.equal(bar.querySelectorAll('[data-rv-sort]').length, 6);
		assert.equal(bar.querySelectorAll('.is-on').length, 1);
		const arrows = bar.querySelectorAll<HTMLElement>('.rv-dock-arrow');
		assert.equal(arrows.length, 1);
		assert.equal(arrows[0]?.closest('.rv-app-slot')?.textContent, 'Near');
		assert.equal(arrows[0]?.dataset.rvArrow, 'arrow-down');
		assert.equal(arrows[0]?.previousSibling?.nodeValue, 'Near', 'right after the word, in the same label');
	});

	it('centers a word and its arrow as one run: the arrow takes its own width', () => {
		const arrow = /\n\.rv-dock-arrow \{([^}]*)\}/.exec(css)?.[1] ?? '';
		assert.match(arrow, /display: inline-block;/);
		assert.doesNotMatch(arrow, /(^|\s)(position|left|transform):/);
		assert.doesNotMatch(css, /:has\(> \.rv-dock-arrow\) \{[^}]*left:/);
	});

	it('says there are more sorts with a fade alone', () => {
		const bar = host();
		paintSortStrip(bar, { property: SORT_PRESETS[0]!.property, direction: 'DESC' }, { pick: () => {}, close: () => {} });
		assert.equal(bar.querySelector('.rv-strip-view')?.childElementCount, 1, 'the row, and nothing over it');
		assert.doesNotMatch(readFileSync('src/dock-strip.ts', 'utf8') + css, /rv-strip-cue|chevron-(?:left|right)'/);
		assert.match(css, /\.rv-strip-view:is\(\.has-left, \.has-right\) > \.rv-strip-scroll \{\s*-webkit-mask-image: linear-gradient\(to right, var\(--rv-fade-left\), #000 15%, #000 85%, var\(--rv-fade-right\)\);/);
	});
});

describe('hold Close to reset', () => {
	const rig = (values: FilterValues) => {
		const bar = host();
		const seen: string[] = [];
		const paint = (now: FilterValues): void => { paintFilterStrip(bar, now, { cycle: () => {}, idle: () => false, reset: () => { seen.push('reset'); }, close: () => { seen.push('close'); } }); };
		paint(values);
		const button = bar.querySelector<HTMLElement>('.rv-app-slot')!;
		const view = button.ownerDocument.defaultView!;
		const send = (type: string, x = 10): void => { button.dispatchEvent(Object.assign(new view.Event(type, { bubbles: true, cancelable: true }), { isPrimary: true, pointerId: 1, button: 0, clientX: x, clientY: 10 })); };
		return { button, seen, send };
	};
	const changed: FilterValues = { status: 'archive', campaign: 'all', snooze: 'all', gender: 'all' };

	it('resets once after the hold, and the click it ends in does not close', async () => {
		const { button, seen, send } = rig(changed);
		send('pointerdown');
		await wait(HOLD_SHOWS_MS + 60);
		assert.equal(button.classList.contains('is-holding'), true);
		assert.equal(button.textContent, 'Reset');
		await wait(HOLD_MS - HOLD_SHOWS_MS);
		send('pointerup');
		button.click();
		assert.deepEqual(seen, ['reset']);
		assert.equal(button.textContent, 'Close');
		button.click();
		assert.deepEqual(seen, ['reset', 'close']);
	});

	it('is a plain Close for a tap, and nothing when the finger slides off', async () => {
		const { button, seen, send } = rig(changed);
		send('pointerdown');
		send('pointerup');
		button.click();
		assert.deepEqual(seen, ['close']);
		send('pointerdown');
		await wait(HOLD_SHOWS_MS + 40);
		send('pointermove', 40);
		assert.equal(button.textContent, 'Close');
		await wait(HOLD_MS);
		send('pointerup', 40);
		button.click();
		assert.deepEqual(seen, ['close']);
	});

	it('does not arm with nothing to reset', async () => {
		const { button, seen, send } = rig({ status: 'active', campaign: 'all', snooze: 'all', gender: 'all' });
		send('pointerdown');
		await wait(HOLD_MS + 40);
		assert.equal(button.textContent, 'Close');
		send('pointerup');
		button.click();
		assert.deepEqual(seen, ['close']);
	});
});

describe('Show all fits the pins', () => {
	const room = (over: Partial<FitRoom> = {}): FitRoom => ({ width: 430, height: 932, top: 59, right: 0, bottom: 78, left: 0, stack: null, ...over });
	const edges = (points: { x: number; y: number }[], at: FitRoom) => {
		const fit = fitPoints(points, at)!;
		const on = points.map((point) => ({ x: (point.x - fit.x) * 2 ** fit.zoom + at.width / 2, y: (point.y - fit.y) * 2 ** fit.zoom + at.height / 2 }));
		return {
			zoom: fit.zoom,
			left: Math.min(...on.map((point) => point.x)) - FIT_PIN.side,
			right: at.width - Math.max(...on.map((point) => point.x)) - FIT_PIN.side,
			top: Math.min(...on.map((point) => point.y)) - FIT_PIN.up - at.top,
			bottom: at.height - at.bottom - Math.max(...on.map((point) => point.y)),
		};
	};
	const near = (a: number, b: number): void => { assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`); };

	it('leaves 12px at both ends of the side that limits it', () => {
		const wide = edges([{ x: 70, y: 100 }, { x: 70.05, y: 100.01 }], room());
		near(wide.left, FIT_EDGE_PX);
		near(wide.right, FIT_EDGE_PX);
		const tall = edges([{ x: 70, y: 100 }, { x: 70.005, y: 100.1 }], room());
		near(tall.top, FIT_EDGE_PX);
		near(tall.bottom, FIT_EDGE_PX);
	});

	it('keeps pins from under the map buttons, and uses the whole width when none would be', () => {
		const stack = { left: 374, top: 59, right: 418, bottom: 327 };
		const under = [{ x: 70, y: 100.1 }, { x: 70.05, y: 100 }];
		const clear = edges(under, room({ stack }));
		assert.ok(clear.right >= 430 - stack.left + FIT_EDGE_PX - 0.01 || clear.top + 59 >= stack.bottom);
		near(edges([{ x: 70, y: 100 }, { x: 70.05, y: 100.001 }], room({ stack })).right, FIT_EDGE_PX);
	});

	it('does not dive at one pin, and does nothing with none', () => {
		assert.equal(edges([{ x: 70, y: 100 }], room()).zoom, FIT_MAX_ZOOM);
		assert.equal(fitPoints([], room()), null);
	});

	it('gives no room to a pin hidden in a stack, unless the closer view would lose it', () => {
		const top = { x: 70, y: 100 };
		const hidden = { x: 69.995, y: 100 };
		const far = { x: 70.05, y: 100 };
		const all = [top, hidden, far];
		const plain = fitPoints(all, room())!;
		assert.ok(fitDrawn(all, room(), () => [top, far])!.zoom > plain.zoom);
		assert.equal(fitDrawn(all, room(), (zoom) => zoom > plain.zoom + 0.01 ? all : [top, far])!.zoom, plain.zoom);
	});
});
