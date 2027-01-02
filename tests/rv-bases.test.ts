/** RV-B104. The bar and the hub cover belong to RV bases only. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RETURN_VISITS_BASE_BODY } from '../src/native-note';
import { baseHasRvView, RvBaseIndex } from '../src/rv-bases';

const INBOX = 'views:\n  - type: table\n    name: rv-locator-nearby-glancable\n';

describe('RV-B104 which bases are RV bases', () => {
	it('reads the view type, not a view name or a filter', () => {
		assert.equal(baseHasRvView(RETURN_VISITS_BASE_BODY), true);
		assert.equal(baseHasRvView('views:\n  - name: Mine\n    type: "rv-locator-nearby-vanilla-all"\n'), true);
		assert.equal(baseHasRvView(INBOX), false);
		assert.equal(baseHasRvView(''), false);
	});

	it('goes by the standard name until the file is read, then by its views', () => {
		const index = new RvBaseIndex();
		assert.equal(index.has('Folder/Return Visits.base'), true);
		assert.equal(index.has('Inbox.base'), false);
		assert.equal(index.note('Inbox.base', INBOX), false);
		assert.equal(index.note('My RVs.base', RETURN_VISITS_BASE_BODY), true);
		assert.equal(index.has('My RVs.base'), true);
		assert.equal(index.note('My RVs.base', INBOX), true);
		assert.equal(index.has('My RVs.base'), false);
		index.forget('My RVs.base');
		assert.equal(index.has('My RVs.base'), false);
	});
});
