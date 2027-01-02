import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { BarPanel } from '../src/bar-panel';
import { CAPSULE_HIDE, CAPSULE_SHOW, CapsuleFade, capsuleFade } from '../src/capsule-fade';
import { DISTANCE_COLUMN_ID, URGENCY_COLUMN_ID } from '../src/constants';
import { hiddenBlockGapLines } from '../src/visit-live-preview';
import { forcedOutOfReading } from '../src/reading-open';
import { markShellSide, matchShellToSlot, sizeMapSpacer } from '../src/map-shell';
import { NoteTextIndex, foldText, noteWords, searchHit, searchReachesArchive, searchSnippet, writtenText } from '../src/note-text';
import { highestNotesKey, notesKeyIn, notesKeyOf, notesMark } from '../src/note-marks';
import { listVisits } from '../src/visit-editor';
import { visitNoteKeys } from '../src/visit-notes-field';
import { FadeLog } from '../src/fade-log';
import { FadeFirst, ListScrollHide } from '../src/native-bars';
import { NavSelector, type NavState } from '../src/nav-selector';
import { defaultNearbySort, loadNearbySort } from '../src/types';

const css = readFileSync('styles.css', 'utf8');
const main = readFileSync('src/main.ts', 'utf8');

describe('the capsule closes what it opened', () => {
	/** The capsule and the one panel in the strip, wired as main.ts wires them. */
	const rig = () => {
		const { window } = new JSDOM('<body></body>', { pretendToBeVisual: true });
		const document = window.document as unknown as Document;
		const panel = new BarPanel();
		const campaign: string[] = [];
		const nav = new NavSelector((id) => {
			if (id === 'search' || id === 'sort') panel.open(id, nav, () => {});
			if (id === 'campaign') campaign.push(id);
		}, document, () => 3, (picked) => {
			if (picked === null || picked !== panel.kind) panel.close();
		}, () => {
			if (!panel.kind) return false;
			panel.close();
			return true;
		});
		const hub: NavState = { surface: 'hub', path: '', accent: '', offerNew: false };
		nav.show(hub);
		const press = (selector: string): void => { document.querySelector<HTMLElement>(selector)?.click(); };
		return {
			campaign,
			capsule: () => { press('.rv-nav-selector'); },
			tab: (id: string) => { press(`[data-rv-tab="${id}"]`); },
			state: () => nav.isOpen() ? 'tray' : panel.kind ?? 'closed',
			end: () => { nav.destroy(); window.close(); },
		};
	};

	it('closed, tray, panel, closed, for search and for sort', () => {
		for (const id of ['sort', 'search']) {
			const { capsule, tab, state, end } = rig();
			const seen = [state()];
			const step = (act: () => void): void => { act(); seen.push(state()); };
			step(capsule);
			step(() => { tab(id); });
			step(capsule);
			step(capsule);
			step(capsule);
			assert.deepEqual(seen, ['closed', 'tray', id, 'closed', 'tray', 'closed']);
			end();
		}
	});

	it('campaign opens its own sheet and leaves nothing open behind it', () => {
		const { campaign, capsule, tab, state, end } = rig();
		capsule();
		tab('campaign');
		assert.equal(state(), 'closed');
		assert.equal(campaign.length, 1);
		capsule();
		assert.equal(state(), 'tray');
		end();
	});

	it('is wired to the one panel state', () => {
		assert.match(main, /if \(!this\.barPanel\.kind\) return false;[\s\S]{0,200}this\.barPanel\.close\(\);\s*return true;/);
	});
});

describe('a hub opens on Urgent', () => {
	const near = { property: DISTANCE_COLUMN_ID, direction: 'ASC' };
	const urgent = { property: URGENCY_COLUMN_ID, direction: 'DESC' };

	it('with no saved sort, and with the old default that every save wrote', () => {
		assert.deepEqual(defaultNearbySort(), urgent);
		assert.deepEqual(loadNearbySort(undefined, undefined), urgent);
		assert.deepEqual(loadNearbySort(near, undefined), urgent);
	});

	it('keeps a sort the person picked', () => {
		const spoke = { property: 'note.Last Spoke', direction: 'DESC' };
		assert.deepEqual(loadNearbySort(spoke, undefined), spoke);
		assert.deepEqual(loadNearbySort(near, 'urgent'), near, 'Nearest picked since then');
		assert.match(main, /nearbySortDefault: NEARBY_SORT_DEFAULT,/);
	});
});

