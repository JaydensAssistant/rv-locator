import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { describe, it } from 'node:test';
import { decorateAttemptLog, isLogCalloutTitle } from '../src/attempt-digest';
import { GLANCE_MATCH_SCOPE, glanceRecordFromNote, matchesGlanceQuery, parseGlanceQuery } from '../src/glance-search';
import { refillKeepingFocus } from '../src/keep-focus';
import { EditAttributesModal, NewRvIdentityModal, type NewRvIdentity } from '../src/new-rv-modal';
import { applyReadingPlace, noteReadingScroller } from '../src/reading-anchor';
import { stampAgeCount } from '../src/dates';
import { applyLiveUrgency, decorateNoteChrome, revealAttemptLogWhenReady, type NoteChromeHost } from '../src/note-chrome';
import { shouldHideStatusBar } from '../src/status-bar';
import { refreshStampAgeLabels } from '../src/rv-note-view';
import { DEFAULT_SETTINGS } from '../src/types';
import { decorateReadingSurface, decorateVisitControls, refitItemStrip, rehoistVisitNotes, stripContentBudget, visitLayoutMissing } from '../src/visit-controls';
import { clearVisitNoteCaches, installVisitNoteRelease, mountVisitNotesInSection, releaseVisitNoteCaret, setActiveVisitNote } from '../src/visit-notes-field';
import { SUGGEST_MATCH_LIMIT, mountAlwaysChevron, suggestionListenerCount } from '../src/suggest-field';
import { expandCallout } from '../src/callout-fold';
import { emptyShare } from '../src/catalog';
import { mountSlotChoice } from '../src/override-modal';
import { LiteraturePromptModal } from '../src/visit-modals';
import { armVisitNoteFocus, blurNoteTitle, layoutVisitNotes, placeVisitNoteFocus } from '../src/visit-display';
import { correctedStrokePx, pinBadgeStroke } from '../src/glancable-view';
import { applyNoteMapFrame, placeGlanceStage } from '../src/hub-layout';
import { ancestorTileBackground, RvMapView, tileReady, unloadedAncestorTile } from '../src/map-view';
import type { MapPin } from '../src/map-pins';
import { popupClearOfChrome } from '../src/map-pins';
import { contentBottom, fillToastText, placeBottomToast, toastBottomOffset, toastLineParts, watchBottomToast } from '../src/chrome-inset';
import { coveredCampaignFor } from '../src/schedule';
import { maskStampText, maskTitleElement, rvDisplayTitle } from '../src/stamp-mask';
import { tileKey } from '../src/tile-index';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
const { window } = dom;
const hostGlobals = globalThis as typeof globalThis & Record<string, unknown>;
hostGlobals.window = window;
hostGlobals.document = window.document;
hostGlobals.HTMLElement = window.HTMLElement;
hostGlobals.HTMLInputElement = window.HTMLInputElement;
hostGlobals.HTMLTextAreaElement = window.HTMLTextAreaElement;
hostGlobals.HTMLButtonElement = window.HTMLButtonElement;
hostGlobals.HTMLAnchorElement = window.HTMLAnchorElement;
hostGlobals.Element = window.Element;
hostGlobals.Node = window.Node;
hostGlobals.NodeFilter = window.NodeFilter;
hostGlobals.Document = window.Document;
hostGlobals.requestAnimationFrame = window.requestAnimationFrame.bind(window);
hostGlobals.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);

const proto = window.HTMLElement.prototype as HTMLElement & Record<string, (...args: never[]) => unknown>;
proto.addClass = function addClass(this: HTMLElement, cls: string) {
	this.classList.add(...cls.split(/\s+/).filter(Boolean));
};
proto.removeClass = function removeClass(this: HTMLElement, cls: string) {
	this.classList.remove(...cls.split(/\s+/).filter(Boolean));
};
proto.hasClass = function hasClass(this: HTMLElement, cls: string) {
	return this.classList.contains(cls);
};
proto.toggleClass = function toggleClass(this: HTMLElement, cls: string, force?: boolean) {
	this.classList.toggle(cls, force);
};
proto.empty = function empty(this: HTMLElement) {
	this.replaceChildren();
};
proto.setText = function setText(this: HTMLElement, text: string) {
	this.textContent = text;
};
proto.setAttr = function setAttr(this: HTMLElement, name: string, value: string) {
	this.setAttribute(name, value);
};
proto.createEl = function createEl(this: HTMLElement, tag: string, spec?: string | { cls?: string; text?: string; href?: string; attr?: Record<string, string> }) {
	const el = this.ownerDocument.createElement(tag);
	if (typeof spec === 'string') el.className = spec;
	else if (spec) {
		if (spec.cls) el.className = spec.cls;
		if (spec.text) el.textContent = spec.text;
		if (spec.href) el.setAttribute('href', spec.href);
		if (spec.attr) {
			for (const [key, value] of Object.entries(spec.attr)) el.setAttribute(key, value);
		}
	}
	this.appendChild(el);
	return el;
};
proto.createSpan = function createSpan(this: HTMLElement, spec?: string | { cls?: string; text?: string; attr?: Record<string, string> }) {
	return this.createEl('span', typeof spec === 'string' ? { cls: spec } : spec);
};
proto.createDiv = function createDiv(this: HTMLElement, spec?: string | { cls?: string; text?: string }) {
	return this.createEl('div', typeof spec === 'string' ? { cls: spec } : spec);
};

const LONG = 'Mon, 10:40am — Oct 6, 2025 · «book» «Enjoy Life Forever!—An Interactive Bible Course» · «film» «Why Study the Bible When Life Is Hard and Long» · «lesson» «01 How Can the Bible Help You Understand a Very Long Lesson Title»';

function chromeHost(frontmatter: Record<string, unknown>, writes: { count: number }): NoteChromeHost {
	return {
		frontmatter: () => frontmatter,
		settings: { ...DEFAULT_SETTINGS, distanceTest: true },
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
		setAddress: () => { writes.count += 1; },
		openMap: () => {},
		openCompanion: () => {},
		campaignMark: () => null,
		noteTitle: () => 'Long Titles',
		renameNote: () => {},
		mapOpen: () => false,
		ghostIcon: () => null,
	};
}

function visitRoot(headingText: string, note: string | null, logTitle: string): HTMLElement {
	const root = window.document.createElement('div');
	root.className = 'markdown-rendered rv-dashboard';
	root.innerHTML = `
		<h5>${headingText}</h5>
		${note == null ? '' : `<p>${note}</p>`}
		<div class="callout" data-callout="example">
			<div class="callout-title"><div class="callout-title-inner">Return Suggestions</div></div>
			<div class="callout-content">
				<div class="callout" data-callout="note">
					<div class="callout-title"><div class="callout-title-inner">${logTitle}</div></div>
					<div class="callout-content">
						<ul><li>Mon, 10:40am — Oct 6, 2025 — success — covered Convention</li></ul>
					</div>
				</div>
			</div>
		</div>`;
	return root;
}

