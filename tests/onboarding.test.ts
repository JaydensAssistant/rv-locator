import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { API_KEY_STEPS, ONBOARDING_STEPS, shouldOpenOnboarding, shouldRemindAboutKey } from '../src/onboarding';

const source = (path: string): string => readFileSync(path, 'utf8');
const guide = source('src/onboarding.ts');

describe('setup guide', () => {
	it('covers the basics, the week, the area, the key, and a finish, in that order', () => {
		assert.deepEqual(ONBOARDING_STEPS.map((step) => step.id), ['welcome', 'week', 'area', 'key', 'ready']);
	});

	it('stays short and has no emoji', () => {
		for (const step of ONBOARDING_STEPS) {
			assert.ok(step.title.length <= 28, step.title);
			assert.ok(step.lead.length <= 80, step.lead);
		}
		assert.doesNotMatch(guide, /\p{Extended_Pictographic}/u);
	});

	it('opens once, and never where a key is already saved', () => {
		assert.equal(shouldOpenOnboarding(false, ''), true);
		assert.equal(shouldOpenOnboarding(false, '  '), true);
		assert.equal(shouldOpenOnboarding(true, ''), false);
		assert.equal(shouldOpenOnboarding(false, 'abc'), false);
	});

	it('reminds only while there is no key and the reminder is on', () => {
		assert.equal(shouldRemindAboutKey(false, ''), true);
		assert.equal(shouldRemindAboutKey(true, ''), false);
		assert.equal(shouldRemindAboutKey(false, 'abc'), false);
		assert.match(source('src/main.ts'), /this\.openOnboarding\('key'\)/);
	});

	it('gives the key steps ending at the field, and lets a person skip', () => {
		assert.equal(API_KEY_STEPS.length, 4);
		assert.match(API_KEY_STEPS[3], /Paste it here/);
		assert.match(guide, /https:\/\/myprojects\.geoapify\.com\//);
		assert.match(guide, /'Skip for now'/);
	});

	it('uses the same schedule, county, and key controls as settings', () => {
		assert.match(guide, /paintMayGoOutGrid\(/);
		assert.match(guide, /renderCountyList\(/);
		assert.match(guide, /renderApiKeySetting\(/);
		assert.match(source('src/settings-tab.ts'), /Setup guide/);
	});

	it('replaces the old wizard and its checklist', () => {
		assert.equal(existsSync('src/setup-wizard.ts'), false);
		assert.equal(existsSync('src/setup-check.ts'), false);
		assert.doesNotMatch(source('styles.css'), /rv-locator-setup-(?:actions|check)/);
	});
});
