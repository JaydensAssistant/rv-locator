/** RV-78A. A New RV note, its buttons, and setup without Templater or Meta Bind. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { readAttemptLog } from '../src/schedule';
import { renderNativeVisitButtons } from '../src/native-buttons';
import { nativeRvNote, nativeRvTitle, RETURN_VISITS_BASE_BODY, VISIT_BUTTON_COMMANDS, type NativeRvDraft } from '../src/native-note';

const NOW = new Date(2026, 9, 1, 16, 32, 5);

type Rendered = Record<string, string | number>;

/** Runs the shipped Templater script and fills the shipped template, the way Templater does. */
async function templaterNote(draft: NativeRvDraft): Promise<{ text: string; title: string }> {
	const source = readFileSync('tests/fixtures/old-note/newRv.js', 'utf8');
	const load = new Function('module', 'exports', 'app', 'Notice', `${source}\nreturn module.exports;`) as (
		...args: unknown[]
	) => (tp: unknown) => Promise<Rendered>;
	const module = { exports: {} };
	const plugin = { settings: { appendMetDateToFilename: true }, takeNewRvDraft: () => draft };
	const app = { plugins: { plugins: { 'rv-locator': plugin } }, vault: { getMarkdownFiles: () => [] }, workspace: { getActiveFile: () => null } };
	const run = load(module, module.exports, app, class { });
	const rv = await run({
		file: { creation_date: () => '2026-10-01T16:32:05', rename: async () => {}, path: 'Untitled.md' },
		hooks: { on_all_templates_executed: () => {} },
	});
	// The age is counted from the real clock in the script, so pin it to the same day.
	rv.ago = 'Today';
	const text = readFileSync('tests/fixtures/old-note/New RV.md', 'utf8')
		.replace(/^<%\*[\s\S]*?-%>\n/, '')
		.replace(/<% rv\.(\w+) %>/g, (_all, key: string) => String(rv[key]));
	return { text, title: String(rv.title) };
}

const DRAFTS: NativeRvDraft[] = [
	{ gender: 'Woman', name: 'Ada', address: '10 Test Oak Ln, Testville FL', companion: 'Sam Invented', priority: 4 },
	{ gender: 'Man', name: '', address: '22 N Sample "Pine" St Apt 4', companion: '', priority: 1 },
	{ gender: 'Man', name: 'A/B: C', address: '5 Mock Way', companion: '[[People/Sam|Sam]]', priority: 5 },
];