describe('one capsule fade', () => {
	const full = { opacity: 1, scale: 1 };
	const gone = { opacity: 0, scale: 1.1 };

	it('holds in the keyframes ahead of the native bars, for as long as those take to answer', () => {
		assert.deepEqual([CAPSULE_HIDE.hold, CAPSULE_HIDE.fade, CAPSULE_SHOW.hold, CAPSULE_SHOW.fade], [105, 120, 75, 240]);
		const hide = capsuleFade(true, full, 'ahead');
		assert.equal(hide?.duration, 225);
		assert.deepEqual(hide?.keyframes.map((frame) => [frame.offset, frame.opacity, frame.scale]), [[0, 1, '1'], [105 / 225, 1, '1'], [1, 0, '1.1']]);
		assert.equal(hide?.keyframes[1]?.easing, 'linear');
		const show = capsuleFade(false, gone, 'ahead');
		assert.equal(show?.duration, 315);
		assert.deepEqual(show?.keyframes.map((frame) => [frame.offset, frame.opacity, frame.scale]), [[0, 0, '1.1'], [75 / 315, 0, '1.1'], [1, 1, '1']]);
		assert.equal(show?.keyframes[1]?.easing, 'ease-in-out');
	});

	it('holds for less when Obsidian told them itself, and not at all when they stay', () => {
		assert.deepEqual([capsuleFade(true, full, 'beside')?.duration, capsuleFade(false, gone, 'beside')?.duration], [30 + 120, 30 + 240]);
		assert.deepEqual([capsuleFade(true, full, 'alone')?.duration, capsuleFade(false, gone, 'alone')?.duration], [120, 240]);
		assert.equal(capsuleFade(true, full, 'alone')?.keyframes.length, 2);
		assert.match(main, /const cue = barsAway === this\.followedBars \? 'alone' : 'beside';/);
	});

	it('turns around from where it is without standing still, in its share of the time', () => {
		const half = { opacity: 0.5, scale: 1.05 };
		for (const [away, cue, ms] of [[true, 'ahead', 113], [false, 'ahead', 158], [true, 'beside', 75], [false, 'beside', 135], [true, 'alone', 60], [false, 'alone', 120]] as const) {
			const back = capsuleFade(away, half, cue, true);
			assert.equal(back?.duration, ms, `${away ? 'hide' : 'show'} ${cue}`);
			assert.deepEqual(back?.keyframes.map((frame) => [frame.offset, frame.opacity, frame.scale]), [[0, 0.5, '1.05'], [1, away ? 0 : 1, away ? '1.1' : '1']]);
		}
		assert.equal(capsuleFade(true, half, 'ahead', true)?.keyframes[0]?.easing, 'ease-in');
		assert.equal(capsuleFade(false, full, 'ahead'), null, 'already there');
	});

	it('knows a turn from a start by the fade that is still running', async () => {
		const { window } = new JSDOM('<body><div><button></button></div></body>');
		const root = window.document.querySelector('div') as unknown as HTMLElement;
		const capsule = window.document.querySelector('button') as unknown as HTMLElement;
		const sizes: number[] = [];
		let end = (): void => {};
		capsule.animate = ((frames: Keyframe[]) => {
			sizes.push(frames.length);
			return { ready: Promise.resolve(), finished: new Promise<void>((resolve) => { end = resolve; }), cancel: () => {} };
		}) as unknown as typeof capsule.animate;
		const fade = new CapsuleFade(root, capsule);
		await fade.run(true, full, 'ahead');
		await fade.run(false, { opacity: 0.4, scale: 1.06 }, 'ahead');
		end();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await fade.run(true, full, 'ahead');
		assert.deepEqual(sizes, [3, 2, 3], 'held, turned with no hold, held again');
	});

	it('has no second fade in the stylesheet', () => {
		const rules = [...css.matchAll(/([^{}]*rv-nav-selector[^{}]*)\{([^}]*)\}/g)];
		assert.ok(rules.length > 5);
		for (const [, selector, body] of rules) {
			for (const [, list] of (body ?? '').matchAll(/transition:([^;]*);/g)) assert.doesNotMatch(list ?? '', /opacity|scale \d|filter|visibility/, selector);
			assert.doesNotMatch(body ?? '', /\n\tfilter:/, selector);
		}
		assert.match(css, /\.rv-nav\.is-away button:is\(\.rv-nav-selector, \.rv-nav-files\) \{\s*opacity: 0;\s*scale: 1\.1;\s*\}/);
		assert.match(css, /\.rv-nav\.is-away:not\(\.is-fading\) button:is\(\.rv-nav-selector, \.rv-nav-files\) \{\s*visibility: hidden;/);
	});

	it('tells the native bars two frames after the fade is on screen, once', async () => {
		const frames: (() => void)[] = [];
		const log: string[] = [];
		let started = (): void => {};
		let late = (): void => {};
		let hidden = false;
		const lead = new FadeFirst(
			{ hide: () => { hidden = true; log.push('bars'); return true; }, show: () => { hidden = false; log.push('bars back'); }, hidden: () => hidden, holding: () => hidden },
			() => new Promise<void>((resolve) => { started = resolve; }),
			() => { log.push('settle'); },
			{ requestAnimationFrame: (fn: FrameRequestCallback) => frames.push(() => { fn(0); }), cancelAnimationFrame: () => { frames.length = 0; }, setTimeout: (fn: () => void) => { late = fn; return 1; }, clearTimeout: () => {} } as unknown as Window,
		);
		lead.hide();
		assert.equal(frames.length, 0, 'the fade is not on screen yet');
		assert.equal(lead.leading(), true);
		started();
		await Promise.resolve();
		late();
		assert.equal(frames.length, 1);
		frames.shift()?.();
		assert.deepEqual(log, []);
		frames.shift()?.();
		assert.deepEqual(log, ['bars', 'settle']);
		lead.restore();
		late();
		frames.shift()?.();
		frames.shift()?.();
		assert.deepEqual(log.slice(2), ['bars back', 'settle'], 'a fade that never says it started does not hold them back');
	});

	it('reads the page again before it settles', () => {
		assert.match(main, /this\.phoneChrome\?\.check\(\);\s*this\.syncPhoneChrome\(false\);/);
	});
});

