import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

/** The cost itself is measured in Obsidian by `npm run check:hide`. These keep the rules in the shape that makes it work. */
const css = readFileSync('styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({ selector: match[1].trim(), body: match[2].trim() }));

describe('hiding the phone bars does not restyle the page', () => {
	it('keeps the two inherited edges on the body, and the same whether the bars are there or not', () => {
		const setters = rules.filter((rule) => /--view-(top|bottom)-fade-mask\s*:/.test(rule.body));
		assert.deepEqual(setters.map((rule) => rule.selector), ['body.is-phone:not(.is-floating-nav)', 'body.is-phone.is-floating-nav']);
		for (const rule of setters) {
			assert.match(rule.body, /--view-top-fade-mask:/);
			assert.match(rule.body, /--view-bottom-fade-mask:/);
		}
	});

	it('knows the top inset of Obsidian 1.16 and the safe area of 1.15', () => {
		assert.match(css, /var\(--view-top-inset, var\(--safe-area-inset-top\)\)/);
	});

	it('gives hidden bars their edge on the elements that draw one, without an inherited value', () => {
		const hidden = rules.filter((rule) => rule.selector.includes('.is-hidden-nav'));
		// Obsidian's two. Our own pages keep one edge, bars or not.
		assert.equal(hidden.length, 2);
		for (const rule of hidden) {
			assert.match(rule.body, /(^|\s)mask-image: linear-gradient/);
			assert.match(rule.body, /-webkit-mask-image: linear-gradient/);
			assert.doesNotMatch(rule.body, /(^|\s)--[\w-]+\s*:/);
		}
	});

	it('leaves the page pictures in the tab switcher without an edge', () => {
		for (const rule of rules.filter((entry) => entry.selector.includes('.is-hidden-nav') && entry.selector.includes('.mod-root'))) {
			for (const part of rule.selector.split(/,\s*(?=body)/).filter((entry) => entry.includes('.mod-root'))) assert.match(part, /:not\(\.mobile-tab-preview-snapshot-frame \*\)$/);
		}
	});
});
