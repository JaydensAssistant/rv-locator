import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { PrioritySliderModal } from '../src/priority-modal';
import { UrgencySnoozeModal } from '../src/score-modals';
import { sliderFillRatio } from '../src/slider-fill';

const { window } = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
const host = globalThis as typeof globalThis & Record<string, unknown>;
host.window = window;
host.document = window.document;
for (const name of ['HTMLElement', 'HTMLInputElement', 'Element', 'Node', 'Document'] as const) host[name] = window[name];

type Spec = string | { cls?: string; text?: string; attr?: Record<string, string> };
const proto = window.HTMLElement.prototype as HTMLElement & Record<string, (...args: never[]) => unknown>;
proto.addClass = function addClass(this: HTMLElement, cls: string) { this.classList.add(cls); };
proto.setText = function setText(this: HTMLElement, text: string) { this.textContent = text; };
proto.createEl = function createEl(this: HTMLElement, tag: string, spec?: Spec) {
	const el = this.ownerDocument.createElement(tag);
	if (typeof spec === 'string') el.className = spec;
	else if (spec) {
		if (spec.cls) el.className = spec.cls;
		if (spec.text) el.textContent = spec.text;
		for (const [key, value] of Object.entries(spec.attr ?? {})) el.setAttribute(key, value);
	}
	this.appendChild(el);
	return el;
};
proto.createDiv = function createDiv(this: HTMLElement, spec?: Spec) {
	return this.createEl('div', typeof spec === 'string' ? { cls: spec } : spec);
};
proto.createSpan = function createSpan(this: HTMLElement, spec?: Spec) {
	return this.createEl('span', typeof spec === 'string' ? { cls: spec } : spec);
};

const css = readFileSync('styles.css', 'utf8');

/** The variable the modal slider rule really reads, so a renamed one fails here. */
function fillVariable(): string {
	const rule = /input\[type="range"\]:not\(\.rv-study-slider\) \{([^}]*background-image[^}]*)\}/.exec(css)?.[1] ?? '';
	const position = /background-image: linear-gradient\(to right, var\(--rv-modal-accent\) var\((--[\w-]+)\)/.exec(rule)?.[1];
	assert.ok(position, 'the fill ends at a variable');
	const calc = new RegExp(`${position}: calc\\((.*)\\);`).exec(rule)?.[1] ?? '';
	assert.match(calc, /^var\(--slider-thumb-width, 18px\) \/ 2 \+ \(100% - var\(--slider-thumb-width, 18px\)\) \* var\(--[\w-]+, 0\)$/);
	return /\* var\((--[\w-]+), 0\)$/.exec(calc)?.[1] ?? '';
}

function open(modal: object): { content: HTMLElement; slider: HTMLInputElement; fill: () => number } {
	const live = modal as { contentEl: HTMLElement; modalEl: HTMLElement; open: () => void };
	live.modalEl = window.document.body.appendChild(window.document.createElement('div'));
	live.contentEl = live.modalEl.appendChild(window.document.createElement('div'));
	live.open();
	const slider = live.contentEl.querySelector<HTMLInputElement>('input[type="range"]');
	assert.ok(slider);
	const name = fillVariable();
	return { content: live.contentEl, slider, fill: () => Number(slider.style.getPropertyValue(name) || NaN) };
}

function drag(slider: HTMLInputElement, value: number): void {
	slider.value = String(value);
	slider.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('slider fill follows the thumb', () => {
	it('fills the priority slider to every value, on open and on a drag', () => {
		for (const value of [0, 1, 2, 3, 4, 5]) {
			assert.equal(open(new PrioritySliderModal({} as never, 'A', value, () => {})).fill(), value / 5, `opened at ${value}`);
		}
		const { slider, fill } = open(new PrioritySliderModal({} as never, 'A', 3, () => {}));
		for (const value of [4, 5, 0, 1, 2]) {
			drag(slider, value);
			assert.equal(fill(), value / 5, `dragged to ${value}`);
		}
	});

	it('fills the snooze slider on open, on a drag, and from a preset', () => {
		const { content, slider, fill } = open(new UrgencySnoozeModal({} as never, 'A', { until: null, label: '' }, () => {}));
		assert.equal(fill(), Number(slider.value) / 100);
		for (const value of [0, 50, 100]) {
			drag(slider, value);
			assert.equal(fill(), Number(slider.value) / 100);
		}
		assert.equal(fill(), 1);
		content.querySelectorAll('button')[0]?.click();
		assert.equal(slider.value, '0');
		assert.equal(fill(), 0);
	});

	it('uses the range of the slider, not 0 to 100', () => {
		assert.equal(sliderFillRatio(1, 1, 20), 0);
		assert.equal(sliderFillRatio(20, 1, 20), 1);
		assert.equal(sliderFillRatio(1.5, 0.5, 2.5), 0.5);
		assert.equal(sliderFillRatio(9, 0, 5), 1);
		assert.equal(sliderFillRatio(0, 0, 0), 0);
	});

	it('leaves no fixed fill and no painted inner track', () => {
		assert.doesNotMatch(css, /--slider-progress/);
		assert.doesNotMatch(css, /:not\(\.rv-study-slider\)::-webkit-slider-runnable-track/);
	});

	it('knows every range the plugin draws', () => {
		const found = readdirSync('src').flatMap((file) => {
			const count = (readFileSync(`src/${file}`, 'utf8').match(/addSlider\(|type: 'range'/g) ?? []).length;
			return count ? [`${file} ${count}`] : [];
		});
		// Settings rows are painted by Obsidian. The study sliders have ticks and no fill.
		assert.deepEqual(found.sort(), ['priority-modal.ts 1', 'score-modals.ts 1', 'settings-scoring.ts 1', 'settings-tab.ts 1', 'study-panel.ts 2']);
	});
});
