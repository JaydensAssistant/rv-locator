// Runs the checks below in real Obsidian on synthetic vaults and saves screenshots.
//   node qa/run.mjs --obsidian <binary> --deps <dir with meta/ and templ/> --out <dir> [--only a,b]
// See qa/README.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildVault } from './fixtures.mjs';
import { diffHashes, hashVault, launch, wait } from './obsidian.mjs';

const arg = (name, fallback) => {
	const at = process.argv.indexOf(`--${name}`);
	return at > 0 ? process.argv[at + 1] : fallback;
};
const repo = path.resolve(import.meta.dirname, '..');
const plugin = path.resolve(arg('plugin', repo));
const out = path.resolve(arg('out', path.join(repo, 'qa-out')));
const binary = arg('obsidian', process.env.OBSIDIAN_BIN);
const deps = arg('deps', process.env.OBSIDIAN_DEPS);
const only = arg('only', '').split(',').filter(Boolean);
if (!binary) throw new Error('Pass --obsidian <path to the Obsidian binary>');
mkdirSync(out, { recursive: true });

const results = [];
const ready = { settings: { setupWizardCompleted: true, setupIncompleteNudgeDismissed: true } };

function reporter(scenario) {
	return (name, ok, detail = '') => {
		results.push({ scenario, name, ok: Boolean(ok), detail });
		console.log(`${ok ? 'PASS' : 'FAIL'} [${scenario}] ${name}${detail === '' ? '' : ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
	};
}

/** Visible boxes for a selector, in the active leaf's window. */
const boxes = (page, selector) => page.evaluate((query) => [...document.querySelectorAll(query)]
	.filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden'; })
	.map((el) => { const b = el.getBoundingClientRect(); return { text: (el.textContent ?? '').trim(), top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height }; }), selector);
const names = async (page) => (await boxes(page, '.workspace-leaf.mod-active .rv-locator-card')).map((card) => card.text.slice(0, 14));
const tab = (page, index) => page.locator('.rv-bar-shell .rv-app-slot').nth(index);
const shot = (driver, name) => driver.page.screenshot({ path: path.join(out, `${name}.png`) });

const HUB = 'Return Visits Hub.md';
const BRAM = 'RVs/Bram Overdue.md';

async function session(name, options, run) {
	if (only.length && !only.some((part) => name.includes(part))) return;
	const vault = path.join(out, 'vaults', name);
	buildVault({ root: vault, plugin, deps, data: ready, ...options });
	const before = hashVault(vault);
	const check = reporter(name);
	let driver = null;
	try {
		driver = await launch({ binary, vault, profile: path.join(out, 'profiles', name), ...options });
		await run({ driver, page: driver.page, check, vault, before, changes: () => diffHashes(before, hashVault(vault)) });
		const own = driver.errors.filter((text) => /rv-locator|RV Locator/i.test(text));
		check('no RV Locator console errors', own.length === 0, own.slice(0, 3));
	} catch (error) {
		check('scenario finished', false, String(error?.stack ?? error).slice(0, 600));
		if (driver) await shot(driver, `${name}-crash`).catch(() => {});
	} finally {
		await driver?.close();
	}
}

const untouched = (diff) => diff.added.length + diff.removed.length + diff.changed.length === 0;

async function readOnlyTour({ driver, page, check, changes, phone, name }) {
	await driver.reload();
	check('two cold starts change no file and keep the hub note', untouched(changes()), changes());
	check('no location ask at launch', await driver.geo() === 0, await driver.geo());
	await driver.open('Plain note.md');
	await driver.open(BRAM);
	await shot(driver, `${name}-note`);
	check('callouts render on the RV note', (await boxes(page, '.workspace-leaf.mod-active .callout')).length >= 2);
	check('note lead tab says Hub', (await tab(page, 0).innerText()).trim() === 'Hub');
	const noteBand = await page.evaluate(() => [...document.querySelectorAll('.workspace-leaf.mod-active .callout [data-band]')].map((el) => el.dataset.band)[0] ?? null);
	const noteBar = (await boxes(page, '.rv-bar-shell'))[0];
	const dash = (await boxes(page, '.workspace-leaf.mod-active .callout'))[0];
	if (!phone) check('desktop bar does not cover the dashboard', dash.top >= noteBar.bottom - 0.5, { bar: noteBar.bottom, dash: dash.top });
	await page.evaluate(() => { app.setting.open(); app.setting.openTabById('rv-locator'); });
	await wait(800);
	await page.evaluate(() => { app.setting.close(); });
	check('no location ask on a plain note, an RV note, or Settings', await driver.geo() === 0, await driver.geo());

	await driver.open('Return Visits.base');
	check('opening the base asks once', await driver.geo() === 1, await driver.geo());
	const cards = await boxes(page, '.workspace-leaf.mod-active .rv-locator-card');
	const bar = (await boxes(page, '.rv-bar-shell'))[0];
	check('base shows every active RV', cards.length === 6, cards.length);
	check('distances fill', (await boxes(page, '.workspace-leaf.mod-active .rv-locator-distance-lg')).filter((el) => /\d.*mi/.test(el.text)).length === 5);
	check('base lead tab says Sort', (await tab(page, 0).innerText()).trim() === 'Sort');
	if (phone) check('phone bar sits on the screen bottom', Math.abs(bar.bottom - 932) < 1, bar);
	else check('desktop bar does not cover the first card', cards[0].top >= bar.bottom - 0.5, { bar: bar.bottom, card: cards[0].top });
	if (phone) check('no forehead above the first phone card', cards[0].top < 30, cards[0].top);
	await shot(driver, `${name}-base`);
	const cardBand = await page.evaluate(() => [...document.querySelectorAll('.workspace-leaf.mod-active .rv-locator-card')].find((el) => el.textContent.includes('Bram'))?.querySelector('[data-band]')?.dataset.band ?? null);
	check('urgency band agrees between note and card (tried yesterday, spoke 21 days ago)', noteBand === '3' && cardBand === '3', { noteBand, cardBand });

	await tab(page, 0).click();
	await wait(600);
	const sort = await boxes(page, '.rv-bar-sort');
	check('Sort tab opens the sort row', sort.length === 1 && /Near/.test(sort[0].text), sort[0]?.text ?? '');
	await shot(driver, `${name}-sort`);
	// Near is the default sort, so each tap flips it.
	const tapNear = async () => {
		await page.locator('.rv-bar-sort').getByText('Near', { exact: true }).click();
		await wait(1200);
		return names(page);
	};
	const is = (list, order) => order.every((who, i) => list[i]?.startsWith(who));
	const far = await tapNear();
	check('a tap on the active Near chip shows the furthest first, no position last', is(far, ['Cleo', 'Bram', 'Maximiliana', 'Esme', 'Ada', 'Dov']), far);
	const near = await tapNear();
	check('Near sorts nearest first, no position last', is(near, ['Ada', 'Esme', 'Maximiliana', 'Bram', 'Cleo', 'Dov']), near);
	await driver.open(BRAM);
	await driver.open('Return Visits.base');
	check('reopening the base inside five minutes does not ask', await driver.geo() === 1, await driver.geo());

	await driver.open(HUB);
	await wait(1200);
	const embedded = await boxes(page, '.workspace-leaf.mod-active .rv-locator-card');
	check('base renders inside the hub note', embedded.length === 6, embedded.length);
	if (phone) check('hub note cards use the full phone width', Math.abs(embedded[0].left - 10) < 1 && embedded[0].right >= 395, { left: embedded[0].left, right: embedded[0].right });
	const hubBar = (await boxes(page, '.rv-bar-shell'))[0];
	if (!phone && hubBar && embedded[0]) check('desktop bar does not cover the hub note', embedded[0].top >= hubBar.bottom - 0.5, { bar: hubBar.bottom, card: embedded[0].top });
	await shot(driver, `${name}-hub`);

	await driver.open('Full page hub.md');
	await wait(1000);
	const full = await boxes(page, '.workspace-leaf.mod-active .rv-locator-card');
	const fullBar = (await boxes(page, '.rv-bar-shell'))[0];
	check('base fills a hub note that uses rv-locator-full-base', full.length === 6, full.length);
	if (!phone) check('desktop bar does not cover the full-page hub', full[0].top >= fullBar.bottom - 0.5, { bar: fullBar.bottom, card: full[0].top });
	check('full-page hub lead tab says Sort', (await tab(page, 0).innerText()).trim() === 'Sort');
	await tab(page, 0).click();
	await wait(600);
	check('Sort opens on the full-page hub', (await boxes(page, '.rv-bar-sort')).length === 1);
	await shot(driver, `${name}-full-hub`);

	await driver.open(BRAM);
	await tab(page, 0).click();
	await wait(1500);
	check('Hub tab opens the base', await driver.active() === 'Return Visits.base', await driver.active());
	const listeners = () => page.evaluate(() => {
		const own = app.plugins.plugins['rv-locator'];
		return [own.hubLanders.size, own.hubScrollers.size, own.viewRefreshers.size, own.embedRefitters.size];
	});
	const listening = await listeners();
	for (let i = 0; i < 4; i += 1) { await driver.open(BRAM); await driver.open('Return Visits.base'); }
	check('going back and forth leaves no dead hub view behind', (await listeners()).join() === listening.join(), { before: listening, after: await listeners() });
	await driver.open('Inbox.base');
	const inboxBar = (await boxes(page, '.rv-bar-shell'))[0];
	check('a base that is not about return visits gets no RV bar', !inboxBar, inboxBar ?? '');
	check('reading, sorting, and moving around changed no file', untouched(changes()), changes());
}

for (const phone of [false, true]) {
	const size = phone ? 'phone' : 'desktop';
	await session(`${size}-tour`, { kind: 'jayden', phone }, async (kit) => { await readOnlyTour({ ...kit, phone, name: size }); });

	await session(`${size}-log`, { kind: 'jayden', phone }, async ({ driver, page, check, changes, vault }) => {
		const esme = 'RVs/Esme Study.md';
		await driver.open(esme);
		const openLog = async () => {
			await page.evaluate(() => { document.querySelector('.workspace-leaf.mod-active .rv-visit-btn button, .workspace-leaf.mod-active button.rv-visit-btn')?.click(); });
			await page.waitForSelector('.modal.rv-locator-modal', { timeout: 6000 });
			await wait(900);
		};
		const footer = async (label) => {
			const sheet = (await boxes(page, '.modal.rv-locator-modal'))[0];
			const row = (await boxes(page, '.modal.rv-locator-modal .rv-modal-actions, .modal.rv-locator-modal .modal-button-container')).at(-1);
			if (phone) check(`${label}: action row is flush with the sheet`, Math.abs(sheet.bottom - row.bottom) <= 2, { sheet: sheet.bottom, row: row.bottom });
			else check(`${label}: action row is inside the sheet`, row.bottom <= sheet.bottom + 0.5 && sheet.bottom - row.bottom <= 20, { sheet: sheet.bottom, row: row.bottom });
		};
		await openLog();
		await shot(driver, `${size}-log`);
		await footer('Log visit');
		await page.locator('.modal .rv-study-change').click();
		await wait(700);
		await shot(driver, `${size}-change-study`);
		check('Change opens no second sheet', await page.locator('.rv-study-change-modal').count() === 0 && (await boxes(page, '.modal')).length === 1);
		const options = await boxes(page, '.rv-suggest-option');
		check('Change lists the lessons, not one row', options.length > 20, options.length);
		const top = await page.evaluate(() => {
			const row = [...document.querySelectorAll('.rv-suggest-option')].find((el) => el.getBoundingClientRect().height > 0);
			const b = row.getBoundingClientRect();
			return row.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
		});
		check('the lesson list is on top of the sheet', top);
		await page.locator('.rv-suggest-option', { hasText: 'Who Is God' }).first().click();
		await wait(500);
		check('a lesson row that is picked shows the start slider', (await boxes(page, '.rv-study-start-slider')).length === 1);
		await page.locator('.modal').getByText('Cancel', { exact: true }).click();
		await wait(900);
		check('Cancel writes nothing', untouched(changes()), changes());
		await openLog();
		await page.locator('.modal .rv-study-change').click();
		await wait(500);
		await page.locator('.rv-suggest-option', { hasText: 'Who Is God' }).first().click();
		await wait(400);
		await page.locator('.modal .rv-modal-actions button, .modal .modal-button-container button').last().click();
		await wait(2500);
		const text = readFileSync(path.join(vault, esme), 'utf8');
		check('Log visit writes that visit and lesson to this note only', changes().changed.join() === esme && /Visits: 4/.test(text) && text.includes('04 Who Is God?'), changes());
		await shot(driver, `${size}-logged`);

		const bram = readFileSync(path.join(vault, BRAM), 'utf8');
		await driver.open(BRAM);
		await page.evaluate(() => { document.querySelectorAll('.workspace-leaf.mod-active .rv-visit-btn button, .workspace-leaf.mod-active button.rv-visit-btn')[1]?.click(); });
		await wait(2500);
		const missed = readFileSync(path.join(vault, BRAM), 'utf8');
		const spoke = (body) => /Last Spoke: (.*)/.exec(body)?.[1]?.replaceAll('"', '');
		check('Not home counts the try and leaves Last Spoke alone', /Visits: 4/.test(missed) && spoke(missed) === spoke(bram), { was: spoke(bram), now: spoke(missed) });

		// The priority nudge asks after some misses. Keep the priority as it is.
		if (await page.locator('.modal').count()) { await shot(driver, `${size}-nudge`); await page.keyboard.press('Escape'); await wait(600); }
		await tab(page, 4).click();
		await page.waitForSelector('.modal.rv-locator-modal', { timeout: 6000 });
		await wait(700);
		await shot(driver, `${size}-new-rv`);
		await footer('New RV');
		await page.keyboard.press('Escape');
		await wait(500);
	});
}

for (const mode of ['denied', 'unavailable']) {
	await session(`location-${mode}`, { kind: 'jayden', geo: mode, phone: true }, async ({ driver, page, check, changes }) => {
		await driver.open('Return Visits.base');
		const cards = await boxes(page, '.workspace-leaf.mod-active .rv-locator-card');
		check('cards still render without a position', cards.length === 6, cards.length);
		await shot(driver, `location-${mode}`);
		check('asked once', await driver.geo() === 1, await driver.geo());
		await driver.open('Plain note.md');
		await driver.open('Return Visits.base');
		check('reopening the base does not ask again', await driver.geo() === 1, await driver.geo());
		await tab(page, 0).click();
		await wait(500);
		await page.locator('.rv-bar-sort').getByText('Near', { exact: true }).click();
		await wait(900);
		check('Near without a position keeps every card', (await names(page)).length === 6);
		check('nothing was written', untouched(changes()), changes());
	});
}

for (const phone of [false, true]) {
	const size = phone ? 'phone' : 'desktop';
	await session(`map-${size}`, { kind: 'jayden', phone }, async ({ driver, page, check, changes }) => {
		const one = async (selector) => (await boxes(page, selector))[0];
		const flush = async (label) => {
			const stage = await one('.rv-map-stage');
			const bar = await one('.rv-bar-shell');
			if (phone) check(`${label}: the map ends where the bar starts`, Math.abs(stage.bottom - bar.top) <= 1, { map: [stage.top, stage.bottom], bar: bar.top });
			else check(`${label}: the bar does not cover the map`, stage.top >= bar.bottom - 0.5, { map: stage.top, bar: bar.bottom });
			await shot(driver, `map-${size}-${label.replace(/\W+/g, '-')}`);
		};
		await driver.open('Return Visits.base');
		await tab(page, 3).click();
		await wait(1500);
		check('opening the map reuses the position the base asked for', await driver.geo() === 1, await driver.geo());
		await flush('base');
		if (phone) {
			const touch = await page.context().newCDPSession(page);
			const swipe = async (y, from, to) => {
				await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
				for (let i = 1; i <= 12; i += 1) {
					await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * i) / 12, y }] });
					await wait(16);
				}
				await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
				await wait(700);
			};
			const pin = () => page.evaluate(() => document.querySelector('.rv-map-pin')?.getBoundingClientRect().left ?? null);
			const closed = () => page.evaluate(() => app.workspace.leftSplit.collapsed && app.workspace.rightSplit.collapsed);
			const start = await pin();
			await swipe(800, 60, 200);
			const right = await pin();
			check('a drag right pans the map and opens no sidebar', right - start > 80 && await closed(), { start, right });
			await swipe(800, 340, 60);
			const left = await pin();
			check('a drag left pans the map and opens no sidebar', left - right < -80 && await closed(), { right, left });
			await swipe(300, 60, 340);
			check('the same swipe on the cards still opens the sidebar', !await closed());
			await page.evaluate(() => { app.workspace.leftSplit.collapse(); });
			await wait(600);
		}
		await page.locator('.rv-map-stage [aria-label*="ocat"], .rv-map-stage [aria-label*="osition"]').first().click();
		await wait(600);
		check('the locate button gets a new position', await driver.geo() === 2, await driver.geo());
		await tab(page, 3).click();
		await wait(700);
		await driver.open(BRAM);
		await tab(page, 3).click();
		await wait(1500);
		await flush('note');
		await tab(page, 3).click();
		await wait(700);
		for (const mode of ['source', 'preview']) {
			await driver.open('Full page hub.md');
			await page.evaluate(async (next) => {
				const leaf = app.workspace.getLeaf(false);
				const state = leaf.getViewState();
				state.state.mode = next;
				await leaf.setViewState(state);
			}, mode);
			await wait(1200);
			await tab(page, 3).click();
			await wait(1500);
			await flush(`hub note ${mode}`);
			check(`hub note ${mode}: cards stay above the map`, (await boxes(page, '.workspace-leaf.mod-active .rv-locator-scroll'))[0].height > 150);
			await tab(page, 3).click();
			await wait(700);
		}
		check('using the map wrote nothing', untouched(changes()), changes());
	});
}

await session('crowded', { kind: 'jayden', crowded: 60 }, async ({ driver, page, check, changes }) => {
	await driver.open('Return Visits.base');
	await wait(1500);
	const bar = (await boxes(page, '.rv-bar-shell'))[0];
	const cards = await boxes(page, '.workspace-leaf.mod-active .rv-locator-card');
	check('a crowded base starts below the bar', cards[0].top >= bar.bottom - 0.5, { bar: bar.bottom, card: cards[0].top });
	await shot(driver, 'crowded-top');
	const end = await page.evaluate(async () => {
		const scroll = document.querySelector('.workspace-leaf.mod-active .rv-locator-scroll');
		for (let i = 0; i < 12; i += 1) { scroll.scrollTop = scroll.scrollHeight; await new Promise((done) => { setTimeout(done, 150); }); }
		const last = [...scroll.querySelectorAll('.rv-locator-card')].at(-1).getBoundingClientRect();
		return { last: last.bottom, pane: scroll.getBoundingClientRect().bottom, window: innerHeight };
	});
	check('the last card scrolls fully into view', end.last <= end.pane + 0.5, end);
	await shot(driver, 'crowded-end');
	check('nothing was written', untouched(changes()), changes());
});

/** Raw code a person can see on the open note. Meta Bind syntax here means something was not drawn. */
const rawCode = (page) => page.evaluate(() => [...document.querySelectorAll('.workspace-leaf.mod-active .markdown-reading-view :is(pre, code)')]
	.filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && /INPUT\[|BUTTON\[|VIEW\[|label: ""/.test(el.textContent); })
	.map((el) => el.textContent.slice(0, 60)));
const noteButtons = (page) => page.evaluate(() => [...document.querySelectorAll('.workspace-leaf.mod-active .rv-visit-btn button')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.getAttribute('aria-label')));

for (const phone of [false, true]) {
	const size = phone ? 'phone' : 'desktop';
	await session(`fresh-${size}`, { kind: 'fresh', data: null, phone }, async ({ driver, page, check, changes, vault }) => {
		check('only RV Locator is enabled', (await page.evaluate(() => Object.keys(app.plugins.plugins))).join() === 'rv-locator');
		check('first launch writes no file', untouched(changes()), changes());
		await shot(driver, `fresh-${size}-wizard`);
		const press = async (label) => { await page.locator('.modal').getByRole('button', { name: label, exact: true }).click(); await wait(700); };
		await press('Skip');
		await press('Skip');
		const last = await page.locator('.modal').innerText();
		check('the last setup step asks for no other plugin', !/Enable (Templater|Meta Bind)|Needs attention: (Templ|Meta)/.test(last));
		await shot(driver, `fresh-${size}-wizard-last`);
		await press('Done');
		await wait(1200);
		check('Done creates the base and nothing else', changes().added.join() === 'Return Visits.base' && changes().changed.length === 0, changes());
		await page.evaluate(() => { document.querySelectorAll('.notice').forEach((el) => el.remove()); });

		await driver.open('Return Visits.base');
		await shot(driver, `fresh-${size}-empty-base`);
		check('the new base opens in the plugin view', (await boxes(page, '.workspace-leaf.mod-active .rv-locator-glancable')).length === 1);
		await tab(page, 4).click();
		await page.waitForSelector('.modal.rv-locator-modal', { timeout: 6000 });
		await wait(600);
		await page.locator('.modal').getByText('Woman', { exact: true }).click();
		await page.locator('.modal input[placeholder*="Maria"]').fill('Nora Invented');
		await page.locator('.modal input[placeholder*="Oak St"]').fill('12 Pretend Elm Ct, Testville FL');
		await page.keyboard.press('Tab');
		await page.locator('.modal').getByText('Create', { exact: true }).click();
		await wait(5000);
		const file = await driver.active();
		check('New RV creates and opens the note', /^Nora Invented on Pretend Elm Ct \d{4}-\d\d-\d\d \d{4}\.md$/.test(file ?? ''), file);
		await shot(driver, `fresh-${size}-note`);
		check('dashboard callouts render', (await boxes(page, '.workspace-leaf.mod-active .callout')).length >= 2);
		check('no Meta Bind code shows', (await rawCode(page)).length === 0, await rawCode(page));
		check('five note buttons are drawn', (await noteButtons(page)).join() === 'Home,Not home,Log past visit,Add a housemate,Archive', await noteButtons(page));
		const read = () => readFileSync(path.join(vault, file), 'utf8');
		check('the note carries its address and hub', /Address: .*12 Pretend Elm Ct, Testville FL/.test(read()) && read().includes('[[Return Visits Hub]]'));

		await page.locator('.workspace-leaf.mod-active .markdown-reading-view .rv-visit-btn button[aria-label="Not home"]').click();
		await wait(2500);
		check('Not home logs a miss', /\nVisits: 2/.test(read()) && /\nSuccessful Visits: 1/.test(read()) && /not home/i.test(read()));
		if (await page.locator('.modal').count()) { await page.keyboard.press('Escape'); await wait(500); }
		await page.locator('.workspace-leaf.mod-active .markdown-reading-view .rv-visit-btn button[aria-label="Home"]').click();
		await page.waitForSelector('.modal.rv-locator-modal', { timeout: 6000 });
		await wait(700);
		await page.locator('.modal .rv-modal-actions button, .modal .modal-button-container button').last().click();
		await wait(3000);
		check('Home logs a visit', /\nVisits: 3/.test(read()) && /\nSuccessful Visits: 2/.test(read()) && read().includes('sVisit2Notes'));
		check('no Meta Bind code shows after logging', (await rawCode(page)).length === 0, await rawCode(page));
		const box = page.locator('.workspace-leaf.mod-active .markdown-reading-view textarea').first();
		await box.fill('Typed in the plugin box.');
		await page.keyboard.press('Tab');
		await wait(1500);
		check('a typed visit note is saved', read().includes('Typed in the plugin box.'));
		await shot(driver, `fresh-${size}-logged`);

		await page.evaluate(() => { document.querySelectorAll('.notice').forEach((el) => el.remove()); });
		await driver.open('Return Visits.base');
		check('the new RV is a card in the base', (await names(page)).some((name) => name.startsWith('Nora')), await names(page));
		await shot(driver, `fresh-${size}-base`);
		writeFileSync(path.join(vault, 'Return Visits.base'), `${readFileSync(path.join(vault, 'Return Visits.base'), 'utf8')}# mine\n`);
		await wait(800);
		await page.evaluate(() => app.commands.executeCommandById('rv-locator:create-base'));
		await wait(800);
		check('an existing base is never overwritten', readFileSync(path.join(vault, 'Return Visits.base'), 'utf8').endsWith('# mine\n'));
		check('no hub note was created', !changes().added.some((name) => /Hub\.md$/.test(name)), changes().added);
	});
}

