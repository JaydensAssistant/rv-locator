import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const css = readFileSync('styles.css', 'utf8');

/** Every declaration block whose selector list holds exactly this selector. */
function blocks(selector: string): string[] {
	return Array.from(css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g))
		.filter((match) => (match[1] ?? '').split(/,\s*\n/).some((part) => part.trim() === selector))
		.map((match) => match[2] ?? '');
}

/** The last value written for a property on this selector. */
function last(selector: string, property: string): string | undefined {
	return blocks(selector)
		.flatMap((body) => Array.from(body.matchAll(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`, 'g'))))
		.at(-1)?.[1]?.trim();
}

describe('RV-B179 long names never cover the fact beside them', () => {
	it('keeps the visit time whole and drops names that do not fit to the next line', () => {
		assert.equal(last('.rv-stamp-when', 'flex'), '0 0 auto');
		assert.equal(last('.rv-stamp-when-group', 'flex-wrap'), 'wrap');
		assert.equal(last('.rv-stamp-when-group', 'min-width'), '0');
		assert.equal(last('.rv-stamp-with', 'min-width'), '0');
		assert.equal(last('.rv-stamp-with', 'max-width'), '100%');
		assert.equal(last('.rv-stamp-with', 'overflow'), 'hidden');
		assert.equal(last('.rv-stamp-with', 'text-overflow'), 'ellipsis');
	});

	it('keeps the calendar tile, the age, and the menu at their own size', () => {
		assert.equal(last('.rv-cal', 'flex'), '0 0 auto');
		assert.equal(last('.rv-visit-stamp .rv-stamp-row > .rv-stamp-count', 'flex'), '0 0 auto');
		assert.equal(last('.rv-visit-stamp .rv-visit-more', 'flex'), '0 0 auto');
	});

	it('keeps the visit count on a card beside a long partner name', () => {
		assert.equal(last('.rv-foot-line > .rv-foot-bit:has(> .rv-locator-return-visits)', 'flex'), '0 0 auto');
	});

	it('keeps a Visit Facts date and its age on one line', () => {
		assert.equal(last('.rv-qf-body .rv-qf-value > .rv-qf-pill.rv-qf-when', 'flex-wrap'), 'nowrap');
		assert.equal(last('.rv-qf-pill > .rv-qf-when-lead', 'text-overflow'), 'ellipsis');
	});
});
