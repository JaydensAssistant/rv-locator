// Hiding the phone bars must cost the same on a short and a long hub (RV-B178).
//   xvfb-run -a npm run check:hide -- --obsidian <app binary> [--asar <obsidian-x.y.z.asar or .asar.gz>] [--plugin <folder>] [--json <file>]
// Run it after every Obsidian update. See qa/README.md.
//
// It opens the app's empty start window, never a vault, and fills it with Obsidian's own stylesheet,
// ours, and copies of one real card with an invented name. Then it switches
// `is-hidden-nav` on the body the way Obsidian does. The count of restyled elements decides, because
// it is the same on every computer. The page edges must also stay what Obsidian alone would draw.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const arg = (name, fallback) => {
	const at = process.argv.indexOf(`--${name}`);
	return at > 0 ? process.argv[at + 1] : fallback;
};
const repo = path.resolve(import.meta.dirname, '..');
const binary = arg('obsidian', process.env.OBSIDIAN_BIN);
if (!binary) throw new Error('Pass --obsidian <path to the Obsidian binary>');
const CARDS = [11, 38, 80];
/** A few elements more or less is noise. One card alone is over eighty. */
const SPARE_ELEMENTS = 20;
/** Time is only a second opinion, because it differs between computers. */
const MOST_OF_BEFORE = 0.5;

function fromAsar(file, names) {
	const raw = readFileSync(file);
	const data = file.endsWith('.gz') ? gunzipSync(raw) : raw;
	const header = JSON.parse(data.subarray(16, 16 + data.readUInt32LE(12)).toString());
	const base = 8 + data.readUInt32LE(4);
	return names.map((name) => {
		const entry = header.files[name];
		if (!entry) throw new Error(`${name} is not in ${file}`);
		return data.subarray(base + Number(entry.offset), base + Number(entry.offset) + entry.size).toString();
	});
}

const [appCss, appPackage] = fromAsar(arg('asar', path.join(path.dirname(binary), 'resources', 'obsidian.asar')), ['app.css', 'package.json']);
const ourCss = readFileSync(path.join(path.resolve(arg('plugin', repo)), 'styles.css'), 'utf8');
const card = readFileSync(path.join(import.meta.dirname, 'hide-cost-card.html'), 'utf8');

const leaf = (id, classes, inner) => `<div class="workspace-leaf mod-active"><div class="workspace-leaf-content" data-type="markdown"><div class="view-header"></div><div class="view-content" id="${id}"><div class="markdown-reading-view"><div class="markdown-preview-view markdown-rendered ${classes}"><div class="markdown-preview-sizer markdown-preview-section">${inner}</div></div></div></div></div></div>`;
const page = `<!doctype html><html><head><style id="app"></style><style id="ours"></style></head>
<body class="obsidian-app theme-dark is-mobile is-phone is-ios show-view-header rv-iphone rv-phone-nav rv-hub-chrome" style="--safe-area-inset-top:59px;--safe-area-inset-bottom:34px">
<div class="app-container"><div class="horizontal-main-container"><div class="workspace"><div class="workspace-split mod-vertical mod-visible mod-root" id="root"><div class="workspace-tabs mod-active mod-visible mod-top"><div class="workspace-tab-container">
${leaf('hub', 'rv-locator-full-base', '<div class="el-p"><p><span class="internal-embed bases-embed is-loaded rv-glancable-host rv-hub-fill"><div class="bases-view rv-hub-fill"><div class="rv-locator-view rv-locator-glancable is-stacked"><div class="rv-locator-stage"><div class="rv-locator-scroll"><div class="rv-locator-card-grid" id="grid"></div></div></div></div></div></span></p></div>')}
${leaf('note', '', '<p>A note.</p>')}
</div></div></div></div></div><div class="mobile-navbar"></div>
<div class="mobile-tab-switcher"><div class="mobile-tab-switcher-scroll" id="switcher"><div class="mobile-tab-preview-snapshot-frame"><div class="mod-root" id="pictureRoot">${leaf('picture', '', '<p>A note.</p>')}</div></div></div></div></div></body></html>`;

