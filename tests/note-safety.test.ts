import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { upsertAttemptDigest } from '../src/attempt-digest';
import RVLocatorPlugin from '../src/main';
import { nativeRvNote } from '../src/native-note';
import { readAttemptLog } from '../src/schedule';
import { DEFAULT_SETTINGS } from '../src/types';
import { appendLogLine, applyVisitBody, restoreExactVisitClocks } from '../src/visit-log';
import { editVisit, listVisits } from '../src/visit-editor';
import { getFrontMatterInfo, parseYaml, TFile } from './obsidian-stub';

/** What only a person writes in a Log callout. */
const OWN_LINES = [
	'> > Felt strong today. Knee was fine.',
	'> >',
	'> > ```bash',
	'> > sudo systemctl restart nginx   # two  spaces',
	'> > - not a bullet',
	'> > ```',
	'> >',
	'> > 1. Warm up',
	'> > 2. Squat 5x5',
	'> >',
	'> > | Set | Reps |',
	'> > | --- | --- |',
	'> > | 1 | 5 |',
	'> >',
	'> > - Parent',
	'> >   - Child',
	'> >     - Grandchild',
	'> > * Star bullet  ',
];

const FLAT = OWN_LINES.map((line) => line.replace(/^> /, ''));

const ORDINARY: Record<string, string> = {
	'Gym/Workout.md': `---\ntype: workout\nHub:\n  - "[[Fitness]]"\n---\n### Visit Notes:\nAt home. Not home. success.\n\n> [!note] Log\n${FLAT.join('\n')}\n> - Tue, 10am — Sep 29, 2026 — home\n\nAfter 'Dune' and «Dune».\n`,
	'Ops/Server.md': `Restarted at home.\n\n> [!note]+ Attempt Log\n${FLAT.join('\n')}\n\nDone. \n\n`,
	'People/Contact.md': `---\nAddress: "12 Oak Ln, Ocala, FL"\nVisits: 3\nLeft Publications: Dune\n---\n> [!note]- Log\n${FLAT.join('\n')}\n> - Tue, 10am — Sep 29, 2026 — success\n`,
	'Hubs/Return Visits Hub.md': `---\ncssclasses:\n  - rv-locator-full-base\n---\n> [!note] Log\n${FLAT.join('\n')}\n> success 'Dune'\n`,
	'Books/Reading.md': `Loved 'Dune' and «Dune».\n<span data-label="Dune">x</span>\nLeft Publications: Dune\n`,
	'Broken.md': `---\nHub: "[[Return Visits Hub]]\nAddress: [\n---\n> [!note] Log\n${FLAT.join('\n')}\n> home\n`,
};

function rvNote(own: readonly string[] = []): string {
	const text = nativeRvNote({ gender: 'Woman', name: 'Ada', address: '12 Oak Ln, Ocala, FL', companion: '', priority: 3 }, new Date(2026, 8, 1, 10, 5));
	return own.length > 0 ? `${text}${own.join('\n')}\n` : text;
}

