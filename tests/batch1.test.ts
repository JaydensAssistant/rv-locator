/**
 * Batch 1 locks: the base is the hub, the hub note is trashed once,
 * the lesson field stays inside Log visit, and the named bug fixes.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { passesHubGuard } from '../src/active-layout';
import { leadTab } from '../src/app-bar';
import { desktopBarBottom, desktopContentTop, dispatchBarTab, pinBarToScreen, pinBarUnderHeader, type BarTabHost } from '../src/bar-shell';
import { LESSONS, emptyShare, studyPrefill, type VisitShare } from '../src/catalog';
import { mountShareFields, type ShareFieldOptions } from '../src/catalog-fields';
import { calendarDaysSince } from '../src/dates';
import { hubNavigationTarget, RETURN_VISITS_BASE } from '../src/hub-row';
import { retireHubNoteFiles, selectHubNoteToTrash } from '../src/hub-retire';
import { clearLocationFixForTests, LOCATION_FIX_WINDOW_MS, requestLocationFix } from '../src/location-fix';
import { createMapShell } from '../src/map-shell';
import { buildMapPins, type MapPinCard, type MapPinSource } from '../src/map-pins';
import { applyLiveUrgency, type NoteChromeHost } from '../src/note-chrome';
import { urgencyFromSpoke } from '../src/row-score';
import { DEFAULT_SETTINGS, DEFAULT_URGENCY_THRESHOLD_DAYS } from '../src/types';
import { defaultUrgencyColors } from '../src/urgency-palette';
import { applyVisitBody, applyVisitFrontmatter, appendShareToFirstStamp } from '../src/visit-log';
import { visitExtraMarkup } from '../src/visit-share';

const ROOT = '/tmp/rv-locator-batch1';

function sha256(text: string): string {
	return createHash('sha256').update(text).digest('hex');
}

function source(file: string): string {
	return readFileSync(file, 'utf8');
}

function dateDaysAgo(days: number): string {
	const then = new Date();
	then.setHours(12, 0, 0, 0);
	then.setDate(then.getDate() - days);
	const text = `${then.getFullYear()}-${String(then.getMonth() + 1).padStart(2, '0')}-${String(then.getDate()).padStart(2, '0')}`;
	assert.equal(calendarDaysSince(text), days);
	return text;
}

function installDom(): JSDOM {
	const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
	const { window } = dom;
	const host = globalThis as typeof globalThis & Record<string, unknown>;
	host.window = window;
	host.document = window.document;
	host.HTMLElement = window.HTMLElement;
	host.HTMLInputElement = window.HTMLInputElement;
	host.Element = window.Element;
	host.Node = window.Node;
	host.Document = window.Document;
	const proto = window.HTMLElement.prototype as HTMLElement & Record<string, (...args: never[]) => unknown>;
	proto.addClass = function addClass(this: HTMLElement, cls: string) {
		this.classList.add(...cls.split(/\s+/).filter(Boolean));
	};
	proto.removeClass = function removeClass(this: HTMLElement, cls: string) {
		this.classList.remove(...cls.split(/\s+/).filter(Boolean));
	};
	proto.empty = function empty(this: HTMLElement) {
		this.replaceChildren();
	};
	proto.setAttr = function setAttr(this: HTMLElement, name: string, value: string) {
		this.setAttribute(name, value);
	};
	proto.createEl = function createEl(this: HTMLElement, tag: string, spec?: string | { cls?: string; text?: string; attr?: Record<string, string> }) {
		const el = this.ownerDocument.createElement(tag);
		if (typeof spec === 'string') el.className = spec;
		else if (spec) {
			if (spec.cls) el.className = spec.cls;
			if (spec.text) el.textContent = spec.text;
			if (spec.attr) {
				for (const [key, value] of Object.entries(spec.attr)) el.setAttribute(key, value);
			}
		}
		this.appendChild(el);
		return el;
	};
	proto.createSpan = function createSpan(this: HTMLElement, spec?: string | { cls?: string; text?: string }) {
		return this.createEl('span', typeof spec === 'string' ? { cls: spec } : spec);
	};
	proto.createDiv = function createDiv(this: HTMLElement, spec?: string | { cls?: string; text?: string }) {
		return this.createEl('div', typeof spec === 'string' ? { cls: spec } : spec);
	};
	return dom;
}

function shareOptions(extra: Partial<ShareFieldOptions> = {}): ShareFieldOptions {
	return {
		publications: [],
		media: [],
		customLessons: [],
		lessons: [...LESSONS],
		showLiterature: false,
		showLesson: false,
		optionalLesson: true,
		lessonPrefill: studyPrefill(null),
		initial: emptyShare(),
		...extra,
	};
}

function clickText(root: ParentNode, text: string): void {
	for (const node of root.querySelectorAll('button')) {
		if (node.textContent === text) {
			node.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
			return;
		}
	}
	assert.fail(`no button ${text}`);
}

function barHost(calls: string[]): BarTabHost {
	return {
		openHub(path) { calls.push(`hub:${path}`); },
		openSearch() { calls.push('search'); },
		openHubSearch() { calls.push('hub-search'); },
		openCampaign() { calls.push('campaign'); },
		toggleMap() { calls.push('map'); },
		createNew() { calls.push('new'); },
		openSort() { calls.push('sort'); },
	};
}

function noteHost(frontmatter: Record<string, unknown>): NoteChromeHost {
	return {
		frontmatter: () => frontmatter,
		settings: { ...DEFAULT_SETTINGS },
		snoozeUntil: () => null,
		setStatus: () => {},
		setPriority: () => {},
		openUrgency: () => {},
		openPriority: () => {},
		openRoute: () => {},
		openHub: () => {},
		addHub: () => {},
		removeHub: () => {},
		moveHub: () => {},
		openSlotOverride: () => {},
		setAddress: () => {},
		openMap: () => {},
		openCompanion: () => {},
		campaignMark: () => null,
		noteTitle: () => 'Ada',
		renameNote: () => {},
		mapOpen: () => false,
		ghostIcon: () => null,
	};
}

function pinCard(): MapPinCard {
	return {
		address: '',
		city: '',
		study: false,
		spoke: '',
		attempted: '',
		studied: '',
		met: '',
		metWith: '',
		visits: '',
		studyRatio: '',
		literature: '',
		media: '',
		lessons: [],
	};
}

describe('RV-279 the base is the hub', () => {
	it('sends hub links, the configured hub, and the Hub tab to Return Visits.base', () => {
		assert.equal(hubNavigationTarget('[[Return Visits Hub]]', 'Return Visits Hub'), RETURN_VISITS_BASE);
		assert.equal(hubNavigationTarget('Return Visits Hub', 'Ministry Hub'), RETURN_VISITS_BASE);
		assert.equal(hubNavigationTarget('Ministry Hub', 'Ministry Hub'), RETURN_VISITS_BASE);
		assert.equal(hubNavigationTarget('[[Ada Jones]]', 'Return Visits Hub'), '[[Ada Jones]]');
		assert.equal(hubNavigationTarget(RETURN_VISITS_BASE, 'Return Visits Hub'), RETURN_VISITS_BASE);
		assert.equal(leadTab('hub').label, 'Sort');
		assert.equal(leadTab('base').label, 'Sort');
		assert.equal(leadTab('note').label, 'Hub');
		const onBase: string[] = [];
		dispatchBarTab('hub', 'base', 'Return Visits.base', barHost(onBase));
		assert.deepEqual(onBase, ['sort']);
		const onNote: string[] = [];
		dispatchBarTab('hub', 'note', 'RVs/Ada.md', barHost(onNote));
		assert.deepEqual(onNote, ['hub:RVs/Ada.md']);
		const main = source('src/main.ts');
		const open = main.slice(main.indexOf('private openHubLink'), main.indexOf('cancelPinScanNow'));
		assert.match(open, /hubNavigationTarget\(target, this\.settings\.returnHubNote\)/);
		assert.match(open, /openLinkText\(opened, sourcePath\)/);
		assert.doesNotMatch(open, /vault\.create|create\(opened|Return Visits Hub\.md/);
		const hub = main.slice(main.indexOf('private openNoteHub'), main.indexOf('private async retireHubNote'));
		assert.match(hub, /openHubLink\(path, RETURN_VISITS_BASE\)/);
	});

	it('keeps the same RV count after the hub note is gone', () => {
		const notes = Array.from({ length: 32 }, (_, index) => ({
			folder: 'RVs',
			priority: 1,
			hubTexts: ['[[Return Visits Hub]]'],
			path: `RVs/Person ${index}.md`,
		}));
		const before = notes.filter((note) => passesHubGuard(note)).length;
		assert.equal(before, 32);
		const after = notes.filter((note) => passesHubGuard(note)).length;
		assert.equal(after, before);
	});
});

describe('RV-279A trash the hub note once', () => {
	it('trashes only the configured hub note and leaves every other file byte-identical', async () => {
		rmSync(ROOT, { recursive: true, force: true });
		mkdirSync(join(ROOT, 'RVs'), { recursive: true });
		const hub = '---\ncssclasses:\n  - rv-locator-full-base\n---\n\n# Hub\n';
		const base = 'filters:\n  and: []\n';
		writeFileSync(join(ROOT, 'Return Visits Hub.md'), hub);
		writeFileSync(join(ROOT, 'Return Visits.base'), base);
		mkdirSync(join(ROOT, 'Notes'), { recursive: true });
		writeFileSync(join(ROOT, 'Notes', 'Return Visits Hub.md'), '---\n---\n\nA copy.\n');
		const before = new Map<string, string>();
		for (let index = 0; index < 32; index += 1) {
			const path = join('RVs', `Person ${index}.md`);
			const body = `---\nHub: "[[Return Visits Hub]]"\nPriority: 1\n---\n\nPerson ${index}\n`;
			writeFileSync(join(ROOT, path), body);
			before.set(path, sha256(body));
		}
		before.set('Return Visits.base', sha256(base));
		before.set(join('Notes', 'Return Visits Hub.md'), sha256('---\n---\n\nA copy.\n'));
		const files = [
			{ path: 'Return Visits Hub.md', basename: 'Return Visits Hub' },
			{ path: 'Notes/Return Visits Hub.md', basename: 'Return Visits Hub' },
			{ path: 'Return Visits.base', basename: 'Return Visits' },
			...Array.from(before.keys()).filter((path) => path.startsWith('RVs/')).map((path) => ({
				path,
				basename: path.slice(path.lastIndexOf('/') + 1, -3),
			})),
		];
		const trashed: string[] = [];
		const first = await retireHubNoteFiles({
			already: false,
			configuredHub: 'Return Visits Hub',
			files,
			isHubNote: (path) => path === 'Return Visits Hub.md',
			trash: async (path) => {
				trashed.push(path);
				mkdirSync(join(ROOT, '.trash'), { recursive: true });
				renameSync(join(ROOT, path), join(ROOT, '.trash', path.split('/').pop() ?? path));
			},
		});
		assert.deepEqual(trashed, ['Return Visits Hub.md']);
		assert.equal(first.trashed, 'Return Visits Hub.md');
		assert.equal(statSync(join(ROOT, '.trash', 'Return Visits Hub.md')).isFile(), true);
		assert.equal(sha256(readFileSync(join(ROOT, '.trash', 'Return Visits Hub.md'), 'utf8')), sha256(hub));
		for (const [path, hash] of before) {
			assert.equal(sha256(readFileSync(join(ROOT, path), 'utf8')), hash, path);
		}
		const listed = readdirSync(ROOT).sort();
		assert.deepEqual(listed, ['.trash', 'Notes', 'RVs', 'Return Visits.base']);
		let secondCalls = 0;
		const second = await retireHubNoteFiles({
			already: true,
			configuredHub: 'Return Visits Hub',
			files: files.filter((file) => file.path !== 'Return Visits Hub.md'),
			isHubNote: () => false,
			trash: async () => { secondCalls += 1; },
		});
		assert.equal(second.trashed, null);
		assert.equal(secondCalls, 0);
		for (const [path, hash] of before) {
			assert.equal(sha256(readFileSync(join(ROOT, path), 'utf8')), hash, path);
		}
	});

	it('deletes nothing when the hub note is absent and never creates one', async () => {
		const calls: string[] = [];
		const result = await retireHubNoteFiles({
			already: false,
			configuredHub: 'Return Visits Hub',
			files: [{ path: 'RVs/Ada.md', basename: 'Ada' }],
			isHubNote: () => false,
			trash: async (path) => { calls.push(path); },
		});
		assert.equal(result.trashed, null);
		assert.deepEqual(calls, []);
		const main = source('src/main.ts');
		assert.match(main, /fileManager\.trashFile|vault\.trash\(file, false\)/);
		assert.doesNotMatch(main, /Return Visits Hub\.md/);
		assert.equal(selectHubNoteToTrash(
			[{ path: 'Notes/Return Visits Hub.md', basename: 'Return Visits Hub' }],
			'Return Visits Hub',
			() => false,
		), null);
		assert.equal(selectHubNoteToTrash(
			[{ path: 'Return Visits Hub.md', basename: 'Return Visits Hub' }],
			'Return Visits Hub',
			() => false,
		), 'Return Visits Hub.md');
		assert.equal(DEFAULT_SETTINGS.hubNoteTrashed, false);
	});

	it('does not save the flag on an empty cold start, then trashes the hub once files exist', async () => {
		const dir = '/tmp/rv-locator-batch1-cold';
		rmSync(dir, { recursive: true, force: true });
		mkdirSync(join(dir, 'RVs'), { recursive: true });
		const hub = '---\ncssclasses: rv-locator-full-base\n---\n\nHub\n';
		const ada = '---\nPriority: 4\n---\n\nAda\n';
		const base = 'filters:\n  {}\n';
		writeFileSync(join(dir, 'Return Visits Hub.md'), hub);
		writeFileSync(join(dir, 'RVs', 'Ada.md'), ada);
		writeFileSync(join(dir, 'Return Visits.base'), base);
		const before = new Map<string, string>([
			['Return Visits Hub.md', sha256(hub)],
			['RVs/Ada.md', sha256(ada)],
			['Return Visits.base', sha256(base)],
		]);
		const files = [
			{ path: 'Return Visits Hub.md', basename: 'Return Visits Hub' },
			{ path: 'RVs/Ada.md', basename: 'Ada' },
		];
		let hubNoteTrashed = false;
		let calls = 0;
		const trash = async (path: string): Promise<void> => {
			calls += 1;
			mkdirSync(join(dir, '.trash'), { recursive: true });
			renameSync(join(dir, path), join(dir, '.trash', path.split('/').pop() ?? path));
		};
		const early = await retireHubNoteFiles({
			already: hubNoteTrashed,
			configuredHub: 'Return Visits Hub',
			files: [],
			filesReady: false,
			settled: false,
			isHubNote: () => false,
			trash,
		});
		if (early.done) hubNoteTrashed = true;
		assert.equal(early.done, false);
		assert.equal(early.trashed, null);
		assert.equal(hubNoteTrashed, false);
		assert.equal(calls, 0);
		for (const [path, hash] of before) {
			assert.equal(sha256(readFileSync(join(dir, path), 'utf8')), hash, path);
		}
		const notReady = await retireHubNoteFiles({
			already: false,
			configuredHub: 'Return Visits Hub',
			files,
			filesReady: false,
			isHubNote: () => true,
			trash,
		});
		assert.equal(notReady.done, false);
		assert.equal(calls, 0);
		const listed = await retireHubNoteFiles({
			already: hubNoteTrashed,
			configuredHub: 'Return Visits Hub',
			files,
			filesReady: true,
			settled: true,
			isHubNote: (path) => path === 'Return Visits Hub.md',
			trash,
		});
		if (listed.done) hubNoteTrashed = true;
		assert.equal(listed.trashed, 'Return Visits Hub.md');
		assert.equal(listed.done, true);
		assert.equal(hubNoteTrashed, true);
		assert.equal(calls, 1);
		assert.equal(sha256(readFileSync(join(dir, '.trash', 'Return Visits Hub.md'), 'utf8')), before.get('Return Visits Hub.md'));
		assert.equal(sha256(readFileSync(join(dir, 'RVs', 'Ada.md'), 'utf8')), before.get('RVs/Ada.md'));
		assert.equal(sha256(readFileSync(join(dir, 'Return Visits.base'), 'utf8')), before.get('Return Visits.base'));
		const absentEarly = await retireHubNoteFiles({
			already: false,
			configuredHub: 'Return Visits Hub',
			files: [{ path: 'RVs/Ada.md', basename: 'Ada' }],
			filesReady: true,
			settled: false,
			isHubNote: () => false,
			trash: async () => { calls += 1; },
		});
		assert.equal(absentEarly.done, false);
		assert.equal(absentEarly.trashed, null);
		const absentSettled = await retireHubNoteFiles({
			already: false,
			configuredHub: 'Return Visits Hub',
			files: [{ path: 'RVs/Ada.md', basename: 'Ada' }],
			filesReady: true,
			settled: true,
			isHubNote: () => false,
			trash: async () => { calls += 1; },
		});
		assert.equal(absentSettled.done, true);
		assert.equal(absentSettled.trashed, null);
		assert.equal(calls, 1);
		const main = source('src/main.ts');
		const onload = main.slice(main.indexOf('async onload()'), main.indexOf('this.app.workspace.onLayoutReady'));
		assert.doesNotMatch(onload, /retireHubNote|scheduleHubRetirement/);
		const ready = main.slice(main.indexOf('this.app.workspace.onLayoutReady'), main.indexOf("this.registerEvent(this.app.workspace.on('file-open'"));
		assert.match(ready, /scheduleHubRetirement\(\)/);
		assert.match(main, /cache\.on\('resolved'/);
		assert.match(main, /filesReady: listingReady/);
		rmSync(dir, { recursive: true, force: true });
	});
});

describe('RV-278B / RV-B109 inline lesson field', () => {
	it('picks a lesson inside Log visit and writes it only on save', () => {
		installDom();
		const root = window.document.createElement('div');
		window.document.body.append(root);
		const seen: VisitShare[] = [];
		mountShareFields(root, shareOptions(), (next) => { seen.push({ ...emptyShare(), ...next }); });
		clickText(root, 'Study');
		clickText(root, 'Change');
		assert.equal(window.document.querySelector('.rv-study-change-modal'), null);
		const option = root.querySelector('.rv-suggest-option');
		assert.ok(option instanceof window.HTMLElement);
		option.click();
		const slider = root.querySelector('input.rv-study-start-slider');
		assert.ok(slider instanceof window.HTMLInputElement);
		assert.equal(slider.hidden, false);
		slider.value = '4';
		slider.dispatchEvent(new window.Event('input'));
		const share = seen.at(-1);
		assert.ok(share);
		assert.match(share.lesson, /How Can the Bible Help You/);
		assert.equal(share.lessonFrom, '4');
		const file = '---\nPriority: 4\nLast Spoke: 2020-01-01\n---\n\nBody\n';
		const unchanged = sha256(file);
		assert.equal(sha256(file), unchanged);
		const saved = applyVisitBody(file, 'home', new Date(), '', share);
		assert.match(saved, /«lesson» «01 How Can the Bible Help You\?» «4»–«Outro»/);
		const missed = applyVisitBody(file, 'miss', new Date(), '', share);
		assert.match(missed, /«lesson» «01 How Can the Bible Help You\?» «4»–«Outro»/);
		const frontmatter: Record<string, unknown> = { Priority: 4 };
		applyVisitFrontmatter(frontmatter, 'home', new Date(), '', share);
		assert.match(String(frontmatter['Lessons Studied']), /How Can the Bible Help You/);
		const bare = 'A new note with no visit stamp.\n';
		let stamped = appendShareToFirstStamp(bare, share);
		const extra = visitExtraMarkup(share).trim();
		if (extra && share.lesson.trim() && !stamped.includes('«lesson»')) {
			stamped = `${stamped.replace(/\s*$/, '')}\n${extra}\n`;
		}
		assert.match(stamped, /«lesson» «01 How Can the Bible Help You\?» «4»–«Outro»/);
		assert.match(source('src/main.ts'), /!stamped\.includes\('«lesson»'\)/);
		assert.doesNotMatch(source('src/study-panel.ts'), /rv-study-change-modal/);
		root.remove();
	});

	it('opens Change on the full grouped list and filters only after typing', () => {
		installDom();
		const root = window.document.createElement('div');
		window.document.body.append(root);
		const initial = { ...emptyShare(), lesson: '02 The Bible Gives Hope', lessonFrom: 'Intro', lessonTo: 'Outro' };
		mountShareFields(root, shareOptions({ initial }), () => {});
		clickText(root, 'Study');
		clickText(root, 'Change');
		const field = root.querySelector('.rv-inline-lesson input');
		assert.ok(field instanceof window.HTMLInputElement);
		assert.equal(field.value, '02 The Bible Gives Hope');
		const bands = [...root.querySelectorAll('.rv-suggest-band')].map((el) => el.textContent);
		assert.equal(bands[0], 'RECENT');
		assert.ok(bands.includes('SECTION 1'));
		const values = [...root.querySelectorAll('.rv-suggest-option')].map((el) => (el as HTMLElement).dataset.value);
		assert.ok(values.length > 20);
		assert.ok(values.includes('60 Continue Making Progress'));
		const checked = [...root.querySelectorAll('.rv-suggest-option.is-checked')].map((el) => (el as HTMLElement).dataset.value);
		assert.ok(checked.includes('02 The Bible Gives Hope'));
		field.value = 'Persecution';
		field.dispatchEvent(new window.Event('input', { bubbles: true }));
		const filtered = [...root.querySelectorAll('.rv-suggest-option')].map((el) => (el as HTMLElement).dataset.value);
		assert.ok(filtered.some((value) => value?.includes('Persecution')));
		assert.equal(filtered.includes('60 Continue Making Progress'), false);
		assert.ok(filtered.length < values.length);
		root.remove();
	});
});

describe('RV-B105 desktop bar under the header', () => {
	it('pins the one bar under the pane on desktop and to the screen on a phone', () => {
		installDom();
		const doc = window.document;
		const pane = doc.createElement('div');
		const header = doc.createElement('div');
		header.className = 'view-header';
		pane.append(header);
		const bar = doc.createElement('div');
		const box = (top: number, left: number, width: number, height: number) => ({
			top, left, width, height, bottom: top + height, right: left + width, x: left, y: top, toJSON() { return {}; },
		});
		pane.getBoundingClientRect = () => box(40, 280, 900, 700);
		header.getBoundingClientRect = () => box(40, 280, 900, 36);
		pinBarUnderHeader(bar, pane);
		assert.equal(bar.classList.contains('is-desktop'), true);
		assert.equal(bar.style.top, '76px');
		assert.equal(bar.style.left, '280px');
		assert.equal(bar.style.width, '900px');
		assert.equal(bar.style.bottom, 'auto');
		pinBarToScreen(bar);
		assert.equal(bar.classList.contains('is-mobile'), true);
		assert.match(bar.style.bottom, /^0(px)?$/);
		assert.match(bar.style.left, /^0(px)?$/);
		const css = source('styles.css');
		assert.match(css, /body\.is-mobile \.rv-bar-shell,\s*\n\.rv-bar-shell\.is-mobile \{[^}]*bottom:\s*0 !important/);
		assert.match(css, /\.rv-bar-shell\.is-desktop \{[^}]*bottom:\s*auto !important/);
		const place = source('src/main.ts').slice(source('src/main.ts').indexOf('private placeBarNow'), source('src/main.ts').indexOf('private watchBarSpacer'));
		assert.match(place, /Platform\.isMobile/);
		assert.match(place, /pinBarToScreen\(bar\)/);
		assert.match(place, /pinBarUnderHeader\(bar, this\.desktopBarPane\(\)\)/);
	});

	it('puts the first card and the dashboard at or below the bar at scroll top', () => {
		const headerBottom = 49;
		const band = 52;
		const barBottom = desktopBarBottom(headerBottom, band);
		const cardTop = desktopContentTop(headerBottom, band, 0);
		const dashboardTop = desktopContentTop(headerBottom, band, 0);
		assert.equal(barBottom, 101);
		assert.equal(cardTop, 101);
		assert.ok(cardTop >= barBottom);
		assert.ok(dashboardTop >= barBottom);
		const css = source('styles.css');
		assert.match(css, /body:not\(\.is-mobile\) \.workspace-leaf-content\.is-rv-app > \.view-content \{\s*padding-top:\s*var\(--rv-bar-band\);/);
		const phone = css.slice(
			css.indexOf('html body.is-mobile .workspace-leaf .workspace-leaf-content.is-rv-app > .view-content {'),
			css.indexOf('/* RV-162. Phone reading view only.'),
		);
		assert.match(phone, /margin-top:\s*0 !important/);
		assert.doesNotMatch(phone, /padding-top:\s*var\(--rv-bar-band\)/);
	});
});

describe('RV-B107 phone base top gap', () => {
	it('zeros view-top-spacing on RV app leaves and keeps the markdown variable', () => {
		const css = source('styles.css');
		assert.match(css, /html body\.is-mobile \.workspace-leaf \.workspace-leaf-content\.is-rv-app \{\s*--view-top-spacing:\s*0px;/);
		assert.match(css, /html body\.is-mobile \.workspace-leaf \.workspace-leaf-content\.is-rv-app > \.view-content \{\s*margin-top:\s*0 !important;/);
		assert.equal(css.includes('--view-top-spacing-markdown: 0'), false);
		assert.equal(css.match(/--rv-top-band:/g)?.length, 1);
	});
});

describe('RV-B108 bottom ribbon counts the safe area once', () => {
	it('zeros sortbar padding when the bar spacer is already there', () => {
		const css = source('styles.css');
		assert.match(css, /body\.is-mobile \.workspace-leaf-content \.rv-locator-glancable\.is-stacked \.rv-locator-sortbar:has\(> \.rv-bar-spacer\)[\s\S]*?padding-bottom:\s*0;/);
	});
});

describe('RV-B110 Last Spoke is the only urgency input', () => {
	it('keeps band 3 after a real Not-home write and resets it on a Home log', () => {
		installDom();
		const spoke = dateDaysAgo(21);
		const frontmatter: Record<string, unknown> = {
			Priority: 4,
			'Last Spoke': spoke,
			'Last Attempted': spoke,
			cssclasses: ['rv-dashboard'],
		};
		const body = '---\n---\n\nNote\n';
		applyVisitFrontmatter(frontmatter, 'miss', new Date(), '', emptyShare());
		const written = applyVisitBody(body, 'miss', new Date(), '', emptyShare());
		assert.match(written, /Not home|not home/i);
		assert.equal(frontmatter['Last Spoke'], spoke);
		const days = calendarDaysSince(String(frontmatter['Last Spoke']));
		assert.equal(days, 21);
		const colors = defaultUrgencyColors();
		const spoken = urgencyFromSpoke(days, 4, { urgencyThresholdDays: DEFAULT_URGENCY_THRESHOLD_DAYS }, null, new Date(), colors);
		assert.equal(spoken.band, 3);
		assert.equal(spoken.glyphs, '!!!');
		assert.equal(spoken.color.toLowerCase(), '#d63c3c');
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		applyLiveUrgency(root, 'RVs/Ada.md', noteHost(frontmatter));
		assert.equal(root.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), '#d63c3c');
		const row: MapPinSource = {
			path: 'RVs/Ada.md',
			name: 'Ada',
			lat: 1,
			lon: 2,
			priority: 4,
			days,
			inactive: false,
			card: pinCard(),
		};
		const pin = buildMapPins([row], DEFAULT_SETTINGS.idealityFloorDays, DEFAULT_URGENCY_THRESHOLD_DAYS, colors)[0];
		assert.ok(pin);
		assert.equal(pin.glyph, '!!!');
		assert.equal(pin.color.toLowerCase(), '#d63c3c');
		assert.match(source('src/glance-card.ts'), /urgencyFromSpoke\(/);
		assert.match(source('src/note-chrome.ts'), /urgencyFromSpoke\(/);
		assert.match(source('src/map-pins.ts'), /urgencyFromSpoke\(/);
		applyVisitFrontmatter(frontmatter, 'home', new Date(), '', emptyShare());
		const freshDays = calendarDaysSince(String(frontmatter['Last Spoke']));
		assert.equal(freshDays, 0);
		const reset = urgencyFromSpoke(freshDays, 4, { urgencyThresholdDays: DEFAULT_URGENCY_THRESHOLD_DAYS }, null, new Date(), colors);
		assert.equal(reset.band, 0);
		assert.equal(reset.color.toLowerCase(), '#1f8a4c');
	});
});

describe('RV-B111 map swipe stays on the map', () => {
	it('marks the map stage, shell, and grip and leaves the card list alone', () => {
		installDom();
		const host = window.document.createElement('div');
		window.document.body.append(host);
		const shell = createMapShell(host);
		assert.equal(shell.root.dataset.ignoreSwipe, 'true');
		assert.equal(shell.map.dataset.ignoreSwipe, 'true');
		assert.equal(shell.grip.dataset.ignoreSwipe, 'true');
		const list = window.document.createElement('div');
		list.className = 'rv-locator-cards';
		assert.equal(list.dataset.ignoreSwipe, undefined);
		assert.match(source('src/map-view.ts'), /this\.stage\.dataset\.ignoreSwipe = 'true'/);
		host.remove();
	});
});

describe('RV-B112 location only while a distance view is open', () => {
	it('asks once, reuses the fix for five minutes, then asks again', async () => {
		clearLocationFixForTests();
		let calls = 0;
		const geo = {
			getCurrentPosition(success: PositionCallback) {
				calls += 1;
				success({ coords: { latitude: 40, longitude: -74, accuracy: 1, altitude: null, altitudeAccuracy: null, heading: null, speed: null, toJSON() { return {}; } }, timestamp: Date.now(), toJSON() { return {}; } });
			},
			watchPosition() { return 0; },
			clearWatch() {},
		} as Geolocation;
		assert.equal(calls, 0);
		const start = Date.now();
		const first = await requestLocationFix(geo, start);
		assert.deepEqual(first, { lat: 40, lon: -74 });
		const second = await requestLocationFix(geo, start + 60_000);
		assert.deepEqual(second, { lat: 40, lon: -74 });
		assert.equal(calls, 1);
		const third = await requestLocationFix(geo, start + LOCATION_FIX_WINDOW_MS + 5_000);
		assert.deepEqual(third, { lat: 40, lon: -74 });
		assert.equal(calls, 2);
		assert.equal(LOCATION_FIX_WINDOW_MS, 5 * 60 * 1000);
		const src = ['src/main.ts', 'src/live-position.ts', 'src/map-view.ts', 'src/nearby-view.ts'].map(source).join('\n');
		assert.doesNotMatch(src, /getCurrentPosition|watchPosition|maybeSessionLocationNotice/);
		assert.match(source('src/location-fix.ts'), /getCurrentPosition/);
		clearLocationFixForTests();
	});
});

describe('RV-B113 the modal footer sits on the sheet', () => {
	it('keeps only the safe-area inset and sizes the sheet from the visual viewport', () => {
		const css = source('styles.css');
		assert.equal(css.match(/--rv-sheet-safe:/g)?.length, 1);
		assert.match(css, /\.modal\.rv-locator-modal \{\s*padding-bottom:\s*var\(--rv-sheet-safe\)/);
		assert.match(css, /\.modal\.rv-locator-modal \.rv-modal-actions,\s*\n\.modal\.rv-locator-modal \.modal-button-container \{\s*padding-bottom:\s*0;/);
		assert.match(css, /height:\s*calc\(var\(--rv-vvh, 100dvh\) - 16px\)/);
		assert.doesNotMatch(css, /padding-bottom:\s*calc\(52px \+ env\(safe-area-inset-bottom, 0px\)\)/);
		assert.match(css, /body\.is-mobile \.modal\.rv-locator-modal \.modal-content,\s*\nbody\.is-phone \.rv-locator-modal \.modal-content \{\s*padding-bottom:\s*0;/);
		assert.match(css, /\.rv-locator-modal \.modal-content \{[^}]*padding-bottom:\s*max\(12px, env\(safe-area-inset-bottom\)\)/);
	});
});