describe('smoke layout', () => {
	it('accepts Log and Attempt Log as the same callout', () => {
		assert.equal(isLogCalloutTitle('Log'), true);
		assert.equal(isLogCalloutTitle('Attempt Log'), true);
		assert.equal(isLogCalloutTitle('Return Suggestions'), false);
	});

	it('keeps rendered ages as Nd', () => {
		const today = new Date(2026, 9, 11, 12, 0, 0);
		assert.equal(stampAgeCount('Mon, 10:40am — Oct 6, 2025 40 days ago', today), '370d');
		assert.equal(stampAgeCount('Sat, 10:40am — Oct 11, 2026 Today', today), '0d');
	});

	it('hides the status bar only for the note class or a standalone base', () => {
		assert.equal(shouldHideStatusBar(false, false, false), false);
		assert.equal(shouldHideStatusBar(false, true, false), false);
		assert.equal(shouldHideStatusBar(false, true, true), true);
		assert.equal(shouldHideStatusBar(true, false, false), true);
	});

	it('replaces the raw visit heading with one row, a note box, and a first campaign chip', () => {
		const root = visitRoot(LONG, 'Showed the video and started lesson 1.', 'Log');
		decorateAttemptLog(root);
		decorateVisitControls(root, () => 1, () => {});
		decorateVisitControls(root, () => 1, () => {});
		const heading = root.querySelector('h5');
		assert.ok(heading);
		const source = heading?.querySelector('.rv-stamp-source');
		assert.ok(source);
		assert.match(source?.textContent ?? '', /Enjoy Life Forever/);
		const visible = heading?.cloneNode(true) as HTMLElement;
		visible.querySelector('.rv-stamp-source')?.remove();
		assert.equal((visible.textContent ?? '').includes('2025'), false);
		assert.equal((visible.textContent ?? '').includes('«'), false);
		assert.match(visible.querySelector('.rv-stamp-when')?.textContent ?? '', /Mon, 10:40am/);
		assert.match(visible.querySelector('.rv-stamp-count')?.textContent ?? '', /^\d+d$/);
		assert.equal(heading?.querySelectorAll('.rv-stamp-row').length, 1);
		const strip = heading?.nextElementSibling;
		assert.equal(strip?.classList.contains('rv-item-strip'), true);
		assert.equal(root.querySelector('.rv-visit-note-box'), null);
		assert.equal(strip?.classList.contains('is-ghost'), false);
		const chips = strip?.querySelectorAll('.rv-item') ?? [];
		assert.equal(chips.length, 4);
		assert.match(chips[0]?.textContent ?? '', /Convention/);
		const types = strip?.querySelectorAll('.rv-type') ?? [];
		assert.ok(types.length >= 1);
		for (const type of Array.from(types)) assert.match(type.textContent ?? '', /^ (Video|Study)$/);
		assert.equal(strip?.nextElementSibling?.textContent, 'Showed the video and started lesson 1.');
		assert.equal(root.querySelectorAll('.rv-item-strip').length, 1);
		assert.equal(root.querySelector('.callout[data-callout="note"]')?.classList.contains('rv-locator-attempt-log'), true);
		assert.ok(root.querySelector('.rv-log-covered'));
		assert.match(root.querySelector('.rv-locator-attempt-log li')?.textContent ?? '', /success —/);
		const today = new Date();
		refreshStampAgeLabels(root, today);
		assert.match(heading?.querySelector('.rv-stamp-count')?.textContent ?? '', /^\d+d$/);
		assert.equal((heading?.querySelector('.rv-stamp-count')?.textContent ?? '').includes('days'), false);
	});

	it('hoists the note box out of the heading wrapper and backfills a campaign chip from a separate log', () => {
		const preview = window.document.createElement('div');
		preview.className = 'markdown-preview-view';
		const headingHost = window.document.createElement('div');
		headingHost.className = 'el-h5';
		headingHost.innerHTML = `<h5>${LONG}</h5>`;
		const note = window.document.createElement('div');
		note.className = 'el-p';
		note.innerHTML = '<p>Showed the video and started lesson 1.</p>';
		const log = window.document.createElement('div');
		log.className = 'callout';
		log.dataset.callout = 'note';
		log.innerHTML = `<div class="callout-title"><div class="callout-title-inner">Log</div></div><div class="callout-content"><ul><li>Mon, 10:40am — Oct 6, 2025 — success — covered Convention</li></ul></div>`;
		preview.append(headingHost, note);
		decorateVisitControls(headingHost, () => 1, () => {});
		assert.equal(headingHost.nextElementSibling, note);
		preview.append(log);
		decorateVisitControls(log, () => 1, () => {});
		assert.equal(note.parentElement, preview);
		assert.equal(headingHost.contains(note), false);
		assert.equal(note.querySelector('p')?.textContent, 'Showed the video and started lesson 1.');
		const first = headingHost.querySelector('.rv-item-strip .rv-item');
		assert.equal(first?.classList.contains('is-campaign'), true);
		assert.match(first?.textContent ?? '', /Convention/);
		assert.equal(headingHost.contains(log), false);
	});

	it('pulls a live-preview note line into the same box as the strip', () => {
		const editor = window.document.createElement('div');
		editor.className = 'cm-editor';
		const line = window.document.createElement('div');
		line.className = 'cm-line';
		line.innerHTML = `<h5>${LONG}</h5>`;
		const note = window.document.createElement('div');
		note.className = 'cm-line';
		note.textContent = 'Showed the video and started lesson 1.';
		const log = window.document.createElement('div');
		log.className = 'callout';
		log.dataset.callout = 'note';
		log.innerHTML = `<div class="callout-title"><div class="callout-title-inner">Log</div></div><div class="callout-content"><ul><li>Mon, 10:40am — Oct 6, 2025 — success — covered Convention</li></ul></div>`;
		editor.append(line, note, log);
		decorateVisitControls(line, () => 1, () => {});
		decorateVisitControls(log, () => 1, () => {});
		assert.equal(line.nextElementSibling, note);
		assert.equal(note.parentElement, editor);
		assert.match(line.querySelector('.rv-item.is-campaign')?.textContent ?? '', /Convention/);
	});

	it('reparents a scroller when its previous stage is disconnected', () => {
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const scroll = window.document.createElement('div');
		const orphan = window.document.createElement('div');
		orphan.appendChild(scroll);
		const stage = placeGlanceStage(root, scroll, null);
		assert.equal(stage.parentElement, root);
		assert.equal(scroll.parentElement, stage);
		stage.remove();
		assert.equal(stage.isConnected, false);
		const again = placeGlanceStage(root, scroll, stage);
		assert.equal(again, stage);
		assert.equal(stage.parentElement, root);
		assert.equal(scroll.parentElement, stage);
		assert.equal(root.querySelectorAll('.rv-locator-stage').length, 1);
	});

	it('keeps a parent tile until the new tile has pixels, and zooms a stack from the floored zoom', () => {
		const srcs = new Map<string, string>([[tileKey(11, 1, 2), 'https://tiles.example/old.png']]);
		const parent = ancestorTileBackground(12, 3, 5, srcs);
		assert.equal(parent?.url, 'https://tiles.example/old.png');
		assert.equal(parent?.size, '200% 200%');
		assert.equal(ancestorTileBackground(12, 0, 0, new Map()), null);
		const img = window.document.createElement('img');
		img.classList.add('is-ready');
		assert.equal(tileReady(img), false);
		const map = readFileSync('src/map-view.ts', 'utf8');
		assert.match(map, /const buffer = 2/);
		assert.match(map, /is-holding/);
		assert.match(map, /if \(!visibleReady\) return;/);
		assert.match(map, /Math\.floor\(this\.zoom\)/);
		assert.match(map, /addEventListener\('pointerup'/);
		assert.match(map, /zoomToRevealPin\(zed\)/);
	});

	it('drops the padded visit card and keeps the item strip or the ghost header', () => {
		const filled = visitRoot(LONG, 'Showed the video and started lesson 1.', 'Log');
		decorateVisitControls(filled, () => 1, () => {});
		const filledStrip = filled.querySelector('.rv-item-strip');
		assert.equal(filled.querySelector('.rv-visit-note-box'), null);
		assert.equal(filledStrip?.classList.contains('is-ghost'), false);
		const titles = Array.from(filledStrip?.querySelectorAll('.rv-item') ?? []).map((node) => node.textContent ?? '');
		assert.ok(titles.some((text) => /Enjoy Life Forever/.test(text)));
		assert.ok(titles.some((text) => /Why Study the Bible/.test(text)));
		assert.ok(titles.some((text) => /How Can the Bible Help You/.test(text)));
		assert.equal(filled.querySelector('p')?.textContent, 'Showed the video and started lesson 1.');
		assert.equal(filled.querySelector('h5')?.nextElementSibling, filledStrip);

		const empty = visitRoot('Tue, 6:15pm — Aug 12, 2026', 'Nobody answered.', 'Log');
		decorateVisitControls(empty, () => null, () => {});
		const ghost = empty.querySelector('.rv-item-strip');
		assert.equal(ghost?.classList.contains('is-ghost'), true);
		assert.equal(ghost?.childElementCount, 0);
		assert.doesNotMatch(ghost?.textContent ?? '', /Literature|Video|Study/);
		assert.equal(empty.querySelector('p')?.textContent, 'Nobody answered.');
		assert.equal(empty.querySelector('.rv-visit-note-box'), null);

		const css = readFileSync('styles.css', 'utf8');
		const boxRule = css.match(/\.rv-visit-note-box \{([^}]*)\}/)?.[1] ?? '';
		assert.match(boxRule, /background:\s*transparent/);
		assert.match(boxRule, /border:\s*0/);
		assert.doesNotMatch(boxRule, /border-radius:\s*8px/);
		assert.doesNotMatch(boxRule, /border:\s*1px/);
		const noteRule = css.match(/\.rv-visit-note-box > :is\(p, div, \.el-p, blockquote\):not\(\.rv-item-strip\) \{([^}]*)\}/)?.[1] ?? '';
		assert.match(noteRule, /padding:\s*0/);
		assert.doesNotMatch(noteRule, /padding:\s*7px/);
		assert.equal(css.includes('.rv-visit-note-box textarea'), false);
		assert.match(css, /\.theme-light textarea\.rv-native-notes-area/);
		assert.match(css, /\.theme-dark textarea\.rv-native-notes-area/);
		assert.match(css, /h5\.rv-visit-stamp[\s\S]*margin-bottom:\s*0/);
		assert.match(css, /padding:\s*0 12px/);
		assert.doesNotMatch(css, /\.rv-item-strip\.is-ghost \{[^}]*display:\s*none/);
		assert.match(css, /\.rv-item-strip\.is-ghost \{[^}]*display:\s*flex !important/);
		assert.match(css, /\.rv-item-strip\.is-ghost \{[^}]*height:\s*8px !important/);
		assert.match(css, /\.rv-item-strip\.is-ghost \{[^}]*padding:\s*0 !important/);
	});

	it('keeps an empty visit strip in the tree and collapses it', () => {
		const root = visitRoot('Tue, 6:15pm — Aug 12, 2026', null, 'Attempt Log');
		decorateVisitControls(root, () => null, () => {});
		assert.equal(root.querySelector('.rv-stamp-when')?.textContent, 'Tue, 6:15pm');
		const strip = root.querySelector('.rv-item-strip');
		assert.equal(strip?.classList.contains('is-ghost'), true);
		assert.equal(strip?.previousElementSibling?.tagName, 'H5');
		assert.equal(root.querySelector('.rv-visit-note-box'), null);
		assert.equal(strip?.childElementCount, 0);
	});

	it('measures a visit strip from the parent content width, not the padded preview', () => {
		const parent = window.document.createElement('div');
		parent.style.paddingLeft = '24px';
		parent.style.paddingRight = '24px';
		const strip = window.document.createElement('div');
		strip.className = 'rv-item-strip';
		parent.appendChild(strip);
		window.document.body.appendChild(parent);
		Object.defineProperty(parent, 'clientWidth', { configurable: true, get: () => 408 });
		assert.equal(stripContentBudget(strip), 360);
		strip.classList.add('is-ghost');
		assert.equal(stripContentBudget(strip), 0);
		parent.remove();
	});

	it('commits an address edit once when change and blur both fire', () => {
		const writes = { count: 0 };
		const root = window.document.createElement('div');
		root.innerHTML = `<div class="callout" data-callout="quote"><div class="callout-title"><div class="callout-title-inner">RV Dashboard</div></div><div class="callout-content"><p><strong>Hub:</strong> <strong>Address:</strong> <a href="#">🗺️</a></p></div></div>`;
		const data = {
			cssclasses: ['rv-dashboard'],
			Hub: ['[[Return Visits Hub]]'],
			Address: '10 Oak Hammock Ln',
			Status: 'Active',
			Priority: 1,
		};
		decorateNoteChrome(root, 'RVs/Long Titles.md', chromeHost(data, writes));
		const input = root.querySelector('input.rv-address-input');
		assert.ok(input instanceof window.HTMLInputElement);
		input.value = '11 Oak Hammock Ln';
		input.dispatchEvent(new window.Event('change'));
		input.dispatchEvent(new window.Event('blur'));
		assert.equal(writes.count, 1);
		const paragraph = root.querySelector('p.rv-hub-owned');
		assert.ok(paragraph?.querySelector('.rv-hub-add'));
		assert.ok(paragraph?.querySelector('button.rv-copy-address'));
		assert.equal(paragraph?.querySelectorAll('a.rv-map-button').length, 0);
	});

	it('gives the address copy button the same squircle as the hub plus above it', () => {
		const css = readFileSync('styles.css', 'utf8');
		const style = window.document.createElement('style');
		style.textContent = css;
		window.document.head.appendChild(style);
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		root.innerHTML = `<div class="callout" data-callout="quote"><div class="callout-content"><p><strong>Hub:</strong> <strong>Address:</strong> 10 Oak Hammock Ln</p></div></div>`;
		window.document.body.appendChild(root);
		const data = {
			cssclasses: ['rv-dashboard'],
			Hub: ['[[Return Visits Hub]]'],
			Address: '10 Oak Hammock Ln',
			Status: 'Active',
			Priority: 1,
		};
		decorateNoteChrome(root, 'RVs/Long Titles.md', chromeHost(data, { count: 0 }));
		const plus = root.querySelector('.rv-hub-add');
		const copy = root.querySelector('button.rv-copy-address');
		assert.ok(plus instanceof window.HTMLElement);
		assert.ok(copy instanceof window.HTMLElement);
		assert.equal(plus.classList.contains('rv-note-slot'), true);
		assert.equal(copy.classList.contains('rv-note-slot'), true);
		const box = (node: HTMLElement): string[] => {
			const computed = window.getComputedStyle(node);
			return [computed.width, computed.height, computed.borderRadius, computed.backgroundColor, computed.borderTopWidth, computed.borderTopStyle, computed.borderTopColor, computed.borderRightWidth, computed.borderBottomWidth, computed.borderLeftWidth];
		};
		const paint = (theme: string): void => {
			window.document.documentElement.className = theme;
			assert.deepEqual(box(plus), box(copy), theme || 'default');
		};
		paint('');
		paint('theme-light');
		paint('theme-dark');
		assert.match(css, /\.rv-dashboard p\.rv-hub-owned \.rv-note-slot \{[^}]*border-radius:\s*4px !important/);
		assert.match(css, /\.rv-dashboard \.rv-note-slot \{[^}]*corner-shape:\s*squircle/);
		assert.match(css, /\.rv-note-slot:hover,\s*\n\.rv-note-slot:focus,\s*\n\.rv-note-slot:focus-visible,\s*\n\.rv-note-slot:active \{/);
		root.remove();
		style.remove();
		window.document.documentElement.className = '';
	});

	it('hangs Return Suggestions text past a bullet that stays on the content edge', async () => {
		const css = readFileSync('styles.css', 'utf8');
		assert.match(css, /\.callout\.rv-locator-return-suggestions li::before[\s\S]*?left:\s*0;/);
		assert.match(css, /padding-inline-start:\s*calc\(0\.55em \+ max\(0\.55em, 8px\)\) !important/);
		const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="file://${path.join(process.cwd(), 'styles.css')}"><style>body{width:360px;margin:0;font-size:16px}.callout-content{width:220px}</style></head><body class="is-phone"><div class="callout rv-locator-return-suggestions"><div class="callout-content"><ul><li id="try">Try: Wednesday morning (1/1) and the wrapped continuation starts with the first word of the text</li><li id="untried">Untried: Thursday evening (1/1) also wraps onto a second line under the words</li></ul></div></div><pre id="out"></pre><script>
function measure(id, theme) {
  const li = document.getElementById(id);
  const box = getComputedStyle(li);
  const before = getComputedStyle(li, '::before');
  const liRect = li.getBoundingClientRect();
  const bulletLeft = liRect.left + (parseFloat(before.left) || 0);
  const bulletWidth = parseFloat(before.width) || 0;
  const range = document.createRange();
  range.selectNodeContents(li);
  const rects = Array.from(range.getClientRects());
  const textStart = rects[0] ? rects[0].left : -1;
  const continuation = rects.length > 1 ? rects[rects.length - 1].left : -1;
  return { theme, id, gap: textStart - (bulletLeft + bulletWidth), textStart, continuation, lines: rects.length, bulletLeft, liLeft: liRect.left, bulletTop: liRect.top + (parseFloat(before.top) || 0), lineTop: rects[0] ? rects[0].top : -1, beforePos: before.position };
}
function all(theme) {
  document.documentElement.className = theme;
  document.body.className = 'is-phone ' + theme;
  return ['try', 'untried'].map((id) => measure(id, theme));
}
document.getElementById('out').textContent = JSON.stringify(all('theme-dark').concat(all('theme-light')));
</script></body></html>`;
		const file = path.join(tmpdir(), 'rv-suggestion-bullets.html');
		writeFileSync(file, html);
		const chromeOut = await new Promise<string>((resolve, reject) => {
			const child = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${path.join(tmpdir(), 'rv-bullet-chrome')}`, '--dump-dom', file], { stdio: ['ignore', 'pipe', 'pipe'] });
			let out = '';
			let err = '';
			const timer = setTimeout(() => {
				child.kill('SIGKILL');
				reject(new Error(err.slice(-400) || 'chrome produced no measurement'));
			}, 12000);
			child.stdout?.on('data', (chunk: Buffer) => {
				out += chunk.toString();
				if (!out.includes('</pre>')) return;
				clearTimeout(timer);
				child.kill('SIGKILL');
				resolve(out);
			});
			child.stderr?.on('data', (chunk: Buffer) => { err += chunk.toString(); });
			child.on('exit', () => {
				if (!out.includes('</pre>')) return;
				clearTimeout(timer);
				resolve(out);
			});
		});
		const match = chromeOut.match(/<pre id="out">([\s\S]*?)<\/pre>/);
		assert.ok(match, 'chrome produced no measurement');
		const rows = JSON.parse(match[1].replace(/&quot;/g, '"')) as Array<{ theme: string; id: string; gap: number; textStart: number; continuation: number; lines: number; bulletLeft: number; liLeft: number; bulletTop: number; lineTop: number; beforePos: string }>;
		assert.equal(rows.length, 4);
		for (const row of rows) {
			assert.ok(row.gap >= 6, `${row.theme} ${row.id} gap ${row.gap}`);
			assert.ok(row.lines >= 2, `${row.theme} ${row.id} lines`);
			assert.ok(Math.abs(row.continuation - row.textStart) < 0.6, `${row.theme} ${row.id} hang`);
			assert.ok(Math.abs(row.bulletLeft - row.liLeft) < 0.6, `${row.theme} ${row.id} bullet edge`);
			assert.ok(Math.abs(row.bulletTop - row.lineTop) < 2, `${row.theme} ${row.id} bullet top`);
			assert.equal(row.beforePos, 'absolute');
		}
	});

	it('opens the override day and daypart list with the Lit picker', () => {
		const css = readFileSync('styles.css', 'utf8');
		const style = window.document.createElement('style');
		style.textContent = css;
		window.document.head.appendChild(style);
		const source = readFileSync('src/override-modal.ts', 'utf8');
		assert.match(source, /mountAlwaysChevron/);
		assert.doesNotMatch(source, /addDropdown/);
		const modal = window.document.createElement('div');
		modal.className = 'modal rv-locator-modal';
		modal.style.width = '360px';
		const litHost = window.document.createElement('div');
		litHost.className = 'setting-item-control';
		const litInput = window.document.createElement('input');
		litHost.appendChild(litInput);
		const dayHost = window.document.createElement('div');
		dayHost.className = 'rv-slot-when';
		modal.append(litHost, dayHost);
		window.document.body.className = 'is-phone';
		window.document.body.appendChild(modal);
		mountAlwaysChevron(litInput, () => ['Tract', 'Bible'], () => {}, undefined, undefined, { picked: () => ['Tract'] });
		let day = 'Sun';
		let part = 'Evening (After 4:30pm)';
		mountSlotChoice(dayHost, 'Day', () => day, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], (value) => { day = value; });
		mountSlotChoice(dayHost, 'Daypart', () => part, ['Morning (Before 12pm)', 'Afternoon (12pm–4:29pm)', 'Evening (After 4:30pm)'], (value) => { part = value; });
		const open = (host: HTMLElement): HTMLElement => {
			const chevron = host.querySelector('button.rv-suggest-chevron');
			assert.ok(chevron instanceof window.HTMLButtonElement);
			chevron.click();
			const panel = host.querySelector('.rv-suggest-panel');
			assert.ok(panel instanceof window.HTMLElement);
			return panel;
		};
		const snapshot = (panel: HTMLElement): string[] => {
			const row = panel.querySelector('.rv-suggest-option');
			const checked = panel.querySelector('.rv-suggest-option.is-checked');
			assert.ok(row instanceof window.HTMLElement);
			assert.ok(checked instanceof window.HTMLElement);
			const panelStyle = window.getComputedStyle(panel);
			const rowStyle = window.getComputedStyle(row);
			const checkedStyle = window.getComputedStyle(checked);
			return [panel.classList.contains('rv-suggest-panel') ? 'rv-suggest-panel' : '', panelStyle.borderTopLeftRadius, panelStyle.borderTopRightRadius, panelStyle.backgroundColor, rowStyle.height, checkedStyle.backgroundColor, checkedStyle.color];
		};
		const dayControl = dayHost.querySelector('.setting-item-control');
		const partControl = dayHost.querySelectorAll('.setting-item-control')[1];
		assert.ok(dayControl instanceof window.HTMLElement);
		assert.ok(partControl instanceof window.HTMLElement);
		const hosts = [litHost, dayControl, partControl];
		const close = (host: HTMLElement): void => {
			const chevron = host.querySelector('button.rv-suggest-chevron');
			assert.ok(chevron instanceof window.HTMLButtonElement);
			chevron.click();
		};
		for (const theme of ['', 'theme-light', 'theme-dark']) {
			window.document.documentElement.className = theme;
			const shots = hosts.map((host) => {
				const shot = snapshot(open(host));
				close(host);
				return shot;
			});
			assert.deepEqual(shots[1], shots[0], theme || 'default');
			assert.deepEqual(shots[2], shots[0], theme || 'default');
		}
		const dayPanel = open(dayControl);
		const tuesday = Array.from(dayPanel.querySelectorAll('.rv-suggest-option')).find((node) => node.textContent === 'Tue');
		assert.ok(tuesday instanceof window.HTMLElement);
		tuesday.click();
		assert.equal(day, 'Tue');
		modal.remove();
		style.remove();
		window.document.body.className = '';
		window.document.documentElement.className = '';
	});

	it('hoists note sections that render before the heading, including a list, and again after a scroll re-render', () => {
		const preview = window.document.createElement('div');
		preview.className = 'markdown-preview-view';
		const sizer = window.document.createElement('div');
		sizer.className = 'markdown-preview-sizer';
		const headingSection = window.document.createElement('div');
		headingSection.className = 'markdown-preview-section';
		headingSection.innerHTML = `<div class="el-h5"><h5>${LONG}</h5></div>`;
		const first = window.document.createElement('div');
		first.className = 'markdown-preview-section';
		first.innerHTML = '<div class="el-p"><p>Showed the video and started lesson 1.</p></div>';
		const second = window.document.createElement('div');
		second.className = 'markdown-preview-section';
		second.innerHTML = '<div class="el-p"><p>Tuesday evenings work best for her.</p></div>';
		const list = window.document.createElement('div');
		list.className = 'markdown-preview-section';
		list.innerHTML = '<ul class="el-ul"><li>Keep going</li></ul>';
		sizer.append(headingSection, first, second, list);
		preview.append(sizer);
		decorateVisitControls(second, () => 4, () => {});
		decorateVisitControls(first, () => 3, () => {});
		decorateVisitControls(headingSection, () => 2, () => {});
		decorateVisitControls(list, () => 5, () => {});
		assert.equal(headingSection.querySelector('.rv-visit-note-box'), null);
		assert.equal(first.parentElement, sizer);
		assert.equal(second.parentElement, sizer);
		assert.equal(list.parentElement, sizer);
		assert.equal(first.querySelector('p')?.textContent, 'Showed the video and started lesson 1.');
		assert.equal(second.querySelector('p')?.textContent, 'Tuesday evenings work best for her.');
		assert.equal(list.querySelector('li')?.textContent, 'Keep going');
		const fresh = window.document.createElement('div');
		fresh.className = 'markdown-preview-section';
		fresh.innerHTML = '<div class="el-p"><p>Showed the video and started lesson 1.</p></div>';
		sizer.append(fresh);
		decorateVisitControls(fresh, () => 6, () => {});
		assert.equal(fresh.parentElement, sizer);
		assert.equal(headingSection.querySelector('.callout'), null);
	});

	it('hoists sibling paragraphs in the real preview sizer, including a paragraph that renders later', () => {
		const preview = window.document.createElement('div');
		preview.className = 'markdown-preview-view';
		const sizer = window.document.createElement('div');
		sizer.className = 'markdown-preview-sizer markdown-preview-section';
		const heading = window.document.createElement('div');
		heading.className = 'el-h5';
		heading.innerHTML = '<h5>Sun, 9:05am — Oct 11, 2026</h5>';
		sizer.append(heading);
		preview.append(sizer);
		decorateVisitControls(heading, () => 2, () => {}, () => 'Convention');
		const late = window.document.createElement('div');
		late.className = 'el-p';
		late.innerHTML = '<p>Showed the video and started lesson 1.</p>';
		const more = window.document.createElement('div');
		more.className = 'el-p';
		more.innerHTML = '<p>Tuesday evenings work best for her.</p>';
		const list = window.document.createElement('div');
		list.className = 'el-ul';
		list.innerHTML = '<ul><li>Keep going</li></ul>';
		sizer.append(late, more, list);
		rehoistVisitNotes(preview);
		assert.equal(preview.querySelector('.rv-visit-note-box'), null);
		assert.equal(late.parentElement, sizer);
		assert.equal(more.parentElement, sizer);
		assert.equal(list.parentElement, sizer);
		assert.equal(preview.querySelector('.is-campaign')?.textContent?.includes('Convention'), true);
		const fresh = window.document.createElement('div');
		fresh.className = 'el-p';
		fresh.innerHTML = '<p>Showed the video and started lesson 1.</p>';
		sizer.append(fresh);
		decorateVisitControls(preview, () => null, () => {}, () => 'Convention');
		assert.equal(fresh.parentElement, sizer);
		assert.ok(preview.querySelector('.is-campaign'));
		const recycled = window.document.createElement('div');
		recycled.className = 'el-h5';
		recycled.innerHTML = '<h5 class="rv-visit-stamp"><span class="rv-stamp-row"><span class="rv-cal">OCT</span><span class="rv-stamp-when">Sun, 9:58am</span><span class="rv-stamp-count">0d</span></span><span class="rv-stamp-source">Sun, 9:58am — Oct 11, 2026</span></h5>';
		const recycledNote = window.document.createElement('div');
		recycledNote.className = 'el-p';
		recycledNote.innerHTML = '<p>Nobody answered.</p>';
		sizer.append(recycled, recycledNote);
		decorateVisitControls(preview, () => null, () => {}, () => '');
		assert.equal(recycled.nextElementSibling, recycledNote);
	});

	it('paints the campaign chip from the note text when the Log is not in the DOM', () => {
		const markdown = [
			`##### ${LONG}`,
			'Showed the video.',
			'',
			'> [!note]- Log',
			'> - Mon, 10:40am — Oct 6, 2025 — success — covered Convention',
			'',
		].join('\n');
		const preview = window.document.createElement('div');
		preview.className = 'markdown-preview-view';
		const section = window.document.createElement('div');
		section.className = 'markdown-preview-section';
		section.innerHTML = `<div class="el-h5"><h5>${LONG}</h5></div>`;
		preview.append(section);
		const when = coveredCampaignFor(markdown, new Date(2025, 9, 6, 10, 40, 0, 0));
		assert.equal(when, 'Convention');
		const shared = [
			'##### Sun, 9:05am — Oct 11, 2026',
			'`INPUT[textArea:sVisit3Notes]`',
			'',
			'##### Sun, 9:05am — Oct 11, 2026',
			'`INPUT[textArea:sVisit1Notes]`',
			'',
			'> - Sun, 9:05am — Oct 11, 2026 — success — Alex',
			'> - Sun, 9:05am — Oct 11, 2026 — success — covered Convention',
		].join('\n');
		const stamp = new Date(2026, 9, 11, 9, 5, 0, 0);
		assert.equal(coveredCampaignFor(shared, stamp, 0), 'Convention');
		assert.equal(coveredCampaignFor(shared, stamp, 1), '');
		decorateVisitControls(section, () => 1, () => {}, () => 'Convention');
		const chip = section.querySelector('.rv-item.is-campaign');
		assert.ok(chip);
		assert.match(chip?.textContent ?? '', /Convention/);
		assert.equal(preview.querySelector('.callout'), null);
	});

	it('sets counter ink on the pill for each palette', () => {
		const root = window.document.createElement('div');
		root.className = 'markdown-preview-view';
		window.document.body.appendChild(root);
		window.document.body.classList.add('theme-light');
		const pill = window.document.createElement('span');
		pill.className = 'rv-stamp-count';
		pill.textContent = '370d';
		root.appendChild(pill);
		const host = chromeHost({
			Priority: 1,
			Status: 'Return visit',
			'Last Spoke': '2020-01-01T10:00:00',
		}, { count: 0 });
		applyLiveUrgency(root, 'RVs/Long Titles.md', { ...host, settings: { ...host.settings, urgencyPalette: 'default' } }, true);
		const traffic = pill.style.getPropertyValue('color');
		assert.equal(pill.style.getPropertyPriority('color'), 'important');
		assert.notEqual(traffic, '');
		applyLiveUrgency(root, 'RVs/Long Titles.md', { ...host, settings: { ...host.settings, urgencyPalette: 'sunset' } }, true);
		const sunset = pill.style.getPropertyValue('color');
		assert.equal(pill.style.getPropertyPriority('color'), 'important');
		assert.notEqual(sunset, traffic);
		root.remove();
	});

	it('finds a loaded ancestor ten zooms up and still returns null for an empty map', () => {
		const srcs = new Map<string, string>([[tileKey(2, 0, 0), 'https://tiles.example/far.png']]);
		const parent = ancestorTileBackground(12, 5, 7, srcs);
		assert.equal(parent?.url, 'https://tiles.example/far.png');
		assert.equal(ancestorTileBackground(12, 0, 0, new Map()), null);
		assert.match(unloadedAncestorTile(12, 5, 7)?.url ?? '', /tile\.openstreetmap\.org\/11\//);
		assert.equal(unloadedAncestorTile(0, 0, 0), null);
	});

	it('clamps a fullscreen card inside the visible window, not only the stage', () => {
		const low = popupClearOfChrome(
			{ x: 180, y: 40 },
			{ width: 280, height: 320 },
			{ width: 390, height: 900 },
			{ left: 0, top: 120, width: 390, height: 640 },
		);
		assert.equal(low.top >= 124, true);
		assert.equal(low.top + 320 <= 120 + 640, true);
		assert.equal(low.left >= 4, true);
		assert.equal(low.left + 280 <= 390 - 56, true);
	});

	it('zooms a count-4 stack at zoom 12 for mouse and touch on the hub map and the map leaf', () => {
		const card = {
			address: '10 Oak Hammock Ln',
			city: 'Orlando',
			study: false,
			spoke: '',
			attempted: '',
			studied: '',
			met: '',
			metWith: '',
			visits: '4',
			studyRatio: '',
			literature: '',
			media: '',
			lessons: [],
		};
		const pins: MapPin[] = [0, 1, 2, 3].map((index) => ({
			path: `RVs/pin-${index}.md`,
			name: index === 0 ? 'Avoid' : `Pin ${index}`,
			lat: 28.54,
			lon: -81.38,
			priority: 4 - index,
			urgency: 1,
			days: 10,
			color: '#d63c3c',
			glyph: '1',
			fresh: false,
			stateIcon: index === 0 ? 'ban' : null,
			shadeIcon: null,
			markText: null,
			rank: index,
			card,
		}));
		const host = {
			settings: { ...DEFAULT_SETTINGS, distanceTest: true },
			mapFocusPath: null,
			listMapPins: () => pins,
			openMapNote: () => {},
			openRoute: async () => {},
			currentMapFix: () => null,
			notifyPin: () => {},
		};
		const hasZoom = (root: HTMLElement, zoom: number): boolean => (
			[...root.querySelectorAll('img.rv-map-tile')].some((img) => img.getAttribute('src')?.includes(`/${zoom}/`) === true)
		);
		const tap = (root: HTMLElement, button: number): void => {
			const pin = root.querySelector('button.rv-map-pin');
			assert.ok(pin instanceof window.HTMLElement);
			assert.equal(pin.querySelector('.rv-pin-stack-count')?.textContent, '4');
			const point = { button, clientX: 20, clientY: 20, bubbles: true };
			pin.dispatchEvent(new window.MouseEvent('pointerdown', point));
			pin.dispatchEvent(new window.MouseEvent('pointerup', point));
			pin.dispatchEvent(new window.MouseEvent('click', point));
		};
		const open = (scope: 'hub' | 'split'): { root: HTMLElement; zoom: () => number; close: () => void } => {
			const root = window.document.createElement('div');
			window.document.body.appendChild(root);
			const map = Object.create(RvMapView.prototype) as RvMapView & { zoom: number; paint: () => void };
			map.contentEl = root;
			map.bindHost(host, scope);
			void map.onOpen();
			map.zoom = 12;
			map.paint();
			return { root, zoom: () => map.zoom, close: () => { void map.onClose(); root.remove(); } };
		};
		const hub = open('hub');
		assert.equal(hub.zoom(), 12);
		assert.equal(hasZoom(hub.root, 12), true);
		tap(hub.root, 0);
		assert.equal(hub.zoom(), 13);
		hub.close();
		const leaf = open('split');
		assert.equal(leaf.zoom(), 12);
		tap(leaf.root, -1);
		assert.equal(leaf.zoom(), 13);
		leaf.close();
	});

	it('RV-196 a lone pin at zoom 12 zooms to 13 and the next tap opens', () => {
		const card = {
			address: '1800 N Orange Ave',
			city: 'Orlando',
			study: false,
			spoke: '',
			attempted: '',
			studied: '',
			met: '',
			metWith: '',
			visits: '1',
			studyRatio: '',
			literature: '',
			media: '',
			lessons: [],
		};
		const pin: MapPin = {
			path: 'People/Eve Carter.md',
			name: 'Eve Carter',
			lat: 28.54,
			lon: -81.38,
			priority: 4,
			urgency: 1,
			days: 10,
			color: '#d63c3c',
			glyph: '1',
			fresh: false,
			stateIcon: null,
			shadeIcon: null,
			markText: null,
			rank: 0,
			card,
		};
		let opened = 0;
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const map = Object.create(RvMapView.prototype) as RvMapView & {
			zoom: number;
			paint: () => void;
			pinTapStamp: number;
		};
		map.contentEl = root;
		map.bindHost({
			settings: { ...DEFAULT_SETTINGS, distanceTest: true },
			mapFocusPath: null,
			listMapPins: () => [pin],
			openMapNote: () => { opened += 1; },
			openRoute: async () => {},
			currentMapFix: () => null,
			notifyPin: () => { opened += 1; },
		}, 'hub');
		void map.onOpen();
		map.zoom = 11;
		map.paint();
		const button = root.querySelector('button.rv-map-pin');
		assert.ok(button instanceof window.HTMLElement);
		assert.equal(button.querySelector('.rv-pin-stack-count'), null);
		const point = { button: 0, clientX: 20, clientY: 20, bubbles: true };
		button.dispatchEvent(new window.MouseEvent('pointerdown', point));
		button.dispatchEvent(new window.MouseEvent('pointerup', point));
		assert.equal(map.zoom, 13);
		assert.equal(root.querySelector('.rv-map-card'), null);
		assert.equal(opened, 0);
		map.pinTapStamp = 0;
		button.dispatchEvent(new window.MouseEvent('pointerdown', point));
		button.dispatchEvent(new window.MouseEvent('pointerup', point));
		assert.equal(map.zoom, 13);
		assert.equal(opened, 1);
		void map.onClose();
		root.remove();
	});

	it('hides the filename stamp in titles and keeps an end ellipsis for hub and address', () => {
		assert.equal(rvDisplayTitle('Maria on Lake Dr 2026-10-11 0905'), 'Maria on Lake Dr');
		assert.equal(rvDisplayTitle('Smoke Pair on Smoke Street 2026-10-11 1149 2'), 'Smoke Pair on Smoke Street 2');
		assert.equal(maskStampText('Maria on Lake Dr 2026-10-11 0905 - Vault', 'Maria on Lake Dr 2026-10-11 0905', 'Maria on Lake Dr'), 'Maria on Lake Dr - Vault');
		const header = window.document.createElement('div');
		header.className = 'view-header-title';
		header.setAttribute('contenteditable', 'true');
		header.textContent = 'Maria on Lake Dr 2026-10-11 0905';
		const inline = window.document.createElement('div');
		inline.className = 'inline-title';
		inline.append(window.document.createTextNode('Maria on Lake Dr 2026-10-11 0905'));
		const status = window.document.createElement('span');
		status.className = 'rv-note-status';
		status.textContent = 'Active';
		inline.append(status);
		const explorer = window.document.createElement('div');
		explorer.className = 'nav-file-title-content';
		explorer.textContent = 'Maria on Lake Dr 2026-10-11 0905';
		const search = window.document.createElement('div');
		search.className = 'search-result-file-title';
		search.textContent = 'Maria on Lake Dr 2026-10-11 0905';
		const suggestion = window.document.createElement('div');
		suggestion.className = 'suggestion-title';
		suggestion.textContent = 'Maria on Lake Dr 2026-10-11 0905';
		const pair = [{ stamped: 'Maria on Lake Dr 2026-10-11 0905', display: 'Maria on Lake Dr' }];
		maskTitleElement(header, pair);
		maskTitleElement(inline, pair);
		maskTitleElement(explorer, pair);
		maskTitleElement(search, pair);
		maskTitleElement(suggestion, pair);
		assert.equal(header.textContent, 'Maria on Lake Dr 2026-10-11 0905');
		assert.equal(inline.textContent, 'Maria on Lake Dr 2026-10-11 0905Active');
		assert.equal(explorer.textContent, 'Maria on Lake Dr 2026-10-11 0905');
		assert.equal(search.textContent, 'Maria on Lake Dr 2026-10-11 0905');
		assert.equal(suggestion.textContent, 'Maria on Lake Dr 2026-10-11 0905');
		const main = readFileSync('src/main.ts', 'utf8');
		assert.doesNotMatch(main, /nav-file-title-content|search-result-file-title|suggestion-title|file-explorer/);
		assert.doesNotMatch(main, /querySelector(?:All)?\([^)]*inline-title/);
		assert.equal(main.includes('view-header-title'), false);
		assert.equal(main.includes('view-header-breadcrumb'), false);
		assert.match(main, /uniqueNewRvTitle\(nativeRvTitle/);
		const chrome = readFileSync('src/note-chrome.ts', 'utf8');
		assert.match(chrome, /link\.textContent = text/);
		assert.doesNotMatch(chrome, /fitEndEllipsis\(link, text\)/);
		assert.match(chrome, /fitEndEllipsis\(label, full\)/);
		assert.doesNotMatch(chrome, /fitMiddleEllipsis/);
		const modals = readFileSync('src/visit-modals.ts', 'utf8') + readFileSync('src/modals.ts', 'utf8') + readFileSync('src/new-rv-modal.ts', 'utf8');
		assert.match(modals, /What publisher came with you\?/);
		assert.equal(modals.includes('Who came with you?'), false);
		const editor = readFileSync('src/visit-modals.ts', 'utf8');
		assert.match(editor, /is-miss-hidden/);
		const map = readFileSync('src/map-view.ts', 'utf8');
		assert.match(map, /resolvePaintedColor\(button, pin\.color/);
		assert.match(map, /event\.button > 0/);
		assert.match(map, /zoomToRevealPin\(zed\)/);
		assert.match(map, /rv-map-tile-back/);
		const css = readFileSync('styles.css', 'utf8');
		assert.match(css, /\.rv-hub-line \{[^}]*grid-template-columns: max-content minmax\(0, 1fr\) 40px/s);
		assert.doesNotMatch(css, /Phone width: the label sits above/);
		assert.match(css, /grid-template-columns: subgrid/);
		assert.doesNotMatch(css, /display:\s*contents/);
		assert.match(css, /\.rv-item-strip\.is-two-line/);
		assert.match(css, /\.rv-locator-modal \.rv-study-toggle \{[^}]*border: 0 !important/s);
		assert.match(css, /position: sticky;\s*\n\tbottom: 0/);
	});

	it('zooms a stack from a touch pointer with a few pixels of jitter', () => {
		const card = {
			address: '10 Oak Hammock Ln',
			city: 'Orlando',
			study: false,
			spoke: '',
			attempted: '',
			studied: '',
			met: '',
			metWith: '',
			visits: '4',
			studyRatio: '',
			literature: '',
			media: '',
			lessons: [],
		};
		const pins: MapPin[] = [0, 1, 2, 3].map((index) => ({
			path: `RVs/jitter-${index}.md`,
			name: `Pin ${index}`,
			lat: 28.54,
			lon: -81.38,
			priority: 4,
			urgency: 1,
			days: 10,
			color: '#d63c3c',
			glyph: '1',
			fresh: false,
			stateIcon: null,
			shadeIcon: null,
			markText: null,
			rank: index,
			card,
		}));
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const map = Object.create(RvMapView.prototype) as RvMapView & { zoom: number; paint: () => void };
		map.contentEl = root;
		map.bindHost({
			settings: { ...DEFAULT_SETTINGS, distanceTest: true },
			mapFocusPath: null,
			listMapPins: () => pins,
			openMapNote: () => {},
			openRoute: async () => {},
			currentMapFix: () => null,
			notifyPin: () => {},
		}, 'hub');
		void map.onOpen();
		map.zoom = 12;
		map.paint();
		assert.ok(root.querySelectorAll('.rv-map-tile-back[data-rv-parent="1"]').length > 0);
		assert.ok((root.querySelector('.rv-map-ground > .rv-map-level')?.childElementCount ?? 0) > 0);
		const pin = root.querySelector('button.rv-map-pin');
		assert.ok(pin instanceof window.HTMLElement);
		const PointerEventCtor = window.PointerEvent ?? window.MouseEvent;
		pin.dispatchEvent(new PointerEventCtor('pointerdown', { button: 0, clientX: 30, clientY: 40, bubbles: true }));
		pin.dispatchEvent(new PointerEventCtor('pointerup', { button: -1, clientX: 32, clientY: 42, bubbles: true }));
		assert.equal(map.zoom, 13);
		void map.onClose();
		root.remove();
	});

	it('keeps a toast above the phone nav and the desktop status bar', () => {
		const phoneNav = { top: 760, bottom: 844, left: 0, right: 390, width: 390, height: 84 };
		assert.equal(contentBottom(844, [phoneNav], 0), 760);
		assert.equal(toastBottomOffset(844, 760), 96);
		assert.equal(844 - 96, 748);
		assert.equal(760 - 748, 12);
		const status = { top: 778, bottom: 800, left: 400, right: 800, width: 400, height: 22 };
		assert.equal(contentBottom(800, [status], 0), 778);
		assert.equal(800 - toastBottomOffset(800, 778) < 778, true);
		assert.equal(contentBottom(844, [], 34), 810);
		assert.equal(contentBottom(844, [phoneNav, { top: 700, bottom: 748, left: 0, right: 390, width: 390, height: 48 }], 0), 700);
		Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
		const nav = window.document.createElement('div');
		nav.className = 'mobile-navbar';
		nav.getBoundingClientRect = () => ({ ...phoneNav, x: 0, y: 760, toJSON() { return phoneNav; } }) as DOMRect;
		window.document.body.appendChild(nav);
		const toast = window.document.createElement('div');
		toast.className = 'rv-nh-toast';
		placeBottomToast(toast);
		assert.equal(toast.style.bottom, '96px');
		nav.remove();
	});

	it('remeasures a toast for half a second and follows the nav as it settles, hides, and shows', async () => {
		Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
		const nav = window.document.createElement('div');
		nav.className = 'mobile-navbar';
		let top = 844;
		let height = 0;
		const box = () => ({ top, bottom: top + height, left: 0, right: 390, width: 390, height, x: 0, y: top, toJSON() { return { top, height }; } });
		nav.getBoundingClientRect = () => box() as DOMRect;
		window.document.body.appendChild(nav);
		const toast = window.document.createElement('div');
		toast.className = 'rv-nh-toast';
		window.document.body.appendChild(toast);
		const stop = watchBottomToast(toast);
		assert.equal(toast.style.bottom, '12px');
		top = 760;
		height = 52;
		await new Promise<void>((resolve) => { window.requestAnimationFrame(() => resolve()); });
		assert.equal(toast.style.bottom, '96px');
		assert.equal(844 - 96 <= 760 - 12, true);
		top = 820;
		height = 0;
		window.document.dispatchEvent(new window.Event('scroll'));
		assert.equal(toast.style.bottom, '12px');
		top = 760;
		height = 52;
		nav.className = 'mobile-navbar is-visible';
		await new Promise<void>((resolve) => { window.requestAnimationFrame(() => resolve()); });
		assert.equal(toast.style.bottom, '96px');
		toast.remove();
		stop();
		nav.remove();
	});

	it('keeps a visible space between the toast lead and name', () => {
		const css = readFileSync('styles.css', 'utf8');
		const flexText = css.match(/\.rv-nh-toast \.rv-toast-text \{[^}]*display:\s*flex;[^}]*\}/);
		assert.ok(flexText);
		assert.match(flexText[0], /gap:\s*0\.3em/);
		assert.match(flexText[0], /flex:\s*0 1 auto/);
		assert.match(flexText[0], /min-width:\s*0/);
		const main = readFileSync('src/main.ts', 'utf8');
		assert.equal(main.includes('` logged ·'), false);
		assert.match(main, /fillToastText\(text, `Not home logged · \$\{name\}`\)/);
		const home = 'Home logged on “Avoid”. Address was not changed.';
		const variants = [
			{ message: 'Not home logged · Avoid', lead: 'Not home', name: 'logged · Avoid' },
			{ message: home, lead: 'Home', name: 'logged on “Avoid”. Address was not changed.' },
			{ message: 'Undone', lead: 'Undone', name: '' },
			{ message: 'Logged success', lead: 'Logged', name: 'success' },
		];
		for (const sample of variants) {
			assert.deepEqual(toastLineParts(`  ${sample.message}  `), { lead: sample.lead, name: sample.name });
			const text = window.document.createElement('span');
			text.className = 'rv-toast-text';
			text.style.display = 'flex';
			text.style.gap = '0.3em';
			const nameEl = fillToastText(text, sample.message);
			assert.equal(text.querySelector('.rv-toast-lead')?.textContent, sample.lead);
			if (sample.name) {
				assert.equal(nameEl?.textContent, sample.name);
				assert.equal(/^\s/.test(nameEl?.textContent ?? ' '), false);
				assert.equal(nameEl?.className, 'rv-toast-name');
			} else {
				assert.equal(nameEl, null);
				assert.equal(text.querySelector('.rv-toast-name'), null);
			}
		}
		assert.deepEqual(toastLineParts('Not home  logged · Avoid'), { lead: 'Not home', name: 'logged · Avoid' });
	});

	it('clamps a fullscreen card inside a 4px margin above the nav on every edge', () => {
		const card = { width: 280, height: 200 };
		const stage = { width: 390, height: 844 };
		const visible = { left: 0, top: 0, width: 390, height: 756 };
		const edges = [
			{ x: 5, y: 400 },
			{ x: 372, y: 400 },
			{ x: 180, y: 8 },
			{ x: 180, y: 740 },
		];
		for (const anchor of edges) {
			const placed = popupClearOfChrome(anchor, card, stage, visible);
			assert.equal(placed.left >= 4, true, `left ${anchor.x}`);
			assert.equal(placed.top >= 4, true, `top ${anchor.y}`);
			assert.equal(placed.left + card.width <= 390 - 56, true, `right ${anchor.x}`);
			assert.equal(placed.top + card.height <= 756, true, `bottom ${anchor.y}`);
		}
		const desktop = popupClearOfChrome(
			{ x: 20, y: 760 },
			{ width: 280, height: 180 },
			{ width: 1280, height: 800 },
			{ left: 0, top: 0, width: 1280, height: 774 },
		);
		assert.equal(desktop.left >= 4, true);
		assert.equal(desktop.top >= 4, true);
		assert.equal(desktop.left + 280 <= 1280 - 56, true);
		assert.equal(desktop.top + 180 <= 774, true);
	});

	it('switches the open fullscreen card when another pin is tapped', () => {
		const facts = {
			address: '10 Oak Hammock Ln',
			city: 'Orlando',
			study: false,
			spoke: '',
			attempted: '',
			studied: '',
			met: '',
			metWith: '',
			visits: '1',
			studyRatio: '',
			literature: '',
			media: '',
			lessons: [],
		};
		const make = (path: string, name: string, lon: number): MapPin => ({
			path,
			name,
			lat: 28.54,
			lon,
			priority: 4,
			urgency: 1,
			days: 3,
			color: '#d63c3c',
			glyph: '1',
			fresh: false,
			stateIcon: null,
			shadeIcon: null,
			markText: null,
			rank: 0,
			card: facts,
		});
		const pins = [make('RVs/left.md', 'Left Edge', -81.381), make('RVs/right.md', 'Right Edge', -81.379)];
		for (const scope of ['hub', 'split'] as const) {
			let full = false;
			const root = window.document.createElement('div');
			window.document.body.appendChild(root);
			const map = Object.create(RvMapView.prototype) as RvMapView & { zoom: number; paint: () => void };
			map.contentEl = root;
			map.bindHost({
				settings: { ...DEFAULT_SETTINGS, distanceTest: true },
				mapFocusPath: null,
				listMapPins: () => pins,
				openMapNote: () => {},
				openRoute: async () => {},
				currentMapFix: () => null,
				notifyPin: () => {},
				hubMapIsFullscreen: () => full,
				setHubMapFullscreen: (on: boolean) => { full = on; },
			}, scope);
			void map.onOpen();
			root.querySelector<HTMLElement>('.rv-map-fullscreen')?.click();
			map.zoom = 15;
			map.paint();
			const buttons = [...root.querySelectorAll<HTMLElement>('button.rv-map-pin')];
			assert.equal(buttons.length, 2);
			const boxes = [
				{ left: 0, top: 200, width: 42, height: 54 },
				{ left: 350, top: 200, width: 42, height: 54 },
			];
			buttons.forEach((button, index) => {
				const box = boxes[index] ?? boxes[0];
				button.getBoundingClientRect = () => ({
					left: box.left,
					top: box.top,
					right: box.left + box.width,
					bottom: box.top + box.height,
					width: box.width,
					height: box.height,
					x: box.left,
					y: box.top,
					toJSON() { return box; },
				}) as DOMRect;
			});
			const tap = (target: HTMLElement, x: number, y: number): void => {
				target.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: x, clientY: y }));
			};
			tap(buttons[0]!, 10, 220);
			assert.equal(root.querySelector('.rv-map-card .rv-locator-file-link')?.textContent, 'Left Edge');
			const card = root.querySelector<HTMLElement>('.rv-map-card');
			assert.ok(card);
			tap(card, 370, 220);
			assert.equal(root.querySelector('.rv-map-card .rv-locator-file-link')?.textContent, 'Left Edge', 'a tap on the card stays on it');
			tap(buttons[1]!, 370, 220);
			assert.equal(root.querySelector('.rv-map-card .rv-locator-file-link')?.textContent, 'Right Edge');
			void map.onClose();
			root.remove();
		}
	});

	it('opens the file on the pin element under the pointer, including a hotter neighbor', () => {
		const facts = {
			address: '10 Oak Hammock Ln',
			city: 'Orlando',
			study: false,
			spoke: '',
			attempted: '',
			studied: '',
			met: '',
			metWith: '',
			visits: '1',
			studyRatio: '',
			literature: '',
			media: '',
			lessons: [],
		};
		const named = [
			['RVs/Avoid.md', 'Avoid', 1],
			['RVs/Token Edit.md', 'Token Edit', 5],
			['RVs/Crowd 080.md', 'Crowd 080', 2],
			['RVs/Three Items.md', 'Three Items', 4],
			['RVs/Cooldown.md', 'Cooldown', 1],
			['RVs/Toast Two.md', 'Toast Two', 5],
		] as const;
		const pins: MapPin[] = named.map(([path, name, urgency], index) => ({
			path,
			name,
			lat: 28.54,
			lon: -81.38 + index * 0.0015,
			priority: 4,
			urgency,
			days: 3,
			color: '#d63c3c',
			glyph: '1',
			fresh: false,
			stateIcon: null,
			shadeIcon: null,
			markText: null,
			rank: index,
			card: facts,
		}));
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const map = Object.create(RvMapView.prototype) as RvMapView & { zoom: number; paint: () => void };
		map.contentEl = root;
		map.bindHost({
			settings: { ...DEFAULT_SETTINGS, distanceTest: true },
			mapFocusPath: null,
			listMapPins: () => pins,
			openMapNote: () => {},
			openRoute: async () => {},
			currentMapFix: () => null,
			notifyPin: () => {},
			hubMapIsFullscreen: () => true,
		}, 'hub');
		void map.onOpen();
		root.querySelector<HTMLElement>('.rv-map-fullscreen')?.click();
		map.zoom = 15;
		map.paint();
		const buttons = [...root.querySelectorAll<HTMLElement>('button.rv-map-pin')];
		assert.equal(buttons.length, named.length);
		const overlap = { left: 40, top: 200, right: 82, bottom: 254, width: 42, height: 54, x: 40, y: 200, toJSON() { return overlap; } };
		buttons.forEach((button) => {
			button.getBoundingClientRect = () => overlap as DOMRect;
		});
		const cardFile = (): string => root.querySelector('.rv-map-card .rv-locator-file-link')?.getAttribute('href') ?? '';
		buttons.forEach((button) => {
			const path = button.dataset.rvPath ?? '';
			assert.equal(named.some(([file]) => file === path), true);
			button.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 50, clientY: 220 }));
			assert.equal(cardFile(), path, button.getAttribute('aria-label') ?? path);
		});
		const avoid = buttons.find((button) => button.dataset.rvPath === 'RVs/Avoid.md');
		assert.ok(avoid);
		avoid.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 50, clientY: 220 }));
		assert.equal(cardFile(), 'RVs/Avoid.md');
		assert.equal(root.querySelector('.rv-map-card .rv-locator-file-link')?.textContent, 'Avoid');
		void map.onClose();
		root.remove();
	});

	it('zooms a stack to 13 on mouse and touch even when a card is already open', () => {
		const facts = {
			address: '10 Oak Hammock Ln',
			city: 'Orlando',
			study: false,
			spoke: '',
			attempted: '',
			studied: '',
			met: '',
			metWith: '',
			visits: '8',
			studyRatio: '',
			literature: '',
			media: '',
			lessons: [],
		};
		const pins: MapPin[] = Array.from({ length: 8 }, (_, index) => ({
			path: `RVs/stack-${index}.md`,
			name: index === 0 ? 'Token Edit' : `Stack ${index}`,
			lat: 28.54,
			lon: -81.38,
			priority: 5 - (index % 5),
			urgency: index === 0 ? 5 : 1,
			days: 4,
			color: '#d63c3c',
			glyph: '1',
			fresh: false,
			stateIcon: null,
			shadeIcon: null,
			markText: null,
			rank: index,
			card: facts,
		}));
		for (const scope of ['hub', 'split'] as const) {
			for (const button of [0, -1]) {
				let full = scope === 'hub';
				const root = window.document.createElement('div');
				window.document.body.appendChild(root);
				const map = Object.create(RvMapView.prototype) as RvMapView & { zoom: number; paint: () => void };
				map.contentEl = root;
				map.bindHost({
					settings: { ...DEFAULT_SETTINGS, distanceTest: true },
					mapFocusPath: null,
					listMapPins: () => pins,
					openMapNote: () => {},
					openRoute: async () => {},
					currentMapFix: () => null,
					notifyPin: () => {},
					hubMapIsFullscreen: () => full,
					setHubMapFullscreen: (on: boolean) => { full = on; },
				}, scope);
				void map.onOpen();
				if (scope === 'split') root.querySelector<HTMLElement>('.rv-map-fullscreen')?.click();
				map.zoom = 15;
				map.paint();
				const first = root.querySelector<HTMLElement>('button.rv-map-pin');
				assert.ok(first);
				first.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button, clientX: 20, clientY: 20 }));
				assert.ok(root.querySelector('.rv-map-card'));
				map.zoom = 12;
				map.paint();
				const stack = root.querySelector<HTMLElement>('button.rv-map-pin');
				assert.ok(stack);
				assert.equal(stack.querySelector('.rv-pin-stack-count')?.textContent, '8');
				const badge = stack.querySelector('.rv-pin-stack-count');
				assert.ok(badge);
				const point = { bubbles: true, button, clientX: 48, clientY: 8 };
				badge.dispatchEvent(new window.MouseEvent('pointerdown', point));
				badge.dispatchEvent(new window.MouseEvent('pointerup', point));
				badge.dispatchEvent(new window.MouseEvent('click', point));
				assert.equal(map.zoom, 13);
				assert.equal(root.querySelector('.rv-map-card'), null);
				void map.onClose();
				root.remove();
			}
		}
	});

	it('keeps a stale Last Spoke urgent after a fresh Last Attempted', () => {
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		const stale = {
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			Priority: 1,
			'Last Spoke': '2019-01-01',
			'Last Attempted': '2019-01-01',
		};
		applyLiveUrgency(root, 'RVs/Ada.md', chromeHost(stale, { count: 0 }));
		const before = root.style.getPropertyValue('--rv-urgency-accent').toLowerCase();
		const now = new Date();
		const freshStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T08:00:00`;
		const fresh = { ...stale, 'Last Attempted': freshStamp };
		applyLiveUrgency(root, 'RVs/Ada.md', chromeHost(fresh, { count: 0 }));
		const after = root.style.getPropertyValue('--rv-urgency-accent').toLowerCase();
		assert.equal(before, '#d63c3c');
		assert.equal(after, '#d63c3c');
	});

	it('RV-166A repaints a nested dashboard and Visit Facts callout without chrome', () => {
		const root = window.document.createElement('div');
		root.className = 'workspace-leaf-content';
		const dashboard = window.document.createElement('div');
		dashboard.className = 'rv-dashboard';
		dashboard.style.setProperty('--rv-urgency-accent', '#d63c3c');
		dashboard.style.setProperty('--rv-urgency-ink', '#d63c3c');
		const callout = window.document.createElement('div');
		callout.className = 'callout';
		callout.setAttribute('data-callout', 'rv');
		callout.style.setProperty('--rv-urgency-accent', '#d63c3c');
		callout.style.setProperty('--rv-urgency-ink', '#d63c3c');
		const title = window.document.createElement('div');
		title.className = 'callout-title';
		title.textContent = 'Visit Facts';
		callout.appendChild(title);
		dashboard.appendChild(callout);
		const address = window.document.createElement('div');
		address.className = 'el-p';
		address.style.setProperty('--rv-urgency-accent', '#d63c3c');
		const link = window.document.createElement('a');
		link.className = 'rv-address-link';
		link.textContent = '12 Oak';
		address.appendChild(link);
		const buttons = window.document.createElement('div');
		buttons.className = 'el-pre';
		buttons.style.setProperty('--rv-urgency-accent', '#d63c3c');
		const home = window.document.createElement('span');
		home.className = 'rv-visit-btn';
		home.textContent = 'Home';
		buttons.appendChild(home);
		const outside = window.document.createElement('div');
		outside.className = 'mb-button-container';
		outside.style.setProperty('--rv-urgency-accent', '#d63c3c');
		dashboard.append(address, buttons);
		root.append(dashboard, outside);
		const now = new Date();
		const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T08:00:00`;
		applyLiveUrgency(root, 'RVs/Ada.md', chromeHost({
			Status: 'Active',
			Priority: 1,
			'Last Spoke': stamp,
			'Last Attempted': stamp,
		}, { count: 0 }), true);
		assert.equal(dashboard.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), '#1f8a4c');
		assert.equal(callout.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), '#1f8a4c');
		assert.equal(address.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), '#1f8a4c');
		assert.equal(buttons.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), '#1f8a4c');
		assert.equal(outside.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), '#1f8a4c');
		assert.equal(address.classList.contains('is-snoozed'), false);
		assert.notEqual(dashboard.style.getPropertyValue('--rv-urgency-ink').toLowerCase(), '#d63c3c');
		assert.notEqual(callout.style.getPropertyValue('--rv-urgency-ink').trim(), '');
		assert.notEqual(callout.style.getPropertyValue('--rv-urgency-ink').toLowerCase(), '#d63c3c');
	});

	it('RV-166A paints a cached address and badge in the same pass as the Home buttons', () => {
		const preview = window.document.createElement('div');
		preview.className = 'markdown-preview-view';
		const gold = '#c8960a';
		const address = window.document.createElement('div');
		address.className = 'el-p';
		address.style.setProperty('--rv-urgency-accent', gold);
		const link = window.document.createElement('a');
		link.className = 'rv-address-link';
		link.textContent = '12 Oak';
		address.appendChild(link);
		const facts = window.document.createElement('div');
		facts.className = 'callout';
		facts.setAttribute('data-callout', 'rv');
		facts.style.setProperty('--rv-urgency-accent', gold);
		const badge = window.document.createElement('button');
		badge.className = 'rv-locator-urgency';
		const month = window.document.createElement('span');
		month.className = 'rv-cal-month';
		facts.append(badge, month);
		const buttons = window.document.createElement('div');
		buttons.className = 'el-pre';
		buttons.style.setProperty('--rv-urgency-accent', gold);
		const suggestions = window.document.createElement('div');
		suggestions.className = 'callout rv-locator-return-suggestions';
		suggestions.setAttribute('data-callout', 'quote');
		suggestions.style.setProperty('--rv-urgency-accent', gold);
		suggestions.style.setProperty('--callout-color', gold);
		preview.append(address, facts, buttons, suggestions);
		const now = new Date();
		const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T08:00:00`;
		applyLiveUrgency(buttons, 'People/Eve.md', chromeHost({
			Status: 'Active',
			Priority: 1,
			'Last Spoke': stamp,
			'Last Attempted': stamp,
		}, { count: 0 }), true);
		const green = '#1f8a4c';
		for (const node of [address, facts, badge, month, buttons, suggestions]) {
			assert.equal(node.style.getPropertyValue('--rv-urgency-accent').toLowerCase(), green);
		}
		assert.equal(link.closest('.el-p'), address);
		assert.equal(suggestions.style.getPropertyValue('--callout-color').toLowerCase(), green);
	});

	it('focuses the first visit note and puts the caret back if it falls on the body', () => {
		const root = window.document.createElement('div');
		root.className = 'markdown-preview-view rv-dashboard';
		root.innerHTML = '<h5>Mon, 10:40am — Oct 6, 2025</h5><textarea class="rv-visit-note"></textarea>';
		window.document.body.appendChild(root);
		const area = placeVisitNoteFocus(root, 'Mon, 10:40am — Oct 6, 2025', 0);
		assert.ok(area instanceof window.HTMLTextAreaElement);
		assert.equal(window.document.activeElement, area);
		area.blur();
		assert.notEqual(window.document.activeElement, area);
		root.remove();
	});

	it('shares Quick Facts pill edges and shows one chip in the overlay', () => {
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		root.innerHTML = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Quick Facts</div></div><div class="callout-content"></div></div>';
		const data = {
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			Priority: 1,
			'Last Spoke': '2026-10-14T09:00:00',
			'Last Attempted': '2026-10-13T18:00:00',
			Met: '2026-10-01T10:00:00',
			'Left Publications': ['Another Tract', 'How Do You View the Bible? Tract'],
			'Shared Media': ['What Happens at a Bible Study? Video'],
			'Lessons Studied': ['Lesson 3 Pt 2', 'Lesson 3 Pt 1'],
			Taken: ['Christopher', 'Ada Publisher'],
			'Met With': 'Mom',
		};
		decorateNoteChrome(root, 'RVs/Taken Five.md', chromeHost(data, { count: 0 }));
		window.document.body.appendChild(root);
		const row = (label: string): HTMLElement => {
			const found = Array.from(root.querySelectorAll('.rv-qf-row')).find((node) =>
				node.querySelector('.rv-qf-label')?.textContent?.startsWith(label));
			assert.ok(found instanceof window.HTMLElement, label);
			return found;
		};
		const pills = Array.from(root.querySelectorAll('.rv-qf-pill'));
		assert.equal(pills.length, 3);
		for (const pill of pills) {
			assert.equal(pill.parentElement?.classList.contains('rv-qf-value'), true);
			assert.ok(pill.querySelector('.rv-cal'));
			assert.ok(pill.querySelector('.rv-stamp-ago'));
			assert.equal(pill.querySelector('.rv-stamp-ago')?.classList.contains('rv-qf-pill'), false);
		}
		const lit = row('Literature');
		const firstChips = (label: string): NodeListOf<Element> => {
			const host = row(label).querySelector('.rv-qf-chips');
			assert.ok(host);
			return host.querySelectorAll('.rv-qf-chip');
		};
		assert.equal(firstChips('Literature').length, 1);
		assert.equal(lit.querySelectorAll('.rv-qf-chip').length, 2);
		assert.ok(lit.querySelector('.rv-qf-chips.is-single'));
		assert.ok(lit.querySelector('.rv-qf-plus'));
		assert.ok(lit.querySelector('.rv-qf-search'));
		assert.equal(lit.querySelector('.rv-qf-chevron')?.tagName, 'SPAN');
		assert.equal(root.querySelector('button.rv-qf-chevron'), null);
		assert.equal(root.querySelector('.rv-qf-head-label')?.textContent, 'Visit Facts');
		const lessons = firstChips('Lessons');
		const taken = firstChips('Taken');
		assert.equal(lessons.length, 2);
		assert.equal(taken.length, 2);
		assert.ok(row('Lessons').querySelector('.rv-qf-chips.is-halves'));
		assert.ok(row('Taken').querySelector('.rv-qf-chips.is-halves'));
		assert.equal(taken[0]?.classList.contains('is-met'), false);
		assert.equal(taken[1]?.classList.contains('is-met'), true);
		assert.match(taken[1]?.textContent ?? '', /Mom/);
		assert.match(taken[0]?.textContent ?? '', /Christopher|Ada Publisher/);
		const rows = Array.from(root.querySelectorAll('.rv-qf-row'));
		assert.equal(rows[rows.length - 1], row('Taken'));

		const chip = lit.querySelector('.rv-qf-chip');
		assert.ok(chip instanceof window.HTMLElement);
		const title = chip.querySelector('.rv-qf-chip-title');
		assert.ok(title instanceof window.HTMLElement);
		Object.defineProperty(title, 'clientWidth', { configurable: true, get: () => 40 });
		Object.defineProperty(title, 'scrollWidth', { configurable: true, get: () => 220 });
		chip.getBoundingClientRect = () => ({
			left: 120, top: 40, right: 400, bottom: 64, width: 280, height: 24, x: 120, y: 40, toJSON() { return {}; },
		});
		chip.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
		assert.equal(chip.classList.contains('is-revealed'), true);
		assert.equal(window.document.querySelector('.rv-title-popover'), null);
		assert.equal(window.document.querySelector('.rv-chip-overlay'), null);
		assert.match(chip.textContent ?? '', /How Do You View the Bible/);
		assert.doesNotMatch(chip.textContent ?? '', /Another Tract/);
		chip.dispatchEvent(new window.MouseEvent('mouseleave', { bubbles: true }));
		assert.equal(chip.classList.contains('is-revealed'), false);
		lit.querySelector('.rv-qf-value')?.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
		assert.equal(window.document.querySelector('.rv-title-popover'), null);
		Object.defineProperty(title, 'scrollWidth', { configurable: true, get: () => 40 });
		chip.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
		assert.equal(chip.classList.contains('is-revealed'), false);
		assert.equal(window.document.querySelector('.rv-title-popover'), null);
		const chevron = lit.querySelector('.rv-qf-chevron');
		assert.ok(chevron instanceof window.HTMLElement);
		chevron.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
		const stack = lit.querySelector('.rv-qf-stack');
		assert.ok(stack instanceof window.HTMLElement);
		assert.equal(stack.classList.contains('is-open'), true);
		assert.equal(lit.querySelector('.rv-qf-drop'), null);
		const listed = Array.from(stack.querySelectorAll('.rv-qf-chip')).map((chip) =>
			chip instanceof window.HTMLElement ? chip.dataset.rvText ?? '' : '');
		assert.ok(listed.some((text) => text.includes('how do you view the bible')));
		assert.ok(listed.some((text) => text.includes('another tract')));
		root.remove();
	});

	const paintFacts = (data: Record<string, unknown>): { root: HTMLElement; row: (label: string) => HTMLElement; press: (el: Element | null) => void } => {
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		root.innerHTML = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Visit Facts</div></div><div class="callout-content"></div></div>';
		decorateNoteChrome(root, 'RVs/Lists.md', chromeHost({ cssclasses: ['rv-dashboard'], Status: 'Active', ...data }, { count: 0 }));
		const row = (label: string): HTMLElement => {
			const found = Array.from(root.querySelectorAll<HTMLElement>('.rv-qf-row')).find((node) => node.querySelector('.rv-qf-label')?.textContent === label);
			assert.ok(found, `${label}: the label holds its name and nothing else`);
			return found;
		};
		return { root, row, press: (el) => { el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); } };
	};
	const MANY = {
		'Left Publications': ['First Brochure', 'Second Brochure', 'Third Brochure'],
		'Shared Media': ['First Video', 'Second Video', 'Third Video'],
		'Lessons Studied': ['Lesson 1 Pt 1', 'Lesson 1 Pt 2', 'Lesson 2 Pt 1', 'Lesson 3 Pt 1'],
		Taken: ['Ada', 'Bo', 'Cy', 'Di'],
	};

	it('RV-B176: every Visit Facts list has its chevron in the gutter and +N in the last closed pill', () => {
		const { root, row, press } = paintFacts(MANY);
		for (const label of ['Literature', 'Media', 'Lessons', 'Taken']) {
			const list = row(label);
			const chevron = list.querySelector('.rv-qf-chevron');
			assert.equal(chevron?.parentElement, list, `${label}: not in the label`);
			const closed = list.querySelector('.rv-qf-chips');
			const plus = list.querySelector('.rv-qf-plus');
			assert.equal(plus?.textContent, '+2', label);
			assert.equal(plus?.parentElement, closed?.lastElementChild, label);
			assert.equal(list.classList.contains('is-open'), false);
			press(chevron);
			for (const el of [list, list.querySelector('.rv-qf-value'), list.querySelector('.rv-qf-stack')]) assert.equal(el?.classList.contains('is-open'), true, label);
			assert.equal(chevron?.getAttribute('aria-expanded'), 'true');
			assert.notEqual(window.document.activeElement, list.querySelector('.rv-qf-search'), 'the keyboard stays down');
			assert.equal(list.querySelector('.rv-qf-value')?.lastElementChild?.className, 'rv-qf-search-wrap', 'search is last');
			press(chevron);
			assert.equal(list.classList.contains('is-open'), false);
		}
		root.remove();
	});

	it('RV-B176: closing a Visit Facts list clears its search', () => {
		const { root, row, press } = paintFacts(MANY);
		const list = row('Literature');
		const search = list.querySelector<HTMLInputElement>('.rv-qf-search');
		assert.ok(search);
		press(list.querySelector('.rv-qf-chevron'));
		search.value = 'first';
		search.dispatchEvent(new window.Event('input'));
		const hidden = (): number => Array.from(list.querySelectorAll<HTMLElement>('.rv-qf-chips')).filter((line) => line.hidden).length;
		assert.equal(hidden(), 2);
		press(list.querySelector('.rv-qf-chevron'));
		assert.deepEqual([search.value, hidden()], ['', 0]);
		root.remove();
	});

	it('RV-B176: +N counts each title once and agrees with the open list', () => {
		const { root, row } = paintFacts({
			'Left Publications': ['Good News Brochure', 'True God Tract', 'good  news Brochure', 'Advice Tract'],
			'Shared Media': ['Bible Video', 'Bible Video'],
			'Lessons Studied': ['Lesson 1 Pt 1', 'Lesson 1 Pt 2', 'Lesson 1 Pt 1'],
			Taken: ['Ada', 'ada', 'Bo', 'Cy'],
		});
		const read = (label: string): [string | undefined, number] => [row(label).querySelector('.rv-qf-plus')?.textContent, row(label).querySelectorAll('.rv-qf-chip').length];
		assert.deepEqual(read('Literature'), ['+2', 3]);
		assert.deepEqual(read('Media'), [undefined, 1]);
		assert.deepEqual(read('Lessons'), [undefined, 2]);
		assert.deepEqual(read('Taken'), ['+1', 3]);
		assert.match(row('Literature').querySelector('.rv-qf-chip')?.textContent ?? '', /Advice/, 'the latest one is shown');
		root.remove();
	});

	it('RV-B176: a Visit Facts row with one entry or none has no list controls', () => {
		const { root } = paintFacts({ 'Left Publications': ['Only Brochure'], 'Shared Media': [], 'Lessons Studied': ['Lesson 1 Pt 1'], Taken: ['Ada'] });
		assert.equal(root.querySelectorAll('.rv-qf-chevron, .rv-qf-plus, .rv-qf-search, .has-more').length, 0);
		root.remove();
	});

	it('shows a dash pill when a Visit Facts list is empty', () => {
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		root.innerHTML = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Visit Facts</div></div><div class="callout-content"></div></div>';
		decorateNoteChrome(root, 'RVs/Empty Media.md', chromeHost({
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			'Shared Media': [],
		}, { count: 0 }));
		const media = Array.from(root.querySelectorAll('.rv-qf-row')).find((node) =>
			node.querySelector('.rv-qf-label')?.textContent?.startsWith('Media'));
		assert.ok(media instanceof window.HTMLElement);
		assert.equal(media.querySelector('.rv-qf-dash')?.textContent, '—');
		assert.equal(media.querySelector('.rv-qf-chip'), null);
		root.remove();
	});

	it('draws one Lessons or Taken entry beside a blank partner pill', () => {
		const root = window.document.createElement('div');
		root.className = 'rv-dashboard';
		root.innerHTML = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Visit Facts</div></div><div class="callout-content"></div></div>';
		decorateNoteChrome(root, 'RVs/One Lesson.md', chromeHost({
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			'Lessons Studied': ['02 The Bible Gives Hope'],
			Taken: ['Ada'],
		}, { count: 0 }));
		const row = (label: string): HTMLElement => {
			const found = Array.from(root.querySelectorAll('.rv-qf-row')).find((node) =>
				node.querySelector('.rv-qf-label')?.textContent?.startsWith(label));
			assert.ok(found instanceof window.HTMLElement, label);
			return found;
		};
		const lessons = row('Lessons').querySelectorAll('.rv-qf-chip');
		const taken = row('Taken').querySelectorAll('.rv-qf-chip');
		assert.equal(lessons.length, 2);
		assert.equal(taken.length, 2);
		assert.match(lessons[0]?.textContent ?? '', /Bible Gives Hope/);
		assert.equal(lessons[1]?.textContent, '—');
		assert.match(taken[0]?.textContent ?? '', /Ada/);
		assert.equal(taken[1]?.textContent, '—');
		root.remove();
	});

	it('turns strip overflow into a +n chip and keeps the campaign chip', () => {
		const root = visitRoot(LONG, 'Talked.', 'Log');
		decorateVisitControls(root, () => null, () => {});
		const strip = root.querySelector('.rv-item-strip');
		assert.ok(strip instanceof window.HTMLElement);
		const chips = () => Array.from(strip.querySelectorAll(':scope > .rv-item:not(.rv-item-more)'));
		assert.equal(chips().length, 4);
		Object.defineProperty(strip, 'clientWidth', { configurable: true, get: () => 90 });
		Object.defineProperty(strip, 'scrollWidth', {
			configurable: true,
			get: () => chips().filter((chip) => !chip.hasAttribute('hidden')).length * 80,
		});
		refitItemStrip(strip);
		const more = strip.querySelector('.rv-item-more');
		assert.ok(more);
		assert.match(more?.textContent ?? '', /^\+\d+$/);
		assert.ok(strip.querySelector(':scope > .rv-item.is-campaign:not([hidden])'));
		const seen: string[] = [];
		(globalThis as { __rvTooltip?: (el: unknown, text?: unknown) => void }).__rvTooltip = (_el, text) => {
			seen.push(typeof text === 'string' ? text : (text as { textContent?: string } | null)?.textContent ?? '');
		};
		more?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
		assert.equal(window.document.querySelector('.rv-title-popover'), null);
		assert.match(seen.join('\n'), /Enjoy Life Forever|Why Study the Bible|How Can the Bible/);
		delete (globalThis as { __rvTooltip?: unknown }).__rvTooltip;
	});

	it('refits a strip from its parent and drops a pinned width before measuring', () => {
		const observed: Element[] = [];
		const previous = globalThis.ResizeObserver;
		class RecordingObserver {
			observe(target: Element): void {
				observed.push(target);
			}
			disconnect(): void {}
			unobserve(): void {}
		}
		const host = globalThis as typeof globalThis & { ResizeObserver: typeof RecordingObserver };
		host.ResizeObserver = RecordingObserver;
		window.ResizeObserver = RecordingObserver as unknown as typeof ResizeObserver;
		try {
			const root = visitRoot(LONG, 'Talked.', 'Log');
			decorateVisitControls(root, () => null, () => {});
			const strip = root.querySelector('.rv-item-strip');
			assert.ok(strip instanceof window.HTMLElement);
			assert.ok(strip.parentElement);
			assert.equal(observed.includes(strip.parentElement), true);
			assert.equal(observed.includes(strip), false);
			strip.style.setProperty('width', '80px', 'important');
			strip.style.setProperty('max-width', '80px', 'important');
			refitItemStrip(strip);
			assert.equal(strip.style.getPropertyValue('width'), '');
			assert.equal(strip.style.getPropertyValue('max-width'), '');
		} finally {
			if (previous) host.ResizeObserver = previous;
			else delete (host as { ResizeObserver?: typeof RecordingObserver }).ResizeObserver;
		}
	});

	it('keeps every strip icon when the titles do not fit', () => {
		const root = visitRoot(LONG, 'Talked.', 'Log');
		decorateVisitControls(root, () => null, () => {});
		const strip = root.querySelector('.rv-item-strip');
		assert.ok(strip instanceof window.HTMLElement);
		const chips = () => Array.from(strip.querySelectorAll(':scope > .rv-item:not(.rv-item-more)'));
		Object.defineProperty(strip, 'clientWidth', { configurable: true, get: () => 100 });
		Object.defineProperty(strip, 'scrollWidth', {
			configurable: true,
			get: () => {
				const visible = chips().filter((chip) => !chip.hasAttribute('hidden'));
				const textShown = visible.some((chip) => !chip.classList.contains('is-icon-only'));
				return textShown ? 400 : visible.length * 16;
			},
		});
		refitItemStrip(strip);
		assert.equal(strip.querySelector('.rv-item-more'), null);
		assert.equal(chips().length, 4);
		for (const chip of chips()) {
			assert.equal(chip.hasAttribute('hidden'), false);
			assert.equal(chip.classList.contains('is-icon-only'), true);
		}
	});

	it('corrects a zoomed badge stroke back to 2px and keeps ghosts dashed', () => {
		assert.equal(correctedStrokePx(2), '2px');
		assert.equal(correctedStrokePx(1.01587), '3.938px');
		// 3.938px was the wrong divisor: Obsidian used it as 3.04762px (6 device px).
		assert.equal(correctedStrokePx(3.04762, 3.938), '2.584px');
		const button = window.document.createElement('button');
		button.className = 'rv-locator-urgency is-ghost';
		window.document.body.appendChild(button);
		pinBadgeStroke(button);
		assert.equal(button.style.getPropertyValue('border-style'), 'dashed');
		assert.equal(button.style.getPropertyPriority('border-width'), 'important');
		assert.equal(button.style.getPropertyValue('border-width'), '2px');
		const pin = window.document.createElement('button');
		pin.className = 'rv-locator-map-pin';
		window.document.body.appendChild(pin);
		pinBadgeStroke(pin);
		assert.equal(pin.style.getPropertyValue('border-width'), '2px');
		assert.equal(pin.style.getPropertyPriority('border-width'), 'important');
		button.remove();
		pin.remove();
	});

	it('focuses the visit textarea after an open sheet closes', async () => {
		hostGlobals.MutationObserver = window.MutationObserver;
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const sheet = window.document.createElement('div');
		sheet.className = 'modal-container';
		const prompt = window.document.createElement('input');
		sheet.appendChild(prompt);
		window.document.body.appendChild(sheet);
		prompt.focus();
		const stop = armVisitNoteFocus(root);
		const area = window.document.createElement('textarea');
		root.appendChild(area);
		const enter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
		prompt.dispatchEvent(enter);
		assert.equal(enter.defaultPrevented, false);
		assert.equal(window.document.activeElement, prompt);
		await new Promise((resolve) => window.setTimeout(resolve, 0));
		assert.notEqual(window.document.activeElement, area);
		sheet.remove();
		await new Promise((resolve) => window.setTimeout(resolve, 20));
		assert.equal(window.document.activeElement, area);
		stop();
		root.remove();
	});

	it('RV-168B drops the notes caret on a Visit Facts tap and does not put it back', async () => {
		hostGlobals.MutationObserver = window.MutationObserver;
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const facts = window.document.createElement('div');
		facts.className = 'callout';
		facts.setAttribute('data-callout', 'rv');
		const title = window.document.createElement('div');
		title.className = 'callout-title';
		title.textContent = 'Visit Facts';
		facts.appendChild(title);
		root.appendChild(facts);
		const stop = armVisitNoteFocus(root, 'sVisit9Notes', undefined, true);
		let scrolls = 0;
		title.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
		const area = window.document.createElement('textarea');
		area.className = 'rv-native-notes-area';
		area.dataset.rvNotesKey = 'sVisit9Notes';
		area.scrollIntoView = () => { scrolls += 1; };
		root.appendChild(area);
		facts.classList.toggle('is-collapsed');
		await new Promise((resolve) => window.setTimeout(resolve, 40));
		assert.notEqual(window.document.activeElement, area);
		assert.equal(scrolls, 0);
		stop();
		root.remove();
	});

	it('RV-168B lets another notes box keep the caret', async () => {
		hostGlobals.MutationObserver = window.MutationObserver;
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const older = window.document.createElement('textarea');
		older.className = 'rv-native-notes-area';
		older.dataset.rvNotesKey = 'sVisit1Notes';
		const newer = window.document.createElement('textarea');
		newer.className = 'rv-native-notes-area';
		newer.dataset.rvNotesKey = 'sVisit2Notes';
		root.append(older, newer);
		newer.focus();
		const stop = armVisitNoteFocus(root, 'sVisit2Notes', undefined, true);
		older.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
		older.focus();
		await new Promise((resolve) => window.setTimeout(resolve, 40));
		assert.equal(window.document.activeElement, older);
		stop();
		root.remove();
	});

	it('RV-167A blurs an off-screen notes box on the map button without scrolling', () => {
		const root = window.document.createElement('div');
		window.document.body.appendChild(root);
		const area = window.document.createElement('textarea');
		area.className = 'rv-native-notes-area';
		const map = window.document.createElement('a');
		map.className = 'rv-map-button';
		map.setAttribute('href', '#');
		root.append(area, map);
		installVisitNoteRelease(window.document);
		let scrolls = 0;
		area.scrollIntoView = () => { scrolls += 1; };
		area.focus();
		assert.equal(window.document.activeElement, area);
		map.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
		releaseVisitNoteCaret(window.document, map);
		assert.notEqual(window.document.activeElement, area);
		assert.equal(scrolls, 0);
		root.remove();
	});

	it('blurs the inline title before the visit textarea exists', () => {
		const title = window.document.createElement('div');
		title.className = 'inline-title';
		title.contentEditable = 'true';
		title.tabIndex = 0;
		window.document.body.appendChild(title);
		title.focus();
		assert.equal(window.document.activeElement, title);
		blurNoteTitle(window.document);
		assert.notEqual(window.document.activeElement, title);
		title.remove();
	});

	it('moves focus from the note title onto the visit textarea', async () => {
		hostGlobals.MutationObserver = window.MutationObserver;
		const root = window.document.createElement('div');
		const title = window.document.createElement('div');
		title.className = 'view-header-title';
		title.contentEditable = 'true';
		window.document.body.append(title, root);
		title.focus();
		const stop = armVisitNoteFocus(root);
		const area = window.document.createElement('textarea');
		root.appendChild(area);
		await new Promise((resolve) => window.setTimeout(resolve, 20));
		assert.equal(window.document.activeElement, area);
		stop();
		title.remove();
		root.remove();
	});

	it('wraps the address in the callout and stacks the note map from the leaf width', () => {
		const css = readFileSync('styles.css', 'utf8');
		assert.match(css, /grid-template-columns: max-content minmax\(0, 1fr\) 40px !important/);
		assert.match(css, /grid-template-columns: subgrid !important/);
		assert.match(css, /column-gap: 8px !important/);
		assert.match(css, /a\.rv-address-link:not\(\[hidden\]\) \{[^}]*white-space: nowrap !important/);
		assert.match(css, /a\.rv-address-link:not\(\[hidden\]\) \{[^}]*overflow: hidden !important/);
		assert.match(css, /a\.rv-address-link:not\(\[hidden\]\) \{[^}]*text-overflow: ellipsis !important/);
		assert.doesNotMatch(css, /\.rv-qf-label \{[^}]*text-overflow:\s*ellipsis/);
		const chrome = readFileSync('src/note-chrome.ts', 'utf8');
		const show = chrome.slice(chrome.indexOf('function showAddressLink'), chrome.indexOf('function labeledStrong'));
		assert.match(show, /white-space', 'nowrap'/);
		assert.match(show, /overflow', 'hidden'/);
		assert.match(show, /text-overflow', 'ellipsis'/);
		assert.doesNotMatch(show, /white-space', 'normal'/);
		assert.match(css, /grid-column: 3 !important;[\s\S]{0,800}min-height: 28px !important/);
		assert.match(css, /max-height: 28px !important/);
		assert.match(css, /\.rv-fit-stem[\s\S]*color: var\(--rv-urgency-accent, var\(--text-normal\)\) !important/);
		assert.match(css, /\.is-note-map-side/);
		assert.doesNotMatch(css, /body\.is-phone \.workspace-leaf-content\.is-note-map/);
		const main = readFileSync('src/main.ts', 'utf8');
		assert.match(main, /frontmatterFromMarkdown\(data\)/);
		assert.match(main, /is-note-map-side/);
		const activate = main.slice(main.indexOf('private async activateNewRvNote'), main.indexOf('private noteMapHost'));
		assert.match(activate, /openFile/);
		assert.match(activate, /setActiveLeaf/);
		assert.match(activate, /await this\.openInReadingView/);
		assert.match(main, /source: false/);
		assert.match(css, /--rv-pair-label: max-content/);
		assert.match(css, /padding: 8px !important/);
		assert.match(css, /> \.callout-content \{[^}]*padding: 0 !important/);
		assert.match(css, /input\.rv-address-input\[hidden\],\s*a\.rv-address-link\[hidden\] \{\s*display: none !important;/);
		const visit = readFileSync('src/visit-display.ts', 'utf8');
		const arm = visit.slice(visit.indexOf('export function armVisitNoteFocus'), visit.indexOf('export function placeVisitNoteFocus'));
		assert.match(arm, /modal-container/);
		assert.doesNotMatch(arm, /setTimeout/);
	});

	it('binds each reading-view box to its own visit key', () => {
		const css = readFileSync('styles.css', 'utf8');
		const controls = readFileSync('src/visit-controls.ts', 'utf8');
		assert.match(css, /\.rv-visit-notes-host \{[^}]*font-size:\s*0/);
		assert.doesNotMatch(css, /display:\s*contents/);
		assert.doesNotMatch(controls, /absorbFollowingNotes/);
		const preview = window.document.createElement('div');
		preview.className = 'markdown-preview-view markdown-reading-view';
		const visits = [
			['Sun, 9:05am — Oct 11, 2026', 'sVisit5Notes', 'newest'],
			['Sat, 8:00am — Oct 4, 2026', 'sVisit4Notes', 'middle'],
			['Fri, 7:00pm — Sep 26, 2026', 'sVisit3Notes', 'oldest'],
		] as const;
		for (const [stamp, key] of visits) {
			const heading = window.document.createElement('div');
			heading.className = 'markdown-preview-section';
			heading.innerHTML = `<div class="el-h5"><h5>${stamp}</h5></div>`;
			const notes = window.document.createElement('div');
			notes.className = 'markdown-preview-section';
			notes.innerHTML = `<div class="el-p"><p><code>INPUT[textArea:${key}]</code></p></div>`;
			preview.append(heading, notes);
		}
		window.document.body.appendChild(preview);
		decorateVisitControls(preview, () => null, () => {});
		rehoistVisitNotes(preview);
		assert.equal(preview.querySelector('.rv-visit-note-box'), null);
		const front: Record<string, string> = {};
		for (const row of visits) front[row[1]] = row[2];
		const children: { load: () => void }[] = [];
		const ctx = {
			sourcePath: 'Dale.md',
			addChild(child: { load: () => void }) {
				children.push(child);
				child.load();
			},
		};
		const app = {
			vault: { getFileByPath: () => ({ path: 'Dale.md' }) },
			metadataCache: { getFileCache: () => ({ frontmatter: front }) },
		} as never;
		for (const section of Array.from(preview.querySelectorAll('.markdown-preview-section'))) {
			if (section instanceof window.HTMLElement) mountVisitNotesInSection(section, ctx, app);
		}
		mountVisitNotesInSection(preview, ctx, app);
		const areas = Array.from(preview.querySelectorAll('textarea.rv-native-notes-area'));
		assert.equal(areas.length, 3);
		assert.deepEqual(areas.map((area) => (area as HTMLTextAreaElement).dataset.rvNotesKey), ['sVisit5Notes', 'sVisit4Notes', 'sVisit3Notes']);
		assert.deepEqual(areas.map((area) => (area as HTMLTextAreaElement).value), ['newest', 'middle', 'oldest']);
		const first = areas[0] as HTMLTextAreaElement;
		first.focus();
		first.setSelectionRange(2, 2);
		mountVisitNotesInSection(preview, ctx, app);
		assert.equal(preview.querySelectorAll('textarea.rv-native-notes-area').length, 3);
		assert.equal(preview.querySelector('textarea.rv-native-notes-area'), first);
		assert.equal(first.selectionStart, 2);
		preview.remove();
		clearVisitNoteCaches();
		setActiveVisitNote('');
	});

	it('draws a centered chevron on the companion and literature dropdown', () => {
		const css = readFileSync('styles.css', 'utf8');
		const suggest = readFileSync('src/suggest-field.ts', 'utf8');
		assert.equal(suggest.includes('setIcon'), false);
		assert.match(suggest, /m6 9 6 6 6-6/);
		assert.match(css, /\.rv-locator-modal button\.rv-suggest-chevron > svg,\s*\.rv-suggest-chevron svg \{\s*display:\s*block;\s*width:\s*16px;\s*height:\s*16px;/);
		assert.match(css, /\.rv-locator-modal button\.rv-suggest-chevron,\s*button\.rv-suggest-chevron \{\s*display:\s*inline-flex;\s*align-items:\s*center;\s*justify-content:\s*center;/);
		const frame = window.document.createElement('div');
		frame.className = 'rv-locator-modal';
		const input = window.document.createElement('input');
		frame.appendChild(input);
		window.document.body.appendChild(frame);
		mountAlwaysChevron(input, () => ['Mom'], () => {});
		const button = frame.querySelector('button.rv-suggest-chevron');
		assert.ok(button instanceof window.HTMLButtonElement);
		assert.equal(button.getAttribute('aria-label'), 'Show suggestions');
		assert.equal(button.querySelector('path')?.getAttribute('d'), 'm6 9 6 6 6-6');
		const svg = button.querySelector('svg');
		assert.equal(svg?.getAttribute('width'), '16');
		assert.equal(svg?.getAttribute('height'), '16');
		assert.equal(button.childElementCount, 1);
		frame.remove();
	});

	it('expands the Attempt Log when the callout appears, not on a fixed delay', async () => {
		const root = window.document.createElement('div');
		root.className = 'markdown-preview-view';
		window.document.body.appendChild(root);
		revealAttemptLogWhenReady(root, 500);
		await new Promise((resolve) => setTimeout(resolve, 40));
		assert.equal(root.querySelector('.callout'), null);
		const callout = window.document.createElement('div');
		callout.className = 'callout is-collapsed';
		callout.setAttribute('data-callout-fold', '-');
		const title = window.document.createElement('div');
		title.className = 'callout-title';
		const inner = window.document.createElement('div');
		inner.className = 'callout-title-inner';
		inner.textContent = 'Attempt Log';
		const fold = window.document.createElement('div');
		fold.className = 'callout-fold is-collapsed';
		title.append(inner, fold);
		const content = window.document.createElement('div');
		content.className = 'callout-content';
		content.style.display = 'none';
		callout.append(title, content);
		root.appendChild(callout);
		await new Promise((resolve) => setTimeout(resolve, 80));
		assert.equal(callout.classList.contains('is-collapsed'), false);
		assert.equal(callout.getAttribute('data-callout-fold'), '+');
		assert.equal(content.style.display, '');
		root.remove();
	});

	it('opens a collapsed Attempt Log the way Obsidian does', () => {
		const callout = window.document.createElement('div');
		callout.className = 'callout is-collapsed';
		callout.setAttribute('data-callout-fold', '-');
		const title = window.document.createElement('div');
		title.className = 'callout-title';
		const fold = window.document.createElement('div');
		fold.className = 'callout-fold is-collapsed';
		title.appendChild(fold);
		const content = window.document.createElement('div');
		content.className = 'callout-content';
		content.style.display = 'none';
		content.style.overflow = 'hidden';
		callout.append(title, content);
		const seen: string[] = [];
		const host = globalThis as typeof globalThis & { __rvSetIcon?: (parent: unknown, id: string) => void };
		host.__rvSetIcon = (_parent, id) => { seen.push(id); };
		expandCallout(callout);
		delete host.__rvSetIcon;
		assert.equal(callout.classList.contains('is-collapsed'), false);
		assert.equal(callout.getAttribute('data-callout-fold'), '+');
		assert.equal(fold.classList.contains('is-collapsed'), false);
		assert.deepEqual(seen, ['chevron-down']);
		assert.equal(content.style.display, '');
		assert.equal(content.style.overflow, '');
	});

	it('renders at most 50 suggestion rows', () => {
		const host = window.document.createElement('div');
		const input = window.document.createElement('input');
		host.appendChild(input);
		window.document.body.appendChild(host);
		const titles = Array.from({ length: 80 }, (_, index) => `Title ${index}`);
		mountAlwaysChevron(input, () => titles, () => {});
		host.querySelector('button')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
		assert.equal(host.querySelectorAll('.rv-suggest-option').length, SUGGEST_MATCH_LIMIT);
		host.remove();
	});

	it('RV-67A repaints the reading-view Visit Facts callout from the new frontmatter', () => {
		const callout = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Visit Facts</div></div><div class="callout-content"><span class="stale">2/3</span></div></div>';
		const root = window.document.createElement('div');
		root.className = 'workspace-leaf-content';
		root.innerHTML = `<div class="markdown-source-view">${callout}</div><div class="markdown-preview-view markdown-reading-view">${callout}</div>`;
		const logged = {
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			Priority: 4,
			Visits: 4,
			'Successful Visits': 3,
			'Last Spoke': '2026-11-02T22:51:13',
			'Last Attempted': '2026-11-02T22:51:13',
			Met: '2026-10-01T10:00:00',
		};
		decorateNoteChrome(root, 'People/Eve.md', chromeHost(logged, { count: 0 }));
		const reading = root.querySelector('.markdown-preview-view');
		const sourceView = root.querySelector('.markdown-source-view');
		assert.equal(reading?.querySelector('.rv-qf-head-ratio')?.textContent, '3/4 (75%)');
		assert.equal(sourceView?.querySelector('.rv-qf-head-ratio')?.textContent, '3/4 (75%)');
		assert.equal(reading?.querySelector('.rv-cal-day')?.textContent, '2');
		const edited = {
			...logged,
			Visits: 2,
			'Successful Visits': 1,
			'Last Spoke': '2026-10-27T22:25:00',
			'Last Attempted': '2026-10-27T22:25:00',
		};
		decorateNoteChrome(root, 'People/Eve.md', chromeHost(edited, { count: 0 }));
		assert.equal(reading?.querySelector('.rv-qf-head-ratio')?.textContent, '1/2 (50%)');
		assert.equal(reading?.querySelector('.rv-cal-day')?.textContent, '27');
		assert.equal(reading?.querySelector('.stale'), null);
	});

	it('RV-B78 paints Visit Facts Met from the stored frontmatter', () => {
		const callout = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Visit Facts</div></div><div class="callout-content"></div></div>';
		const root = window.document.createElement('div');
		root.className = 'workspace-leaf-content';
		root.innerHTML = `<div class="markdown-preview-view">${callout}</div>`;
		decorateNoteChrome(root, 'People/Red.md', chromeHost({
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			Priority: 4,
			'Last Spoke': '2026-11-09T15:00:00',
			'Last Attempted': '2026-11-09T15:00:00',
			Met: '2026-09-02T16:32:00',
		}, { count: 0 }));
		const rows = [...root.querySelectorAll('.rv-qf-row')];
		const met = rows.find((row) => row.querySelector('.rv-qf-label')?.textContent === 'Met');
		assert.ok(met);
		assert.equal(met.querySelector('.rv-cal-month')?.textContent, 'SEP');
		assert.equal(met.querySelector('.rv-cal-day')?.textContent, '2');
		const spoke = rows.find((row) => row.querySelector('.rv-qf-label')?.textContent === 'Spoke');
		assert.equal(spoke?.querySelector('.rv-cal-day')?.textContent, '9');
	});

	it('repaints Last Attempted when the callout body was replaced but the paint key stayed', () => {
		const callout = '<div class="callout" data-callout="rv"><div class="callout-title"><div class="callout-title-inner">Visit Facts</div></div><div class="callout-content"></div></div>';
		const root = window.document.createElement('div');
		root.className = 'workspace-leaf-content';
		root.innerHTML = `<div class="markdown-preview-view">${callout}</div>`;
		const facts = {
			cssclasses: ['rv-dashboard'],
			Status: 'Active',
			Priority: 3,
			'Last Attempted': '2026-11-09T15:04:00',
			Met: '2026-10-01T10:00:00',
			'Left Publications': ['Tract', 'Brochure', 'Magazine', 'Book'],
		};
		const host = chromeHost(facts, { count: 0 });
		decorateNoteChrome(root, 'People/Green.md', host);
		const content = root.querySelector('.callout-content');
		assert.ok(content instanceof window.HTMLElement);
		assert.equal(content.querySelector('.rv-cal-day')?.textContent, '9');
		assert.equal(content.querySelector('.rv-qf-plus')?.textContent, '+3');
		assert.equal(content.querySelector('.rv-qf-value.is-open'), null, 'closed, so its search is not on screen');
		assert.ok(content.querySelector('.has-more .rv-qf-search'));
		const key = content.dataset.rvFactsPaint ?? '';
		content.classList.add('rv-qf-body');
		const stale = window.document.createElement('span');
		stale.className = 'stale-facts';
		stale.textContent = 'old attempt';
		content.replaceChildren(stale);
		content.dataset.rvFactsPaint = key;
		decorateNoteChrome(root, 'People/Green.md', host);
		assert.equal(content.querySelector('.stale-facts'), null);
		assert.equal(content.querySelector('.rv-cal-day')?.textContent, '9');
		assert.ok(content.querySelector(':scope > .rv-qf-row'));
	});

	it('drops suggestion listeners after the log-visit modal closes', async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		const before = suggestionListenerCount();
		for (let turn = 0; turn < 20; turn += 1) {
			const modal = new LiteraturePromptModal({} as never, {
				publications: ['Tract'],
				media: ['Video'],
				customLessons: [],
				lessons: [],
				showLiterature: true,
				showLesson: false,
				initial: emptyShare(),
			}, () => {});
			const shell = window.document.createElement('div');
			shell.className = 'modal';
			const content = window.document.createElement('div');
			shell.appendChild(content);
			window.document.body.appendChild(shell);
			const live = modal as unknown as { contentEl: HTMLElement; modalEl: HTMLElement };
			live.contentEl = content;
			live.modalEl = shell;
			modal.open();
			assert.ok(suggestionListenerCount() > before);
			modal.close();
			assert.equal(suggestionListenerCount(), before);
			shell.remove();
		}
		assert.equal(suggestionListenerCount(), before);
	});

	it('RV-169 filters when the search field value is set and input is dispatched', () => {
		const names = ['Jordan Lee', 'Sam Rivera', 'Eve Carter', 'Alexandra Kim', 'Casey Ng', 'Morgan Dale', 'Pat Quinn', 'Riley Quinn'];
		const input = window.document.createElement('input');
		input.className = 'rv-locator-search-input';
		let painted = names.slice();
		input.addEventListener('input', () => {
			const parsed = parseGlanceQuery(input.value, new Date());
			painted = names.filter((name) => matchesGlanceQuery(glanceRecordFromNote({
				name,
				address: '',
				city: '',
				frontmatter: null,
			}), parsed));
		});
		input.value = 'Eve';
		input.dispatchEvent(new window.Event('input', { bubbles: true }));
		assert.deepEqual(painted, ['Eve Carter']);
		const handler = readFileSync('src/glancable-view.ts', 'utf8');
		const field = handler.slice(handler.indexOf('private ensureSearchField'), handler.indexOf('private clearSearch'));
		assert.match(field, /this\.glanceQuery = input\.value/);
		assert.equal(field.includes('isTrusted'), false);
	});

	it('RV-169 keeps focus and the caret through sequential keystrokes', () => {
		const host = window.document.createElement('div');
		const search = window.document.createElement('div');
		search.className = 'rv-locator-search-slot';
		const input = window.document.createElement('input');
		input.className = 'rv-locator-search-input';
		search.appendChild(input);
		host.appendChild(search);
		window.document.body.appendChild(host);
		input.focus();
		let blurs = 0;
		input.addEventListener('blur', () => { blurs += 1; });
		input.addEventListener('input', () => {
			refillKeepingFocus(host, search, () => {
				const bar = window.document.createElement('div');
				bar.className = 'rv-locator-sort-scroll';
				host.appendChild(bar);
			});
		});
		for (const char of 'Eve') {
			const start = input.selectionStart ?? input.value.length;
			const end = input.selectionEnd ?? start;
			input.value = `${input.value.slice(0, start)}${char}${input.value.slice(end)}`;
			input.setSelectionRange(start + 1, start + 1);
			input.dispatchEvent(new window.KeyboardEvent('keydown', { key: char, bubbles: true }));
			input.dispatchEvent(new window.InputEvent('beforeinput', { bubbles: true, data: char, inputType: 'insertText' }));
			input.dispatchEvent(new window.Event('input', { bubbles: true }));
		}
		assert.equal(input.value, 'Eve');
		assert.equal(window.document.activeElement, input);
		assert.equal(input.selectionStart, 3);
		assert.equal(input.selectionEnd, 3);
		assert.equal(blurs, 0);
		assert.equal(input.isConnected, true);
		assert.equal(GLANCE_MATCH_SCOPE, 'all');
		host.remove();
	});

	it('RV-173 restores is-note-map and is-note-map-side after fullscreen', () => {
		const leaf = window.document.createElement('div');
		leaf.className = 'workspace-leaf-content';
		const map = window.document.createElement('div');
		map.className = 'rv-note-map rv-map is-fullscreen';
		leaf.appendChild(map);
		window.document.body.appendChild(leaf);
		Object.defineProperty(leaf, 'clientWidth', { configurable: true, get: () => 793 });
		applyNoteMapFrame(leaf, 793);
		assert.equal(leaf.classList.contains('is-note-map'), true);
		assert.equal(leaf.classList.contains('is-note-map-side'), true);
		applyNoteMapFrame(leaf, 0);
		assert.equal(leaf.classList.contains('is-note-map'), true);
		assert.equal(leaf.classList.contains('is-note-map-side'), true);
		leaf.className = 'workspace-leaf-content';
		map.classList.remove('is-fullscreen');
		const width = 793;
		applyNoteMapFrame(leaf, width);
		assert.equal(leaf.classList.contains('is-note-map'), true);
		assert.equal(leaf.classList.contains('is-note-map-side'), true);
		assert.equal(map.isConnected, true);
		applyNoteMapFrame(leaf, 390);
		assert.equal(leaf.classList.contains('is-note-map'), true);
		assert.equal(leaf.classList.contains('is-note-map-side'), false);
		leaf.remove();
	});

	it('RV-171 keeps the reading offset when the grown viewport would clamp it', () => {
		const leaf = window.document.createElement('div');
		leaf.className = 'workspace-leaf-content is-note-map';
		const view = window.document.createElement('div');
		view.className = 'view-content';
		leaf.appendChild(view);
		window.document.body.appendChild(leaf);
		let content = 935;
		Object.defineProperty(view, 'scrollHeight', {
			configurable: true,
			get() {
				const spacer = view.querySelector('.rv-reading-anchor');
				const extra = spacer instanceof HTMLElement ? parseFloat(spacer.style.height) || 0 : 0;
				return content + extra;
			},
		});
		Object.defineProperty(view, 'clientHeight', { configurable: true, get: () => 400 });
		let top = 876;
		Object.defineProperty(view, 'scrollTop', {
			configurable: true,
			get: () => top,
			set: (value: number) => { top = value; },
		});
		view.style.overflowY = 'auto';
		assert.equal(noteReadingScroller(leaf), view);
		const restore = (): void => applyReadingPlace(view, 876);
		content = 935;
		restore();
		const spacer = view.querySelector('.rv-reading-anchor');
		assert.ok(spacer instanceof HTMLElement);
		assert.equal(spacer.style.height, '341px');
		assert.equal(view.scrollTop, 876);
		restore();
		assert.equal(view.querySelector('.rv-reading-anchor'), spacer);
		assert.equal(view.scrollTop, 876);
		content = 2000;
		applyReadingPlace(view, 100);
		assert.equal(view.querySelector('.rv-reading-anchor'), null);
		assert.equal(view.scrollTop, 100);
		leaf.classList.add('is-note-map-side');
		leaf.remove();
	});

	it('RV-172 requires a gender on New RV and keeps the saved gender in Edit attributes', () => {
		const notices: string[] = [];
		(globalThis as { __rvNotice?: (message: string) => void }).__rvNotice = (message) => { notices.push(message); };
		const content = window.document.createElement('div');
		window.document.body.appendChild(content);
		let created: NewRvIdentity | null = null;
		let finished = false;
		const modal = new NewRvIdentityModal({} as never, {
			defaultPriority: 4,
			companions: [],
			publications: [],
			media: [],
			lessons: [],
		}, (value) => {
			finished = true;
			created = value;
		});
		const live = modal as unknown as { contentEl: HTMLElement };
		live.contentEl = content;
		modal.open();
		const woman = content.querySelector<HTMLButtonElement>('[data-gender="Woman"]');
		const man = content.querySelector<HTMLButtonElement>('[data-gender="Man"]');
		assert.ok(woman);
		assert.ok(man);
		assert.ok(woman.compareDocumentPosition(man) & window.Node.DOCUMENT_POSITION_FOLLOWING);
		assert.equal(woman.classList.contains('is-selected'), false);
		assert.equal(man.classList.contains('is-selected'), false);
		assert.equal(content.querySelector('.rv-required-label')?.textContent, 'Required');
		const create = Array.from(content.querySelectorAll('button')).find((button) => button.textContent?.includes('Create'));
		assert.ok(create);
		create.click();
		assert.equal(notices.at(-1), 'Address is required.');
		assert.equal(content.querySelector('.rv-new-rv-block')?.textContent, 'Address is required.');
		assert.equal(finished, false);
		const address = content.querySelector<HTMLInputElement>('input[placeholder="Required (e.g. 123 Oak St)"]');
		assert.ok(address);
		address.value = '123 Oak St';
		address.dispatchEvent(new window.Event('input', { bubbles: true }));
		const PointerEventCtor = window.PointerEvent ?? window.MouseEvent;
		const touchCreate = new PointerEventCtor('pointerup', { bubbles: true, cancelable: true });
		Object.defineProperty(touchCreate, 'pointerType', { value: 'touch' });
		create.dispatchEvent(touchCreate);
		assert.equal(notices.at(-1), 'Gender is required.');
		assert.equal(content.querySelector('.rv-new-rv-block')?.textContent, 'Gender is required.');
		assert.equal(created, null);
		woman.click();
		assert.equal(woman.classList.contains('is-selected'), true);
		assert.equal(man.classList.contains('is-selected'), false);
		create.click();
		assert.equal(created?.gender, 'Woman');
		assert.equal(created?.address, '123 Oak St');
		content.remove();

		const editHost = window.document.createElement('div');
		const edit = new EditAttributesModal({} as never, {
			name: 'Eve',
			gender: 'Woman',
			status: 'Active',
			age: '',
			ageExact: false,
		}, () => {});
		(edit as unknown as { contentEl: HTMLElement }).contentEl = editHost;
		edit.open();
		assert.equal(editHost.querySelector('[data-gender="Woman"]')?.classList.contains('is-selected'), true);
		assert.equal(editHost.querySelector('[data-gender="Man"]')?.classList.contains('is-selected'), false);
		const womanButton = editHost.querySelector('[data-gender="Woman"]');
		const manButton = editHost.querySelector('[data-gender="Man"]');
		assert.ok(womanButton);
		assert.ok(manButton);
		assert.ok(womanButton.compareDocumentPosition(manButton) & window.Node.DOCUMENT_POSITION_FOLLOWING);
		edit.close();
		delete (globalThis as { __rvNotice?: (message: string) => void }).__rvNotice;
	});

});