/** Runs in the browser. */
function install({ appCss: app, ourCss: ours, card: html }) {
	/** Obsidian 1.16 draws pictures of the pages in its tab switcher. 1.15 has none to compare. */
	const pictures = app.includes('mobile-tab-preview-snapshot-frame') ? ['pictureRoot', 'picture'] : [];
	const body = document.body;
	document.getElementById('app').textContent = app;
	document.getElementById('ours').textContent = ours;
	const sheet = document.getElementById('ours').sheet;
	// Every rule of the fix, and nothing else, names one of these.
	const fix = [...sheet.cssRules].filter((rule) => /--view-(top|bottom)-fade-mask:|is-hidden-nav/.test(rule.cssText)).map((rule) => rule.cssText);
	const at = [...sheet.cssRules].length;
	const setFix = (on) => {
		for (let i = sheet.cssRules.length - 1; i >= 0; i--) if (/--view-(top|bottom)-fade-mask:|is-hidden-nav/.test(sheet.cssRules[i].cssText)) sheet.deleteRule(i);
		if (on) for (const text of fix) sheet.insertRule(text, sheet.cssRules.length);
	};
	const flush = () => { void getComputedStyle(document.getElementById('root')).maskImage; void document.getElementById('grid').lastElementChild?.getBoundingClientRect(); };
	const settle = () => new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve, 0)); });
	window.check = {
		rules: { fix: fix.length, all: at },
		setFix,
		/** Cards that are not drawn cost nothing, so a check on them would always pass. */
		cards(count) {
			const grid = document.getElementById('grid');
			grid.innerHTML = html.repeat(count);
			return [...grid.children].filter((el) => el.offsetHeight > 0).length;
		},
		async warm() { body.classList.add('is-floating-nav', 'auto-full-screen', 'has-native-chrome'); body.style.setProperty('--native-header-top', '20px'); for (let i = 0; i < 4; i++) { body.classList.toggle('is-hidden-nav'); flush(); await settle(); } },
		once() { body.classList.toggle('is-hidden-nav'); flush(); },
		async times() {
			const found = [];
			for (let i = 0; i < 20; i++) {
				await settle();
				flush();
				const from = performance.now();
				body.classList.toggle('is-hidden-nav');
				flush();
				found.push(performance.now() - from);
			}
			return found.sort((a, b) => a - b)[10];
		},
		edges() {
			const seen = {};
			for (const floating of [true, false]) for (const full of [true, false]) for (const header of ['', '20px']) for (const hidden of [false, true]) {
				body.classList.toggle('is-floating-nav', floating);
				body.classList.toggle('auto-full-screen', full);
				body.classList.toggle('has-native-chrome', header !== '');
				if (header) body.style.setProperty('--native-header-top', header); else body.style.removeProperty('--native-header-top');
				body.classList.toggle('is-hidden-nav', hidden);
				for (const id of ['root', 'hub', 'note', 'switcher', ...pictures]) {
					seen[`${floating ? 'floating' : 'fixed'} bar, ${full ? '' : 'no '}full screen, ${header ? 'app header' : 'page header'}, ${hidden ? 'hidden' : 'shown'}: ${id}`] = getComputedStyle(document.getElementById(id)).maskImage;
				}
			}
			body.classList.remove('is-hidden-nav', 'has-native-chrome');
			body.style.removeProperty('--native-header-top');
			return seen;
		},
	};
	return window.check.rules;
}