describe('the hold is counted from the native call', () => {
	const full = { opacity: 1, scale: 1 };
	const gone = { opacity: 0, scale: 1.1 };
	/** A capsule whose fade started at 1000 on the page's clock. The hold ends at `begins`. */
	const rig = (away: boolean, turning = false) => {
		const { document } = new JSDOM('<body><div><button></button></div></body>').window;
		const frames: (() => void)[] = [];
		const view = document.defaultView as unknown as Window;
		view.requestAnimationFrame = (fn) => frames.push(() => { fn(0); });
		view.cancelAnimationFrame = () => { frames.length = 0; };
		const page = { currentTime: 1000 };
		Object.defineProperty(document, 'timeline', { value: page });
		const seeks: number[] = [];
		const animations: { startTime: number | null }[] = [];
		const capsule = document.querySelector('button') as unknown as HTMLElement;
		capsule.animate = (() => {
			const animation = {
				startTime: 1000 as number | null, ready: Promise.resolve(), finished: new Promise(() => {}), cancel: () => {},
				set currentTime(value: number) { seeks.push(value); if (this.startTime !== null) this.startTime = page.currentTime - value; },
			};
			animations.push(animation);
			return animation;
		}) as unknown as typeof capsule.animate;
		const fade = new CapsuleFade(document.querySelector('div') as unknown as HTMLElement, capsule);
		if (turning) void fade.run(!away, away ? gone : full, 'ahead');
		void fade.run(away, turning ? { opacity: 0.5, scale: 1.05 } : away ? full : gone, 'ahead');
		return { fade, page, seeks, animations, frame: () => { frames.shift()?.(); }, waiting: () => frames.length };
	};

	it('changes nothing when the call is on time', () => {
		for (const [away, leg] of [[true, CAPSULE_HIDE], [false, CAPSULE_SHOW]] as const) {
			assert.equal(leg.hold - leg.left, 33, 'two frames');
			const { fade, page, seeks } = rig(away);
			page.currentTime = 1017;
			fade.callIsNext(1017);
			page.currentTime = 1033;
			fade.called(1033);
			assert.deepEqual([seeks, fade.begins()], [[], 1000 + leg.hold]);
		}
	});

	it('leaves exactly the rest after an early call, also when the call itself took time', () => {
		for (const [away, left] of [[true, 72], [false, 42]] as const) {
			const { fade, page } = rig(away);
			page.currentTime = 1010;
			fade.called(1018);
			assert.equal(fade.begins(), 1018 + left);
		}
	});

	it('grows the hold before a late call, while the page is still free', () => {
		const { fade, page } = rig(false);
		page.currentTime = 1050;
		fade.callIsNext(1050);
		assert.equal(fade.begins(), 1050 + 17 + 42, 'one frame to the call, then the rest');
		page.currentTime = 1067;
		fade.called(1067);
		assert.equal(fade.begins(), 1067 + 42);
	});

	it('grows it after a call only once the page is restyled, and never when the fade has begun', () => {
		const real = performance.now.bind(performance);
		const at = (value: number): void => { performance.now = () => value; };
		try {
			const quick = rig(true);
			quick.fade.called(1060);
			assert.equal(quick.fade.begins(), 1105, 'not in the frame of the call');
			at(1080);
			quick.page.currentTime = 1080;
			quick.frame();
			assert.equal(quick.fade.begins(), 1060 + 72);

			for (const now of [1090, 1104, 1130, 1200]) {
				const slow = rig(true);
				slow.fade.called(1060);
				at(now);
				slow.page.currentTime = now;
				slow.frame();
				assert.deepEqual([slow.seeks, slow.fade.begins()], [[], 1105], `next frame at ${now}`);
			}
		} finally {
			performance.now = real;
		}
	});

	it('leaves a fade that has begun alone, whichever step is late', () => {
		const { fade, page, seeks } = rig(true);
		page.currentTime = 1110;
		fade.callIsNext(1110);
		fade.called(1120);
		assert.deepEqual([seeks, fade.begins()], [[], 1105]);
	});

	it('does not touch a turn, a note, or a capsule that moves alone', () => {
		const turn = rig(true, true);
		turn.fade.callIsNext(1017);
		turn.fade.called(1033);
		assert.deepEqual([turn.animations.length, turn.seeks, turn.fade.begins(), turn.waiting()], [2, [], null, 0]);
		for (const cue of ['beside', 'alone'] as const) {
			const { fade, seeks } = rig(true);
			fade.stop();
			void fade.run(true, full, cue);
			fade.called(1010);
			assert.deepEqual([seeks, fade.begins()], [[], null], cue);
		}
	});

	it('drops a correction that waits when the direction changes', () => {
		const { fade, waiting } = rig(true);
		fade.called(1060);
		assert.equal(waiting(), 1);
		void fade.run(false, { opacity: 0.9, scale: 1.01 }, 'ahead');
		assert.equal(waiting(), 0);
	});

	it('waits for a fade that is not on screen yet', () => {
		const { fade, page, seeks, animations } = rig(true);
		if (animations[0]) animations[0].startTime = null;
		page.currentTime = 1100;
		fade.called(1104);
		assert.deepEqual(seeks, [105 - 72 - 4]);
	});

	it('is told by the lead: next, then called, around the native call and before the capsule settles', async () => {
		const frames: (() => void)[] = [];
		const steps: string[] = [];
		const log = new FadeLog();
		const lead = new FadeFirst(
			{ hide: () => { steps.push('bars'); return true; }, show: () => {}, hidden: () => false, holding: () => false },
			() => Promise.resolve(),
			() => { steps.push('settle'); },
			{ requestAnimationFrame: (fn: FrameRequestCallback) => frames.push(() => { fn(0); }), cancelAnimationFrame: () => { frames.length = 0; }, setTimeout: () => 1, clearTimeout: () => {} } as unknown as Window,
			() => ({ begins: () => performance.now(), callIsNext: () => { steps.push('next'); }, called: () => { steps.push('called'); } }),
			log,
		);
		lead.hide();
		await Promise.resolve();
		frames.shift()?.();
		frames.shift()?.();
		assert.deepEqual(steps, ['next', 'bars', 'called', 'settle']);
		frames.shift()?.();
		log.scrolled(performance.now(), () => null);
		log.scrolled(performance.now(), () => 640);
		log.scrolled(performance.now(), () => 9);
		const lines = log.text().split('\n');
		assert.equal(lines[2], 'clock,way,speed,at,ready,call,back,next,fade');
		assert.match(lines[3] ?? '', /^\d\d:\d\d:\d\d\.\d{3},hide,640,\d+(,\d+){5}$/);
		lead.restore();
		lead.hide();
		assert.match(log.text().split('\n')[4] ?? '', /,hide,-,-,-,-,-,-,-$/, 'nothing to bring back, so the second hide is the next line');
		log.scrolled(performance.now() + 500, () => 640);
		assert.match(log.text().split('\n')[4] ?? '', /,hide,-,/, 'another scroll');
		for (let i = 0; i < 300; i += 1) log.start(true, 0);
		assert.equal(log.text().split('\n').length, 3 + 200);
		log.clear();
		assert.equal(log.text().split('\n').length, 3);
	});

	it('knows the speed of the list from three places over 32ms, and nothing sooner', () => {
		const rule = new ListScrollHide(() => true, { hide: () => true, restore: () => {} });
		const list = { scrollTop: 0, scrollHeight: 5000, clientHeight: 800 } as Element;
		rule.touch(list);
		const to = (top: number, at: number): number | null => { list.scrollTop = top; rule.scroll(list, at); return rule.speed(at); };
		assert.deepEqual([to(10, 1000), to(20, 1016), to(30, 1032), to(40, 1048)], [null, null, 625, 625]);
		assert.equal(rule.speed(1400), null, 'long still');
		assert.deepEqual([to(20, 1064), to(0, 1080)], [null, -1250], 'a turn counts from the turn');
	});

	it('has no button or command, only its address', () => {
		assert.match(main, /registerObsidianProtocolHandler\('rv-fade-timings', \(\) => \{ new FadeTimingsModal\(this\.app, this\.fadeLog\)\.open\(\); \}\);/);
		assert.doesNotMatch(main, /addCommand\(\{[^}]*[Ff]ade/);
	});
});

describe('the credit line on the iPhone', () => {
	it('is bare 8px text in the middle of the 28px under the capsule, with a halo in each theme', () => {
		const rule = /\n(body\.rv-phone-nav :is\(\.rv-map-shell[^{]*:is\(\.rv-map-credit, \.rv-map-scale\)) \{([^}]*)\}/.exec(css)?.[2] ?? '';
		assert.match(rule, /bottom: 8\.4px;\s*padding: 0;\s*background: none;\s*color: rgba\(255, 255, 255, 0\.88\);\s*font-size: 8px;/);
		assert.match(rule, /line-height: 11\.2px;/);
		assert.equal((28 - 11.2) / 2, 8.4);
		assert.match(css, /body\.theme-light\.rv-phone-nav [^{]*:is\(\.rv-map-credit, \.rv-map-scale\) \{\s*color: rgba\(0, 0, 0, 0\.82\);\s*text-shadow: 0 0 1px #fff/);
		assert.match(readFileSync('src/map-view.ts', 'utf8'), /const SCALE_LINE_PX = 38\.4;/);
	});
});

describe('a note opens in Reading view on a computer', () => {
	it('stays there when another plugin puts the default mode back, and leaves on the person\'s own switch', () => {
		const source = { state: { mode: 'source', file: 'Notes/Jane.md' } };
		assert.equal(forcedOutOfReading('preview', source, undefined), true);
		assert.equal(forcedOutOfReading('preview', source, { focus: true }), false, 'the switch in the header, Ctrl+E, and the command');
		assert.equal(forcedOutOfReading('source', source, undefined), false);
		assert.equal(forcedOutOfReading('preview', { state: { mode: 'preview' } }, undefined), false);
		assert.match(main, /forcedOutOfReading\(view\.getMode\(\), viewState, eState\)/);
	});
});

describe('no empty band above the dashboard', () => {
	const fence = (id: string): string => ['```meta-bind-button', 'label: ""', `id: ${id}`, 'hidden: true', '```'].join('\n');
	const texts = (doc: string): string[] => hiddenBlockGapLines(doc).map((at) => doc.slice(at, doc.indexOf('\n', at)));

	it('folds the empty lines between the hidden blocks at the top', () => {
		const head = ['---', 'cssclasses:', '  - rv-dashboard', '---', '', '> [!hubnav]', '> [[Hub]]', '', fence('a'), '', fence('b'), '', '> [!quote] RV Dashboard', '', '## Recent Notes', ''].join('\n');
		const lines = hiddenBlockGapLines(head);
		assert.equal(lines.length, 4);
		assert.ok(texts(head).every((text) => text === ''));
		assert.ok(Math.max(...lines) < head.indexOf('[!quote]'), 'nothing under the dashboard moves');
	});

	it('leaves empty lines beside text alone', () => {
		assert.deepEqual(hiddenBlockGapLines('\n\nText\n\nMore\n'), []);
		assert.deepEqual(hiddenBlockGapLines('> [!hubnav]\n> [[Hub]]\n\nText'), [], 'a link row a person can see');
		assert.equal(hiddenBlockGapLines(`Text\n\n${fence('a')}\n\nMore`).length, 1, 'only the one under the hidden block');
	});
});

describe('the map grip on a computer', () => {
	it('stays on the edge between the page and the map, whoever set the direction last', () => {
		const { window } = new JSDOM('<body><div class="rv-map-shell"><div class="rv-hub-map-handle"></div></div><div class="rv-map-spacer"></div></body>');
		(globalThis as { HTMLElement?: unknown }).HTMLElement = window.HTMLElement;
		const find = (selector: string): HTMLElement => window.document.querySelector(selector) as unknown as HTMLElement;
		const shell = find('.rv-map-shell');
		const slot = find('.rv-map-spacer');
		sizeMapSpacer(slot, 600, true);
		// A hub in a tab behind the note used to do this on every step of the drag.
		markShellSide(shell, false);
		matchShellToSlot(shell, slot);
		assert.equal(shell.classList.contains('is-side'), true);
		assert.equal(find('.rv-hub-map-handle').getAttribute('aria-orientation'), 'vertical');
		sizeMapSpacer(slot, 300, false);
		matchShellToSlot(shell, slot);
		assert.equal(shell.classList.contains('is-side'), false, 'a narrow page stacks');
		sizeMapSpacer(slot, 300, true, true);
		matchShellToSlot(shell, slot);
		assert.equal(shell.classList.contains('is-side'), false, 'full screen has no grip to turn');
	});
});

describe('hub search reads the notes too', () => {
	const fields = (name: string, gender = 'Woman') => ({ name, gender, status: 'Active', age: 40, campaign: null, snoozed: false });
	const NOTE = `---
sVisit1Notes: x
---
> [!hubnav]
> [[Hub]] \`BUTTON[rv-ccw]\`

\`\`\`meta-bind-button
label: Little girl button
\`\`\`
### Recent Notes:
##### Wed, 11:00am — Apr 8, 2026 <span class="rv-stamp-ago">2 days ago</span>
\`INPUT[textArea:sVisit1Notes]\`
- Has a **little** girl and [[People/Sam|a son]]
> A quote they liked
> [!info] Return Suggestions
> - Try: Wed`;
	const words = (note = '') => noteWords(NOTE, { sVisit1Notes: note, Address: '1 Notesville Rd', 'Visit Notes Count': 3 });

	it('keeps what a person wrote and leaves out buttons, fields, and plugin headings', () => {
		assert.equal(writtenText(NOTE), 'Has a little girl and a son A quote they liked'.replace(' A quote they liked', ''), 'a quote joined to the suggestions block goes with it');
		assert.equal(writtenText('> A quote they liked\n\nText'), 'A quote they liked Text');
		assert.equal(words('Sweet older woman').text, 'Sweet older woman · Has a little girl and a son');
	});

	it('finds a phrase in the note, after the names', () => {
		assert.equal(searchHit(fields('Jane'), words(), 'little girl'), 'body');
		assert.equal(searchHit(fields('Jane'), words(), 'LITTLE  Girl '), 'body');
		assert.equal(searchHit(fields('Little Girl Lane'), words(), 'little girl'), 'title');
		assert.equal(searchHit(fields('Jane'), words(), 'jane girl'), 'body', 'one word from each');
		assert.equal(searchHit(fields('Jane'), words(), 'little boy'), null);
		assert.equal(searchHit(fields('Jane'), null, 'little girl'), null, 'not read yet');
	});

	it('keeps property words as filters', () => {
		assert.equal(searchHit(fields('Bob', 'Man'), words('older woman'), 'woman'), null);
		assert.equal(searchHit(fields('Bob', 'Man'), words('older woman'), 'older woman'), 'body', 'the phrase itself is there');
		assert.equal(searchHit(fields('Bob', 'Man'), words(), 'man girl'), 'body');
		assert.equal(searchHit(fields('Jane'), words(), 'man girl'), null);
	});

	it('ignores accents and curly quotes without moving a letter', () => {
		assert.equal(foldText('José’s İl'), "jose's il");
		assert.equal(foldText('José’s İl').length, 'José’s İl'.length);
	});

	it('shows the words around the match', () => {
		const long = noteWords('', { notes: `${'before '.repeat(20)}she has a little girl named Ann who likes ${'after '.repeat(30)}` });
		const parts = searchSnippet(long, 'little girl');
		assert.deepEqual(parts.filter((part) => part.hit).map((part) => part.text), ['little girl']);
		const line = parts.map((part) => part.text).join('');
		assert.match(line, /^…(?:before )?.*she has a little girl named Ann/);
		assert.match(line, /after…$/);
		assert.ok(line.length <= 100, String(line.length));
		assert.deepEqual(searchSnippet(words(), 'girl son').filter((part) => part.hit).map((part) => part.text), ['girl', 'son']);
	});

	it('reads each note once, and again only when it changes', async () => {
		const reads: string[] = [];
		let body = 'little girl';
		const index = new NoteTextIndex(async (path) => { reads.push(path); return { body, frontmatter: null }; });
		await index.changed('a');
		assert.deepEqual(reads, [], 'nothing is read before search opens');
		assert.equal(await index.warm(['a', 'b', 'a']), true);
		assert.equal(await index.warm(['a', 'b']), false);
		assert.deepEqual(reads, ['a', 'b']);
		body = 'moved away';
		const change = index.changed('a');
		assert.equal(index.get('a')?.text, 'little girl', 'the old words until the new ones are read');
		await change;
		assert.equal(index.get('a')?.text, 'moved away');
		index.forget('b');
		assert.equal(index.get('b'), null);
	});
});

describe('note marks', () => {
	const OLD = ['##### Wed, 11am — Apr 8, 2026', '`INPUT[textArea:sVisit2Notes]`', '', '##### Tue, 9am — Apr 7, 2026', '`INPUT[textArea:sVisit1Notes]`'].join('\n');

	it('finds visits by the old spelling and by the new one, in one note', () => {
		const mixed = `##### Thu, 1pm — Apr 9, 2026\n${notesMark('sVisit10Notes')}\n\n${OLD}`;
		assert.deepEqual(visitNoteKeys(mixed), ['sVisit10Notes', 'sVisit2Notes', 'sVisit1Notes']);
		assert.equal(highestNotesKey(mixed), 'sVisit10Notes');
		assert.deepEqual(listVisits(mixed).map((visit) => visit.notesProperty).sort(), ['sVisit10Notes', 'sVisit1Notes', 'sVisit2Notes']);
	});

	it('takes the whole property, and only from a mark', () => {
		assert.equal(notesKeyOf('rv-notes:sVisit1Notes'), 'sVisit1Notes');
		assert.equal(notesKeyOf('`INPUT[textArea:sVisit1Notes]`'), 'sVisit1Notes');
		assert.equal(notesKeyOf('see rv-notes:sVisit1Notes'), null);
		assert.equal(notesKeyIn('rv-notes:sVisit1NotesX'), null);
		assert.equal(notesKeyIn('sVisit1Notes: text'), null);
	});

	it('is not searched as something a person wrote', () => {
		assert.equal(writtenText('> `rv-buttons`\n\n`rv-notes:sVisit1Notes`\nA little girl'), 'A little girl');
	});
});

describe('replacing the plugin while a note is open', () => {
	it('lets an unloaded copy clear its classes once, and not again after the new copy has set them', () => {
		const start = main.indexOf('\tapplyLayoutClasses(): void {');
		const body = main.slice(start, main.indexOf("body.toggleClass('rv-iphone'", start));
		assert.match(body, /if \(this\.layoutLeft\) return;\s*this\.layoutLeft = !on;/);
	});
});

describe('the capsule fade has no flash at its start', () => {
	it('holds both ends, so the end state cannot show before the start time is reached', () => {
		const source = readFileSync('src/capsule-fade.ts', 'utf8');
		assert.match(source, /animate\(plan\.keyframes, \{ duration: plan\.duration, fill: 'both' \}\)/);
	});
});

describe('hub search and archived visits', () => {
	it('looks among them for a name or a word, and not for a filter', () => {
		assert.equal(searchReachesArchive('little girl'), true);
		assert.equal(searchReachesArchive('inactive'), true);
		assert.equal(searchReachesArchive('woman study'), false);
		assert.equal(searchReachesArchive('40'), false);
	});
});
