import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { ListScrollHide, NativeBars } from '../src/native-bars';
import { PhoneChromeWatch, type PhoneChromeState } from '../src/phone-chrome';

const tick = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

function obsidian() {
	const { window } = new JSDOM('<body><div class="workspace"></div></body>');
	const body = window.document.body;
	const calls: string[] = [];
	const navbar = {
		hideNavigation() { calls.push('hide'); body.classList.add('is-hidden-nav'); },
		restoreNavigation() { calls.push('show'); body.classList.remove('is-hidden-nav'); },
	};
	return { window, body, calls, navbar };
}

describe("Obsidian's bars", () => {
	it('hides once and brings back only what it hid', () => {
		const { body, calls, navbar } = obsidian();
		const bars = new NativeBars(() => navbar, () => body);
		bars.restore();
		assert.equal(bars.hide(), true);
		assert.equal(bars.hide(), true);
		bars.restore();
		bars.restore();
		assert.deepEqual(calls, ['hide', 'show']);
		// Obsidian's own scroll hid them.
		body.classList.add('is-hidden-nav');
		assert.equal(bars.hide(), true);
		bars.restore();
		assert.deepEqual(calls, ['hide', 'show']);
	});

	it('does not claim bars that Obsidian already brought back', () => {
		const { body, calls, navbar } = obsidian();
		const bars = new NativeBars(() => navbar, () => body);
		bars.hide();
		body.classList.remove('is-hidden-nav');
		bars.noteShown();
		body.classList.add('is-hidden-nav');
		bars.restore();
		assert.deepEqual(calls, ['hide']);
	});

	it('answers false when the function is missing, renamed, throws, or does nothing', () => {
		const { body } = obsidian();
		const none = { hideNavigation() {}, restoreNavigation() {} };
		const broken = { hideNavigation() { throw new Error('x'); }, restoreNavigation() {} };
		for (const navbar of [undefined, null, {}, { hideNavigation() {} }, none, broken]) {
			const bars = new NativeBars(() => navbar, () => body);
			assert.equal(bars.hide(), false);
			bars.restore();
		}
	});
});

describe('hub list scrolling', () => {
	const list = (window: JSDOM['window']) => {
		const el = window.document.createElement('div');
		Object.defineProperties(el, { scrollHeight: { value: 2000 }, clientHeight: { value: 800 } });
		return el;
	};
	const setup = (on = true) => {
		const { window } = new JSDOM('');
		const calls: string[] = [];
		let now = 0;
		const rule = new ListScrollHide(() => on, { hide: () => { calls.push('hide'); return true; }, restore: () => { calls.push('show'); } }, () => now);
		const el = list(window);
		const to = (top: number, at = now + 16) => { now = at; el.scrollTop = top; rule.scroll(el); };
		return { calls, rule, el, to };
	};

	it('hides going down and shows going up', () => {
		const { calls, rule, el, to } = setup();
		rule.touch(el);
		to(20); to(21); to(40); to(30); to(0);
		assert.deepEqual(calls, ['hide', 'hide', 'show', 'show']);
	});

	it('ignores a place the plugin restores, and the bounce at the end', () => {
		const { calls, rule, el, to } = setup();
		to(600);
		rule.touch(el);
		to(605);
		assert.deepEqual(calls, ['hide']);
		to(1200); to(1260); to(1200);
		assert.deepEqual(calls, ['hide', 'hide']);
		to(300, 60_000);
		assert.deepEqual(calls, ['hide', 'hide']);
	});

	it('does nothing when Automatic full screen is off', () => {
		const { calls, rule, el, to } = setup(false);
		rule.touch(el);
		to(200); to(0);
		assert.deepEqual(calls, []);
	});
});

describe('capsule follows the bars', () => {
	it('reports hidden bars and the hardware keyboard toolbar', async () => {
		const { window, body } = obsidian();
		const seen: PhoneChromeState[] = [];
		const watch = new PhoneChromeWatch(window.document, window.document.querySelector('.workspace') as HTMLElement, () => ({}), (next) => { seen.push(next); });
		watch.start();
		body.classList.add('is-hidden-nav');
		await tick();
		body.classList.add('unrelated');
		await tick();
		body.classList.replace('is-hidden-nav', 'mod-toolbar-open');
		await tick();
		watch.stop();
		assert.deepEqual(seen, [
			{ sidebar: false, hiddenNav: true, toolbar: false },
			{ sidebar: false, hiddenNav: false, toolbar: true },
		]);
	});

	it('keeps every press on a full screen map away from the window, where Obsidian shows its bars', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		assert.match(main, /registerDomEvent\(document, 'mousedown', \(event\) => \{\s*if \(this\.fullMapShown && !this\.sidebarOpen\(\)\) event\.stopPropagation\(\);/);
		assert.match(main, /if \(this\.fullMapShown && !next\.hiddenNav && !next\.sidebar\) this\.nativeBars\.hide\(\);/);
		assert.doesNotMatch(readFileSync('src/map-view.ts', 'utf8'), /mapGesture/);
	});

	it('keeps the split order on a full screen map, with Hide map, and puts the first button at the top', () => {
		const map = readFileSync('src/map-view.ts', 'utf8');
		assert.doesNotMatch(map, /is-hidden/);
		const css = readFileSync('styles.css', 'utf8');
		assert.doesNotMatch(css, /\.rv-map-bar \.rv-map-(hide|fullscreen) \{/);
		assert.match(css, /body\.rv-iphone :is\(\.rv-map\.is-fullscreen, \.rv-locator-view\.is-map-fullscreen\) \.rv-map-bar \{\s*top: max\(env\(safe-area-inset-top, 0px\), 8px\);/);
	});

	it('fades the capsule with a blur and a scale, apart from the press', () => {
		const css = readFileSync('styles.css', 'utf8');
		assert.match(css, /\.rv-nav\.is-away button\.rv-nav-selector \{\s*opacity: 0;\s*scale: 1\.14;\s*filter: blur\(8px\);\s*visibility: hidden;/);
	});

	it('restores on unload', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		const watch = main.slice(main.indexOf('private watchPhoneChrome'), main.indexOf('private readonly nativeBars'));
		assert.match(watch, /this\.register\(\(\) => \{[\s\S]*this\.nativeBars\.restore\(\);/);
		assert.match(main, /autoFullScreen'\) === true/);
	});
});