await session('templater', { kind: 'jayden' }, async ({ driver, page, check, changes, vault }) => {
	await driver.open('Return Visits.base');
	await tab(page, 4).click();
	await page.waitForSelector('.modal.rv-locator-modal', { timeout: 6000 });
	await wait(600);
	await page.locator('.modal').getByText('Man', { exact: true }).click();
	await page.locator('.modal input[placeholder*="Maria"]').fill('Otto Invented');
	await page.locator('.modal input[placeholder*="Oak St"]').fill('9 Pretend Ash Rd, Testville FL');
	await page.keyboard.press('Tab');
	await page.locator('.modal').getByText('Create', { exact: true }).click();
	await wait(6000);
	const added = changes().added;
	const text = added[0] ? readFileSync(path.join(vault, added[0]), 'utf8') : '';
	check('with Templater on, New RV still uses the template', added.length === 1 && text.includes('templateFile: Templates/RV Log Home.md'), changes());
	check('creating a note changed no other file', changes().changed.length === 0 && changes().removed.length === 0, changes());
	check('Meta Bind draws the buttons once', (await noteButtons(page)).length === 5, await noteButtons(page));
	await shot(driver, 'templater-note');
});

await session('no-meta-bind', { kind: 'jayden', off: ['obsidian-meta-bind-plugin'] }, async ({ driver, page, check, changes }) => {
	await driver.open(BRAM);
	check('an existing note shows no raw code without Meta Bind', (await rawCode(page)).length === 0, await rawCode(page));
	check('its five buttons are drawn', (await noteButtons(page)).length === 5, await noteButtons(page));
	await shot(driver, 'no-meta-bind');
	check('nothing was written', untouched(changes()), changes());
});

const failed = results.filter((item) => !item.ok);
writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, '\t'));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
