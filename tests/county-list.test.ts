import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { closedCounties } from '../src/settings-counties';
import { mountSectionList, SECTION_HEAD_PX, SECTION_ROW_PX, type SuggestSection } from '../src/suggest-sections';
import { mountClosedTitle } from '../src/title-fit';
import { countySections } from '../src/us-county-index';
import { US_COUNTIES } from '../src/us-counties';

const css = readFileSync('styles.css', 'utf8');
const PICKS = ['Citrus County, FL', 'Marion County, FL', 'Nowhere', 'Lowndes County, GA'];
const labels = (sections: readonly SuggestSection[]): string[] => sections.map((section) => section.label);
const rowsOf = (sections: readonly SuggestSection[], label: string): string[] => sections.find((section) => section.label === label)?.rows.map((row) => row.text) ?? [];

describe('RV-B177: the closed county field', () => {
	it('reads the first county picked and counts the others', () => {
		assert.deepEqual(closedCounties(PICKS), { text: 'Citrus County,', suffix: 'FL', count: '+3' });
		assert.deepEqual(closedCounties(['Citrus County, FL']), { text: 'Citrus County,', suffix: 'FL', count: '' });
		assert.deepEqual(closedCounties([]), { text: '', suffix: '', count: '' });
	});
});

describe('RV-B177: the closed field in a window that is styled late', () => {
	it('takes the font and inset again once the field has its real size', () => {
		const { window } = new JSDOM('<body><div><input value="Citrus County, FL"></div></body>');
		const input = window.document.querySelector('input') as unknown as HTMLInputElement;
		let resized = (): void => {};
		const globals = globalThis as { ResizeObserver?: unknown; HTMLElement?: unknown };
		const before = [globals.ResizeObserver, globals.HTMLElement];
		globals.HTMLElement = window.HTMLElement;
		globals.ResizeObserver = class { constructor(run: () => void) { resized = run; } observe(): void {} };
		try {
			mountClosedTitle(input, () => closedCounties(PICKS));
			const label = window.document.querySelector('.rv-closed-title') as unknown as HTMLElement;
			input.style.fontFamily = 'Inter';
			input.style.paddingLeft = '8px';
			input.style.borderLeftWidth = '0px';
			assert.notEqual(label.style.fontFamily, 'Inter');
			resized();
			assert.deepEqual([label.style.fontFamily, label.style.paddingLeft], ['Inter', '8px']);
		} finally {
			[globals.ResizeObserver, globals.HTMLElement] = before;
		}
	});
});

describe('RV-B177: the open county list', () => {
	it('has SELECTED in pick order, then every state in alphabetical order', () => {
		const all = countySections(PICKS);
		assert.deepEqual(labels(all).slice(0, 4), ['SELECTED', 'ALABAMA', 'ALASKA', 'ARIZONA']);
		assert.equal(all.length, 52);
		const states = labels(all).slice(1);
		assert.deepEqual(states, [...states].sort());
		assert.deepEqual(states.slice(states.indexOf('DELAWARE'), states.indexOf('DELAWARE') + 3), ['DELAWARE', 'DISTRICT OF COLUMBIA', 'FLORIDA']);
		assert.deepEqual(rowsOf(all, 'SELECTED'), ['Citrus County, FL', 'Marion County, FL', 'Nowhere', 'Lowndes County, GA']);
		assert.ok(all[0]?.rows.every((row) => row.checked));
		assert.equal(labels(countySections([]))[0], 'ALABAMA', 'nothing picked, no heading for it');
	});

	it('lifts a pick out of its state, and says the state only on lifted rows', () => {
		const florida = rowsOf(countySections(PICKS), 'FLORIDA');
		assert.equal(florida.length, 65);
		assert.deepEqual(florida.slice(0, 3), ['Alachua County', 'Baker County', 'Bay County']);
		assert.ok(!florida.includes('Citrus County') && !florida.includes('Marion County'));
	});

	it('marks a saved name that is not a county', () => {
		assert.deepEqual(countySections(PICKS)[0]?.rows.map((row) => row.note), [undefined, undefined, 'Not a listed county', undefined]);
	});

	it('is not cut at 50 rows', () => {
		assert.equal(countySections([]).reduce((sum, section) => sum + section.rows.length, 0), US_COUNTIES.length);
	});

	it('finds a state by its name and by its letters', () => {
		for (const query of ['florida', 'Florida', 'fl', 'flor']) {
			const found = countySections([], query);
			assert.equal(found[0]?.label, 'FLORIDA', query);
			assert.equal(found[0]?.rows.length, 67, query);
		}
	});

	it('matches the start of a word, keeps the bands, and keeps only matching picks on top', () => {
		const marion = countySections(PICKS, 'marion');
		assert.deepEqual(rowsOf(marion, 'SELECTED'), ['Marion County, FL']);
		assert.ok(marion.slice(1).every((section) => section.rows.every((row) => row.text.startsWith('Marion'))));
		assert.ok(marion.length > 10);
		assert.deepEqual(labels(countySections(PICKS, 'zzz')), [], 'no match, no panel');
		assert.ok(countySections([], 'county').length < 5, 'the word county does not find them all');
	});
});