const profile = mkdtempSync(path.join(tmpdir(), 'rv-hide-cost-'));
const app = spawn(binary, ['--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`], { stdio: 'ignore' });
const failures = [];
app.on('error', (error) => { console.error(`Could not start Obsidian: ${error.message}`); process.exit(2); });
try {
	const portFile = path.join(profile, 'DevToolsActivePort');
	let target;
	for (let i = 0; i < 100 && !target; i++) {
		await new Promise((resolve) => { setTimeout(resolve, 100); });
		if (app.exitCode !== null) throw new Error('Obsidian closed at once. On a machine without a screen, run this under xvfb-run -a.');
		if (!existsSync(portFile)) continue;
		const port = readFileSync(portFile, 'utf8').split('\n')[0];
		const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((answer) => answer.json()).catch(() => []);
		target = list.find((entry) => entry.type === 'page' && entry.url.startsWith('app://'));
	}
	if (!target) throw new Error('Obsidian opened no window');
	await new Promise((resolve) => { setTimeout(resolve, 1000); });
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((resolve) => { socket.addEventListener('open', resolve, { once: true }); });
	let last = 0;
	const waiting = new Map();
	let traced = [];
	let traceDone = () => {};
	socket.addEventListener('message', ({ data }) => {
		const message = JSON.parse(data);
		if (message.method === 'Tracing.dataCollected') traced.push(...message.params.value);
		if (message.method === 'Tracing.tracingComplete') traceDone();
		waiting.get(message.id)?.(message);
		waiting.delete(message.id);
	});
	const send = (method, params = {}) => new Promise((resolve, reject) => {
		const id = ++last;
		waiting.set(id, (message) => { if (message.error) reject(new Error(`${method}: ${message.error.message}`)); else resolve(message.result); });
		socket.send(JSON.stringify({ id, method, params }));
	});
	const run = async (expression) => {
		const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result.value;
	};
	/** How many elements one switch restyles. */
	const restyled = async () => {
		traced = [];
		const done = new Promise((resolve) => { traceDone = resolve; });
		await send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } });
		await run('check.once()');
		await send('Tracing.end');
		await done;
		const counts = traced.filter((event) => event.name === 'UpdateLayoutTree').map((event) => event.args?.elementCount ?? 0);
		if (!counts.length) throw new Error('Obsidian reported no restyle');
		return counts.reduce((sum, count) => sum + count, 0);
	};

	await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 932, deviceScaleFactor: 1, mobile: true });
	const { frameTree } = await send('Page.getFrameTree');
	await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: page });
	const rules = await run(`(${install.toString()})(${JSON.stringify({ appCss, ourCss, card })})`);
	const version = JSON.parse(appPackage).version;
	const rows = [];
	for (const count of CARDS) {
		const row = { cards: count };
		const drawn = await run(`check.cards(${count})`);
		if (drawn !== count) throw new Error(`${drawn} of ${count} cards are drawn. The page in this check no longer fits Obsidian ${version}.`);
		for (const [name, on] of [['without', false], ['with', true]]) {
			await run(`check.setFix(${on}); check.warm()`);
			row[name] = { elements: Math.max(await restyled(), await restyled()), ms: Number((await run('check.times()')).toFixed(2)) };
		}
		rows.push(row);
	}
	await run('check.setFix(false)');
	const plain = await run('check.edges()');
	await run('check.setFix(true)');
	const ours = await run('check.edges()');
	void send('Browser.close').catch(() => {});

	const [short, long] = [rows[0], rows.at(-1)];
	const moved = Object.keys(plain).filter((key) => plain[key] !== ours[key]);
	if (!rules.fix) failures.push('styles.css no longer has the fix.');
	if (long.with.elements > short.with.elements + SPARE_ELEMENTS) failures.push(`The cost grows with the hub again: ${short.with.elements} elements at ${short.cards} cards, ${long.with.elements} at ${long.cards}.`);
	if (long.without.elements > short.without.elements + SPARE_ELEMENTS && long.with.ms > long.without.ms * MOST_OF_BEFORE) failures.push(`At ${long.cards} cards the fix saves too little time: ${long.without.ms} ms without it, ${long.with.ms} ms with it.`);
	for (const key of moved) failures.push(`Edge differs from Obsidian's. ${key}\n    Obsidian ${plain[key]}\n    ours     ${ours[key]}`);

	console.log(`Obsidian ${version}. One switch of the bars, elements restyled and middle of 20 times:`);
	for (const row of rows) console.log(`  ${String(row.cards).padStart(2)} cards   without the fix ${String(row.without.elements).padStart(5)}, ${row.without.ms} ms   with it ${String(row.with.elements).padStart(4)}, ${row.with.ms} ms`);
	console.log(`Page edges compared with Obsidian alone: ${Object.keys(plain).length} cases, ${moved.length} different.`);
	if (long.without.elements <= short.without.elements + SPARE_ELEMENTS) console.log('Obsidian no longer restyles the page by itself. The fix in styles.css can go.');
	if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ version, rules, rows, edges: ours, moved, failures }, null, '\t'));
	for (const failure of failures) console.error(`FAIL ${failure}`);
	console.log(failures.length ? 'FAILED' : 'PASSED');
} finally {
	if (app.exitCode === null) {
		const gone = new Promise((resolve) => { app.once('exit', resolve); });
		const late = setTimeout(() => app.kill('SIGKILL'), 3000);
		await gone;
		clearTimeout(late);
	}
	rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
process.exit(failures.length ? 1 : 0);