function yaml(value: unknown): string {
	return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

function stringify(data: Record<string, unknown>): string {
	return Object.entries(data).map(([key, value]) => (
		Array.isArray(value) ? `${key}:\n${value.map((item) => `  - ${yaml(item)}`).join('\n')}` : `${key}: ${yaml(value)}`
	)).join('\n');
}

interface Rig {
	plugin: RVLocatorPlugin;
	call: (name: string, ...args: unknown[]) => Promise<unknown>;
	disk: Map<string, string>;
	writes: string[];
	file: (path: string) => TFile;
}

/** The plugin's own methods over notes held in memory. */
function rig(notes: Record<string, string>): Rig {
	const disk = new Map(Object.entries(notes));
	const writes: string[] = [];
	const files = new Map<string, TFile>();
	const file = (path: string): TFile => {
		const found = files.get(path) ?? Object.assign(new TFile(), {
			path,
			name: path.split('/').pop() ?? '',
			basename: (path.split('/').pop() ?? '').replace(/\.md$/, ''),
			extension: 'md',
			stat: { mtime: 1 },
			parent: { path: path.split('/').slice(0, -1).join('/') },
		});
		files.set(path, found);
		return found;
	};
	const head = (text: string): Record<string, unknown> | undefined => {
		const info = getFrontMatterInfo(text);
		if (!info.exists) return undefined;
		try {
			return parseYaml(info.frontmatter);
		} catch {
			return undefined;
		}
	};
	const read = (target: { path: string }): Promise<string> => Promise.resolve(disk.get(target.path) ?? '');
	const write = (path: string, text: string): void => {
		writes.push(path);
		disk.set(path, text);
	};
	const vault = {
		getMarkdownFiles: () => [...disk.keys()].map(file),
		getFileByPath: (path: string) => (disk.has(path) ? file(path) : null),
		getAbstractFileByPath: (path: string) => (disk.has(path) ? file(path) : null),
		read,
		cachedRead: read,
		modify: (target: TFile & { path: string }, text: string) => { write(target.path, text); return Promise.resolve(); },
		process: (target: TFile & { path: string }, fn: (text: string) => string) => {
			write(target.path, fn(disk.get(target.path) ?? ''));
			return Promise.resolve();
		},
	};
	const fileManager = {
		processFrontMatter: (target: TFile & { path: string }, fn: (data: Record<string, unknown>) => void) => {
			const text = disk.get(target.path) ?? '';
			const data = { ...(head(text) ?? {}) };
			fn(data);
			write(target.path, `---\n${stringify(data)}\n---\n${text.slice(getFrontMatterInfo(text).contentStart)}`);
			return Promise.resolve();
		},
	};
	const plugin = Object.create(RVLocatorPlugin.prototype) as RVLocatorPlugin;
	const bag = plugin as unknown as Record<string, unknown>;
	Object.assign(bag, {
		settings: { ...DEFAULT_SETTINGS, suggestionColor: 'purple' },
		digestRewrite: Promise.resolve(),
		digestKeyApplied: 'before',
		accentGate: { markApplied: () => {} },
		viewRefreshers: new Set(),
		mapCanvases: new Set(),
		coverageDecisions: new Map(),
		cachedFrontmatter: new Map(),
		hubOverride: new Map(),
		addressOverride: new Map(),
		visitPaint: new Map(),
		headPin: new Map(),
		campaign: null,
		unloaded: false,
		app: {
			vault,
			fileManager,
			metadataCache: { getFileCache: (target: { path: string }) => ({ frontmatter: head(disk.get(target.path) ?? '') }) },
			workspace: { getActiveFile: () => null, getLeavesOfType: () => [] },
		},
	});
	for (const name of [
		'persist', 'syncNav', 'applyLayoutClasses', 'refreshOpenNoteChrome', 'refreshVisitPreviewEditors', 'repaintOpenUrgency',
		'recolorOpenSuggestions', 'scheduleOpenNoteRepaint', 'focusVisitNotes', 'maybeNudgePriority', 'pinVisitPaint', 'showLoggedToast', 'showNotHomeToast', 'markCovered',
	]) bag[name] = () => Promise.resolve();
	(globalThis as { window?: unknown }).window = {
		setTimeout: (fn: () => void) => setTimeout(fn, 0),
		clearTimeout: () => {},
		requestAnimationFrame: () => 0,
	};
	return {
		plugin, disk, writes, file,
		call: (name, ...args) => Promise.resolve((bag[name] as (...rest: unknown[]) => unknown).apply(plugin, args)),
	};
}

function assertOrdinaryUntouched(test: Rig): void {
	for (const [path, before] of Object.entries(ORDINARY)) {
		assert.equal(test.disk.get(path), before, path);
		assert.equal(test.writes.includes(path), false, `${path} was written`);
	}
}

function assertInOrder(text: string, wanted: readonly string[]): void {
	const lines = text.split('\n');
	let at = -1;
	for (const line of wanted) {
		const next = lines.indexOf(line, at + 1);
		assert.ok(next > at, `missing or moved: ${JSON.stringify(line)}\n${text}`);
		at = next;
	}
}

describe('ordinary notes are never rewritten', () => {
	it('a schedule tap and every suggester setting leave them byte for byte, and still update a return visit', async () => {
		const test = rig({ ...ORDINARY, 'RV/Ada.md': rvNote() });
		test.plugin.settings.availabilityGrid = { ...test.plugin.settings.availabilityGrid, '5:evening': 'may' };
		await test.plugin.saveSettings();
		assertOrdinaryUntouched(test);
		assert.match(test.disk.get('RV/Ada.md') ?? '', /^> - Untried: Fri$/m);
		for (const change of [
			{ digestTrySoftMin: 0.1 }, { digestAvoidSoftMax: 0.2 }, { digestAvoidMinTrials: 5 }, { digestTryMinHomes: 2 },
		]) {
			Object.assign(test.plugin.settings, change);
			test.writes.length = 0;
			await test.plugin.saveSettings();
			assert.deepEqual(test.writes, ['RV/Ada.md']);
			assertOrdinaryUntouched(test);
		}
	});

	it('a note that is created, or arrives by Sync, is left alone unless it is a return visit', async () => {
		const test = rig({ ...ORDINARY, 'RV/Ada.md': rvNote() });
		test.plugin.settings.availabilityGrid = { ...test.plugin.settings.availabilityGrid, '5:evening': 'may' };
		for (const path of [...Object.keys(ORDINARY), 'RV/Ada.md']) await test.call('watchCreatedDigest', test.file(path));
		assertOrdinaryUntouched(test);
		assert.match(test.disk.get('RV/Ada.md') ?? '', /Untried: Fri/);
	});

	it('every direct digest refresh checks the note, whoever asks', async () => {
		const test = rig(ORDINARY);
		for (const path of Object.keys(ORDINARY)) {
			await test.call('refreshAttemptDigest', test.file(path));
			await test.call('noteVisitLogged', test.file(path));
			await test.call('enqueueDigestRewrite', test.file(path), []);
		}
		assertOrdinaryUntouched(test);
	});

	it('logging a visit, and linking a household at the same address, touch return visits only', async () => {
		const other = rvNote().replace('Ada', 'Bo');
		const test = rig({ ...ORDINARY, 'RV/Ada.md': rvNote(), 'RV/Bo.md': other });
		await test.call('commitVisit', test.file('RV/Ada.md'), 'miss', '', { publications: '', media: '', lesson: '', lessonFrom: '', lessonTo: '' }, true);
		await test.call('linkHousehold', null, test.file('RV/Ada.md'));
		await test.call('linkAllHouseholds');
		assertOrdinaryUntouched(test);
		assert.match(test.disk.get('RV/Bo.md') ?? '', /\[\[Ada\]\]/);
		assert.match(test.disk.get('RV/Ada.md') ?? '', /— not home$/m);
	});

	it('renaming a catalog title changes return visits only', async () => {
		const shared = "\nLeft 'Dune' and «Dune».\n<span data-label=\"Dune\">x</span>\n";
		const visit = rvNote().replace('Visits: 1\n', 'Visits: 1\nLeft Publications: Dune\n') + shared;
		const template = 'Templates/RV.md';
		const test = rig({ ...ORDINARY, 'RV/Ada.md': visit, [template]: visit });
		test.plugin.settings.customPublications = ['Dune'];
		(test.plugin as unknown as Record<string, unknown>).digestKeyApplied = '';
		await test.plugin.renameCatalogEntry('customPublications', 'Dune', 'Arrakis');
		assertOrdinaryUntouched(test);
		assert.equal(test.disk.get(template), visit);
		assert.equal(test.disk.get('RV/Ada.md'), visit.replaceAll('Dune', 'Arrakis'));
		assert.deepEqual(test.plugin.settings.customPublications, ['Arrakis']);
	});
});

describe('a return visit keeps what a person wrote in its Log', () => {
	it('through a schedule change, a setting change, Sync, and both kinds of visit', async () => {
		const test = rig({ 'RV/Ada.md': rvNote(OWN_LINES) });
		const text = (): string => test.disk.get('RV/Ada.md') ?? '';
		test.plugin.settings.availabilityGrid = { ...test.plugin.settings.availabilityGrid, '5:evening': 'may' };
		await test.plugin.saveSettings();
		assertInOrder(text(), OWN_LINES);
		assert.match(text(), /Untried: Fri/);
		assert.match(text(), /- Try: \*\*Tue morning/);
		test.plugin.settings.digestTryMinHomes = 2;
		await test.plugin.saveSettings();
		assertInOrder(text(), OWN_LINES);
		assert.match(text(), /- Unsure: Tue morning/);
		assert.equal(text().split('\n').filter((line) => /^> >\| ---/.test(line)).length, 1, 'one day table');
		await test.call('watchCreatedDigest', test.file('RV/Ada.md'));
		const share = { publications: '', media: '', lesson: '', lessonFrom: '', lessonTo: '' };
		await test.call('commitVisit', test.file('RV/Ada.md'), 'miss', '', share, true);
		await test.call('commitVisit', test.file('RV/Ada.md'), 'home', '', share, true);
		assertInOrder(text(), OWN_LINES);
		assert.equal(listVisits(text().slice(getFrontMatterInfo(text()).contentStart)).length, 3);
		const settled = text();
		await test.call('rewriteAllDigests');
		await test.call('rewriteAllDigests');
		assert.equal(text(), settled, 'another pass changes nothing');
	});

	it('when an older flat log is wrapped, one quote level deeper and nothing else', () => {
		const flat = ['> [!note]- Log', '>', ...FLAT, '> - Tue, 10am — Sep 29, 2026 — home', ''].join('\n');
		const next = upsertAttemptDigest(flat, { sentences: ['- Untried: Tue'], table: '| | Mor |\n| --- | --- |\n| Tue | 1/1 |', text: '' }) ?? '';
		assertInOrder(next, [
			'> > Felt strong today. Knee was fine.', '> > ```bash', '> > sudo systemctl restart nginx   # two  spaces',
			'> > 1. Warm up', '> > | Set | Reps |', '> >- Parent', '> >   - Child', '> >     - Grandchild', '> > * Star bullet  ', '> >- Tue, 10am — Sep 29, 2026 — home',
		]);
	});

	it('in the Return Suggestions box, below the Log, and between old markers', () => {
		const parts = { sentences: ['- Untried: Tue'], table: '| | Mor |\n| --- | --- |\n| Tue | 0/1 |', text: '' };
		const note = [
			'> [!example]+ Return Suggestions', '> - Untried: Sun · Mon', '> Try calling her sister first.', '>', '> | Key | Code |', '> | --- | --- |', '> | Gate | 1234 |', '>',
			'> > [!note]+ Log', '> >', '> >| | Mor |', '> >| --- | --- |', '> >| Tue | 0/0 |', '> >', '> >- Tue, 10am — Sep 29, 2026 — not home', '>', '> Outside the log.', '', 'Plain text.', '',
		].join('\n');
		const next = upsertAttemptDigest(note, parts) ?? '';
		assertInOrder(next, [
			'> [!example]+ Return Suggestions', '> - Untried: Tue', '> Try calling her sister first.', '> | Key | Code |', '> | Gate | 1234 |', '> > [!note]+ Log', '> >| Tue | 0/1 |', '> >- Tue, 10am — Sep 29, 2026 — not home', '> Outside the log.', 'Plain text.',
		]);
		assert.equal(next.split('Return Suggestions').length, 2, 'one box');
		assert.equal(next.includes('Sun · Mon'), false);
		assert.equal(upsertAttemptDigest(next, parts), next);
		const logged = appendLogLine(next, '> - Wed, 10am — Sep 30, 2026 — not home');
		assertInOrder(logged, ['> >- Tue, 10am — Sep 29, 2026 — not home', '> >- Wed, 10am — Sep 30, 2026 — not home', '> Outside the log.']);

		const marked = ['%% rv-locator-digest %%', '| | Mor |', '| --- | --- |', '| Mon | 0/0 |', '> Avoid: old', 'My own line.', '%% /rv-locator-digest %%', '', '> [!note] Log', '> - old', ''].join('\n');
		const cleaned = upsertAttemptDigest(marked, parts) ?? '';
		assert.equal(cleaned.includes('My own line.'), true);
		assert.equal(/old marker|Avoid|0\/0|rv-locator-digest/.test(cleaned), false);
		const open = ['%% rv-locator-digest %%', 'Kept one.', '> [!note] Log', '> - old', '', 'Kept two.', ''].join('\n');
		assertInOrder(upsertAttemptDigest(open, parts) ?? '', ['Kept one.', '> >- old', 'Kept two.']);
	});

	it('leaves a separate quote after the Log out of it, and a day table shown as code in it', () => {
		const code = ['> > ```', '> > | | Mor |', '> > | --- | --- |', '> > | Tue | 0/0 |', '> > ```'];
		const note = ['> [!note] Log', ...code.map((line) => line.replace(/^> /, '')), '', '> | A | B |', '> | --- | --- |', ''].join('\n');
		const next = upsertAttemptDigest(note, { sentences: [], table: '', text: '' }) ?? '';
		assertInOrder(next, [...code, '', '> | A | B |', '> | --- | --- |']);
	});

	it('moves the lines under a visit with it when the visit is edited', () => {
		const body = ['> [!note]- Log', '> - Tue, 10am — Sep 29, 2026 — not home', '>   - Dog in the yard', '>     - Friendly', '> - Wed, 10am — Sep 30, 2026 — not home', ''].join('\n');
		const [first] = listVisits(body);
		assert.ok(first);
		const later = editVisit(body, first, { when: new Date(2026, 9, 2, 10), home: false, companion: '' });
		assertInOrder(later, ['> - Wed, 10am — Sep 30, 2026 — not home', '> - Fri, 10am — Oct 2, 2026 — not home', '>   - Dog in the yard', '>     - Friendly']);
		const earlier = editVisit(body, first, { when: new Date(2026, 8, 28, 10), home: false, companion: '' });
		assertInOrder(earlier, ['> - Mon, 10am — Sep 28, 2026 — not home', '>   - Dog in the yard', '>     - Friendly', '> - Wed, 10am — Sep 30, 2026 — not home']);
	});

	it('does not touch a time or the words “not home” inside a sentence', async () => {
		const own = '> > She said Tue, 10am — Sep 29, 2026 was not home time.';
		const body = ['> [!note] Log', own, '> - Tue, 10am — Sep 29, 2026 — not home', ''].join('\n');
		const exact = restoreExactVisitClocks(body, { 'Last Attempted': '2026-09-29T10:12:00' });
		assert.equal(exact.includes(own), true);
		assert.match(exact, /^> - Tue, 10:12am — Sep 29, 2026 — not home$/m);
		const test = rig({ 'RV/Ada.md': `${rvNote()}> >- Tue, 10am — Sep 29, 2026 — not home\n${own}\n` });
		await test.call('coverInstantMiss', test.file('RV/Ada.md'), 'Convention');
		assertInOrder(test.disk.get('RV/Ada.md') ?? '', ['> >- Tue, 10am — Sep 29, 2026 — not home — covered Convention', own]);
	});

	it('writes a plugin-only Log exactly as before', () => {
		const parts = { sentences: ['- Try: **Tue morning (1/1)**'], table: '| | Mor | Aft | Eve |\n| --- | --- | --- | --- |\n| Tue | 1/1 | 0/0 | 0/0 |', text: '' };
		const body = applyVisitBody(rvNote(), 'miss', new Date(2026, 8, 29, 10, 12));
		const next = upsertAttemptDigest(body, parts) ?? '';
		assert.equal(next.slice(next.indexOf('> [!example]')), [
			'> [!example] Return Suggestions', '> - Try: **Tue morning (1/1)**', '>', '> > [!note]- Log', '> >',
			'> >| | Mor | Aft | Eve |', '> >| --- | --- | --- | --- |', '> >| Tue | 1/1 | 0/0 | 0/0 |', '> >',
			'> >- Tue, 10:05am — Sep 1, 2026 — success', '> >- Tue, 10:12am — Sep 29, 2026 — not home', '',
		].join('\n'));
		assert.equal(readAttemptLog(next).entries.length, 2);
	});
});