describe('RV-78A native New RV note', () => {
	it('writes what the Templater template wrote, with its own two marks in place of the old blocks and fields', async () => {
		for (const draft of DRAFTS) {
			const templated = await templaterNote(draft);
			assert.equal(nativeRvTitle(draft, NOW), templated.title);
			const facts = templated.text.indexOf('> > [!rv]- Visit Facts\n') + '> > [!rv]- Visit Facts\n'.length;
			const expected = (templated.text.slice(0, facts)
				+ '> > RV Locator shows status, dates, and visits here from this note’s properties.\n'
				+ templated.text.slice(templated.text.indexOf('\n---\n### Recent Notes:')))
				.replace(/```meta-bind-button\n[\s\S]*?\n```\n\n/g, '')
				.replace('>**Hub:** `INPUT[inlineList:Hub]`', '>**Hub:**')
				.replace('>**Address:** `INPUT[text:Address]` [', '>**Address:** [')
				.replace(/`BUTTON\[[^\]]*\]`/, '`rv-buttons`')
				.replace('`INPUT[textArea:sVisit1Notes]`', '`rv-notes:sVisit1Notes`');
			const note = nativeRvNote(draft, NOW);
			assert.equal(note, expected);
			assert.doesNotMatch(note, /meta-bind|runTemplaterFile|templateFile|(?:VIEW|INPUT|BUTTON)\[/);
		}
	});

	it('leaves a log the visit reader understands', () => {
		const [draft] = DRAFTS;
		assert.ok(draft);
		const log = readAttemptLog(nativeRvNote(draft, NOW));
		assert.equal(log.entries.length, 1);
	});

	it('names only commands the plugin registers', () => {
		const main = readFileSync('src/main.ts', 'utf8');
		for (const command of Object.values(VISIT_BUTTON_COMMANDS)) assert.ok(main.includes(`'${command}'`), command);
	});

	it('starts the base with the plugin view and no hub note link target of its own', () => {
		assert.match(RETURN_VISITS_BASE_BODY, /type: rv-locator-nearby-glancable/);
		assert.match(RETURN_VISITS_BASE_BODY, /Hub\.contains\(link\("Return Visits Hub"\)\)/);
	});
});

function page(html: string): HTMLElement {
	const { window } = new JSDOM(`<body><div id="root">${html}</div></body>`);
	const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
	proto.empty = function empty(this: HTMLElement) { this.replaceChildren(); };
	proto.createEl = function createEl(this: HTMLElement, tag: string, spec: { cls?: string; attr?: Record<string, string> }) {
		const el = this.ownerDocument.createElement(tag);
		if (spec.cls) el.className = spec.cls;
		for (const [key, value] of Object.entries(spec.attr ?? {})) el.setAttribute(key, value);
		this.appendChild(el);
		return el;
	};
	proto.createSpan = function createSpan(this: HTMLElement, spec: { cls: string }) { return this.createEl('span', spec); };
	proto.createDiv = function createDiv(this: HTMLElement, cls: string) { return this.createEl('div', { cls }); };
	return window.document.getElementById('root') as HTMLElement;
}

const block = (id: string) => `<pre><code class="language-meta-bind-button">label: ""\nid: ${id}\nhidden: true</code></pre>`;

describe('RV-78A / RV-B115 note buttons without Meta Bind', () => {
	it('hides this plugin\'s button blocks and draws five buttons that run their own action', () => {
		const ids = Object.keys(VISIT_BUTTON_COMMANDS);
		const root = page(`${ids.map(block).join('')}<p><code>BUTTON[${ids.join(', ')}]</code></p>`);
		const ran: string[] = [];
		renderNativeVisitButtons(root, (id) => { ran.push(id); });
		assert.equal(root.querySelectorAll('pre:not(.rv-native-hidden)').length, 0);
		const buttons = [...root.querySelectorAll<HTMLElement>('.rv-visit-btns > .rv-visit-btn > button.rv-visit-btn-face')];
		assert.deepEqual(buttons.map((el) => el.getAttribute('aria-label')), ['Home', 'Not home', 'Log past visit', 'Add a housemate', 'Archive']);
		for (const button of buttons) button.click();
		assert.deepEqual(ran, ids);
		renderNativeVisitButtons(root, () => {});
		assert.equal(root.querySelectorAll('.rv-visit-btn').length, 5);
	});

	it('draws the same five from the mark in a new note', () => {
		const root = page('<p><code>rv-buttons</code> <code>rv-buttons are here</code></p>');
		const ran: string[] = [];
		renderNativeVisitButtons(root, (id) => { ran.push(id); });
		for (const button of root.querySelectorAll<HTMLElement>('button')) button.click();
		assert.deepEqual(ran, Object.keys(VISIT_BUTTON_COMMANDS));
		assert.equal(root.querySelectorAll('.rv-visit-btns').length, 1, 'text that only starts like the mark stays text');
	});

	it('leaves someone else\'s Meta Bind button and other code alone', () => {
		const html = `${block('my-own-button')}<p><code>BUTTON[my-own-button]</code> <code>BUTTON[rv-log-home, mine]</code> <code>npm test</code></p>`;
		const root = page(html);
		const before = root.innerHTML;
		renderNativeVisitButtons(root, () => {});
		assert.equal(root.innerHTML, before);
	});
});

describe('native only', () => {
	const main = readFileSync('src/main.ts', 'utf8');

	it('has no Templater route, template setting, or download left', () => {
		for (const gone of ['extras-sync', 'template-rename', 'new-rv-launch', 'rename-guard']) assert.equal(existsSync(`src/${gone}.ts`), false, gone);
		for (const file of ['main', 'settings-tab', 'types']) {
			assert.doesNotMatch(readFileSync(`src/${file}.ts`, 'utf8'), /create_new_note_from_template|TemplateFile\b|raw\.githubusercontent|user_scripts_folder/, file);
		}
	});

	it('names the old plugins in one file, and never a Scripts folder', () => {
		for (const file of readdirSync('src')) {
			const text = readFileSync(`src/${file}`, 'utf8');
			assert.doesNotMatch(text, /\bScripts\b|user_scripts/, file);
			if (file !== 'note-marks.ts') assert.doesNotMatch(text, /meta-?bind|templater/i, file);
			if (file !== 'note-marks.ts') assert.doesNotMatch(text, /(?:INPUT|BUTTON)\\?\[/, file);
		}
		assert.doesNotMatch(readFileSync('src/note-marks.ts', 'utf8'), /Templater|Meta Bind/);
		assert.equal(existsSync('extras/templater-metabind'), false);
	});

	it('draws the buttons in every note, before another plugin can read the line', () => {
		assert.match(main, /renderNativeVisitButtons\(element, [^\n]*\n\t\t\}, -100\);/);
	});

	it('never rewrites a file in a templates folder, or one with template code', () => {
		const folder = /const TEMPLATE_FOLDER = \/(.+)\/i;/.exec(main)?.[1] ?? '';
		const pattern = new RegExp(folder.replace(/\\\//g, '/'), 'i');
		for (const path of ['Templates/A.md', '+/Templates/99 New RV.md', 'a/b/templates/c/d.md']) assert.equal(pattern.test(path), true, path);
		for (const path of ['Return Visits/Ada.md', 'My Templates notes/Ada.md', 'Templates.md']) assert.equal(pattern.test(path), false, path);
		assert.match(main, /if \(data\.includes\('<%'\)\) return data;/);
	});

	it('keeps the hub note picker, now in Everyday', () => {
		const tab = readFileSync('src/settings-tab.ts', 'utf8');
		const everyday = tab.slice(tab.indexOf('private paintEveryday'), tab.indexOf('private paintLists'));
		assert.match(everyday, /this\.hubNoteSetting\(containerEl\)/);
		assert.doesNotMatch(tab, /'templates'/);
	});
});
