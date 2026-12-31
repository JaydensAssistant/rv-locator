import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { toggleCounty, withCounty } from '../src/settings-counties';
import { DEFAULT_SETTINGS, mergeSettings, settledSettings, type SettingsInput } from '../src/types';

/** Another value of the same kind, so a stored one can never match by luck. */
function other(value: unknown): unknown {
	if (typeof value === 'boolean') return !value;
	if (typeof value === 'number') return value + 3;
	if (typeof value === 'string') return value === 'full' ? 'column' : 'other';
	if (Array.isArray(value)) return [];
	return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, other(item)]));
}

describe('settled options', () => {
	it('ignores whatever a vault saved for an option that is gone', () => {
		const settled = settledSettings();
		assert.ok(Object.keys(settled).length > 25);
		const stored = Object.fromEntries(Object.entries(settled).map(([key, value]) => [key, other(value)]));
		const merged = mergeSettings(stored as SettingsInput) as unknown as Record<string, unknown>;
		const fresh = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
		for (const key of Object.keys(settled)) assert.deepEqual(merged[key], fresh[key], key);
	});

	it('has no control left for a settled option', () => {
		const ui = ['settings-tab', 'settings-scoring', 'settings-reset'].map((name) => readFileSync(`src/${name}.ts`, 'utf8')).join('\n');
		for (const key of Object.keys(settledSettings())) assert.equal(new RegExp(`\\b${key}\\b`).test(ui), false, key);
	});

	it('leaves no Ideality anywhere in the plugin', () => {
		for (const name of ['scoring', 'row-score', 'nearby-view', 'glancable-view', 'map-view', 'settings-tab', 'settings-scoring', 'settings-graphs', 'main', 'hub-cache']) {
			assert.doesNotMatch(readFileSync(`src/${name}.ts`, 'utf8'), /ideality/i, name);
		}
	});
});

describe('home counties', () => {
	it('adds a typed county once and ignores blanks', () => {
		assert.deepEqual(withCounty([], '  Lake   County, FL '), ['Lake County, FL']);
		assert.deepEqual(withCounty(['Lake County, FL'], 'lake county, fl'), ['Lake County, FL']);
		assert.deepEqual(withCounty(['Lake County, FL'], '   '), ['Lake County, FL']);
	});
});

describe('home counties, one tap', () => {
	it('takes a county out when it is tapped again in the list', () => {
		assert.deepEqual(toggleCounty(['Citrus', 'Lake County, FL'], 'Citrus County, FL'), ['Lake County, FL']);
		assert.deepEqual(toggleCounty(['Lake County, FL'], 'Citrus County, FL'), ['Lake County, FL', 'Citrus County, FL']);
	});
});
