import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterNextPaint } from '../src/list-change';
import { DOCK_AWAY, DOCK_IN, DOCK_OUT, sinkOut, springIn } from '../src/dock-motion';
import { NoteArrival, drawRest, noteIsDrawn } from '../src/note-arrival';
import { FILTERS, filterIcon, nextCampaignListFilter, nextGenderFilter, nextReturnScope, nextSnoozeListFilter, type FilterValues } from '../src/status';

const css = readFileSync('styles.css', 'utf8');
const main = readFileSync('src/main.ts', 'utf8');
const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

describe('one motion for the dock', () => {
	it('has the same numbers in the script and the stylesheet', () => {
		assert.equal(DOCK_AWAY, 'translateY(10px) scale(0.94)');
		assert.ok(css.includes(`transform: ${DOCK_AWAY};`));
		assert.ok(css.includes(`transition: transform ${DOCK_OUT.move}ms ease-in, opacity ${DOCK_OUT.fade}ms ease-in`));
		assert.ok(css.includes(`transition: transform ${DOCK_IN.move}ms var(--rv-glass-spring), opacity ${DOCK_IN.show}ms ease-out`));
		assert.ok(css.includes(`--rv-glass-spring: ${DOCK_IN.spring};`));
		assert.doesNotMatch(css + main, /is-handoff/);
	});

	it('fades in place with Reduce Motion, both ways', () => {
		const { window } = new JSDOM('<p></p>');
		window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia;
		const el = window.document.querySelector('p') as unknown as HTMLElement;
		const made: Keyframe[][] = [];
		el.animate = ((frames: Keyframe[]) => { made.push(frames); return {}; }) as unknown as typeof el.animate;
		springIn(el);
		sinkOut(el);
		assert.equal(made.length, 2);
		assert.ok(made.flat().every((frame) => frame.transform === undefined && frame.opacity !== undefined));
	});

	it('is on its way down before a map or a page is built', () => {
		assert.match(main, /afterNextPaint\(window, \(\) => \{ if \(!this\.unloaded && turn === this\.hubControlTurn\) this\.goToTab\(id, state\); \}\);/);
	});
});

describe('a pick in the strip', () => {
	it('runs the work once, after the frame, and also in a window that draws none', async () => {
		const { window } = new JSDOM('', { pretendToBeVisual: true });
		let ran = 0;
		afterNextPaint(window as unknown as Window, () => { ran += 1; });
		assert.equal(ran, 0);
		await wait(160);
		assert.equal(ran, 1);
		const hidden = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), requestAnimationFrame: () => 0 } as unknown as Window;
		afterNextPaint(hidden, () => { ran += 1; });
		await wait(160);
		assert.equal(ran, 2);
	});

	it('waits for no disk, and writes before the app goes away', () => {
		const follow = main.slice(main.indexOf('	private listsFollow('), main.indexOf('	private savePicksNow('));
		assert.doesNotMatch(follow, /await|saveSettings/);
		assert.match(main, /if \(document\.hidden\) this\.savePicksNow\(\);/);
		assert.match(main, /this\.unloaded = true;\s*this\.savePicksNow\(\);/);
	});
});

describe('filter icons', () => {
	it('never shows a value with the icon of its own filter', () => {
		const start: FilterValues = { status: 'active', snooze: 'all', gender: 'all', campaign: 'all' };
		const next = { status: nextReturnScope, snooze: nextSnoozeListFilter, gender: nextGenderFilter, campaign: nextCampaignListFilter } as Record<string, (value: never) => string>;
		for (const { id, icon } of FILTERS) {
			const seen = new Set<string>();
			let values = { ...start };
			for (;;) {
				values = { ...values, [id]: next[id]!(values[id] as never) };
				if (values[id] === start[id]) break;
				const shown = filterIcon(id, values);
				assert.notEqual(shown, icon, `${id} ${values[id]}`);
				assert.ok(!seen.has(shown), `${id} uses ${shown} twice`);
				seen.add(shown);
			}
		}
	});
});

describe('a visit arrives whole', () => {
	const page = (): { tab: HTMLElement; note: HTMLElement; draw: () => void } => {
		const { document } = new JSDOM('<div id="tab"><div id="hub"></div><div id="note"></div></div>', { pretendToBeVisual: true }).window;
		const note = document.querySelector<HTMLElement>('#note')!;
		return { tab: document.querySelector<HTMLElement>('#tab')!, note, draw: () => { note.innerHTML = '<div class="markdown-preview-view"><div class="markdown-preview-sizer"><p class="rv-dash-name"></p></div></div>'; } };
	};

	it('keeps the hub until the dashboard is drawn, then changes everything in one turn', async () => {
		const { tab, note, draw } = page();
		const steps: string[] = [];
		const arrival = new NoteArrival();
		arrival.begin('a.md', tab, note, { complete: () => noteIsDrawn(note, () => true), dress: () => { steps.push('dress'); }, leave: () => { steps.push('leave'); }, landed: () => { steps.push(note.className ? 'hidden' : 'landed'); } });
		assert.equal(arrival.holds('a.md'), true);
		assert.ok(note.classList.contains('rv-note-arriving'));
		assert.deepEqual(steps, []);
		draw();
		await wait(0);
		assert.deepEqual(steps, ['dress', 'leave', 'landed']);
		assert.equal(arrival.holds(), false);
	});

	it('runs the passes Obsidian put off, and leaves a renderer it does not know alone', () => {
		let left = 3;
		const cancel = (): void => {};
		const renderer = { queued: { cancel } as { cancel: () => void } | null, parsing: false, onRender: (): void => { left -= 1; renderer.queued = left ? { cancel } : null; } };
		drawRest(renderer);
		assert.equal(left, 0);
		drawRest(undefined);
		drawRest({ queued: {} });
		left = 1;
		drawRest({ ...renderer, queued: { cancel }, parsing: true });
		assert.equal(left, 1);
	});

	it('shows what there is when another open comes first', () => {
		const { tab, note } = page();
		let left = 0;
		const arrival = new NoteArrival();
		arrival.begin('a.md', tab, note, { dress: () => {}, leave: () => { left += 1; }, landed: () => {} });
		arrival.finish();
		arrival.finish();
		assert.equal(left, 1);
	});
});

it('a visit has its own page layout before it is laid out behind the hub, so it cannot move after it is shown', () => {
	const hold = main.slice(main.indexOf('private holdHubForNote('), main.indexOf('private mapTopOver('));
	const marked = hold.indexOf('this.markVisitPage(note.containerEl, path)');
	assert.ok(marked > 0 && marked < hold.indexOf('this.arrival.begin('));
	assert.match(hold, /dress: \(page\) => \{[^}]*this\.markVisitPage\(page, path\);/);
	assert.match(main, /private markVisitPage\([^)]*\): void \{\s*host\.classList\.add\('is-rv-app', 'is-rv-note'\);/);
});
