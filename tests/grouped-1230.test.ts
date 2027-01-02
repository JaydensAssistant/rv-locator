import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { matchesNearbyScope } from '../src/active-layout';
import { isBackupFolder, isBackupPath } from '../src/backup-folder';
import { BarPanel } from '../src/bar-panel';
import { hubGroupsFromCache } from '../src/hub-cache';
import { HubLead, embedSeat, hubLeadSources } from '../src/hub-lead';
import { FadeFirst, keepBarsThroughPageJolt, NativeBars } from '../src/native-bars';
import { isReturnVisitNote } from '../src/rv-identity';
import { NavSelector, nativeKeyboardPx, type NavState } from '../src/nav-selector';

const css = readFileSync('styles.css', 'utf8');
const main = readFileSync('src/main.ts', 'utf8');
const body = (name: string): string => {
	const start = main.indexOf(name);
	assert.ok(start > 0, name);
	return main.slice(start, main.indexOf('\n\t}\n', start));
};

/** A finger down and up on `el`, with the click the browser makes of it. */
function tapOn(window: Window & typeof globalThis, el: Element, slide = 0): boolean {
	const send = (type: string, x: number): void => {
		el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { isPrimary: true, pointerId: 1, button: 0, clientX: x, clientY: 200 }));
	};
	let clicked = false;
	const heard = (): void => { clicked = true; };
	el.addEventListener('click', heard);
	send('pointerdown', 100);
	if (slide) send('pointermove', 100 + slide);
	send('pointerup', 100 + slide);
	if (Math.abs(slide) <= 10) (el as HTMLElement).click();
	el.removeEventListener('click', heard);
	return clicked;
}

describe('backup copies of return visits', () => {
	it('knows a folder of copies at any level, and leaves other folders alone', () => {
		for (const path of ['Admin/Backups/hub-rollout-2026-12-28/Notes/Ann.md', 'backup/Ann.md', 'Notes/BACKUP/Ann.md', '.trash/Ann.md', '_Trash/Ann.md', 'Back-ups/Ann.md', 'Archive/backup 2026-12-28/Ann.md', 'Backup (2)/Ann.md']) {
			assert.equal(isBackupPath(path), true, path);
		}
		for (const path of ['Notes/Ann.md', 'Backups.md', 'Notes/Backup.md', 'Backup territory/Ann.md', 'Trashy novels/Ann.md', 'Playbacks/Ann.md', 'Ann.md', '']) {
			assert.equal(isBackupPath(path), false, path);
		}
		assert.equal(isBackupFolder('/'), false);
	});

	it('shows each visit once, in the base and in the first paint from the cache', () => {
		const hubTexts = ['[[Return Visits Hub]]'];
		assert.equal(matchesNearbyScope('all', { folder: 'Notes', priority: 3, hubTexts }), true);
		assert.equal(matchesNearbyScope('all', { folder: 'Admin/Backups/nav-1/Notes', priority: 3, hubTexts }), false);
		const frontmatter = { Hub: hubTexts, Priority: 3, Status: 'Active', Address: '1 Oak St' };
		const files = ['Notes', 'Admin/Backups/a/Notes', 'Admin/Backups/b/Notes', 'Archive/backup 2026-12-20']
			.map((folder) => ({ path: `${folder}/Ann.md`, name: 'Ann', folder, frontmatter }));
		const { groups } = hubGroupsFromCache(files, {
			returnScope: 'active', genderFilter: 'all', campaignListFilter: 'all', campaignMark: () => null, addressProperty: 'Address', locationProperty: 'Location',
		});
		assert.deepEqual(groups.flatMap((group) => group.rows.map((row) => row.path)), ['Notes/Ann.md']);
	});

	it('keeps the copies off the map and never writes to them', () => {
		for (const name of ['	listMapPins(): MapPin[]', '	scanMapPins(done', '	private async rewriteVaultDigests(', '	async renameCatalogEntry(', '	private async linkAllHouseholds(', '	private async linkAddressGroup(']) {
			assert.match(body(name), /this\.liveNotes\(\)/, name);
		}
		assert.match(body('	private isTemplateNote('), /isBackupPath\(file\.path\)/);
	});
});

