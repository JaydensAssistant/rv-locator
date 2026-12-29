/** RV-78A. A New RV note, its buttons, and setup without Templater or Meta Bind. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { readAttemptLog } from '../src/schedule';
import { renderNativeVisitButtons } from '../src/native-buttons';
import { nativeRvNote, nativeRvTitle, RETURN_VISITS_BASE_BODY, VISIT_BUTTON_COMMANDS, type NativeRvDraft } from '../src/native-note';
import { requiredSetupGaps, setupChecklist, type SetupSnapshot } from '../src/setup-check';

const NOW = new Date(2026, 9, 1, 16, 32, 5);

type Rendered = Record<string, string | number>;

/** Runs the shipped Templater script and fills the shipped template, the way Templater does. */
async function templaterNote(draft: NativeRvDraft): Promise<{ text: string; title: string }> {
	const source = readFileSync('extras/templater-metabind/newRv.js', 'utf8');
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
	const text = readFileSync('extras/templater-metabind/New RV.md', 'utf8')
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
	it('writes the same note the Templater template writes, except what the first two buttons run', async () => {
		for (const draft of DRAFTS) {
			const templated = await templaterNote(draft);
			const title = nativeRvTitle(draft, NOW, true);
			assert.equal(title, templated.title);
			const expected = templated.text
				.replace('  - type: runTemplaterFile\n    templateFile: Templates/RV Log Home.md', '  - type: command\n    command: rv-locator:log-home')
				.replace('  - type: runTemplaterFile\n    templateFile: Templates/RV Log Miss.md', '  - type: command\n    command: rv-locator:log-not-home');
			assert.equal(nativeRvNote(draft, title, NOW), expected);
		}
	});

	it('leaves a log the visit reader understands', () => {
		const [draft] = DRAFTS;
		assert.ok(draft);
		const log = readAttemptLog(nativeRvNote(draft, 'Ada on Test Oak Ln', NOW));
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
		const buttons = [...root.querySelectorAll<HTMLElement>('.mb-button.rv-visit-btn > button.mb-button-inner')];
		assert.deepEqual(buttons.map((el) => el.getAttribute('aria-label')), ['Home', 'Not home', 'Log past visit', 'Add a housemate', 'Archive']);
		for (const button of buttons) button.click();
		assert.deepEqual(ran, ids);
		renderNativeVisitButtons(root, () => {});
		assert.equal(root.querySelectorAll('.rv-visit-btn').length, 5);
	});

	it('leaves someone else\'s Meta Bind button and other code alone', () => {
		const html = `${block('my-own-button')}<p><code>BUTTON[my-own-button]</code> <code>BUTTON[rv-log-home, mine]</code> <code>npm test</code></p>`;
		const root = page(html);
		const before = root.innerHTML;
		renderNativeVisitButtons(root, () => {});
		assert.equal(root.innerHTML, before);
	});
});

describe('RV-78A setup without the other plugins', () => {
	const alone: SetupSnapshot = {
		templaterEnabled: false,
		metaBindEnabled: false,
		templatesFolder: '',
		scriptsFolder: '',
		resolvedTemplatesFolder: 'Templates',
		resolvedScriptsFolder: 'Scripts',
		files: [{ path: 'Templates/99 New RV.md', exists: false }],
		defaultNewRvPriority: 4,
		homeCounties: [],
		geoapifyConfigured: true,
		newRvTemplateFile: '99 New RV.md',
		homeLogTemplateFile: '99 RV Log Home.md',
		missLogTemplateFile: '99 RV Log Miss.md',
	};

	it('has no gap in a vault with RV Locator alone, and lists no template or script', () => {
		assert.deepEqual(requiredSetupGaps(alone, 'key'), []);
		assert.deepEqual(requiredSetupGaps(alone, ''), ['geoapify']);
		assert.equal(setupChecklist(alone).some((check) => /folder|extras/.test(check.id)), false);
	});

	it('still checks the template files in a vault that runs Templater', () => {
		assert.deepEqual(requiredSetupGaps({ ...alone, templaterEnabled: true }, 'key'), ['templates-folder', 'scripts-folder', 'extras']);
	});
});