describe('RV-B177: a long list in sections', () => {
	const rig = (sections: SuggestSection[]) => {
		const { window } = new JSDOM('<body><div></div></body>');
		const panel = window.document.querySelector('div') as unknown as HTMLElement;
		Object.defineProperty(panel, 'clientHeight', { get: () => 400 });
		const picked: string[] = [];
		const list = mountSectionList(panel, (value) => { picked.push(value); });
		const count = list.draw(sections);
		list.fill();
		const drawn = (): number => panel.querySelectorAll('button').length;
		const scroll = (top: number): void => {
			panel.scrollTop = top;
			panel.dispatchEvent(new window.Event('scroll') as unknown as Event);
		};
		const click = (el: Element | null | undefined): void => { el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }) as unknown as Event); };
		return { window, panel, list, count, picked, drawn, scroll, click };
	};

	it('gives every section its height at once and draws rows only near the view', () => {
		const { panel, count, drawn, scroll } = rig(countySections([]));
		assert.equal(count, US_COUNTIES.length);
		assert.equal(panel.children.length, 51);
		assert.equal((panel.children[0] as HTMLElement).style.height, `${SECTION_HEAD_PX + 67 * SECTION_ROW_PX}px`);
		assert.ok(drawn() < 200, `${drawn()} rows drawn`);
		scroll(60_000);
		const near = Array.from(panel.children).filter((el) => el.querySelector('button')).length;
		assert.ok(near > 1 && near < 51);
	});

	it('picks with a tap or the arrow keys, and a tap that stops a scroll picks nothing', async () => {
		const { window, panel, list, picked, scroll, click } = rig(countySections(PICKS));
		click(panel.querySelector('button'));
		assert.deepEqual(picked, ['Citrus County, FL']);
		for (let step = 0; step < 5; step += 1) list.move(1);
		assert.equal(list.highlighted(), 'Autauga County, AL');
		scroll(80);
		panel.querySelector('button')?.dispatchEvent(new window.Event('pointerdown', { bubbles: true }) as unknown as Event);
		click(panel.querySelector('button'));
		assert.equal(picked.length, 1);
		await new Promise((resolve) => setTimeout(resolve, 140));
		panel.querySelector('button')?.dispatchEvent(new window.Event('pointerdown', { bubbles: true }) as unknown as Event);
		click(panel.querySelector('button'));
		assert.equal(picked.length, 2);
	});

	it('cuts no row at the bottom', () => {
		const { list } = rig(countySections([]));
		assert.equal((list.wholeRows(400) - SECTION_HEAD_PX) % SECTION_ROW_PX, 0);
	});
});

describe('RV-B177: what is gone', () => {
	it('has no pinned heading, no box under the field, and no lookup while typing', () => {
		assert.doesNotMatch(/\.rv-suggest-section > \.rv-suggest-band \{([^}]*)\}/.exec(css)?.[1] ?? 'position: sticky', /sticky/);
		assert.doesNotMatch(css, /rv-county-picks/);
		for (const name of ['main', 'settings-tab', 'onboarding', 'settings-counties']) assert.doesNotMatch(readFileSync(`src/${name}.ts`, 'utf8'), /warmCountySuggest|knownCounties|\bwarm:/, name);
	});

	it('leaves the other lists at their limit', () => {
		const field = readFileSync('src/suggest-field.ts', 'utf8');
		assert.match(field, /SUGGEST_MATCH_LIMIT = 50/);
		assert.match(readFileSync('src/settings-counties.ts', 'utf8'), /sections: \(\) =>/);
		assert.doesNotMatch(readFileSync('src/visit-modals.ts', 'utf8'), /sections:/);
	});
});