describe('one panel in the strip', () => {
	it('closes the open one before another, and forgets one that closed by itself', () => {
		const log: string[] = [];
		const panel = new BarPanel();
		const hub = {};
		const note = {};
		panel.open('sort', hub, () => { log.push('sort'); });
		panel.open('sort', hub, () => { log.push('sort again'); });
		assert.deepEqual(log, [], 'the same panel opened twice is one panel');
		panel.open('search', hub, () => { log.push('search'); });
		assert.deepEqual(log, ['sort again']);
		panel.closed('sort', hub);
		assert.equal(panel.kind, 'search', 'a late word from the old one changes nothing');
		assert.equal(panel.heldByOther('search', note), true);
		panel.close();
		panel.close();
		assert.deepEqual([...log, panel.kind], ['sort again', 'search', null]);
	});

	it('is told however the tray closes, once each time', () => {
		const { window } = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
		const { document } = window;
		Object.defineProperty(window, 'innerWidth', { value: 430, configurable: true });
		const closed: (string | null)[] = [];
		const nav = new NavSelector(() => {}, document as unknown as Document, () => 3, (picked) => { closed.push(picked); });
		const hub: NavState = { surface: 'hub', path: '', on: ['sort'], accent: '' };
		nav.show(hub);
		const click = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
		click('.rv-nav-selector');
		assert.deepEqual(closed, [], 'an open tray still shows what it covers');
		assert.equal(document.querySelector('[data-rv-tab="sort"]')?.classList.contains('is-on'), true);
		click('.rv-nav-selector');
		click('.rv-nav-selector');
		tapOn(window as never, document.body);
		click('.rv-nav-selector');
		document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
		click('.rv-nav-selector');
		click('[data-rv-tab="map"]');
		click('.rv-nav-selector');
		nav.dismiss();
		nav.dismiss();
		assert.deepEqual(closed, [null, null, null, 'map', null]);
		nav.destroy();
		window.close();
	});
});

