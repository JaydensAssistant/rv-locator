import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hubOpenTarget, movedHubNote, RETURN_VISITS_BASE } from '../src/hub-row';
import { resetSettingsTab } from '../src/settings-reset';
import { DEFAULT_SETTINGS, mergeSettings, type SettingsInput } from '../src/types';

const HUB = 'Return Visits Hub';
const everything = (): boolean => true;

describe('Hub note setting', () => {
	it('starts empty, even in a vault that saved the old setting', () => {
		assert.equal(DEFAULT_SETTINGS.hubNotePath, '');
		assert.equal(mergeSettings({ returnHubNote: 'Ministry Hub' } as SettingsInput).hubNotePath, '');
		assert.equal(mergeSettings({ hubNotePath: ' Hubs/Mine.md ' } as SettingsInput).hubNotePath, 'Hubs/Mine.md');
		assert.equal(mergeSettings({ hubNotePath: 4 } as unknown as SettingsInput).hubNotePath, '');
	});

	it('opens the base until a note is chosen, then that note from the tab and the hub chips', () => {
		assert.equal(hubOpenTarget(HUB, HUB, everything), RETURN_VISITS_BASE);
		assert.equal(hubOpenTarget(HUB, HUB, everything, 'Hubs/Mine.md'), 'Hubs/Mine.md');
		assert.equal(hubOpenTarget(`[[${HUB}]]`, HUB, everything, 'Hubs/Mine.md'), 'Hubs/Mine.md');
		// A chip that carries the name in the old setting still means the hub.
		assert.equal(hubOpenTarget('Ministry Hub', 'Ministry Hub', everything, 'Hubs/Mine.md'), 'Hubs/Mine.md');
	});

	it('leaves other chips and a link to the base alone', () => {
		assert.equal(hubOpenTarget('Ada Jones', HUB, everything, 'Hubs/Mine.md'), 'Ada Jones');
		assert.equal(hubOpenTarget(RETURN_VISITS_BASE, HUB, everything, 'Hubs/Mine.md'), RETURN_VISITS_BASE);
	});

	it('works in a vault with a chosen note and no base', () => {
		assert.equal(hubOpenTarget(HUB, HUB, () => false, 'Hubs/Mine.md'), 'Hubs/Mine.md');
	});

	it('follows a rename, a move, and a renamed folder, and ignores everything else', () => {
		assert.equal(movedHubNote('Hubs/Mine.md', 'Hubs/Mine.md', 'Mine.md'), 'Mine.md');
		assert.equal(movedHubNote('Hubs/Mine.md', 'Hubs', 'Old/Hubs'), 'Old/Hubs/Mine.md');
		assert.equal(movedHubNote('Hubs/Mine.md', 'Hub', 'X'), null);
		assert.equal(movedHubNote('', 'Hubs/Mine.md', 'X.md'), null);
	});

	it('stays through every tab reset', () => {
		const next = mergeSettings({ hubNotePath: 'Hubs/Mine.md' } as SettingsInput);
		for (const tab of ['everyday', 'urgency', 'advanced'] as const) assert.equal(resetSettingsTab(next, tab).hubNotePath, 'Hubs/Mine.md');
	});

	it('is chosen by a person only: setup never mentions it and nothing else writes it', () => {
		assert.doesNotMatch(readFileSync('src/onboarding.ts', 'utf8'), /hubNotePath|hub note/i);
		const main = readFileSync('src/main.ts', 'utf8');
		assert.deepEqual(main.match(/settings\.hubNotePath = .*/g), ['settings.hubNotePath = next;']);
		const tab = readFileSync('src/settings-tab.ts', 'utf8');
		assert.match(tab, /Hub opens your Return Visits base\. Choose a note to open that instead\./);
		assert.match(tab, /Note not found/);
	});
});

describe('Hub notes read, not edit', () => {
	it('uses the reading view setting for hub notes too', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		const rule = main.slice(main.indexOf('private noteOpensInReading'), main.indexOf('private async openInReadingView'));
		assert.match(rule, /openRvInReadingView/);
		assert.match(rule, /isRvHubNote/);
	});

	it('hides the embed code button on a hub note', () => {
		assert.match(readFileSync('styles.css', 'utf8'), /\.rv-locator-full-base \.internal-embed \.edit-block-button \{\s*display: none;/);
	});
});