describe('the strip and the iPhone keyboard', () => {
	it('sits on the height the app writes, for sort as for search, and comes back down', async () => {
		const { window } = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
		const document = window.document as unknown as Document;
		Object.defineProperty(window, 'innerWidth', { value: 430, configurable: true });
		const nav = new NavSelector(() => {}, document, () => 3);
		nav.show({ surface: 'hub', path: '', accent: '' });
		const strip = (): string => document.body.style.getPropertyValue('--rv-nav-strip');
		const frame = (): Promise<void> => new Promise((resolve) => { window.requestAnimationFrame(() => { resolve(); }); });
		assert.equal(strip(), '88px');
		assert.equal(document.activeElement, document.body, 'no field of ours has the focus');
		document.documentElement.style.setProperty('--keyboard-height', '336px');
		assert.equal(nativeKeyboardPx(document), 336);
		window.dispatchEvent(new window.Event('keyboardWillShow'));
		await frame();
		assert.equal(strip(), '344px');
		assert.equal(document.querySelector('.rv-nav')?.classList.contains('is-typing'), true);
		document.documentElement.style.setProperty('--keyboard-height', '0px');
		window.dispatchEvent(new window.Event('keyboardWillHide'));
		await frame();
		assert.equal(strip(), '88px');
		assert.equal(document.querySelector('.rv-nav')?.classList.contains('is-typing'), false);
		nav.destroy();
		window.close();
	});

	it('lifts the bar of an iPad or Android too, only while it holds search or sort', () => {
		assert.match(css, /body\.is-mobile:not\(\.rv-phone-nav\) \.rv-bar-shell:is\(\.is-search-open, \.is-sort-open\) \{\s*bottom: var\(--keyboard-height, 0px\) !important;/);
	});
});

describe('who is a return visit', () => {
	const is = (note: Record<string, unknown>): boolean => isReturnVisitNote((name) => note[name], 'Address');

	it('takes a type, the dashboard class, an address, or a visit on record', () => {
		for (const note of [{ type: 'return-visit' }, { type: ['Return Visit'] }, { cssclasses: ['hide-props', 'rv-dashboard'] }, { Address: '1 Oak St' }, { type: 'note', Address: '1 Oak St' }, { 'Last Spoke': '2026-12-01' }]) {
			assert.equal(is(note), true, JSON.stringify(note));
		}
	});

	it('leaves out hub pages, whatever else they carry, and notes that only link to the hub', () => {
		// The last field set is what People Hub and Spiritual Hub carry: a hub that is itself filed under this one.
		const peopleHub = { type: 'hub', cssclasses: ['hub-dashboard', 'table-hub', 'wide-base-page', 'hide-props'], Hub: ['[[Admin/Index/Return Visits Hub|Return Visits Hub]]'], words: 0 };
		for (const note of [peopleHub, { type: 'hub' }, { type: 'hub', Address: '1 Oak St' }, { cssclasses: 'rv-locator-full-base', Priority: 3 }, {}, { Address: '  ' }, { type: 'meeting-note', Priority: 2 }]) {
			assert.equal(is(note), false, JSON.stringify(note));
		}
	});

	it('is asked by the base and by the first paint', () => {
		for (const file of ['src/model.ts', 'src/hub-cache.ts']) assert.match(readFileSync(file, 'utf8'), /if \(!isReturnVisitNote\(/, file);
	});
});

describe('the row above a hub list', () => {
	const page = () => {
		const { window } = new JSDOM(`<div class="markdown-preview-view rv-locator-full-base"><div class="markdown-preview-section">
			<div class="markdown-preview-pusher"></div><div class="mod-header"><div class="inline-title">Hub</div></div>
			<div id="chips"><p><a class="internal-link" href="People">People</a> <a href="obsidian://daily">Today</a></p></div>
			<div><div class="bases-embed"><div class="rv-locator-scroll"><div class="rv-locator-card"></div></div></div></div>
			<div id="after">After</div></div></div>`);
		const { document } = window;
		return { window, document, embed: document.querySelector('.bases-embed') as HTMLElement, list: document.querySelector('.rv-locator-scroll') as HTMLElement, chips: document.getElementById('chips') as HTMLElement };
	};

	it('goes to the top of the list, once, and hides the original', () => {
		const { embed, list, chips } = page();
		assert.deepEqual(hubLeadSources(embed), [chips]);
		const lead = new HubLead(() => {});
		assert.equal(lead.sync(embed, list), true);
		lead.sync(embed, list);
		assert.equal(list.querySelectorAll('.rv-hub-lead').length, 1);
		assert.equal(list.firstElementChild?.className, 'rv-hub-lead');
		assert.equal(chips.classList.contains('rv-hub-lead-source'), true);
		assert.equal(list.querySelector('[id]'), null);
		lead.release();
		assert.equal(list.querySelector('.rv-hub-lead'), null);
		assert.equal(chips.classList.contains('rv-hub-lead-source'), false);
	});

	it('hands a tap to the original, which Obsidian listens to', () => {
		const { window, embed, list, chips } = page();
		const lead = new HubLead(() => {});
		lead.sync(embed, list);
		const taps: string[] = [];
		chips.addEventListener('click', (event) => { taps.push((event.target as HTMLElement).textContent ?? ''); event.preventDefault(); });
		for (const link of list.querySelectorAll('a')) link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
		assert.deepEqual(taps, ['People', 'Today']);
		lead.release();
	});

	it('leaves alone a field, another base, and any note that is not the hub', () => {
		const { document, embed, chips } = page();
		chips.append(document.createElement('input'));
		assert.deepEqual(hubLeadSources(embed), []);
		chips.querySelector('input')?.remove();
		embed.closest('.rv-locator-full-base')?.classList.remove('rv-locator-full-base');
		assert.deepEqual(hubLeadSources(embed), []);
	});

	it('knows when the note gives a margin, and when the list is under the round button', () => {
		const at = { left: 0, right: 430, top: 0, scrollTop: 0 };
		assert.deepEqual(embedSeat({ left: 16, right: 414, top: 150 }, at, 100), { margin: true, clear: true });
		assert.deepEqual(embedSeat({ left: 0, right: 430, top: 65 }, at, 100), { margin: false, clear: false });
	});
});

describe('the capsule fades before the page is restyled', () => {
	const rig = () => {
		const frames: (() => void)[] = [];
		const log: string[] = [];
		let hidden = false;
		const lead = new FadeFirst(
			{ hide: () => { hidden = true; log.push('bars hide'); return true; }, show: () => { hidden = false; log.push('bars show'); }, hidden: () => hidden, holding: () => hidden },
			(away) => { log.push(away ? 'capsule out' : 'capsule in'); },
			() => { log.push('settle'); },
			{ requestAnimationFrame: (fn: FrameRequestCallback) => frames.push(() => { fn(0); }), cancelAnimationFrame: () => { frames.length = 0; } } as unknown as Window,
		);
		return { lead, log, frame: () => { frames.shift()?.(); } };
	};

	it('two frames ahead, both ways, and asked twice is once', () => {
		const { lead, log, frame } = rig();
		lead.hide();
		lead.hide();
		frame();
		assert.deepEqual(log, ['capsule out']);
		assert.equal(lead.leading(), true);
		frame();
		assert.deepEqual(log, ['capsule out', 'bars hide', 'settle']);
		lead.restore();
		frame();
		frame();
		assert.deepEqual(log.slice(3), ['capsule in', 'bars show', 'settle']);
	});

	it('a change of direction in between drops the first', () => {
		const { lead, log, frame } = rig();
		lead.hide();
		lead.restore();
		frame();
		frame();
		assert.deepEqual(log, ['capsule out', 'capsule in', 'bars show', 'settle']);
	});

	const obsidian = () => {
		const { document } = new JSDOM('<body><div class="rv-locator-full-base"><i></i><div class="rv-locator-scroll"></div></div><p></p></body>').window;
		const away = document.body.classList;
		const bars = new NativeBars(
			() => ({ hideNavigation: () => { away.add('is-hidden-nav'); }, restoreNavigation: () => { away.remove('is-hidden-nav'); } }),
			() => document.body as unknown as HTMLElement,
		);
		return { document, away, bars };
	};

	it('scrolling up brings back bars that Obsidian hid, leaving the hub does not', () => {
		const { away, bars } = obsidian();
		away.add('is-hidden-nav');
		bars.restore();
		assert.equal(bars.hidden(), true);
		const frames: (() => void)[] = [];
		const lead = new FadeFirst(bars, () => {}, () => {}, { requestAnimationFrame: (fn: FrameRequestCallback) => frames.push(() => { fn(0); }), cancelAnimationFrame: () => {} } as unknown as Window);
		lead.restore();
		frames.shift()?.();
		frames.shift()?.();
		assert.equal(bars.hidden(), false);
	});

	it('a jolt of the hub page does not take the bars, and any other scroll still can', () => {
		const { document, away, bars } = obsidian();
		const jolt = (selector: string, already = false): boolean => {
			away.toggle('is-hidden-nav', already);
			let check = (): void => {};
			keepBarsThroughPageJolt(document.querySelector(selector), bars, (fn) => { check = fn; });
			away.add('is-hidden-nav');
			check();
			return bars.hidden();
		};
		assert.equal(jolt('i'), false);
		assert.equal(jolt('i', true), true);
		assert.equal(jolt('.rv-locator-scroll'), true);
		assert.equal(jolt('p'), true);
	});

	it('leaves with a fade when the page is gone, and stays if it comes right back', async () => {
		const { window } = new JSDOM('<body></body>', { pretendToBeVisual: true });
		const nav = new NavSelector(() => {}, window.document as unknown as Document, () => 3);
		const hub: NavState = { surface: 'hub', path: '', accent: '' };
		const root = (): Element | null => window.document.querySelector('.rv-nav');
		nav.show(hub);
		const first = root();
		nav.leave();
		assert.equal(first?.classList.contains('is-away'), true);
		nav.show(hub);
		assert.equal(root(), first);
		assert.equal(first?.classList.contains('is-away'), false);
		nav.leave();
		await new Promise((resolve) => { setTimeout(resolve, 340); });
		assert.equal(root(), null);
		window.close();
	});
});

describe('a map that was closed stays closed', () => {
	it('clears every flag and what was parked, from each way of closing', () => {
		assert.match(body('	private forgetMap()'), /hubMapOpen = false;\s*this\.noteMapOpen = false;[\s\S]*this\.dropParkedMap\(\);/);
		for (const name of ['	hideSplitMap(): void', '	toggleCardEarth(path: string)', '	async openMapSoon(path?: string)', '	carryMapToOpenedFile(file: TFile)']) assert.match(body(name), /this\.forgetMap\(\);/, name);
	});

	it('is not opened again by a handoff that was still waiting, or by going back', () => {
		assert.match(body('	private settleNoteMap('), /if \(!this\.hubMapOpen && !this\.noteMapOpen\) return;[\s\S]*this\.noteMapOpen = true;/);
		assert.match(body('	landHistoryHubMap('), /if \(!this\.hubMapOpen && !this\.noteMapOpen\) \{[^}]*this\.dropParkedMap\(\);\s*return;/);
	});
});

it('draws the dashboard box with no line, and the hub list with no box', () => {
	assert.match(css, /\.rv-dashboard \.callout\[data-callout="quote"\]:not\(\.rv-locator-return-suggestions\) \{\s*padding: 12px;\s*border: 0;/);
	assert.match(css, /\.callout\[data-callout="rv"\] \{\s*border: 1px solid color-mix\(in srgb, var\(--text-normal\) 22%, transparent\);/);
	assert.match(css, /\.bases-view:has\(\.rv-locator-glancable\) \{\s*border: 0 !important;/);
	assert.match(css, /\.is-under-lead:not\(\.is-map-fullscreen\)[^{]*\{\s*padding-top: 6px;/);
});
